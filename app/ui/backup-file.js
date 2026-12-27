/** Inhalt einer Sicherungsdatei: packen und vor dem Laden vollständig prüfen. Ohne Speicher und Oberfläche. */
import { t } from "./lib/i18n.js";
import { isoToday } from "./manual.js";

const APP = "SkinLedger";
const TYPE = "backup";
/** Höher zählen, wenn sich der Aufbau der Datei selbst ändert. */
export const FORMAT = 1;
/** Gilt nur für diesen Rechner und diesen Moment. Der Key steht hier nur, falls er je im Speicher landet. Die Kurse des Welt-ETFs lädt SkinLedger selbst neu. */
const LEFT_OUT = new Set(["syncing", "clearBrowser", "csfloatKey", "world"]);

/** Fehler mit einer Meldung, die direkt in der Oberfläche stehen darf. */
export class BackupError extends Error {}

const withoutLeftOut = (data) => Object.fromEntries(Object.entries(data).filter(([key]) => !LEFT_OUT.has(key)));

export const packBackup = (saved, look, schema, now = new Date()) =>
  JSON.stringify({ app: APP, type: TYPE, format: FORMAT, schema, savedAt: now.toISOString(), look, data: withoutLeftOut(saved) });

export const backupName = (now = new Date()) => `skinledger-sicherung-${isoToday(now)}.json`;

export const countEntries = (data) => Object.values(data.ledger ?? {}).reduce((sum, source) => sum + (source.entries?.length ?? 0), data.manual?.length ?? 0);

/** Gibt es etwas, das beim Laden verloren ginge? Einstellungen allein zählen nicht. */
export const hasData = (data) => Boolean(countEntries(data) || data.inventory?.items?.length || data.history?.events?.length || data.wishes?.length);

// ---------- Prüfung. Sie lässt nichts durch, woran die Oberfläche beim nächsten Start scheitern würde.

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value) => typeof value === "string";
const isNumber = Number.isFinite;
const optional = (test) => (value) => value === undefined || value === null || test(value);
const listOf = (test) => (value) => Array.isArray(value) && value.every(test);
const mapOf = (test) => (value) => isObject(value) && Object.values(value).every(test);
const shape = (fields) => (value) => isObject(value) && Object.entries(fields).every(([key, test]) => test(value[key]));

/** Bis zum Jahr 2100. Ein Datum weit daneben ergäbe Diagramme mit Millionen Monaten. */
const isTime = (value) => isNumber(value) && value >= 0 && value < 4.1e12;
const isDay = (value) => Number.isInteger(value) && value >= 0 && value < 47500;
const isCount = (value) => Number.isInteger(value) && Math.abs(value) < 1e6;

const isEntry = shape({ name: isText, kind: isText, time: optional(isTime), cents: optional(isNumber), currency: optional(isText), feeCents: optional(isNumber),
  paint: optional(isNumber), float: optional(isNumber), icon: optional(isText) });
const isCash = shape({ time: optional(isTime), cents: isNumber });
const isSource = shape({
  entries: listOf(isEntry), cash: optional(listOf(isCash)), icons: optional(isObject), colors: optional(isObject), error: optional(isText), note: optional(isText),
  trades: optional(shape({ buyer: listOf(isEntry), seller: listOf(isEntry) })), proceeds: optional(isObject), unknownTypes: optional(listOf(isText)),
  marks: optional(isObject),
});
/** Eigene Einträge, siehe manual.js. Die letzten beiden Felder hat nur, was aus einer Datei eingelesen ist. */
const isManual = shape({
  id: isText, name: isText, place: isText, kind: (kind) => kind === "purchase" || kind === "sale", currency: (currency) => currency === "EUR" || currency === "USD",
  count: (count) => Number.isInteger(count) && count >= 1 && count <= 10000, cents: (cents) => isNumber(cents) && cents > 0,
  day: (day) => isText(day) && /^20\d\d-\d\d-\d\d$/.test(day) && isTime(Date.parse(day)),
  original: optional(shape({ cents: (cents) => isNumber(cents) && cents > 0, currency: (currency) => isText(currency) && /^[A-Z]{3}$/.test(currency) })),
  import: optional(shape({ id: isText, at: isTime, file: isText, row: isText, time: optional(isTime), rough: optional(isCount) })),
});
/** Wunschliste, siehe wishes.js. */
const isWish = shape({ name: isText, at: isTime, had: isCount, start: optional((cents) => isNumber(cents) && cents > 0), icon: optional(isText), color: optional(isText) });
const isPiece = shape({ float: optional(isNumber), pattern: optional(isNumber), attached: optional(listOf(isText)) });
const isItems = listOf(shape({ name: isText, count: isCount, paint: optional(isNumber), pieces: optional(listOf(isPiece)) }));
const isPrice = (value) => shape({ at: isTime, d: listOf(isDay), c: listOf(isNumber) })(value) && value.d.length === value.c.length;

const isJump = shape({ at: isTime, from: isNumber, to: isNumber });
const isJumpItem = shape({ days: listOf((day) => Array.isArray(day) && day.length === 4 && isDay(day[0]) && day.every(isNumber)), up: optional(isJump), down: optional(isJump) });

const KNOWN = {
  ledger: mapOf(isSource),
  manual: optional(listOf(isManual)),
  wishes: optional(listOf(isWish)),
  rates: mapOf((rate) => isNumber(rate) && rate > 0),
  inventory: optional(shape({ items: optional(isItems), floatPrices: optional(mapOf(optional(isNumber))), error: optional(isText) })),
  history: optional(shape({
    events: listOf(shape({ time: isTime, about: isText, items: listOf(shape({ name: optional(isText), change: isCount })) })),
    looks: mapOf(isObject), older: optional(isObject), stock: optional(shape({ at: isTime, items: isItems })), error: optional(isText),
  })),
  schema: optional(Number.isInteger),
  mode: optional(isText),
  entriesView: optional(isText),
  autoSync: optional(isNumber),
  triedAt: optional(isNumber),
  alerts: optional(shape({ list: optional(Array.isArray), checkedAt: optional(isTime), offers: optional(mapOf(optional(isNumber))), rates: optional(mapOf(isNumber)),
    jumps: optional(shape({ share: isNumber, at: optional(isTime), items: mapOf(isJumpItem) })) })),
};
const isVolume = (value) => value === undefined || (/^\d{1,3}$/.test(value) && Number(value) <= 100);
const isLook = (look) => mapOf(isText)(look) && isVolume(look["christmas-volume"]);

/** Liest eine Sicherung: { savedAt, entries, look, data }. Passt etwas nicht, wirft sie einen BackupError. */
export function parseBackup(text, schema) {
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    throw new BackupError(t`Diese Datei ist beschädigt oder keine Sicherung von SkinLedger.`);
  }
  if (!isObject(file) || file.app !== APP || file.type !== TYPE) throw new BackupError(t`Diese Datei ist keine Sicherung von SkinLedger.`);
  // Vor dem Aufbau, denn den kann eine neuere Version geändert haben.
  if (file.format > FORMAT || file.schema > schema || file.data?.schema > schema) {
    throw new BackupError(t`Diese Sicherung stammt aus einer neueren Version von SkinLedger. Aktualisiere zuerst das Programm.`);
  }
  const { data, look } = file;
  const savedAt = new Date(isText(file.savedAt) ? file.savedAt : NaN);
  const usable = Number.isInteger(file.format) && Number.isInteger(file.schema) && isTime(savedAt.getTime()) && isLook(look) && isObject(data)
    && Object.entries(data).every(([key, value]) => (key.startsWith("float:") ? isPrice(value) : !Object.hasOwn(KNOWN, key) || KNOWN[key](value)));
  if (!usable) throw new BackupError(t`Diese Sicherung ist beschädigt und lässt sich nicht laden.`);
  return { savedAt, entries: countEntries(data), look, data: withoutLeftOut(data) };
}
