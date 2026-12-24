/** Übliche Abkürzungen für den Zustand. Sie gelten nur als ganzes Wort. */
const WEAR = new Map([["fn", "factory new"], ["mw", "minimal wear"], ["ft", "field tested"], ["ww", "well worn"], ["bs", "battle scarred"]]);

/** Kleinbuchstaben ohne Akzente. Alles außer Buchstaben und Ziffern trennt nur. */
const wordsOf = (text) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

const known = new Map();
function lookup(text) {
  if (!known.has(text)) {
    const words = wordsOf(text);
    // Ab jedem Wort ohne Lücken weitergelesen, damit „ak47“ und „m4a1s“ passen.
    known.set(text, { words, line: ` ${words.join(" ")} `, joined: words.map((_, i) => words.slice(i).join("")) });
  }
  return known.get(text);
}

/**
 * Nachsichtige Suche: Jedes eingegebene Wort muss vorkommen, die Reihenfolge ist egal.
 * Liefert eine Prüfung für Texte oder null, wenn nichts Suchbares eingegeben ist.
 */
export function searcher(query) {
  const wanted = wordsOf(query);
  if (!wanted.length) return null;
  return (text) => {
    const { words, line, joined } = lookup(text);
    return wanted.every((w) => (WEAR.has(w)
      ? line.includes(` ${WEAR.get(w)} `)
      // Kurzes zählt nur am Wortanfang, sonst fände „ak“ jedes StatTrak.
      : joined.some((j) => j.startsWith(w)) || (w.length > 2 && words.some((x) => x.includes(w)))));
  };
}
