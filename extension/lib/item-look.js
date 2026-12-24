// Findet zu jedem Eintrag ein Bild aus dem, was schon gespeichert ist.

const GAME = /^(?:counter-?strike\s*2|counter-?strike:\s*global offensive|cs:?go|cs2)\s*·\s*/i;
/** Jahreszahlen und Namen wie „5 Year Veteran Coin“ beginnen mit einer Zahl, die keine Anzahl ist. */
const COUNT = /^(?!(?:19|20)\d\d\b)(?!\d+[ -]year)(\d{1,3}(?:[.,]\d{3})+|\d{1,5})\s*[x×]?\s+(?=\S)/i;
const WEAR = / \((?:Factory New|Minimal Wear|Field-Tested|Well-Worn|Battle-Scarred)\)$/i;

/** "Counter-Strike 2 · 2 Dreams & Nightmares Case Key" -> { name: "Dreams & Nightmares Case Key", count: 2 } */
export function shopItem(title) {
  const name = title.replace(GAME, "");
  const count = name.match(COUNT);
  // Bei mehreren Artikeln in einem Kauf gilt die Anzahl nur für den ersten und bleibt deshalb im Namen.
  if (!count || name.includes(" · ")) return { name, count: 1 };
  return { name: name.slice(count[0].length), count: Number(count[1].replace(/\D/g, "")) };
}

/** Der erste Artikel ohne Anzahl und Beigaben: "Singapore 2026 Viewer Pass + 900 Tokens" -> der Pass. */
const mainItem = (name) => name.split(" · ")[0].replace(COUNT, "").split(" + ")[0];
const singular = (name) => name.replace(/(pass)es$|([^s])s$/i, "$1$2");
const plain = (name) => name.trim().toLowerCase().replace(/\s+/g, " ");
/** StatTrak, Souvenir und Zustand ändern am Bild kaum etwas. */
const relaxed = (name) => plain(name.replace(/^★ /, "").replace(/^(?:StatTrak™|Souvenir) /i, "").replace(WEAR, "").split(" + ")[0]);

/**
 * `sources` sind Listen aus { name, icon, color }, die verlässlichste zuerst. Ergebnis ist eine
 * Funktion, die zu einem Namen { icon, color } liefert, oder null, wenn nichts wirklich passt.
 */
export function lookFinder(sources) {
  const exact = new Map();
  const similar = new Map();
  const add = (map, key, look) => {
    if (!map.has(key)) map.set(key, look);
  };
  for (const { name, icon, color } of sources.flat()) {
    if (!icon) continue;
    add(exact, plain(name), { icon, color });
    add(similar, relaxed(name), { icon, color });
  }
  return (name) => {
    const names = [name, mainItem(name), singular(mainItem(name))];
    // Ein Schlüssel ohne eigenes Bild zeigt seine Kiste. Alte Kisten heißen „Weapon Case“.
    const box = names[2].match(/^(.+) Key$/i)?.[1];
    const boxes = box ? [box, box.replace(/ Case$/i, " Weapon Case")] : [];
    return names.map((n) => exact.get(plain(n))).find(Boolean)
      ?? names.map((n) => similar.get(relaxed(n))).find(Boolean)
      ?? boxes.map((n) => exact.get(plain(n))).find(Boolean) ?? null;
  };
}

/** Welches Symbol steht, wenn es kein Bild gibt. */
export function symbolOf(name) {
  const item = singular(mainItem(name));
  const kinds = [[/\bMusic Kit \|/i, "music"], [/^(?:Sticker|Patch|(?:Sealed )?Graffiti) \|/i, "sticker"], [/ \| /, "item"],
    [/\bKey$/i, "key"], [/\bPass$/i, "pass"], [/\bTokens?$/i, "token"], [/\bName Tag$/i, "tag"],
    [/\b(?:Case|Capsule|Package|Terminal|Box|Storage Unit)\b/i, "box"], [/\bMusic Kit\b/i, "music"]];
  return kinds.find(([test]) => test.test(item))?.[1] ?? "item";
}
