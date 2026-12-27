import { language, locale, t } from "./i18n.js";
import { HEAD, SourceError } from "./util.js";
import { loadMarketHistory, normalizeMarketItem } from "./steam-market.js";
import { loadStoreHistory, normalizeStoreRow } from "./steam-store.js";
import { LoginError, applySaleProceeds, cashMovements, loadPhaseList, loadPriceList, loadTrades, loadTransactions, normalizeTrade, saleProceeds, unknownTypes } from "./csfloat.js";
import { loadInventory } from "./inventory.js";
import { hasPhase, lacksPhase, marketName } from "./phases.js";
import { loadInventoryHistory } from "./steam-history.js";
import { dayKey, loadRates, rateOn } from "./rates.js";

/** Reihenfolge legt auch die Farben im Diagramm fest. */
export const SOURCES = [
  { id: "market", name: t`Steam-Markt` },
  { id: "shop", name: t`Steam-Shop` },
  { id: "csfloat", name: "CSFloat" },
];
/**
 * Was die Person selbst einträgt, etwa Käufe bei Skinport oder unter Freunden. Gehört bewusst nicht
 * zu SOURCES: Es wird nie geladen und liegt im Speicher getrennt unter „manual“, siehe app/ui/manual.js.
 */
export const MANUAL = { id: "manual", name: t`Eigene Einträge` };
export const ALL_SOURCES = [...SOURCES, MANUAL];

const slim = (e) => ({
  name: e.name,
  time: e.date ? e.date.getTime() : e.time ?? null,
  kind: e.kind,
  cents: e.cents,
  currency: e.currency,
  ...(e.feeCents ? { feeCents: e.feeCents } : {}),
  ...(e.gross ? { gross: true } : {}),
  ...(e.taxed ? { taxed: true } : {}),
  ...(e.paint ? { paint: e.paint } : {}),
  ...(e.float ? { float: e.float } : {}),
  // Der Steam-Markt nennt keine Phase, jede hat aber ihr eigenes Bild. Siehe own-phases.js.
  ...(e.icon && lacksPhase(e.name) ? { icon: e.icon } : {}),
});

/** Weniger Einträge als von der Quelle angekündigt gilt auch ohne Fehlermeldung als unvollständig. */
function problemOf({ items, total, error, partial }) {
  if (error || partial || total === null || items.length >= total) return error;
  return new SourceError(t`Nur ${items.length} von ${total} Einträgen geladen.`);
}

const pick = (list, field) => Object.fromEntries(list.filter((e) => e[field]).map((e) => [e.name, e[field]]));

// Mit `last`, dem letzten vollständigen Stand, laden die Quellen nur, was seitdem dazukam.
// Die Fingerabdrücke in `marks` zeigen, wo Neues aufhört. Alles davor stammt dann aus `last`.

async function fetchMarket(options, last) {
  const result = await loadMarketHistory({ ...options, known: last?.marks.list });
  const entries = result.items.map(normalizeMarketItem).filter((e) => e.isCs);
  const older = result.partial ? last : null;
  return {
    entries: [...entries.map(slim), ...(older?.entries ?? [])],
    icons: { ...older?.icons, ...pick(entries, "icon") }, colors: { ...older?.colors, ...pick(entries, "color") },
    marks: { list: result.mark }, partial: result.partial, error: problemOf(result),
  };
}

async function fetchShop(options, last) {
  const { items, error, partial, mark } = await loadStoreHistory({ ...options, known: last?.marks.list });
  const entries = items.map(normalizeStoreRow).filter((e) => e.isCs).map(slim);
  return { entries: [...entries, ...(partial ? last.entries : [])], marks: { list: mark }, partial, error };
}

/** Offene Trades ändern noch ihren Status und müssen deshalb beim nächsten Mal wieder mit dabei sein. */
function markTrades(mark, trades) {
  const need = trades.findLastIndex((t) => t.status === "open") + 1;
  return mark && need <= HEAD ? { ...mark, need } : undefined;
}

/** Alle Konten, denen die Trades gehören. Kam nichts Neues dazu, ist es das vom letzten Mal. */
function ownersOf({ items, partial }, field, last) {
  const ids = items.map((trade) => trade[field]).filter(Boolean);
  return ids.length ? ids : partial && last.steamId ? [last.steamId] : [];
}

/**
 * Im Browser kann jederzeit ein anderes Konto angemeldet sein. Dann bleibt alles, wie es war, bis die
 * Person es über „Käufe und Verkäufe neu laden“ bestätigt, siehe `forgetMarks`. Wer einen anderen Key
 * einträgt, hat sich schon entschieden.
 */
function checkAccount(owners, previous) {
  if (new Set(owners).size > 1) throw new SourceError(t`Während des Ladens hat bei CSFloat das Konto gewechselt. Klicke noch einmal auf „Aktualisieren“.`);
  const known = previous?.fullAt === 0 ? null : previous?.steamId;
  if (known && owners[0] !== known) {
    throw new SourceError(t`Im Browser ist bei CSFloat ein anderes Konto angemeldet als bisher. Melde dich dort mit dem bisherigen an. Soll das neue Konto gelten, klicke in den Einstellungen auf „Käufe und Verkäufe neu laden“.`);
  }
}

async function fetchCsfloat(options, last, previous) {
  const load = (loader, id) => loader({ ...options, known: last?.marks[id] });
  const bought = await load((o) => loadTrades("buyer", o), "buyer");
  // Zwischen Käufen und Verkäufen: Gehören beide demselben Konto, gilt das auch für die Buchungen.
  const moves = await load(loadTransactions, "moves");
  const sold = await load((o) => loadTrades("seller", o), "seller");
  const owners = [...ownersOf(bought, "buyer_id", last), ...ownersOf(sold, "seller_id", last)];
  if (!options.key) checkAccount(owners, previous);
  const fresh = { buyer: bought.items.map((t) => normalizeTrade(t, "buyer")), seller: sold.items.map((t) => normalizeTrade(t, "seller")) };
  const slimTrade = (t) => ({ ...slim(t), status: t.status, contractId: t.contractId });
  const trades = {
    buyer: [...fresh.buyer.map(slimTrade), ...(bought.partial ? last.trades.buyer : [])],
    seller: [...fresh.seller.map(slimTrade), ...(sold.partial ? last.trades.seller : [])],
  };
  const proceeds = { ...(moves.partial ? last.proceeds : {}), ...saleProceeds(moves.items) };
  const all = [...trades.buyer, ...applySaleProceeds(trades.seller, proceeds)];
  const images = [...fresh.buyer, ...fresh.seller];
  // Sonst kann es ein anderes Konto sein, und alles Nötige ist gerade geladen.
  const older = bought.partial || sold.partial ? last : null;
  return {
    entries: all.filter((e) => e.status === "done").map(slim), trades, proceeds,
    icons: { ...older?.icons, ...pick(images, "icon") }, colors: { ...older?.colors, ...pick(images, "color") },
    steamId: owners[0] ?? null,
    open: all.filter((e) => e.status === "open").length,
    cash: [...cashMovements(moves.items), ...(moves.partial ? last.cash : [])],
    unknownTypes: [...new Set([...unknownTypes(moves.items), ...(moves.partial ? last.unknownTypes : [])])],
    marks: { buyer: markTrades(bought.mark, trades.buyer), seller: markTrades(sold.mark, trades.seller), moves: moves.mark },
    partial: bought.partial || sold.partial || moves.partial,
    error: problemOf(bought) ?? problemOf(sold) ?? problemOf(moves),
  };
}

const FETCHERS = { market: fetchMarket, shop: fetchShop, csfloat: fetchCsfloat };
/**
 * Aufbau der gespeicherten Daten je Quelle. Eine höhere Zahl lässt nur diese Quelle beim
 * nächsten Aktualisieren einmal ganz laden, bis dahin bleibt der alte Stand sichtbar.
 */
const FORMATS = { market: 2, shop: 1, csfloat: 2 };
/** Format 2 ergänzt nur, was zur Phase eines Dopplers führt. Wer nie einen gehandelt hat, lädt nichts neu. */
const isCurrent = (id, { format, entries }) => format === FORMATS[id] || (format === 1 && FORMATS[id] === 2 && !entries.some((e) => lacksPhase(e.name)));
/** Ab und zu alles laden, falls eine Quelle ältere Einträge nachträglich geändert hat. */
const FULL_EVERY_MS = 30 * 864e5;

/** Ob von CSFloat schon etwas da ist. */
const hasTraded = (source) => Boolean(source?.entries?.length || source?.cash?.length || source?.trades?.buyer.length || source?.trades?.seller.length);

/**
 * CSFloat lässt sich gerade nicht lesen, weil die Anmeldung fehlt. Ein Fehler ist das nur, wenn von
 * dort schon etwas da ist. Sonst benutzt die Person CSFloat vielleicht gar nicht, und es bleibt beim
 * Hinweis in `note`.
 */
export function withoutLogin(previous, message) {
  if (hasTraded(previous)) return { ...previous, error: message };
  return { entries: [], syncedAt: null, complete: false, error: null, note: message };
}

/**
 * Lädt eine Quelle, möglichst nur Neues. Klappt das nur teilweise, bleibt ein früherer
 * vollständiger Stand erhalten, statt durch weniger Daten ersetzt zu werden.
 */
export async function syncSource(id, before, options, now = Date.now()) {
  // Der Hinweis galt für das letzte Mal.
  const { note, ...previous } = before ?? {};
  const usable = previous.complete && isCurrent(id, previous) && now - previous.fullAt < FULL_EVERY_MS;
  let result;
  try {
    result = await FETCHERS[id](options, usable ? previous : null, previous);
  } catch (error) {
    if (error instanceof LoginError) return withoutLogin(previous, error.message);
    result = { entries: [], error };
  }
  const { partial, ...data } = result;
  if (!data.error) return { ...data, error: null, complete: true, syncedAt: now, format: FORMATS[id], fullAt: partial ? previous.fullAt : now };
  if (result.error.name === "AbortError") throw result.error;
  const message = messageOf(result.error);
  if (previous.complete || !result.entries.length) {
    return { entries: [], syncedAt: null, complete: false, ...previous, error: message };
  }
  return { ...data, error: message, complete: false, syncedAt: now };
}

/** Sorgt dafür, dass jede Quelle beim nächsten Abgleich ganz geladen wird. */
export const forgetMarks = (ledger) => Object.fromEntries(Object.entries(ledger).map(([id, source]) => [id, { ...source, fullAt: 0 }]));

const messageOf = (error) => {
  if (error instanceof SourceError) return error.message;
  console.error(error);
  return t`Fehler in SkinLedger: ${error.message}`;
};

/**
 * Inventarverlauf, ergänzt um Neues. Bei Fehlern bleibt erhalten, was schon geladen ist.
 * `syncedAt` sagt, bis wann die neuesten Einträge vollständig sind.
 */
export async function syncHistory(previous, options, now = Date.now()) {
  let result;
  try {
    result = await loadInventoryHistory({ ...options, known: previous?.events?.length ? previous : undefined });
  } catch (error) {
    result = { error };
  }
  const { fresh, error, ...data } = result;
  if (error?.name === "AbortError") throw error;
  const before = { events: [], looks: {}, older: null, syncedAt: null, ...previous };
  return { ...before, ...(fresh ? { ...data, syncedAt: now } : {}), error: error ? messageOf(error) : null };
}

/**
 * Inventar samt aktuellen CSFloat-Preisen für alle `names` und alles, was im Inventar liegt oder dort
 * aufgeklebt ist. Bei Dopplern kommen die Preise aller Phasen dazu, unter ihrem Namen mit Phase.
 * Bei Fehlern bleibt der letzte Stand erhalten.
 */
export async function syncInventory(previous, names, options, now = Date.now()) {
  const problems = [];
  const attempt = async (load) => {
    try {
      return await load(options);
    } catch (error) {
      if (error.name === "AbortError") throw error;
      problems.push(messageOf(error));
      return null;
    }
  };
  const [stock, list] = await Promise.all([attempt(loadInventory), attempt(loadPriceList)]);
  // Medaillen, Standardwaffen und Ähnliches lassen sich nicht verkaufen und haben keinen Preis.
  const items = stock
    ? stock.items.filter((i) => i.sellable || list?.has(i.name)).map(({ sellable, ...item }) => item)
    : previous?.items ?? null;
  const wanted = [...new Set([...names, ...(items ?? []).flatMap((i) => [i.name, ...(i.pieces ?? []).flatMap((piece) => piece.attached ?? [])])].map(marketName))];
  const phases = wanted.some(lacksPhase) ? await attempt(loadPhaseList) : new Map();
  const before = Object.entries(previous?.floatPrices ?? {});
  const doppler = new Set(wanted.filter(lacksPhase));
  const floatPrices = Object.fromEntries([
    ...(list ? wanted.filter((n) => list.has(n)).map((n) => [n, list.get(n)]) : before.filter(([n]) => !hasPhase(n))),
    ...(phases ? [...phases].filter(([n]) => doppler.has(marketName(n))) : before.filter(([n]) => hasPhase(n))),
  ]);
  return {
    items, floatPrices, error: problems.join(" ") || null,
    protectedMissing: stock ? stock.protectedMissing : Boolean(previous?.protectedMissing),
    syncedAt: stock ? now : previous?.syncedAt ?? null,
  };
}

/** Weiter zurück reichen die Preisverläufe von CSFloat nicht. */
const RATES_SINCE = Date.UTC(2020, 0, 1);

/** Alle Kurse, die gebraucht werden. Was in `known` schon steht, wird nicht nochmal geladen. */
export async function syncRates(ledger, known, options) {
  const times = Object.values(ledger)
    .flatMap((s) => [...(s?.entries ?? []), ...(s?.cash ?? [])])
    .filter((e) => e.currency === "USD" && e.time)
    .map((e) => e.time);
  const since = new Date(Math.min(RATES_SINCE, ...times));
  const days = Object.keys(known).sort();
  const covered = days.length && days[0] <= dayKey(since);
  return { ...known, ...(await loadRates(covered ? new Date(days.at(-1)) : since, options)) };
}

/** Alle Einträge in Euro. Was sich nicht umrechnen lässt, bekommt eur = null. */
export function toEntries(ledger, rates, manual = []) {
  const parts = [...SOURCES.map(({ id }) => [id, ledger[id]?.entries ?? []]), [MANUAL.id, manual.map((e) => ({ ...e, time: manualTime(e) }))]];
  return parts.flatMap(([id, entries]) =>
    entries.map((e) => {
      const date = e.time ? new Date(e.time) : null;
      const rate = e.currency === "EUR" ? 1 : e.currency === "USD" && date ? rateOn(date, rates) : null;
      const known = rate && e.cents !== null && e.kind !== "unknown" && date;
      return { ...e, source: id, date, eur: known ? e.cents / rate : null };
    }));
}

/**
 * Eigene Einträge kennen nur den Tag ("2025-01-06"). Käufe zählen ab seinem Beginn, Verkäufe an seinem
 * Ende: So passt ein Verkauf auch zu einem Kauf vom selben Tag. Diagramme zählen Tage in UTC, alles
 * andere in Ortszeit, deshalb liegt der Zeitpunkt in beiden am selben Tag.
 */
export function manualTime({ day, kind }) {
  const [year, month, date] = day.split("-").map(Number);
  const start = (d) => [Date.UTC(year, month - 1, d), new Date(year, month - 1, d).getTime()];
  return kind === "sale" ? Math.min(...start(date + 1)) - 1 : Math.max(...start(date));
}

/** Ein eigener Eintrag kann mehrere Stück nennen. Für die Zuordnung zählt jedes einzeln mit seinem Anteil. */
export const singlePieces = (entries) => entries.flatMap((e) => (e.source === MANUAL.id
  ? Array(e.count).fill({ ...e, cents: e.cents / e.count, eur: e.eur === null ? null : e.eur / e.count }) : [e]));

/**
 * Ab wann Kurse für eigene Einträge fehlen, sonst null. Bekannte Kurse gehören mit dazu, sonst bliebe
 * dahinter eine Lücke, die `syncRates` nicht mehr sieht.
 */
export function ratesMissing(manual, rates) {
  const times = manual.filter((e) => e.currency === "USD").map(manualTime).filter((time) => !rateOn(new Date(time), rates));
  const last = Object.keys(rates).sort().at(-1);
  return times.length ? Math.min(...times, ...(last ? [Date.parse(last)] : [])) : null;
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
const MONTHS = [t`Jan`, t`Feb`, t`Mär`, t`Apr`, t`Mai`, t`Jun`, t`Jul`, t`Aug`, t`Sep`, t`Okt`, t`Nov`, t`Dez`];
const MONTHS_LONG = [t`Januar`, t`Februar`, t`März`, t`April`, t`Mai`, t`Juni`, t`Juli`, t`August`, t`September`, t`Oktober`, t`November`, t`Dezember`];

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
 * dort gilt Käufe minus Verkäufe, ebenso bei eigenen Einträgen.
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
      spent: Object.fromEntries(ALL_SOURCES.map((s) => [s.id, 0])),
      earned: Object.fromEntries(ALL_SOURCES.map((s) => [s.id, 0])),
    };
    byKey.set(key, bucket);
    buckets.push(bucket);
  }
  const spent = Object.fromEntries(ALL_SOURCES.map((s) => [s.id, 0]));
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
    manual: spent.manual - earned.manual,
  };
  return {
    entries: inRange, buckets, yearly, spent, earned, purchases, sales,
    totalSpent: sum(spent), totalEarned: sum(earned), own, totalOwn: sum(own),
    deposits: cashInRange.filter((c) => c.eur > 0).length, withdrawals: cashInRange.filter((c) => c.eur < 0).length, months: to - from + 1,
  };
}

/**
 * Ausgaben (Käufe abzüglich Erstattungen) und Einnahmen (Verkäufe nach Gebühren) je Monat, über
 * alle Quellen. Derselbe Zeitraum wie bei `analyze`, aber nie zu Jahren zusammengefasst.
 */
export function monthlyFlow(entries, period, now = new Date(), cash = []) {
  const { from, to } = periodRange(period, [...entries, ...cash], now);
  const months = Array.from({ length: to - from + 1 }, (_, i) => {
    const [year, month] = [Math.floor((from + i) / 12), (from + i) % 12];
    return { year, month, label: MONTHS[month], title: `${MONTHS_LONG[month]} ${year}`, spent: 0, earned: 0 };
  });
  for (const e of entries) {
    const month = e.eur !== null && months[monthIndex(e.date) - from];
    if (!month) continue;
    if (e.kind === "sale") month.earned += e.eur;
    else month.spent += e.kind === "refund" ? -e.eur : e.eur;
  }
  return months;
}

const KIND_NAMES = { purchase: t`Kauf`, sale: t`Verkauf`, refund: t`Erstattung` };

export function toCsv(entries) {
  // Tabellenprogramme erwarten im Englischen Punkt und Komma, sonst Komma und Semikolon.
  const [point, separator] = language === "en" ? [".", ","] : [",", ";"];
  const amount = (cents) => (cents / 100).toFixed(2).replace(".", point);
  const cell = (value) => {
    let s = String(value ?? "");
    // Tabellenprogramme würden solche Texte sonst als Formel ausführen.
    if (/^[=+@\t]/.test(s) || /^-(?![\d,.]+$)/.test(s)) s = `'${s}`;
    return /["\r\n]/.test(s) || s.includes(separator) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const name = Object.fromEntries(ALL_SOURCES.map((s) => [s.id, s.name]));
  const rows = entries.map((e) => [
    e.date.toLocaleDateString(locale, { day: "2-digit", month: "2-digit", year: "numeric" }),
    name[e.source], KIND_NAMES[e.kind], e.name, amount(e.eur), amount(e.cents), e.currency, e.feeCents ? amount(e.feeCents) : "", e.count ?? "", e.place ?? "",
  ]);
  const head = [t`Datum`, t`Quelle`, t`Art`, t`Artikel`, t`Betrag EUR`, t`Originalbetrag`, t`Originalwährung`, t`Verkaufsgebühr (Originalwährung)`, t`Stück (eigene Einträge)`, t`Wo (eigene Einträge)`];
  return "\ufeff" + [head, ...rows].map((r) => r.map(cell).join(separator)).join("\r\n");
}
