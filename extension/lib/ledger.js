import { SourceError } from "./util.js";
import { loadMarketHistory, normalizeMarketItem } from "./steam-market.js";
import { loadStoreHistory, normalizeStoreRow } from "./steam-store.js";
import { applySaleProceeds, cashMovements, loadPriceList, loadTrades, loadTransactions, normalizeTrade, unknownTypes } from "./csfloat.js";
import { loadInventory } from "./inventory.js";
import { loadRates, rateOn } from "./rates.js";

/** Reihenfolge legt auch die Farben im Diagramm fest. */
export const SOURCES = [
  { id: "market", name: "Steam-Markt" },
  { id: "shop", name: "Steam-Shop" },
  { id: "csfloat", name: "CSFloat" },
];

const slim = (e) => ({
  name: e.name,
  time: e.date ? e.date.getTime() : null,
  kind: e.kind,
  cents: e.cents,
  currency: e.currency,
  ...(e.feeCents ? { feeCents: e.feeCents } : {}),
  ...(e.gross ? { gross: true } : {}),
  ...(e.taxed ? { taxed: true } : {}),
});

/** Weniger Einträge als von der Quelle angekündigt gilt auch ohne Fehlermeldung als unvollständig. */
function problemOf({ items, total, error }) {
  if (error || total === null || items.length >= total) return error;
  return new SourceError(`Nur ${items.length} von ${total} Einträgen geladen.`);
}

const pick = (list, field) => Object.fromEntries(list.filter((e) => e[field]).map((e) => [e.name, e[field]]));

async function fetchMarket(options) {
  const result = await loadMarketHistory(options);
  const entries = result.items.map(normalizeMarketItem).filter((e) => e.isCs);
  return { entries: entries.map(slim), icons: pick(entries, "icon"), colors: pick(entries, "color"), error: problemOf(result) };
}

async function fetchShop(options) {
  const { items, error } = await loadStoreHistory(options);
  return { entries: items.map(normalizeStoreRow).filter((e) => e.isCs).map(slim), error };
}

async function fetchCsfloat(options) {
  if (!options.key) throw new SourceError("Kein API-Key eingetragen.");
  const bought = await loadTrades("buyer", options);
  const sold = await loadTrades("seller", options);
  const moves = await loadTransactions(options);
  const trades = [
    ...bought.items.map((t) => normalizeTrade(t, "buyer")),
    ...applySaleProceeds(sold.items.map((t) => normalizeTrade(t, "seller")), moves.items),
  ];
  return {
    entries: trades.filter((e) => e.status === "done").map(slim),
    icons: pick(trades, "icon"), colors: pick(trades, "color"),
    steamId: bought.items[0]?.buyer_id ?? sold.items[0]?.seller_id ?? null,
    open: trades.filter((e) => e.status === "open").length,
    cash: cashMovements(moves.items),
    unknownTypes: unknownTypes(moves.items),
    error: problemOf(bought) ?? problemOf(sold) ?? problemOf(moves),
  };
}

const FETCHERS = { market: fetchMarket, shop: fetchShop, csfloat: fetchCsfloat };

/**
 * Lädt eine Quelle. Klappt das nur teilweise, bleibt ein früherer vollständiger
 * Stand erhalten, statt durch weniger Daten ersetzt zu werden.
 */
export async function syncSource(id, previous, options, now = Date.now()) {
  let result;
  try {
    result = await FETCHERS[id](options);
  } catch (error) {
    result = { entries: [], error };
  }
  if (!result.error) return { ...result, error: null, complete: true, syncedAt: now };
  if (result.error.name === "AbortError") throw result.error;
  if (!(result.error instanceof SourceError)) console.error(result.error);
  const message = result.error instanceof SourceError ? result.error.message : `Fehler in SkinLedger: ${result.error.message}`;
  if (previous?.complete || !result.entries.length) {
    return { entries: [], syncedAt: null, complete: false, ...previous, error: message };
  }
  return { ...result, error: message, complete: false, syncedAt: now };
}

/**
 * Inventar samt aktuellen CSFloat-Preisen für alle `names` und alles, was im Inventar liegt.
 * Bei Fehlern bleibt der letzte Stand erhalten.
 */
export async function syncInventory(previous, names, options, now = Date.now()) {
  const problems = [];
  const attempt = async (load) => {
    try {
      return await load(options);
    } catch (error) {
      if (error.name === "AbortError") throw error;
      if (!(error instanceof SourceError)) console.error(error);
      problems.push(error instanceof SourceError ? error.message : `Fehler in SkinLedger: ${error.message}`);
      return null;
    }
  };
  const [stock, list] = await Promise.all([attempt(loadInventory), attempt(loadPriceList)]);
  // Medaillen, Standardwaffen und Ähnliches lassen sich nicht verkaufen und haben keinen Preis.
  const items = stock
    ? stock.items.filter((i) => i.sellable || list?.has(i.name)).map(({ sellable, ...item }) => item)
    : previous?.items ?? null;
  const wanted = [...new Set([...names, ...(items ?? []).map((i) => i.name)])];
  const floatPrices = list
    ? Object.fromEntries(wanted.filter((n) => list.has(n)).map((n) => [n, list.get(n)]))
    : previous?.floatPrices ?? {};
  return {
    items, floatPrices, error: problems.join(" ") || null,
    protectedMissing: stock ? stock.protectedMissing : Boolean(previous?.protectedMissing),
    syncedAt: stock ? now : previous?.syncedAt ?? null,
  };
}

/** Weiter zurück reichen die Preisverläufe von CSFloat nicht. */
const RATES_SINCE = Date.UTC(2020, 0, 1);

export function syncRates(ledger, options) {
  const times = Object.values(ledger)
    .flatMap((s) => [...(s?.entries ?? []), ...(s?.cash ?? [])])
    .filter((e) => e.currency === "USD" && e.time)
    .map((e) => e.time);
  return loadRates(new Date(Math.min(RATES_SINCE, ...times)), options);
}

/** Alle Einträge in Euro. Was sich nicht umrechnen lässt, bekommt eur = null. */
export function toEntries(ledger, rates) {
  return SOURCES.flatMap(({ id }) =>
    (ledger[id]?.entries ?? []).map((e) => {
      const date = e.time ? new Date(e.time) : null;
      const rate = e.currency === "EUR" ? 1 : e.currency === "USD" && date ? rateOn(date, rates) : null;
      const known = rate && e.cents !== null && e.kind !== "unknown" && date;
      return { ...e, source: id, date, eur: known ? e.cents / rate : null };
    }));
}

/** Ein- und Auszahlungen bei CSFloat in Euro. */
export function toCash(ledger, rates) {
  return (ledger.csfloat?.cash ?? []).map((c) => {
    const date = c.time ? new Date(c.time) : null;
    const rate = date && rateOn(date, rates);
    return { date, eur: rate ? c.cents / rate : null };
  });
}

const monthIndex = (d) => d.getFullYear() * 12 + d.getMonth();
const MONTHS = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
const MONTHS_LONG = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];

/** Zeitraum als Monatsindizes, beide Enden eingeschlossen. */
export function periodRange(period, entries, now = new Date()) {
  const current = monthIndex(now);
  if (period === "12m") return { from: current - 11, to: current };
  if (/^\d{4}$/.test(period)) return { from: period * 12, to: Math.min(period * 12 + 11, current) };
  const months = entries.filter((e) => e.date).map((e) => monthIndex(e.date));
  return { from: months.length ? Math.min(...months) : current, to: current };
}

/**
 * Wertet einen Zeitraum aus. `spent` ist die Summe aller Käufe abzüglich Erstattungen.
 *
 * `own` ist das eigene Geld: Verkaufserlöse bleiben bei Steam und CSFloat als Guthaben
 * liegen und bezahlen spätere Käufe, die deshalb nicht nochmal zählen dürfen. Bei CSFloat
 * sind Ein- und Auszahlungen bekannt. Steam-Aufladungen lassen sich keinem Spiel zuordnen,
 * dort gilt Käufe minus Verkäufe.
 */
export function analyze(entries, period, now = new Date(), cash = []) {
  const { from, to } = periodRange(period, [...entries, ...cash], now);
  const within = (e) => e.eur !== null && monthIndex(e.date) >= from && monthIndex(e.date) <= to;
  const inRange = entries.filter(within);
  const cashInRange = cash.filter(within);
  // Über zwei Jahre hinweg wären Monatsbalken zu schmal zum Ablesen.
  const yearly = to - from >= 24;
  const buckets = [];
  const byKey = new Map();
  for (let m = from; m <= to; m++) {
    const year = Math.floor(m / 12);
    const key = yearly ? year : m;
    if (byKey.has(key)) continue;
    const bucket = {
      label: yearly ? String(year) : MONTHS[m % 12],
      year,
      title: yearly ? String(year) : `${MONTHS_LONG[m % 12]} ${year}`,
      spent: Object.fromEntries(SOURCES.map((s) => [s.id, 0])),
      earned: Object.fromEntries(SOURCES.map((s) => [s.id, 0])),
    };
    byKey.set(key, bucket);
    buckets.push(bucket);
  }
  const spent = Object.fromEntries(SOURCES.map((s) => [s.id, 0]));
  const earned = { ...spent };
  let purchases = 0;
  let sales = 0;
  for (const e of inRange) {
    const m = monthIndex(e.date);
    const bucket = byKey.get(yearly ? Math.floor(m / 12) : m);
    if (e.kind === "sale") {
      earned[e.source] += e.eur;
      bucket.earned[e.source] += e.eur;
      sales++;
    } else {
      const amount = e.kind === "refund" ? -e.eur : e.eur;
      spent[e.source] += amount;
      bucket.spent[e.source] += amount;
      if (e.kind === "purchase") purchases++;
    }
  }
  const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
  const own = {
    market: spent.market - earned.market,
    shop: spent.shop,
    csfloat: cashInRange.reduce((total, c) => total + c.eur, 0),
  };
  return {
    entries: inRange, buckets, yearly, spent, earned, purchases, sales,
    totalSpent: sum(spent), totalEarned: sum(earned), own, totalOwn: sum(own),
    deposits: cashInRange.filter((c) => c.eur > 0).length, withdrawals: cashInRange.filter((c) => c.eur < 0).length, months: to - from + 1,
  };
}

const KIND_NAMES = { purchase: "Kauf", sale: "Verkauf", refund: "Erstattung" };

export function toCsv(entries) {
  const amount = (cents) => (cents / 100).toFixed(2).replace(".", ",");
  const cell = (value) => {
    let s = String(value ?? "");
    // Tabellenprogramme würden solche Texte sonst als Formel ausführen.
    if (/^[=+@\t]/.test(s) || /^-(?![\d,]+$)/.test(s)) s = `'${s}`;
    return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const name = Object.fromEntries(SOURCES.map((s) => [s.id, s.name]));
  const rows = entries.map((e) => [
    e.date.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" }),
    name[e.source], KIND_NAMES[e.kind], e.name, amount(e.eur), amount(e.cents), e.currency, e.feeCents ? amount(e.feeCents) : "",
  ]);
  const head = ["Datum", "Quelle", "Art", "Artikel", "Betrag EUR", "Originalbetrag", "Originalwährung", "Verkaufsgebühr (Originalwährung)"];
  return "\ufeff" + [head, ...rows].map((r) => r.map(cell).join(";")).join("\r\n");
}
