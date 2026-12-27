import { t } from "./i18n.js";
import { lacksPhase, marketName, paintOf, withPhase } from "./phases.js";
import { HEAD, SourceError, fingerprint, knownFrom, request, sleep, toDate } from "./util.js";

const API = "https://csfloat.com/api/v1";
const PAGE_SIZE = 50;
const PAUSE_MS = 1200;

/** Ohne Key und ohne Anmeldung im Browser. Wer CSFloat nicht benutzt, landet immer hier, siehe `syncSource`. */
export class LoginError extends SourceError {}

/**
 * Mit gespeichertem Key zählt nur der, sonst die Anmeldung im Browser. CSFloats eigene Erweiterung
 * fragt `/me/trades` genauso ab, zusätzliche Kopfzeilen braucht es nicht.
 */
async function get(path, { key, signal, fetchFn }) {
  const access = key ? { credentials: "omit", headers: { Authorization: key } } : { credentials: "include" };
  const res = await request(`${API}${path}`, { ...access, signal }, fetchFn);
  if (key && (res.status === 401 || res.status === 403)) {
    throw new SourceError(t`CSFloat lehnt den API-Key ab. Prüfe, ob du ihn vollständig kopiert hast, oder lösche ihn. Ohne Key gilt deine Anmeldung bei CSFloat im Browser.`);
  }
  if (res.status === 401) {
    throw new LoginError(t`Du bist im Browser nicht bei CSFloat angemeldet. Öffne dort csfloat.com, melde dich an und klicke dann auf „Aktualisieren“.`);
  }
  if (res.status === 403) {
    throw new LoginError(t`CSFloat lässt die Erweiterung gerade nicht an deine Daten. Öffne im Browser csfloat.com, melde dich an und klicke dann auf „Aktualisieren“.`);
  }
  if (res.status === 429) {
    throw new SourceError(t`CSFloat bremst gerade wegen zu vieler Anfragen. Versuche es später erneut.`);
  }
  if (!res.ok) throw new SourceError(t`CSFloat antwortet mit Fehler ${res.status}.`);
  return res.json().catch(() => {
    throw new SourceError(t`CSFloat hat keine lesbaren Daten geliefert.`);
  });
}

function rowsOf(body, name) {
  if (Array.isArray(body)) return body;
  // Leere Listen kommen je nach Endpunkt auch als null.
  if (body && body[name] === null) return [];
  const rows = body?.[name] ?? body?.data;
  if (!Array.isArray(rows)) throw new SourceError(t`CSFloat antwortet in einem unerwarteten Format.`);
  return rows;
}

/**
 * Lädt eine Liste, neueste Einträge zuerst. `known`, `partial` und `mark` wie bei
 * `loadMarketHistory`; `stateOf` nennt, was sich an einem Eintrag noch ändern kann.
 */
async function loadPages(path, name, stateOf, options) {
  const { signal, onProgress = () => {}, pauseMs = PAUSE_MS, known } = options;
  const items = [];
  const prints = [];
  const seen = new Set();
  let total = null;
  try {
    for (let page = 0; ; page++) {
      const body = await get(`${path}&limit=${PAGE_SIZE}&page=${page}`, options);
      const rows = rowsOf(body, name);
      if (Number.isFinite(body?.count)) total = body.count;
      let added = 0;
      for (const row of rows) {
        const id = row.id ?? JSON.stringify(row);
        if (seen.has(id)) continue;
        seen.add(id);
        items.push(row);
        prints.push(fingerprint(JSON.stringify([id, ...stateOf(row)])));
        added++;
      }
      onProgress(items.length, total);
      // Auch bei weniger Zeilen als angefragt weiterladen: CSFloat könnte `limit` kürzen.
      if (!added || (total !== null && items.length >= total)) break;
      const at = knownFrom(prints, known);
      if (at >= 0 && total === (known.total === null ? null : known.total + at)) {
        return { items: items.slice(0, at), total, error: null, partial: true, mark: { head: [...prints.slice(0, at), ...known.head].slice(0, HEAD), total } };
      }
      await sleep(pauseMs, signal);
    }
  } catch (error) {
    if (!items.length) throw error;
    return { items, total, error };
  }
  return { items, total, error: null, mark: { head: prints.slice(0, HEAD), total } };
}

const STATES = "state=queued,pending,verified,failed,cancelled";

export const loadTrades = (role, options) => loadPages(`/me/trades?role=${role}&${STATES}`, "trades", (t) => [t.state], options);
export const loadTransactions = (options) => loadPages("/me/transactions?order=desc", "transactions", (tx) => [tx.type, tx.balance_offset], options);

const DONE = new Set(["verified"]);
const DEAD = new Set(["failed", "cancelled"]);

// Seltenheit wie im Spiel, von Verbraucher bis Schmuggelware.
const RARITY = { 1: "b0c3d9", 2: "5e98d9", 3: "4b69ff", 4: "8847ff", 5: "d32ce6", 6: "eb4b4b", 7: "e4ae39" };

export function normalizeTrade(raw, role) {
  const cents = Number(raw.contract?.price ?? raw.price);
  const item = raw.contract?.item;
  const name = item?.market_hash_name ?? item?.item_name ?? t`(ohne Namen)`;
  return {
    isCs: true,
    icon: item?.icon_url ?? null,
    color: RARITY[item?.rarity] ?? null,
    name,
    // Die Lackierung zählt nur bei Dopplern, dort nennt sie die Phase. Siehe phases.js.
    ...(lacksPhase(name) && item.paint_index > 0 ? { paint: item.paint_index } : {}),
    ...(item?.float_value > 0 ? { float: item.float_value } : {}),
    date: toDate(raw.created_at ?? raw.contract?.created_at),
    kind: role === "buyer" ? "purchase" : "sale",
    status: DONE.has(raw.state) ? "done" : DEAD.has(raw.state) ? "dead" : "open",
    cents: Number.isFinite(cents) ? cents : null,
    currency: "USD",
    contractId: raw.contract_id ?? raw.contract?.id ?? null,
  };
}

/** Gutschriften nach Gebühren je Vertrag: `trade_verified` bucht den Verkaufserlös aufs Guthaben. */
export function saleProceeds(transactions) {
  return Object.fromEntries(transactions
    .filter((tx) => tx.type === "trade_verified" && tx.details?.contract_id)
    .map((tx) => [tx.details.contract_id, Number(tx.balance_offset)]));
}

/** Verkaufsgebühr von CSFloat, Anteil am Verkaufspreis. */
export const SALE_FEE = 0.02;

/** Verkäufe netto. Ohne passende Gutschrift wird die Gebühr geschätzt und `gross` ist gesetzt. */
export function applySaleProceeds(sales, proceeds) {
  return sales.map((sale) => {
    if (sale.cents === null) return { ...sale, gross: true };
    const net = proceeds[sale.contractId];
    if (net > 0 && net <= sale.cents) return { ...sale, cents: net, feeCents: sale.cents - net };
    const feeCents = Math.round(sale.cents * SALE_FEE);
    return { ...sale, cents: sale.cents - feeCents, feeCents, gross: true };
  });
}

const CASH = /deposit|withdraw|payout/;
const INTERNAL = new Set([
  "contract_purchased", "contract_purchase_refund", "contract_sold", "contract_sale_refund",
  "trade_verified", "bid_posted", "bid_declined", "fine",
]);

/** Geld, das von außen auf das Guthaben kam (positiv) oder ausgezahlt wurde (negativ). */
export function cashMovements(transactions) {
  return transactions
    .filter((tx) => CASH.test(tx.type))
    .map((tx) => ({ time: toDate(tx.created_at)?.getTime() ?? null, cents: Number(tx.balance_offset) || 0, currency: "USD" }));
}

/** Buchungsarten, deren Bedeutung SkinLedger nicht kennt. */
export function unknownTypes(transactions) {
  return [...new Set(transactions.map((tx) => tx.type))].filter((type) => !CASH.test(type) && !INTERNAL.has(type));
}

/**
 * Verkäufe je Tag, ohne Key abrufbar: [{ day, count, avg_price (US-Cent) }]. Unbekannte Artikel liefern [].
 * Steht eine Doppler-Phase im Namen, sind es nur die Verkäufe dieser Phase.
 */
export async function loadSalesHistory(name, { signal, fetchFn } = {}) {
  const paint = paintOf(name);
  const res = await request(`${API}/history/${encodeURIComponent(marketName(name))}/graph${paint ? `?paint_index=${paint}` : ""}`, { credentials: "omit", signal }, fetchFn);
  if (res.status === 404) return [];
  if (res.status === 429) throw new SourceError(t`CSFloat bremst gerade wegen zu vieler Anfragen. Versuche es in ein paar Stunden erneut.`);
  if (!res.ok) throw new SourceError(t`Der CSFloat-Preisverlauf antwortet mit Fehler ${res.status}.`);
  return (await res.json().catch(() => undefined)) ?? [];
}

/** Niedrigster Angebotspreis je Artikel in US-Cent, ohne Key abrufbar: Map(name -> cent). */
export async function loadPriceList({ signal, fetchFn } = {}) {
  const res = await request(`${API}/listings/price-list`, { credentials: "omit", signal }, fetchFn);
  if (!res.ok) throw new SourceError(t`Die CSFloat-Preisliste antwortet mit Fehler ${res.status}.`);
  const list = await res.json().catch(() => null);
  if (!Array.isArray(list)) throw new SourceError(t`Die CSFloat-Preisliste hat ein unerwartetes Format.`);
  return new Map(list.map((row) => [row.market_hash_name, row.min_price]));
}

/** Dasselbe je Doppler-Phase, ebenfalls ohne Key: Map(Name mit Phase -> cent). CSFloats eigene Erweiterung liest diese Liste. */
export async function loadPhaseList({ signal, fetchFn } = {}) {
  const res = await request(`${API}/listings/price-list/doppler`, { credentials: "omit", signal }, fetchFn);
  if (!res.ok) throw new SourceError(t`Die CSFloat-Preisliste für Doppler antwortet mit Fehler ${res.status}.`);
  const list = (await res.json().catch(() => null))?.data;
  if (!Array.isArray(list)) throw new SourceError(t`Die CSFloat-Preisliste für Doppler hat ein unerwartetes Format.`);
  return new Map(list.map((row) => [withPhase(row.market_hash_name, row.paint_index), row.min_price]).filter(([name]) => !lacksPhase(name)));
}
