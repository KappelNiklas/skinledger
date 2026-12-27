/**
 * Vergleicht eingelesene Geschäfte mit den eigenen Einträgen und macht Einträge daraus. An jedem steht
 * `import`: { id, at, file, row, time }. `id` und `at` gehören zum ganzen Import, `row` ist die Zeile oder
 * Nummer beim Marktplatz und `time` der genaue Zeitpunkt, falls bekannt. `rough` sagt, um wie viele Tage der Tag danebenliegen kann.
 */
import { marketName } from "./lib/phases.js";

const DAY = 864e5;
const placeKey = (place) => place.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
/** Bei umgerechneten Währungen zählt der ursprüngliche Betrag, der Kurs könnte einmal korrigiert werden. */
const dealKey = (d) => {
  const { cents, currency } = d.original ?? d;
  return [d.kind, marketName(d.name).toLowerCase(), d.count, cents, currency].join("|");
};

/** Teilt nach Schlüssel auf. `take` gibt jeden Eintrag nur einmal her, deshalb zählen zwei gleiche Käufe auch zweimal. */
function pool(entries, keyOf, used) {
  const map = new Map();
  for (const e of entries) {
    const key = keyOf(e);
    if (key) map.set(key, [...(map.get(key) ?? []), e]);
  }
  return (key, fits) => {
    const found = map.get(key)?.find((e) => !used.has(e) && fits(e));
    if (found) used.add(found);
    return found;
  };
}

/**
 * { fresh, present, undone }. `name` ist danach der genaue Artikelname. `similar` steht an Geschäften, zu denen
 * es schon einen fast gleichen Eintrag gibt, `unknown` an unbekannten Artikeln. `undone` sind schon
 * übernommene Einträge, die der Marktplatz inzwischen erstattet hat.
 */
export function planImport({ deals, dropped }, manual, { find, complete }) {
  const used = new Set();
  const byRow = pool(manual, (e) => e.import?.row, used);
  const byDeal = pool(manual, dealKey, used);
  const samePlace = (d) => (e) => placeKey(e.place) === placeKey(d.place);
  const named = deals.map((d) => ({ ...d, name: find(d.name) ?? d.name, unknown: complete && !find(d.name) }));
  const marks = new Map();
  const match = (mark, test) => named.forEach((d) => !marks.has(d) && test(d) && marks.set(d, mark));
  const sameMoment = (e, d) => e.import?.time && d.time && e.import.time === d.time;
  const otherMoment = (e, d) => e.import?.time && d.time && e.import.time !== d.time;

  // Erst alles Sichere, damit kein ähnliches Geschäft einem anderen seinen Eintrag wegnimmt.
  match("present", (d) => byRow(d.row, samePlace(d)));
  match("present", (d) => byDeal(dealKey(d), (e) => samePlace(d)(e) && e.day === d.day && (!e.import || sameMoment(e, d))));
  match("similar", (d) => byRow(d.row, () => true));
  match("similar", (d) => byDeal(dealKey(d), (e) => !otherMoment(e, d) && Math.abs(Date.parse(e.day) - Date.parse(d.day)) <= DAY * Math.max(e.import ? 0 : 1, e.import?.rough ?? 0, d.rough ?? 0)));

  const undone = new Set(dropped.flatMap((d) => d.rows ?? []));
  return {
    fresh: named.filter((d) => marks.get(d) !== "present").map((d) => ({ ...d, similar: marks.has(d) })),
    present: named.filter((d) => marks.get(d) === "present"),
    undone: manual.filter((e) => undone.has(e.import?.row)),
  };
}

export const toManual = (deals, { id, at, file }, newId = () => crypto.randomUUID()) => deals.map(({ kind, name, count, cents, currency, day, place, original, row, time, rough }) => ({
  id: newId(), kind, name, count, cents, currency, day, place, ...(original ? { original } : {}), import: { id, at, file, row, ...(time ? { time } : {}), ...(rough ? { rough } : {}) },
}));

/** Alle Importe, neueste zuerst: { id, at, file, places, purchases, sales }. */
export function importsOf(manual) {
  const found = new Map();
  for (const e of manual) {
    if (!e.import) continue;
    const { id, at, file } = e.import;
    if (!found.has(id)) found.set(id, { id, at, file, places: [], purchases: 0, sales: 0 });
    const one = found.get(id);
    if (!one.places.includes(e.place)) one.places.push(e.place);
    one[e.kind === "sale" ? "sales" : "purchases"]++;
  }
  return [...found.values()].sort((a, b) => b.at - a.at);
}

export const removeImport = (manual, id) => manual.filter((e) => e.import?.id !== id);
