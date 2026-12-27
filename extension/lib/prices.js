import { t } from "./i18n.js";
import { SourceError } from "./util.js";
import { loadSalesHistory } from "./csfloat.js";
import { rateOn } from "./rates.js";

const DAY = 864e5;
const HOUR = 36e5;
/** Ab diesem Alter reicht ein Wert pro Woche, das spart Speicherplatz. */
const DAILY_DAYS = 400;
/** So viele Verkaufstage fließen in jeden Punkt ein. */
const WINDOW = 7;
const WIDE_WINDOW = 21;
/** Liegt der letzte Verkauf länger zurück, sagt das heutige Angebot mehr aus. */
const OLD_DAYS = 45;

export const today = (now = Date.now()) => Math.floor(now / DAY);
export const dayToDate = (day) => new Date(day * DAY);

export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** CSFloat-Tage -> { d: Tage, c: US-Cent }, neuere täglich, ältere wöchentlich. */
export function compact(rows, now = Date.now()) {
  const limit = today(now) - DAILY_DAYS;
  const buckets = new Map();
  for (const { day: date, avg_price: price } of rows) {
    const day = today(Date.parse(date));
    if (!(price > 0) || !Number.isFinite(day)) continue;
    const key = day < limit ? Math.floor(day / 7) * 7 : day;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(price);
  }
  const days = [...buckets.keys()].sort((a, b) => a - b);
  return { d: days, c: days.map((day) => Math.round(median(buckets.get(day)) * 10) / 10) };
}

/** Median aus den benachbarten Verkaufstagen, damit einzelne Fantasiepreise nicht durchschlagen. */
export function smooth(values, window = WINDOW) {
  const size = Math.min(window, values.length);
  // Das Fenster rückt höchstens um einen Wert weiter und bleibt dabei sortiert. Es jedes Mal neu zu
  // sortieren wäre bei Hunderten Verläufen der größte Teil der Wartezeit beim Start.
  const sorted = values.slice(0, size).sort((a, b) => a - b);
  const mid = size >> 1;
  let from = 0;
  return values.map((_, i) => {
    if (from < Math.min(i - mid, values.length - size)) {
      const next = values[from + size];
      let at = sorted.indexOf(values[from++]);
      for (; at > 0 && sorted[at - 1] > next; at--) sorted[at] = sorted[at - 1];
      for (; at < size - 1 && sorted[at + 1] < next; at++) sorted[at] = sorted[at + 1];
      sorted[at] = next;
    }
    return size % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  });
}

/** Euro-Cent zum Kurs des Tages; außerhalb der bekannten Kurse gilt der nächstliegende. */
export function converter(rates) {
  const days = Object.keys(rates).sort();
  if (!days.length) return null;
  // Alle Verläufe fragen dieselben Tage ab, die Suche nach dem Kurs kostet sonst beim Öffnen spürbar Zeit.
  const known = new Map();
  return (usd, day) => {
    let rate = known.get(day);
    if (!rate) {
      const date = dayToDate(day);
      rate = rateOn(date, rates) ?? rates[date.toISOString().slice(0, 10) < days[0] ? days[0] : days.at(-1)];
      known.set(day, rate);
    }
    return usd / rate;
  };
}

/**
 * Preisverlauf in Euro-Cent bis heute: { d, c, scaled }, oder null ohne jeden Preis.
 *
 * CSFloat liefert Tagesdurchschnitte. Heute gilt der übliche Verkaufspreis, höchstens aber
 * das günstigste Angebot: teurer lässt sich ein gewöhnliches Stück nicht verkaufen. Skins,
 * die oft mit teuren Stickern verkauft werden, haben stark schwankende und viel zu hohe
 * Durchschnitte. Ihr Verlauf wird auf das günstigste Angebot umgerechnet (`scaled`).
 */
export function buildSeries(raw, offerUsd, toEur, now = today()) {
  if (!toEur) return null;
  const offer = offerUsd > 0 ? offerUsd : null;
  if (!raw?.d.length) return offer ? { d: [now], c: [toEur(offer, now)], scaled: false } : null;
  let usd = smooth(raw.c);
  let last = usd.at(-1);
  const recent = raw.c.slice(-14);
  const scaled = Boolean(offer) && offer < last * 0.75 && Math.max(...recent) > Math.min(...recent) * 1.8;
  if (scaled) {
    usd = smooth(raw.c, WIDE_WINDOW);
    last = usd.at(-1);
  }
  const factor = scaled ? offer / last : 1;
  // Entscheidend ist der Stand beim Laden, danach kann es weitere Verkäufe gegeben haben.
  const old = (raw.at ? today(raw.at) : now) - raw.d.at(-1) > OLD_DAYS;
  const current = !offer ? last : old ? offer : Math.min(offer, last);
  const d = raw.d.filter((day) => day < now);
  return { d: [...d, now], c: [...d.map((day, i) => toEur(usd[i] * factor, day)), toEur(current, now)], scaled };
}

/** Preis an einem Tag, zwischen zwei bekannten Preisen anteilig, außerhalb der nächste bekannte. */
export function priceAt(series, day) {
  if (!series?.d.length) return null;
  const { d, c } = series;
  if (day <= d[0]) return c[0];
  let lo = 0;
  let hi = d.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (d[mid] <= day) lo = mid;
    else hi = mid - 1;
  }
  if (lo === d.length - 1) return c[lo];
  return c[lo] + ((c[lo + 1] - c[lo]) * (day - d[lo])) / (d[lo + 1] - d[lo]);
}

/**
 * Verkaufsverlauf eines Artikels in US-Cent; `d` ist leer, wenn CSFloat keinen kennt.
 * `offer` ist das günstigste Angebot beim Laden, siehe `isStale`.
 */
export async function loadPrice(name, { offer = null, ...options } = {}) {
  const rows = await loadSalesHistory(name, options);
  if (!Array.isArray(rows)) throw new SourceError(t`CSFloat liefert den Preisverlauf in einem unerwarteten Format.`);
  const at = options.now ?? Date.now();
  return { at, offer, ...compact(rows, at) };
}

/** Unter 20 US-Cent lohnt sich kein eigener Abruf, dort gilt für früher das heutige Angebot. */
export const isCheap = (offer) => offer > 0 && offer < 20;

/** Vorher hat CSFloat keinen neuen Verkaufstag. */
export const isFresh = (price, now = Date.now()) => now - price.at < 20 * HOUR;

/**
 * Lohnt es sich, den Verlauf neu zu laden? Die Angebote kommen bei jedem Aktualisieren für alle
 * Artikel auf einmal. Solange sich das Angebot kaum bewegt, stimmt auch der Verlauf noch.
 * Spätestens nach einer Woche wird er erneuert, bei Artikeln ohne Bestand nach einem Monat.
 */
export function isStale(price, { offer = null, owned = true } = {}, now = Date.now()) {
  if (!price) return true;
  if (isFresh(price, now)) return false;
  if (now - price.at > (owned ? 7 : 30) * DAY) return true;
  if (!price.offer || !offer) return false;
  return Math.abs(offer - price.offer) > Math.max(5, price.offer * (owned ? 0.05 : 0.15));
}
