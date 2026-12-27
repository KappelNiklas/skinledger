/**
 * Nimmt an, was die Erweiterung von einer Webseite schickt, und macht daraus eine Tabelle für den Import. Die Seite ist fremd,
 * deshalb kommt nur durch, was genau so aussieht wie in page-rows.js beschrieben. Passt etwas nicht, gilt alles als ungültig.
 */
import { t } from "./lib/i18n.js";
import { KINDS, MOST_AMOUNTS, MOST_DAYS_OFF, MOST_ENTRIES, STATES } from "./lib/page-rows.js";
import { guess } from "./import-rows.js";

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
/** Genau diese Felder, keines mehr und keines weniger. */
const exactly = (fields) => (value) => isObject(value) && Object.keys(value).length === Object.keys(fields).length && Object.entries(fields).every(([key, test]) => Object.hasOwn(value, key) && test(value[key]));
const text = (pattern) => (value) => typeof value === "string" && pattern.test(value);
const oneOf = (words) => (value) => value === "" || Object.values(words).includes(value);
const upTo = (most) => (value) => Number.isInteger(value) && value >= 0 && value <= most;
const listOf = (test, least, most) => (value) => Array.isArray(value) && value.length >= least && value.length <= most && value.every(test);

/** Ohne Steuerzeichen und ohne Zeichen, die die Schreibrichtung umdrehen. */
const isName = text(/^(?!\s)[^\p{Cc}\p{Cf}<>@]{1,150}$/u);
const isAmount = text(/^$|^(?=.*\d)[-+−–()\d\s.,'’\p{Sc}\p{L}]{1,46}$/u);
const isEntry = exactly({
  name: isName, date: text(/^$|^\d{1,4}[./-]\d{1,2}[./-]\d{1,4}( \d{1,2}:\d\d[\d:.]*( ?[ap]\.?m\.?)?( ?(z|utc|gmt))?( ?[+-]\d\d:?\d\d)?)?$/i), rough: upTo(MOST_DAYS_OFF),
  amounts: listOf(isAmount, 1, MOST_AMOUNTS), fee: isAmount, kind: oneOf(KINDS), status: oneOf(STATES), count: text(/^\d{0,5}$/),
});
const isPage = exactly({
  host: text(/^(?=.{1,253}$)[a-z\d]([a-z\d.-]*[a-z\d])?$/i), entries: listOf(isEntry, 1, MOST_ENTRIES), labels: listOf(text(/^[^\p{Cc}\p{Cf}<>@]{0,30}$/u), 1, MOST_AMOUNTS),
  missed: upTo(1e6), others: upTo(1e6), cut: (value) => typeof value === "boolean",
});

/** Hier ist kein Preis für einen einzelnen Artikel bekannt. Diese Zeilen zählen nie, auch nicht mit „Alles sind Käufe“. */
const NO_DEAL = {
  [KINDS.swap]: t`Tausch, dabei ist kein Geld geflossen`, [KINDS.other]: t`Erstattung, Ein- oder Auszahlung`, [KINDS.bundle]: t`Ein Preis für mehrere Artikel. Trage sie einzeln ein`,
};

/** { host, table, map, missed, others, cut } oder null, wenn etwas nicht stimmt. */
export function readEntries(page) {
  if (!isPage(page) || page.entries.some((entry) => entry.amounts.length !== page.labels.length)) return null;
  const { host, entries, labels, missed, others, cut } = page;
  // „Betrag 1“ hieße für den Import schon, dass es der richtige ist.
  const names = labels.map((label, i) => (labels.length === 1 ? t`Betrag` : label || t`Wert ${i + 1}`));
  const counted = entries.some((e) => e.count);
  const columns = [[t`Artikel`, (e) => e.name], [t`Datum`, (e) => e.date], ...names.map((name, i) => [name, (e) => e.amounts[i]]), [t`Gebühr`, (e) => e.fee], [t`Art`, (e) => (NO_DEAL[e.kind] ? "" : e.kind)], [t`Status`, (e) => e.status], [t`Anzahl`, (e) => e.count || (counted ? "1" : "")]]
    // Leere Spalten wären nur unnötige Auswahl.
    .filter(([name, read]) => name === t`Datum` || entries.some(read));
  const rows = entries.map((e, i) => ({
    line: i + 1, cells: columns.map(([, read]) => read(e)), rough: e.rough, ...(NO_DEAL[e.kind] ? { noDeal: NO_DEAL[e.kind] } : {}),
    // Hängt nicht davon ab, welche Spalten die übrigen Zeilen der Seite brauchen.
    key: [e.name, e.date, ...e.amounts, e.fee, e.status, e.count],
  }));
  const table = { columns: columns.map(([name]) => name), rows, before: [], numeric: false };
  const map = guess(table);
  // Zeigt die Seite mehrere Beträge, weiß nur die Person, welcher bezahlt wurde. Ebenso, ob er für ein Stück gilt.
  if (columns.filter(([name]) => names.includes(name)).length > 1) Object.assign(map, { amount: "", currency: "" });
  if (entries.some((e) => Number(e.count) > 1)) map.each = null;
  return { host, table, map, missed, others, cut };
}
