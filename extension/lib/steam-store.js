import { t } from "./i18n.js";
import { HEAD, SourceError, fingerprint, knownFrom, parseMoney, parseSteamDate, request, sleep } from "./util.js";

const HISTORY = "https://store.steampowered.com/account/history/";
const MORE = "https://store.steampowered.com/account/AjaxLoadMoreHistory/";
const PAUSE_MS = 2500;
const MAX_PAGES = 200;

const text = (el) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

/** Textteile einzeln, damit "Counter-Strike 2" und "Key" nicht zusammenkleben. */
function textParts(el) {
  if (!el) return "";
  const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const parts = [];
  while (walker.nextNode()) {
    const part = walker.currentNode.nodeValue.replace(/\s+/g, " ").trim();
    if (part) parts.push(part);
  }
  return parts.join(" · ");
}

export function parseRows(html) {
  // Nachgeladene Seiten bestehen nur aus <tr>, die ohne Tabelle verloren gingen.
  const source = /<table/i.test(html) ? html : `<table><tbody>${html}</tbody></table>`;
  const doc = new DOMParser().parseFromString(source, "text/html");
  return [...doc.querySelectorAll("tr")]
    .filter((tr) => tr.querySelector("td.wht_date"))
    .map((tr) => ({
      dateText: text(tr.querySelector("td.wht_date")),
      items: text(tr.querySelector("td.wht_items")),
      title: textParts(tr.querySelector("td.wht_items")),
      type: text(tr.querySelector("td.wht_type")),
      total: text(tr.querySelector("td.wht_total")),
    }));
}

export function parseCursor(html) {
  const match = html.match(/g_historyCursor\s*=\s*(\{[^;]*\}|null)\s*;/);
  if (!match) return null;
  try {
    return JSON.parse(match[1]);
  } catch {
    return null;
  }
}

function check(res) {
  if (/\/login/.test(new URL(res.url || HISTORY).pathname) || res.status === 401) {
    throw new SourceError(t`Nicht im Steam-Shop angemeldet. Öffne store.steampowered.com, melde dich an und versuche es dann erneut.`);
  }
  if (res.status === 429) {
    throw new SourceError(t`Steam bremst gerade wegen zu vieler Anfragen. Warte einige Stunden und versuche es dann erneut.`);
  }
  if (!res.ok) throw new SourceError(t`Steam-Shop antwortet mit Fehler ${res.status}.`);
}

/** Lädt den Kaufverlauf. `known`, `partial` und `mark` wie bei `loadMarketHistory`. */
export async function loadStoreHistory({ signal, onProgress = () => {}, fetchFn, pauseMs = PAUSE_MS, known }) {
  const res = await request(HISTORY, { credentials: "include", signal }, fetchFn);
  check(res);
  const html = await res.text();
  const items = parseRows(html);
  if (!items.length && !/wallet_history_table|wht_date/.test(html)) {
    throw new SourceError(t`Die Kaufverlauf-Seite sieht anders aus als erwartet. Steam hat sie vermutlich umgebaut.`);
  }
  onProgress(items.length, null);

  let cursor = parseCursor(html);
  const sessionid = html.match(/g_sessionID\s*=\s*"([^"]+)"/)?.[1];
  const printsOf = (rows) => rows.map((row) => fingerprint(JSON.stringify(row)));
  const prints = printsOf(items);
  try {
    for (let page = 0; cursor; page++) {
      const at = knownFrom(prints, known);
      if (at >= 0) {
        return { items: items.slice(0, at), total: null, error: null, partial: true, mark: { head: [...prints.slice(0, at), ...known.head].slice(0, HEAD) } };
      }
      if (page >= MAX_PAGES) throw new SourceError(t`Nach ${MAX_PAGES} Seiten angehalten.`);
      if (!sessionid) throw new SourceError(t`Ältere Einträge ließen sich nicht nachladen (keine Sitzungsnummer gefunden).`);
      await sleep(pauseMs, signal);
      // Dieselbe Anfrage wie der Knopf "Mehr laden" auf der Seite. Sie ändert nichts am Konto.
      const body = new URLSearchParams({ sessionid });
      for (const [key, value] of Object.entries(cursor)) body.set(`cursor[${key}]`, value);
      const more = await request(MORE, { method: "POST", credentials: "include", body, signal }, fetchFn);
      check(more);
      const data = await more.json().catch(() => {
        throw new SourceError(t`Ältere Einträge ließen sich nicht nachladen.`);
      });
      const rows = parseRows(data.html ?? "");
      const next = data.cursor ?? null;
      if (next && (!rows.length || JSON.stringify(next) === JSON.stringify(cursor))) {
        throw new SourceError(t`Ältere Einträge ließen sich nicht vollständig nachladen.`);
      }
      items.push(...rows);
      prints.push(...printsOf(rows));
      cursor = next;
      onProgress(items.length, null);
    }
  } catch (error) {
    return { items, total: null, error };
  }
  return { items, total: items.length, error: null, mark: { head: prints.slice(0, HEAD) } };
}

const CS = /counter-?strike\s*2|counter-?strike:\s*global offensive|\bcs:?go\b|\bcs2\b/i;
// Marktkäufe stehen bereits im Markt-Verlauf und dürfen hier nicht nochmal zählen.
const MARKET = /community\s*-?\s*mar(ket|kt)|market transaction|markttransaktion/i;
const REFUND = /refund|rückerstattung|erstattet/i;

function currencyOf(total) {
  if (/€|EUR/.test(total)) return "EUR";
  if (/USD|^\s*\$/.test(total)) return "USD";
  return null;
}

export function normalizeStoreRow(row) {
  const isMarket = MARKET.test(row.items) || MARKET.test(row.type);
  return {
    isCs: !isMarket && CS.test(row.items),
    isMarket,
    name: row.title || row.items,
    date: parseSteamDate(row.dateText),
    kind: REFUND.test(row.type) || REFUND.test(row.items) ? "refund" : "purchase",
    cents: parseMoney(row.total),
    currency: currencyOf(row.total),
    amountText: row.total,
  };
}
