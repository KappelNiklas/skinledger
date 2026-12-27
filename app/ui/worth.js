/**
 * „Hat es sich gelohnt?“ als reine Rechnung, Beträge in Euro-Cent, Tage seit 1970. Vergleicht, was das
 * eigene Geld in Skins wert ist, mit demselben Geld in einem ETF. Anzeige und Abruf stehen in view-worth.js,
 * die Kurse kommen aus app/world-index.js.
 */
const DAY = 864e5;
const dayOf = (date) => Math.floor(date.getTime() / DAY);

/** Beträge desselben Tages zusammen, älteste zuerst: [{ day, cents }]. */
function perDay(moves) {
  const days = new Map();
  for (const { day, cents } of moves) days.set(day, (days.get(day) ?? 0) + cents);
  return [...days].map(([day, cents]) => ({ day, cents })).sort((a, b) => a.day - b.day);
}

const signOf = (e) => (e.kind === "purchase" ? 1 : -1);

/**
 * Das eigene Geld wie in `analyze` (ledger.js), aber jeder Betrag an seinem Tag: Einzahlungen und Käufe
 * positiv, Auszahlungen, Verkäufe und Erstattungen negativ. Bei CSFloat zählt das Konto, nicht der Handel.
 */
export const ownFlows = (entries, cash) => perDay([
  ...entries.filter((e) => e.source !== "csfloat" && e.eur !== null).map((e) => ({ day: dayOf(e.date), cents: signOf(e) * e.eur })),
  ...cash.filter((c) => c.eur !== null).map((c) => ({ day: dayOf(c.date), cents: c.eur })),
]);

/**
 * Bewegungen auf dem CSFloat-Konto in US-Cent. Eingezahltes, das noch nicht in Skins steckt, gehört zum
 * heutigen Wert dazu. `cash` ist hier so, wie es geladen wurde.
 */
export const floatMoves = (entries, cash) => perDay([
  ...entries.filter((e) => e.source === "csfloat" && e.date && e.cents !== null && e.kind !== "unknown").map((e) => ({ day: dayOf(e.date), cents: -signOf(e) * e.cents })),
  ...cash.filter((c) => c.time).map((c) => ({ day: Math.floor(c.time / DAY), cents: c.cents })),
]);

/** Stand am Ende jedes dieser Tage (aufsteigend). Unter null fällt er nur, wenn Buchungen fehlen. */
export function balances(moves, days) {
  let sum = 0;
  let next = 0;
  return days.map((day) => {
    for (; next < moves.length && moves[next].day <= day; next++) sum += moves[next].cents;
    return Math.max(0, sum);
  });
}

/**
 * Dieselben Beträge an denselben Tagen im ETF, Stand am Ende jedes dieser Tage (aufsteigend): [{ etf, extra }].
 * `priceAt(day)` ist der Kurs. Ist eine Auszahlung größer als der Bestand, wird er ganz verkauft und nie
 * negativ. Was dann fehlt, haben nur die Skins hergegeben: `extra` sammelt es und zählt auf ihrer Seite.
 */
export function investedLike(flows, priceAt, days) {
  let shares = 0;
  let extra = 0;
  let next = 0;
  return days.map((day) => {
    for (; next < flows.length && flows[next].day <= day; next++) {
      const price = priceAt(flows[next].day);
      shares += flows[next].cents / price;
      if (shares < 0) {
        extra -= shares * price;
        shares = 0;
      }
    }
    return { etf: shares * priceAt(day), extra };
  });
}

/** Monatsenden ab dem Tag `from`, zuletzt `now` selbst: [{ day, year, month }]. */
export function monthEnds(from, now) {
  const [start, end] = [new Date(from * DAY), new Date(now * DAY)];
  const count = (end.getUTCFullYear() - start.getUTCFullYear()) * 12 + end.getUTCMonth() - start.getUTCMonth() + 1;
  return Array.from({ length: Math.max(1, count) }, (_, i) => {
    const last = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i + 1, 0));
    return { day: Math.min(now, last.getTime() / DAY), year: last.getUTCFullYear(), month: last.getUTCMonth() };
  });
}

/** Unter 10 % Abstand gelten beide als gleich gut, genauer ist der nachgebildete ETF nicht. */
export function verdict(skins, etf) {
  if (Math.abs(skins - etf) <= Math.max(skins, etf) * 0.1) return "same";
  return skins > etf ? "skins" : "etf";
}

/** Neue Kurse ersetzen die alten, außer sie enden früher, weil gerade eine Quelle ausfiel. */
export const keepWorld = (saved, fresh) => (fresh && !(fresh.d.at(-1) < saved?.d?.at(-1)) ? { ...fresh } : { ...saved });

const HOUR = 36e5;
/** Höchstens einmal am Tag. Fehlen die Kurse noch ganz, darf es nach einer Stunde wieder versucht werden. */
export const isWorldDue = (saved, now = Date.now()) => !saved?.tried || Math.abs(now - saved.tried) >= (saved.d?.length ? 24 : 1) * HOUR;
