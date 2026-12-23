import { SourceError } from "./util.js";
import { CS_APPID, query } from "./steam-market.js";

const DAY = 864e5;
const HOUR = 36e5;
/** Ab diesem Alter reicht ein Wert pro Woche, das spart Speicherplatz. */
const DAILY_DAYS = 400;
const SPARSE_DAYS = 21;
const EUR = 3;

export const today = (now = Date.now()) => Math.floor(now / DAY);
export const dayToDate = (day) => new Date(day * DAY);

export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Steam-Punkte (Sekunden, Euro) -> { d: Tage, c: Cent }, neuere täglich, ältere wöchentlich. */
export function compact(points, now = Date.now()) {
  const limit = today(now) - DAILY_DAYS;
  const buckets = new Map();
  for (const { time, price_median: price } of points) {
    if (!(price > 0)) continue;
    const day = Math.floor((time * 1000) / DAY);
    const key = day < limit ? Math.floor(day / 7) * 7 : day;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(price * 100);
  }
  const days = [...buckets.keys()].sort((a, b) => a - b);
  return { d: days, c: days.map((day) => Math.round(median(buckets.get(day)) * 10) / 10) };
}

/**
 * Einzelne Ausreißer glätten: Median aus drei Nachbarn. Wird ein Artikel nur alle paar
 * Wochen verkauft, zählen fünf, sonst prägt ein Fantasiepreis den Verlauf über Monate.
 */
export function smooth({ d, c }) {
  const around = (i, size) => {
    const from = Math.max(0, Math.min(i - (size >> 1), c.length - size));
    return [from, from + size];
  };
  if (c.length < 3) return { d, c };
  return { d, c: c.map((_, i) => {
    let [from, to] = around(i, 3);
    if (c.length >= 5 && d[to - 1] - d[from] > SPARSE_DAYS) [from, to] = around(i, 5);
    return median(c.slice(from, to));
  }) };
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

/** Preisverlauf eines Artikels; `d` ist leer, wenn Steam keinen kennt. */
export async function loadPrice(name, options = {}) {
  const data = await query("QueryPriceHistory", [CS_APPID, name], options);
  const at = options.now ?? Date.now();
  if (!data?.prices?.length) return { at, d: [], c: [] };
  if (data.ecurrency !== EUR) throw new SourceError("Steam liefert die Preisverläufe nicht in Euro.");
  return { at, ...compact(data.prices, at) };
}

/** Preise ändern sich täglich. Artikel ohne Verlauf bekommen selten doch noch einen. */
export function isStale(price, now = Date.now()) {
  if (!price) return true;
  return now - price.at > (price.d.length ? 20 * HOUR : 72 * HOUR);
}
