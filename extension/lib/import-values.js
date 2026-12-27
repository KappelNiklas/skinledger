/** Liest einzelne Angaben: Datum und Betrag. Benutzt vom Import im Programm und von der Erweiterung, die eine Webseite ausliest. */
import { currenciesOf, onlyCurrency } from "./import-words.js";
import { dayKey } from "./rates.js";

const pad = (n) => String(n).padStart(2, "0");
export const localDay = (time) => dayKey(new Date(time));

// ---------- Datum

const MONTHS = { jan: 1, feb: 2, mar: 3, "mär": 3, mrz: 3, apr: 4, may: 5, mai: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, okt: 10, nov: 11, dec: 12, dez: 12 };
const CLOCK = /(\d{1,2}):(\d\d)(?::(\d\d)(?:[.,]\d+)?)?\s*([ap]\.?m\.?)?\s*(z\b|utc|gmt)?\s*([+-]\d\d:?\d\d)?/i;
const SLASHED = /^(\d{1,2})([./-])(\d{1,2})\2(\d{4}|\d\d)(?!\d)/;

/** true: Tag zuerst, false: Monat zuerst, null: „03/04/2025“ lässt beides zu. Ohne solche Daten undefined. */
export function dayFirstOf(values) {
  const pairs = values.map((v) => v.match(SLASHED)).filter((m) => m && m[2] !== ".");
  if (!pairs.length) return undefined;
  const [first, second] = [pairs.some((m) => m[1] > 12), pairs.some((m) => m[3] > 12)];
  return first === second ? null : first;
}

/** { day, time } mit `time` in Millisekunden, falls eine Uhrzeit dabei ist, sonst null. */
export function parseWhen(text, dayFirst) {
  const t = text.trim();
  if (/^\d{10}(\d{3})?$/.test(t)) {
    const time = Number(t.padEnd(13, "0"));
    return { day: localDay(time), time };
  }
  let [match, year, month, day] = [];
  if ((match = t.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?/))) [, year, month, day] = match.map(Number);
  else if ((match = t.match(SLASHED))) {
    const tag = match[2] === "." || dayFirst;
    [year, month, day] = [Number(match[4]) + (match[4].length === 2 ? 2000 : 0), Number(match[tag ? 3 : 1]), Number(match[tag ? 1 : 3])];
  } else if ((match = t.match(/(\d{1,2})(?:\.|st|nd|rd|th)?[\s-]+(\p{L}{3,})\.?,?[\s-]+(\d{4})/u))) [day, month, year] = [Number(match[1]), MONTHS[match[2].slice(0, 3).toLowerCase()], Number(match[3])];
  else if ((match = t.match(/(\p{L}{3,})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/u))) [day, month, year] = [Number(match[2]), MONTHS[match[1].slice(0, 3).toLowerCase()], Number(match[3])];
  else return null;
  const date = new Date(year, month - 1, day);
  if (!month || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  const clock = t.slice(match.index + match[0].length).match(CLOCK);
  if (!clock) return { day: `${year}-${pad(month)}-${pad(day)}`, time: null };
  const half = clock[4]?.[0].toLowerCase();
  const hour = half ? (clock[1] % 12) + (half === "p" ? 12 : 0) : Number(clock[1]);
  if (hour > 23 || clock[2] > 59) return null;
  if (!clock[5] && !clock[6]) return { day: `${year}-${pad(month)}-${pad(day)}`, time: new Date(year, month - 1, day, hour, clock[2], clock[3] ?? 0).getTime() };
  // Mit Zeitzone kann der Tag hier schon ein anderer sein.
  const [sign, hours, minutes] = clock[6] ? [clock[6][0] === "-" ? -1 : 1, Number(clock[6].slice(1, 3)), Number(clock[6].slice(-2))] : [1, 0, 0];
  const time = Date.UTC(year, month - 1, day, hour, clock[2], clock[3] ?? 0) - sign * (hours * 60 + minutes) * 60000;
  return { day: localDay(time), time };
}

// ---------- Betrag

/** "−1.234,50 €" -> { digits, negative, currencies }. null, wenn etwas dabei steht, das kein Betrag ist. */
export function readAmount(text) {
  const plain = text.replace(/[\s'’]/g, "").replace(/[−–]/g, "-");
  const numbers = plain.match(/\d[\d.,]*/g);
  if (numbers?.length !== 1) return null;
  const rest = plain.replace(numbers[0], "");
  const label = rest.replace(/[-+()]/g, "").replace(/^\.|\.$/g, "");
  // „$5.00 USD“ nennt die Währung zweimal.
  const parts = (label.match(/\p{L}+|[^\p{L}]/gu) ?? []).map(currenciesOf);
  const currencies = currenciesOf(label) ?? (parts.every(Boolean) ? parts.reduce((a, b) => a.filter((c) => b.includes(c))) : null);
  return currencies && { digits: numbers[0].replace(/[.,]$/, ""), negative: /-|^\(.*\)$/.test(rest), currencies };
}

/** Währung, die schon in der Überschrift steht, etwa „Betrag (EUR)“ oder „Price $“. */
export const headingCurrency = (heading) => onlyCurrency((heading.match(/\b[A-Z]{3}\b|[€$£¥元]/g) ?? []).map(currenciesOf).find((list) => list?.length) ?? []);
