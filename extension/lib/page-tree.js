/**
 * Findet im Text einer Seite (siehe page-capture.js) alles, was nach Zeilen aussieht: Tabellen, Raster und gleich gebaute
 * Karten. Was in den Zeilen steht, liest page-rows.js.
 */
import { readAmount } from "./import-values.js";
import { headingScore } from "./import-words.js";
import { readItem } from "./page-item.js";
import { findWhen } from "./page-when.js";

const isText = (child) => typeof child === "string";
/** Nur die Elemente. Gemerkt, denn lange Listen fragen sehr oft danach. */
export const childrenOf = (node) => (node.parts ??= node.k.filter((child) => !isText(child)));
export const inside = (node, outer) => node.at >= outer.at && node.at < outer.end;
const tidy = (text) => text.replace(/\s+/g, " ").replace(/(\d) (?=[.,]\d)/g, "$1").trim();
export const textOf = (node) => tidy(node.k.map((child) => (isText(child) ? child : textOf(child))).join(" ")).slice(0, 300);

/** Hängt an jeden Knoten Elternteil, Platz und Weg. Der Weg nennt nur Tags, denn Klassen wechseln oft von Zeile zu Zeile. */
export function prepare(tree) {
  const nodes = [];
  (function walk(node, up) {
    node.up = up;
    node.at = nodes.push(node) - 1;
    node.way = up ? `${up.way}>${node.t}` : node.t;
    let flows = Boolean(node.i);
    for (const child of childrenOf(node)) {
      walk(child, node);
      flows &&= child.flows;
    }
    node.flows = flows;
    node.end = nodes.length;
  })(tree, null);
  return nodes;
}

// ---------- Textstücke

/** Ein vollständiges Datum, wie es oft als Titel über „vor 2 Tagen“ steht. */
const isFullDate = (text) => {
  const when = /\d/.test(text) && findWhen(text, 0);
  return Boolean(when) && !when.rough && !when.yearless;
};

const known = new WeakMap();
/** Textstücke eines Knotens in der Reihenfolge der Seite: { text, node, way, ... }. Was in einer Zeile fließt, bleibt zusammen. */
export function leavesOf(root) {
  if (known.has(root)) return known.get(root);
  const leaves = [];
  (function walk(node, seen, way) {
    // Eine Münze gilt für alles, was direkt neben ihr steht.
    const coin = seen.coin || Boolean(node.c) || childrenOf(node).some((child) => child.c && !child.k.length);
    const flags = { struck: seen.struck || Boolean(node.s), button: seen.button || Boolean(node.b && node !== root), link: seen.link || Boolean(node.a && node !== root), coin, label: node.l ?? seen.label };
    let run = null;
    const flush = () => {
      const text = run ? tidy(run.words.join(" ")) : "";
      if (text || run?.when) leaves.push({ ...flags, ...run, text, node, way: `${way}#${run.from}` });
      run = null;
    };
    const image = (img) => img.n && leaves.push({ ...flags, text: tidy(img.n), node: img, way: `${way}#img`, image: true });
    const add = (child, from) => {
      run ??= { words: [], when: "", title: "", from };
      if (isText(child)) return void run.words.push(child);
      if (child.s) return;
      if (child.t === "img") return void image(child);
      if (child.c) run.coin = true;
      if (child.d) run.when ||= child.d;
      if (child.n && isFullDate(child.n)) run.title ||= child.n;
      child.k.forEach((inner) => add(inner, from));
    };
    if (node.t === "img") return void image(node);
    if (node.d && !node.k.length) run = { words: [], when: node.d, title: "", from: 0 };
    node.k.forEach((child, i) => {
      if (isText(child) || (child.flows && !child.b && child.t !== "br")) add(child, i);
      else {
        flush();
        walk(child, flags, `${way}>${child.t}:${i}`);
      }
    });
    if (run && node.d) run.when ||= node.d;
    if (run && node.n && isFullDate(node.n)) run.title ||= node.n;
    flush();
  })(root, { struck: false, button: false, link: false, coin: false, label: "" }, "");
  known.set(root, leaves);
  return leaves;
}

// ---------- Beträge

const NUMBER = "\\d{1,3}(?:[ '’.,]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d+)?";
const OWN_MONEY = "coins?|usd[tc]|btc|eth|sol";
const CODE = "euro?|usd|cny|rmb|gbp|pln|chf|czk|dkk|sek|nok|rub|try|brl|cad|aud|jpy|uah|huf|ron";
const SIGN = `us\\$|r\\$|cn¥|[€$£¥￥₽₺₩₹元]|zł|kč|kr\\.?|${OWN_MONEY}|${CODE}`;
const MONEY = new RegExp(`(?<![\\p{L}\\p{N}.,])[-+−–(]?\\s?(?:(?:${SIGN})\\s?[-+−–]?\\s?(?:${NUMBER})(?:\\s?(?:${CODE})(?!\\p{L}))?|(?:${NUMBER})\\s?(?:${SIGN})(?!\\p{L}))\\)?(?!\\s?%)`, "giu");
const BARE = /^[-+−–]?\s?\d{1,3}(?:[ '’.,]?\d{3})*[.,]\d\d$/;
/** Guthaben und Kryptowährungen, für die es keinen EZB-Kurs gibt. */
export const COIN = /\b(coins?|gems?|tokens?|points?|punkte|credits?|usd[tc]|btc|eth|sol)\b/i;
export const hasCurrency = (text) => Boolean(readAmount(text)?.currencies.length);

/**
 * Beträge in einem Text: { amounts: [{ text, coin }], rest } oder null. Prozente, Float und Zahlen ohne Währung und
 * Nachkommastellen zählen nicht. `coin` ist Guthaben der Seite, das keinen festen Wert in Euro hat.
 */
export function moneyIn(text, coin = false) {
  const amounts = [...text.matchAll(MONEY)].map(([match]) => match.trim()).filter((match) => COIN.test(match) || readAmount(match));
  const rest = amounts.reduce((all, amount) => all.replace(amount, " "), text).replace(/\s+/g, " ").trim();
  if (amounts.length) return { amounts: amounts.map((amount) => ({ text: amount, coin: COIN.test(amount) || ((coin || COIN.test(rest)) && !hasCurrency(amount)) })), rest };
  if (BARE.test(text)) return { amounts: [{ text, coin }], rest: "" };
  const named = text.match(/^[-+−–]?\s?\d[\d.,' ]*(\p{L}+)$/u);
  return named && COIN.test(named[1]) ? { amounts: [{ text, coin: true }], rest: "" } : null;
}

// ---------- Tabellen

const ROLES = { row: "row", gridcell: "cell", cell: "cell", columnheader: "head", rowheader: "cell" };
const TAGS = { tr: "row", td: "cell", th: "head" };
const roleOf = (node) => ROLES[node.r] ?? TAGS[node.t] ?? "";

function cellsOf(row) {
  const cells = [];
  (function walk(node) {
    for (const child of childrenOf(node)) (["cell", "head"].includes(roleOf(child)) ? cells.push(child) : walk(child));
  })(row);
  return cells.length ? cells : partsOf(row);
}

/** Teile einer Karte. Hüllen um alles herum zählen nicht. */
function partsOf(node) {
  let parts = childrenOf(node);
  while (parts.length === 1 && childrenOf(parts[0]).length) parts = childrenOf(parts[0]);
  return parts;
}

/** Spaltennamen je Spalte, breite Köpfe zählen mehrfach. */
const headsOf = (cells) => cells.flatMap((cell) => Array(cell.w ?? 1).fill(textOf(cell).slice(0, 60)));
const isHead = (row, cells) => cells.every((cell) => roleOf(cell) === "head") || (headingScore(cells.map(textOf)) >= 2 && !leavesOf(row).some((leaf) => moneyIn(leaf.text)));

/** [{ box, rows: [{ node, cells }], heads }] */
export function findTables(nodes) {
  const all = nodes.filter((node) => roleOf(node) === "row");
  // Eine Zeile, in der eine ganze Tabelle steckt, ist nur Gestaltung.
  const holders = new Set();
  for (const row of all) for (let node = row.up; node && !holders.has(node); node = node.up) holders.add(node);
  const boxes = Map.groupBy(all.filter((row) => !holders.has(row)), (row) => {
    let box = row.up ?? row;
    while (box.up && box.t !== "table" && !/^(table|grid|treegrid)$/.test(box.r ?? "")) box = box.up;
    return box.up ? box : row.up ?? row;
  });
  const lists = [];
  let loose = null;
  for (const [box, rows] of boxes) {
    let heads = null;
    const body = [];
    for (const row of rows) {
      const cells = cellsOf(row);
      if (cells.length > 1 && isHead(row, cells)) heads ??= headsOf(cells);
      else body.push({ node: row, cells });
    }
    // Manche Seiten zeigen die Kopfzeile als eigene Tabelle, damit sie beim Scrollen stehen bleibt.
    if (heads && !body.length) loose = heads;
    else if (!heads && body.some(({ cells }) => cells.length === loose?.length)) heads = loose;
    if (body.length) lists.push({ box, rows: body, heads });
  }
  return lists;
}

// ---------- Karten

function sharedBox(rows) {
  let box = rows[0].up;
  while (box?.up && !rows.every((row) => inside(row, box))) box = box.up;
  return box ?? rows[0];
}

/** Kopfzeile, die als eigenes Element über der Liste steht. */
function headAbove(box, width) {
  for (let node = box, steps = 0; node.up && steps < 3; node = node.up, steps++) {
    const before = childrenOf(node.up);
    const head = before[before.indexOf(node) - 1];
    const cells = head ? partsOf(head) : [];
    if (cells.length === width && width > 2 && isHead(head, cells)) return headsOf(cells);
  }
  return null;
}

/**
 * Gleich gebaute Karten und Zeilen aus div oder li, in denen je ein Artikel und ein Betrag stehen. `sectionOf` unterscheidet
 * Abschnitte derselben Bauart, etwa die eigenen Käufe und „Zuletzt verkauft“ darunter.
 */
export function findCards(nodes, taken, sectionOf, now) {
  const [names, sums] = [new Set(), new Set()];
  for (const leaf of leavesOf(nodes[0])) {
    if (taken.some((box) => inside(leaf.node, box))) continue;
    const money = !leaf.image && moneyIn(leaf.text, leaf.coin);
    const item = readItem(money ? money.rest : leaf.text);
    for (let node = leaf.node; node; node = node.up) {
      if (money) sums.add(node);
      if (item) names.add(node);
    }
  }
  const groups = Map.groupBy([...names].filter((node) => sums.has(node)), (node) => `${node.way} ${sectionOf(node)}`);
  // Die meisten zuerst, bei gleicher Zahl die äußere Hülle. Ist es nur eine, reichen die Hüllen bis zur ganzen Seite, da gilt die innerste.
  const order = [...groups.values()].sort((a, b) => b.length - a.length || (a.length > 1 ? a[0].at - b[0].at : b[0].at - a[0].at));
  const lists = [];
  // Was in einer schon gewählten Zeile liegt oder eine enthält.
  const used = new Set();
  const mark = (node) => {
    nodes.slice(node.at, node.end).forEach((inner) => used.add(inner));
    for (let up = node.up; up; up = up.up) used.add(up);
  };
  for (const group of order) {
    if (group.some((node) => used.has(node))) continue;
    const found = group.length === 1 ? [widen(group[0], nodes, now)] : group;
    if (found.some((node) => used.has(node))) continue;
    // Nachbarn derselben Bauart gehören dazu, auch ohne erkannten Namen. Einer davon kann die Kopfzeile sein.
    const [parents, own] = [new Set(found.map((node) => node.up)), new Set(found)];
    const all = found.length > 1 ? nodes.filter((node) => node.way === found[0].way && parents.has(node.up) && node.k.length) : found;
    let heads = null;
    const rows = [];
    for (const node of all) {
      const cells = partsOf(node);
      if (!own.has(node) && cells.length > 2 && isHead(node, cells)) heads ??= headsOf(cells);
      else if (own.has(node) || leavesOf(node).length > 1) rows.push({ node, cells });
    }
    rows.forEach(({ node }) => mark(node));
    const box = sharedBox(rows.map((row) => row.node));
    lists.push({ box, rows, heads: heads ?? headAbove(box, rows[0].cells.length) });
  }
  return lists;
}

/** Eine einzelne Karte: so weit nach außen, bis auch ein Datum dabei ist, aber nicht bis zur ganzen Seite. */
function widen(start, nodes, now) {
  for (let node = start; node.up?.up && !nodes.slice(node.at, node.end).some((inner) => /^(h1|nav|header|main)$/.test(inner.t)); node = node.up) {
    if (leavesOf(node).some((leaf) => leaf.when || findWhen(leaf.text, now))) return node;
  }
  return start;
}
