/**
 * Selbst eingetragene Käufe und Verkäufe als reine Rechnung. Ein Eintrag ist
 * { id, kind, name, count, cents, currency, day, place }: `cents` gilt für alle Stück zusammen, `day`
 * ist ein Tag wie "2025-01-06". Aus einer Datei Eingelesenes hat dazu `import` (siehe import-plan.js) und,
 * wenn es in Euro umgerechnet ist, `original` mit { cents, currency }. Anzeige und Speichern stehen in view-entry.js und dashboard.js, gezählt
 * wird in ledger.js.
 */
import { parsePrice } from "./alerts.js";

const PLACES = ["Skinport", "Buff163", "SkinBaron", "DMarket", "CS.MONEY", "BitSkins", "Waxpeer", "Freunde"];
/** Seit diesem Tag gibt es Skins. Ein Tippfehler im Jahr ergäbe sonst Diagramme mit vielen leeren Jahren. */
export const FIRST_DAY = "2013-08-13";
const MOST_PIECES = 10000;
const DAY = 864e5;

const tidy = (text, most) => String(text ?? "").replace(/\s+/g, " ").trim().slice(0, most);

export function isoToday(now = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Prüft das Formular: { entry, problems }. `problems` nennt je Feld, was nicht stimmt, ohne Fehler ist es leer. */
export function checkEntry(form, today = isoToday()) {
  const pieces = String(form.count ?? "").trim();
  const count = /^\d{1,6}$/.test(pieces) ? Number(pieces) : 0;
  const cents = parsePrice(form.amount);
  const name = tidy(form.name, 200);
  const problems = {
    ...(name ? {} : { name: "Gib den Artikel an." }),
    ...(count < 1 ? { count: "Gib eine ganze Zahl ab 1 ein." } : count > MOST_PIECES ? { count: `Höchstens ${MOST_PIECES.toLocaleString("de-DE")} auf einmal.` } : {}),
    ...(cents === null ? { amount: "Gib einen Betrag über 0 ein, zum Beispiel 35,50." } : {}),
    ...(!/^\d{4}-\d\d-\d\d$/.test(form.day) ? { day: "Gib ein vollständiges Datum an." }
      : form.day > today ? { day: "Dieser Tag liegt in der Zukunft." }
        : form.day < FIRST_DAY ? { day: "Skins gibt es erst seit dem 13. August 2013." } : {}),
  };
  const entry = { id: form.id, kind: form.kind === "sale" ? "sale" : "purchase", name, count, cents, currency: form.currency === "USD" ? "USD" : "EUR", day: form.day, place: tidy(form.place, 40) };
  return { entry, problems };
}

/** Nur Buchstaben und Ziffern: ★, ™, Striche und Klammern lässt beim Tippen fast jeder weg. */
const plain = (name) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** Liefert zu einer Eingabe den genauen Namen oder null, wenn es keinen oder mehrere passende gibt. */
export function nameFinder(names) {
  const exact = new Set(names);
  const loose = new Map();
  for (const name of exact) loose.set(plain(name), loose.has(plain(name)) ? null : name);
  return (text) => (exact.has(text) ? text : loose.get(plain(text)) ?? null);
}

/** Die besten Vorschläge: zuerst eigene Artikel, dann was so beginnt, dann die kürzesten Namen. */
export function bestNames(names, match, query, own = new Set(), most = 8) {
  const start = plain(query);
  const rank = (name) => (own.has(name) ? 0 : 2) + (plain(name).startsWith(start) ? 0 : 1);
  return names.filter(match).map((name) => [rank(name), name]).sort(([a, x], [b, y]) => a - b || x.length - y.length || x.localeCompare(y)).slice(0, most).map(([, name]) => name);
}

/** Orte, zuletzt benutzte zuerst, dann die üblichen. */
export const placesOf = (list) => [...new Set([...list.toReversed().map((e) => e.place).filter(Boolean), ...PLACES])];

/** Ein vorhandenes Geschäft, das dasselbe sein könnte: gleicher Artikel laut `isSame`, fast gleicher Tag und Stückpreis. */
export const sameDeal = (entry, time, entries, isSame = (a, b) => a === b) => entries.find((e) => isSame(e.name, entry.name) && e.kind === entry.kind && !(entry.id && e.id === entry.id) && e.currency === entry.currency
  && Math.abs(e.time - time) < 2 * DAY && Math.abs(e.cents / (e.count ?? 1) - entry.cents / entry.count) <= (entry.cents / entry.count) * 0.02) ?? null;

/** Neue Einträge hinten anhängen, geänderte an ihrem Platz ersetzen. */
export const putEntry = (list, entry) => (list.some((e) => e.id === entry.id) ? list.map((e) => (e.id === entry.id ? entry : e)) : [...list, entry]);
