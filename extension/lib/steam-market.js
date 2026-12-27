import { t } from "./i18n.js";
import { HEAD, SourceError, deepFind, fingerprint, knownFrom, request, sleep, toDate } from "./util.js";

const ENDPOINT = "https://steamcommunity.com/market/actions";
const PAGE_SIZE = 100;
const PAUSE_MS = 2500;
export const CS_APPID = 730;

// Der Steam-Markt trennt Lesen (GET, "queryAction") und Ändern (POST).
// SkinLedger benutzt ausschließlich die Lese-Variante.
async function query(name, args, { signal, fetchFn } = {}) {
  const url = new URL(ENDPOINT);
  url.searchParams.set("q", name);
  url.searchParams.set("qp", JSON.stringify(args));
  const res = await request(url.href, {
    credentials: "include",
    headers: { "x-valve-request-type": "queryAction" },
    signal,
  }, fetchFn);
  if (res.status === 401) {
    throw new SourceError(t`Nicht bei Steam angemeldet. Öffne steamcommunity.com/market, melde dich an und versuche es dann erneut.`);
  }
  if (res.status === 429) {
    throw new SourceError(t`Steam bremst gerade wegen zu vieler Anfragen. Warte einige Stunden und versuche es dann erneut.`);
  }
  if (!res.ok) throw new SourceError(t`Steam-Markt antwortet mit Fehler ${res.status}.`);
  let body;
  try {
    body = await res.json();
  } catch {
    throw new SourceError(t`Steam-Markt hat keine lesbaren Daten geliefert.`);
  }
  const code = body?.data?.eResult;
  if (code !== undefined && code !== 1) throw new SourceError(t`Steam-Markt meldet Code ${code}.`);
  return body?.data ?? null;
}

/** Nur Felder, die gleich bleiben. Die Artikelbeschreibung ändert Steam auch nachträglich. */
const printOf = (row) => fingerprint(JSON.stringify(row.listing?.listingid ? [row.listing.listingid, row.event_type, row.time_event, row.purchase] : row));

/**
 * Lädt den Verlauf, neueste Einträge zuerst. Mit `known` (dem `mark` vom letzten Mal) endet das
 * Laden, sobald Bekanntes erreicht ist. Dann ist `partial` gesetzt und `items` enthält nur Neues.
 * Bricht die Übertragung mittendrin ab, kommen die bisherigen Einträge samt `error` zurück.
 */
export async function loadMarketHistory({ signal, onProgress = () => {}, fetchFn, pauseMs = PAUSE_MS, known }) {
  const items = [];
  const prints = [];
  const seen = new Set();
  let total = null;
  let start = 0;
  try {
    for (;;) {
      const page = await query("QueryMyHistory", [start, PAGE_SIZE], { signal, fetchFn });
      if (!Array.isArray(page?.rgItems)) throw new SourceError(t`Steam-Markt antwortet in einem unerwarteten Format.`);
      total = page.cTotal ?? total;
      const rows = page.rgItems;
      let added = 0;
      for (const row of rows) {
        // Kommt während des Ladens ein Eintrag dazu, verschieben sich die Seiten.
        const id = JSON.stringify(row);
        if (seen.has(id)) continue;
        seen.add(id);
        items.push(row);
        prints.push(printOf(row));
        added++;
      }
      start += rows.length;
      onProgress(items.length, total);
      if (!rows.length || !added || (total !== null && start >= total)) break;
      const at = knownFrom(prints, known);
      // Die Gesamtzahl muss aufgehen, sonst hat sich auch weiter hinten etwas geändert.
      if (at >= 0 && total === known.total + at) {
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

const KINDS = { 3: "sale", 4: "purchase" };
// Steam nummeriert Währungen in Marktdaten als 2000 + Währungscode.
const CURRENCIES = { 2001: "USD", 2003: "EUR" };

/** Farbe der Seltenheit aus Steams Artikelbeschreibung, etwa "eb4b4b". */
export function rarityColor(description) {
  const color = description?.tags?.find?.((t) => t.category === "Rarity")?.color;
  return /^[0-9a-f]{6}$/i.test(color) ? color : null;
}

/** Was sich nicht sicher erkennen lässt, bleibt null oder "unknown" und wird so angezeigt. */
export function normalizeMarketItem(raw) {
  const appid = Number(raw.description?.appid ?? raw.asset?.appid ?? deepFind(raw, ["appid"]));
  const kind = KINDS[deepFind(raw, ["event_type"])] ?? "unknown";
  const paid = deepFind(raw, ["paid_amount"]);
  const fee = deepFind(raw, ["paid_fee"]);
  const received = deepFind(raw, ["received_amount"]);
  let cents = null;
  const tax = Number(deepFind(raw, ["added_tax"]) ?? 0);
  if (kind === "purchase" && paid !== undefined && fee !== undefined) cents = Number(paid) + Number(fee) + tax;
  if (kind === "sale" && received !== undefined) cents = Number(received);
  return {
    isCs: appid === CS_APPID,
    icon: raw.description?.icon_url ?? null,
    color: rarityColor(raw.description),
    name: raw.description?.market_hash_name ?? deepFind(raw, ["market_hash_name", "market_name", "name"]) ?? t`(ohne Namen)`,
    date: toDate(deepFind(raw, ["time_event", "time_sold", "rtSold", "time_created"])),
    kind,
    cents: Number.isFinite(cents) ? cents : null,
    currency: CURRENCIES[deepFind(raw, [kind === "sale" ? "received_currencyid" : "currencyid"])] ?? null,
    taxed: kind === "purchase" && tax > 0,
  };
}
