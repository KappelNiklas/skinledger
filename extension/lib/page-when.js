/** Findet ein Datum in einem Text von einer Webseite, auch „vor 2 Tagen“ und „12. Dez.“ ohne Jahr. */
import { localDay, parseWhen } from "./import-values.js";

const DAY = 864e5;
const MONTH = "(?:jan(?:uary|uar)?|feb(?:ruary|ruar)?|mar(?:ch)?|märz|mrz|apr(?:il)?|may|mai|june?|juni|july?|juli|aug(?:ust)?|sept?(?:ember)?|o[ck]t(?:ober)?|nov(?:ember)?|de[cz](?:ember)?)";
const edge = (pattern) => new RegExp(`(?<![\\p{L}\\p{N}.])(?:${pattern})(?![\\p{L}\\p{N}])`, "iu");
const CLOCK = /(?<!\d)\d{1,2}:\d\d(?::\d\d(?:\.\d+)?)?(?!\d)\s*(?:[ap]\.?m\b\.?)?\s*(?:z\b|utc\b|gmt\b)?\s*(?:[+-]\d\d:?\d\d\b)?/i;

const ISO = /(?<![\d.])\d{4}[-/.]\d{1,2}[-/.]\d{1,2}(?!\d)|\d{4}年\d{1,2}月\d{1,2}日?/;
const NUMBERS = /(?<![\d.,/-])\d{1,2}([./-])\d{1,2}\1(?:20\d\d|\d\d)(?![\d%]|[.,]\d)/;
const WORDS = [edge(`\\d{1,2}(?:\\.|st|nd|rd|th)?[\\s-]+${MONTH}\\.?,?[\\s-]+20\\d\\d`), edge(`${MONTH}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+20\\d\\d`)];
const YEARLESS = [edge(`\\d{1,2}(?:\\.|st|nd|rd|th)?[\\s-]+${MONTH}`), edge(`${MONTH}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?`), /(?<![\d.,])\d{1,2}\.\d{1,2}\.(?!\d)/];

const NEAR = [[edge("just now|gerade eben|gerade|right now"), 0], [edge("today|heute"), 0], [edge("yesterday|gestern"), 1], [edge("vorgestern"), 2]];
const UNITS = [[/^s(ec|ek|econds?|ekunden?)?$/, 1000], [/^m(in|ins|inutes?|inuten?)?$/, 60000], [/^(h|hrs?|hours?|std|stunden?)$/, 36e5], [/^(d|days?|tag|tagen?|tage)$/, DAY], [/^(w|wks?|weeks?|wochen?)$/, 7 * DAY], [/^(mo|mos|months?|monat|monaten?|monate)$/, 30.4 * DAY], [/^(y|yrs?|years?|jahr|jahren?|jahre)$/, 365.25 * DAY]];
const PART = "(?:\\d+|an?|eine[rmn]?|one)\\s?(?:s|sec|seconds?|sek|sekunden?|m|mins?|minutes?|minuten?|h|hrs?|hours?|std|stunden?|d|days?|tag(?:en?)?|w|wks?|weeks?|wochen?|mo|mos|months?|monat(?:en?)?|y|yrs?|years?|jahr(?:en?)?)\\b\\.?";
const AGO = new RegExp(`(?<![\\p{L}\\p{N}])(?:(?:vor|vor etwa|vor ca\\.)\\s+(${PART}(?:[\\s,]+(?:und\\s+)?${PART})*)|((?:about\\s+)?${PART}(?:[\\s,]+(?:and\\s+)?${PART})*)\\s+ago)(?![\\p{L}\\p{N}])`, "iu");

/** „24th-Dec“ -> „24 Dec“ */
const plainDay = (text) => text.replace(/^(\d+)(st|nd|rd|th|\.)?[\s-]+(?=\p{L})/iu, "$1 ");

const pad = (n) => String(n).padStart(2, "0");
/** Immer dieselbe Schreibweise in Ortszeit, damit dieselbe Zeile beim nächsten Mal wieder gleich aussieht. */
function written({ day, time }) {
  if (time === null) return day;
  const date = new Date(time);
  return `${day} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/** Vergangene Zeitspanne -> { day, off }. `off` ist 0, wenn auch gerundet kein anderer Tag in Frage kommt, sonst um wie viele er danebenliegen kann. */
function ago(text, now) {
  let [total, unit] = [0, Infinity];
  for (const [, amount, word] of text.matchAll(/(\d+|an?|eine[rmn]?|one)\s?(\p{L}+)/giu)) {
    const size = UNITS.find(([test]) => test.test(word.toLowerCase()))?.[1];
    if (!size) continue;
    total += (Number(amount) || 1) * size;
    unit = Math.min(unit, size);
  }
  if (unit === Infinity) return null;
  const day = localDay(now - total);
  return { day, off: localDay(now - total - unit) === day && localDay(now - total + unit / 2) === day ? 0 : Math.max(1, Math.round(unit / DAY)) };
}

/**
 * { text, rough, yearless, rest } oder null. `text` ist "2026-12-24 18:30:00", ohne Uhrzeit nur der Tag. „03/04/2026“ bleibt,
 * wie es ist: Was der Tag ist, zeigen erst alle Zeilen zusammen. `rough` sagt, um wie viele Tage der Tag danebenliegen kann, `yearless`,
 * dass das letzte mögliche Jahr angenommen ist. `rest` ist der übrige Text.
 */
export function findWhen(text, now) {
  const clock = text.match(CLOCK)?.[0] ?? "";
  const without = clock ? text.replace(clock, " ") : text;
  const result = (found, value, more = {}) => ({ text: value, rough: 0, yearless: false, ...more, rest: without.replace(found, " ").replace(/\s+/g, " ").trim() });

  const iso = text.match(/\d{4}-\d\d-\d\dT\d\d:\d\d\S*/)?.[0];
  if (iso) {
    const when = parseWhen(iso.replace("T", " "));
    return when && { ...result(iso, written(when)), rest: text.replace(iso, " ").trim() };
  }
  for (const pattern of [ISO, ...WORDS]) {
    const found = without.match(pattern)?.[0];
    const when = found && parseWhen(`${plainDay(found)} ${clock}`);
    if (when) return result(found, written(when));
  }
  const numbers = without.match(NUMBERS);
  if (numbers) {
    const readable = [true, false].map((dayFirst) => parseWhen(`${numbers[0]} ${clock}`, dayFirst)).filter(Boolean);
    if (readable.length) return result(numbers[0], numbers[1] === "." ? written(readable[0]) : `${numbers[0]} ${clock}`.trim());
  }
  for (const [pattern, days] of NEAR) {
    const found = without.match(pattern)?.[0];
    if (!found) continue;
    const date = new Date(now);
    const day = localDay(new Date(date.getFullYear(), date.getMonth(), date.getDate() - days, 12).getTime());
    return result(found, written(parseWhen(`${day} ${clock}`) ?? { day, time: null }));
  }
  const past = without.match(AGO);
  const passed = past && ago(past[1] ?? past[2], now);
  if (passed) return result(past[0], passed.day, { rough: passed.off });
  for (const pattern of YEARLESS) {
    const found = without.match(pattern)?.[0];
    if (!found) continue;
    const year = new Date(now).getFullYear();
    const start = plainDay(found).replace(/(\d)(st|nd|rd|th)$/i, "$1");
    // Heute und früher, morgen wäre es das vergangene Jahr.
    const when = [year, year - 1].map((y) => parseWhen(`${start}${/\.$/.test(start) ? "" : " "}${y} ${clock}`)).find((w) => w && w.day <= localDay(now));
    if (when) return result(found, written(when), { yearless: true });
  }
  return null;
}

/** Nur eine Uhrzeit: Sie gehört zum Datum daneben. */
export const isClock = (text) => CLOCK.test(text) && !text.replace(CLOCK, "").replace(/[\s,()]|uhr|at|um/gi, "");
