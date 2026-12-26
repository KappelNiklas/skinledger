/**
 * Doppler und Gamma Doppler heißen bei Steam in jeder Phase gleich, ein Ruby kostet aber ein Vielfaches
 * von Phase 3. SkinLedger schreibt eine bekannte Phase deshalb mit in den Namen, zum Beispiel
 * „★ Karambit | Doppler Ruby (Factory New)“. So bekommt jede Phase eigene Preise, Karten und Alarme.
 *
 * Steam und CSFloat kennen nur den Namen ohne Phase (`marketName`) und eine Nummer für die Lackierung
 * (`paint`). Sie heißt bei CSFloat `paint_index` und bei Steam „Finish Catalog“.
 */

/** Nummer -> Phase je Waffe, der erste Treffer gilt. Geprüft an CSFloats Preisliste für Doppler, Dezember 2026. */
const SETS = [
  [/Glock-18 \|/, { 1119: "Emerald", 1120: "Phase 1", 1121: "Phase 2", 1122: "Phase 3", 1123: "Phase 4" }],
  [/\| Gamma Doppler/, { 568: "Emerald", 569: "Phase 1", 570: "Phase 2", 571: "Phase 3", 572: "Phase 4" }],
  [/Talon Knife \|/, { 415: "Ruby", 416: "Sapphire", 417: "Black Pearl", 852: "Phase 1", 853: "Phase 2", 854: "Phase 3", 855: "Phase 4" }],
  [/(?:Butterfly Knife|Shadow Daggers) \|/, { 415: "Ruby", 418: "Phase 1", 420: "Phase 3", 421: "Phase 4", 617: "Black Pearl", 618: "Phase 2", 619: "Sapphire" }],
  [/./, { 415: "Ruby", 416: "Sapphire", 417: "Black Pearl", 418: "Phase 1", 419: "Phase 2", 420: "Phase 3", 421: "Phase 4" }],
];
const PHASES = Object.assign({}, ...SETS.map(([, set]) => set));

const PLAIN = /^(.+ \| (?:Gamma )?Doppler) (\([^()]+\))$/;
const PHASED = /^(.+ \| (?:Gamma )?Doppler) (Ruby|Sapphire|Black Pearl|Emerald|Phase [1-4]) (\([^()]+\))$/;

/** Ein Doppler, dessen Phase nicht im Namen steht. */
export const lacksPhase = (name) => PLAIN.test(name);
export const hasPhase = (name) => PHASED.test(name);
/** Der Name, unter dem Steam und CSFloat den Artikel führen. */
export const marketName = (name) => name.replace(PHASED, "$1 $3");
/** Ergänzt die Phase. Unbekannte Nummern und andere Artikel bleiben, wie sie sind. */
export const withPhase = (name, paint) => (PHASES[paint] ? name.replace(PLAIN, `$1 ${PHASES[paint]} $2`) : name);

const setOf = (name) => SETS.find(([test]) => test.test(name))[1];
/** Alle Phasen eines Dopplers als Namen, bei anderen Artikeln []. */
export const phaseNames = (name) => (lacksPhase(name) ? Object.values(setOf(name)).map((phase) => name.replace(PLAIN, `$1 ${phase} $2`)) : []);

/** Nummer zu einem Namen mit Phase, sonst null. */
export function paintOf(name) {
  const phase = name.match(PHASED)?.[2];
  const set = phase ? setOf(name) : {};
  return Number(Object.keys(set).find((paint) => set[paint] === phase)) || null;
}
