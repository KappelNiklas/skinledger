/** Entscheidet, wann SkinLedger von selbst aktualisiert. Die Zeiten sind Millisekunden wie bei Date.now(). */

/** Tage, wenn nichts gewählt ist. 0 heißt aus. */
export const DEFAULT_DAYS = 1;
export const CHECK_EVERY_MS = 36e5;
/** Was dauerhaft scheitert, bleibt alt. Ohne Pause käme bei jedem Verbinden ein neuer Versuch. */
const RETRY_AFTER_MS = 12 * 36e5;

/** Teile, die aktuell sein sollen. CSFloat fehlt, solange es ohne Key und ohne Anmeldung nur einen Hinweis gibt, siehe `withoutLogin` in ledger.js. */
export const wantedParts = ({ ledger, history, inventory }, sources, key) =>
  [...sources.map(({ id }) => ledger[id]).filter((source) => key || !source?.note), history, inventory];

/**
 * `synced` sind die Zeiten aller Teile, der älteste zählt. Was noch nie geladen wurde, ist null.
 * `tried` ist der Beginn des letzten Versuchs.
 */
export function isDue({ now, days, synced, tried }) {
  if (!days) return false;
  // Zeiten in der Zukunft stammen von einer verstellten Uhr und würden sonst lange alles aufhalten.
  const age = (time) => (time && time <= now ? now - time : Infinity);
  return age(tried) >= RETRY_AFTER_MS && Math.max(...synced.map(age)) >= days * 864e5;
}
