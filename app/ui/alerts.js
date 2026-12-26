/**
 * Preisalarme als reine Rechnung, Preise in Euro-Cent. Ein Alarm ist { name, side, target, armed }.
 * `armed` heißt: Beim nächsten Erreichen wird gemeldet. Die Datei importiert nichts, damit die
 * Tests sie ohne das Programm laden können. Anzeige und Abruf stehen in view-alerts.js.
 */
export const SIDES = { below: "unter", above: "über" };
/** So weit muss der Preis hinter das Ziel zurück, bevor es wieder zählt. Sonst meldet jedes Zittern. */
const MARGIN = 0.02;
const MOST = 100_000_000;
const MOST_LINES = 3;

/** "35", "35,5", "1.234,50 €" oder "35.50" -> Cent. Alles andere ist null, auch 0. */
export function parsePrice(text) {
  const plain = String(text ?? "").replace(/\s|€|EUR$/gi, "");
  const match = plain.match(/^([1-9]\d{0,2}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/) ?? plain.match(/^(\d+)\.(\d{1,2})$/);
  if (!match) return null;
  const cents = Number(match[1].replaceAll(".", "")) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return cents > 0 && cents <= MOST ? cents : null;
}

export const isMet = ({ side, target }, price) => (side === "above" ? price >= target : price <= target);

/** Ab diesem Preis zählt ein erreichter Alarm wieder. */
export function rearmAt({ side, target }) {
  const margin = Math.max(1, Math.round(target * MARGIN));
  return side === "above" ? target - margin : target + margin;
}

const isBack = (alert, price) => (alert.side === "above" ? price <= rearmAt(alert) : price >= rearmAt(alert));

export const findAlert = (list, name, side) => list.find((a) => a.name === name && a.side === side);
export const removeAlert = (list, name, side) => list.filter((a) => a.name !== name || a.side !== side);

/** Je Artikel und Richtung gibt es einen. Ein schon erreichtes Ziel wartet, bis der Preis zurück war. */
export const setAlert = (list, { name, side, target }, price) =>
  [...removeAlert(list, name, side), { name, side, target, armed: price === null || !isMet({ side, target }, price) }];

/** Nur Brauchbares aus dem Speicher, der auch aus einer Sicherung stammen kann. */
export const cleanList = (list) => (Array.isArray(list) ? list : [])
  .filter((a) => typeof a?.name === "string" && Object.hasOwn(SIDES, a.side) && a.target > 0 && a.target <= MOST);

/** Vergleicht mit { Name: Preis }. Ohne Preis bleibt ein Alarm, wie er war. */
export function checkAlerts(list, prices) {
  const hits = [];
  const next = list.map((alert) => {
    const price = prices[alert.name];
    if (!(price > 0)) return alert;
    if (alert.armed && isMet(alert, price)) {
      hits.push({ ...alert, price });
      return { ...alert, armed: false };
    }
    return !alert.armed && isBack(alert, price) ? { ...alert, armed: true } : alert;
  });
  return { list: next, hits };
}

/** Jüngster Kurs aus mehreren { Tag: US-Dollar je Euro }: { day, value } oder null. */
export function latestRate(...sources) {
  let best = null;
  for (const source of sources) for (const day in source) if (!best || day >= best.day) best = { day, value: source[day] };
  return best;
}

/** Eine Meldung für alles, was gleichzeitig erreicht wurde. `open` ist der Artikel, bei mehreren leer. */
export function describeHits(hits, eur) {
  const goal = ({ side, target }) => `${SIDES[side]} ${eur(target)}`;
  if (hits.length === 1) return { title: `${hits[0].name} kostet jetzt ${eur(hits[0].price)}`, body: `Dein Ziel: ${goal(hits[0])}`, open: hits[0].name };
  const lines = hits.slice(0, MOST_LINES).map((hit) => `${hit.name}: ${eur(hit.price)} (${goal(hit)})`);
  const more = hits.length - lines.length;
  return { title: `${hits.length} Preisalarme erreicht`, body: [...lines, ...(more ? [`und ${more} weitere`] : [])].join("\n"), open: "" };
}
