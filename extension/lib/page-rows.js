/**
 * Liest aus einer Seite die Käufe und Verkäufe. Was dort steht, ist nicht vertrauenswürdig: Es wird nur als Text gelesen, und
 * nur die Felder aus `entryOf` verlassen diese Datei. Namen von Handelspartnern, Kontostände und alles Unbekannte bleiben zurück.
 *
 * Eine Liste gilt nur dann als eigene Historie, wenn Artikel, Betrag und Datum dastehen und die Seite sich selbst so nennt.
 * Inventar, Angebote und „Zuletzt verkauft“ fallen so heraus.
 */
import { headingCurrency, readAmount } from "./import-values.js";
import { HEADINGS, isFinished, kindOf, plainHeading } from "./import-words.js";
import { readItem, readTraits, writeItem } from "./page-item.js";
import { COIN, childrenOf, findCards, findTables, hasCurrency, inside, leavesOf, moneyIn, prepare, textOf } from "./page-tree.js";
import { findWhen, isClock } from "./page-when.js";
import { siteOf } from "./sites.js";

/** Mehr geht auf einmal nicht ans Programm. page-entries.js prüft dort dieselben Grenzen. */
export const MOST_ENTRIES = 2000;
export const MOST_AMOUNTS = 4;
/** Um so viele Tage kann ein ungefähres Datum höchstens danebenliegen. Bei mehreren Tagen in einer Zeile gilt das immer. */
export const MOST_DAYS_OFF = 31;
/** Nur diese Wörter gehen für Art und Status ans Programm. */
export const KINDS = { purchase: "Kauf", sale: "Verkauf", other: "Erstattung oder Zahlung", swap: "Reiner Tausch", bundle: "Mehrere Artikel zu einem Preis", unknown: "Unklar" };
export const STATES = { done: "Abgeschlossen", open: "Offen", undone: "Abgebrochen", unknown: "Unklar" };

// ---------- Wörter

const PERSON = /^(buyer|seller|user( ?name)?|partner|trade partner|trader|customer|recipient|sender|käufer(in)?|verkäufer(in)?|nutzer|benutzer|handelspartner|from|to|von|an|steam ?id|e ?mail|买家|卖家)( name| id)?$/;
/** Zahlen, die nicht der Preis sind. */
const NOT_PRICE = /balance|saldo|guthaben|kontostand|steam|market price|marktpreis|suggested|empfohlen|average|durchschnitt|discount|rabatt|saved|gespart|profit|gewinn|cashback|bonus|float|余额/;
const NET = /^(you |du |seller )?(receive|received|get|earned|erhältst|erhalten|bekommst|payout|net|netto|erlös|auszahlung)( amount| betrag)?$/;
/** Tage, an denen nichts gekauft oder verkauft wurde. */
const NOT_DEAL = /lock|sperr|hold|until|\bbis\b|expire|abl(ä|a)uf|läuft|tradable|tradeable|handelbar|listed|eingestellt|angeboten|payout|auszahl|releas|registr|joined|mitglied|member|update|aktualisiert|available|verfügbar|\bends?\b|endet/i;
const SWAP = /^(trade|swap|exchange|item exchange|tausch|umtausch|getauscht|traded|upgrade|trade ?up)$/i;
const GAVE = /^((you|du) (gave|give|sent|send|offered|gibst|gabst|sendest)|gave|abgegeben|gegeben|(your|deine|ihre) (items?|artikel|skins?))( items?| artikel| skins?)?:?$/i;
const GOT = /^((you|du) (got|get|received?|bekommst|erhältst|erhieltst)|got|bekommen|(their|bot'?s?|site) (items?|skins?))( items?| artikel| skins?)?:?$/i;
const WEEKDAY = /^(\p{L}{2,3}|\p{L}+(day|tag|woch)|mittwoch|sonnabend)[.,]?$/iu;

/** So nennen Seiten die eigene Historie. */
const HISTORY = /histor|verlauf|transaction|transaktion|\border(s|ed)?\b|bestell|purchase[sd]\b|einkäufe|gekauft|(?<!\p{L})(ver)?käufe|bought|(?<!\p{L})sales(?!\p{L})|\bsold\b|verkauft|\btrades\b|\bdeals\b|operations|statement|kontoauszug|истори|покупки|продажи|операци|记录|订单|历史/iu;
/** Und so das, was noch keine Geschäfte sind. */
const OFFERS = /(active|open|pending|current|aktive|offene|laufende)n?r? (\w+ )?(orders?|offers?|listings?|trades?|deals?|sales?|bestellungen|angebote|verkäufe)|buy orders?|kaufgebote|inventor(y|ies)|inventar|listings?\b|\boffers?\b|angebote|(on|for) sale|zum verkauf|\bcart\b|warenkorb|basket|watch ?list|wish ?list|merkliste|favou?rite|favorit|\bactive\b|\bbids?\b|recommend|empfohlen|similar|ähnliche|库存|在售/gi;
/** Verkäufe anderer Leute, wie sie auf Startseiten und bei Artikeln laufen. */
const PUBLIC = /\blive\b|(recently|just) (sold|bought|purchased|traded)|(zuletzt|kürzlich|gerade) (ge|ver)kauft|成交记录/i;
/** Das kann im eigenen Konto auch die eigene Historie sein. */
const RECENT = /(recent|latest|last) (sales|purchases|orders|deals|trades|drops|transactions)|(letzte|neueste)n? (ver)?käufe/i;
const ITEM_CHART = /(price|sales?) histor|preisverlauf|verkaufsverlauf/i;
const OWN = /\b(my|your|me|mine|account|profile?|user|wallet|personal|cabinet|dashboard|settings|orders?|purchases)\b|(?<!\p{L})(meine?|deine?|konto|benutzer)(?!\p{L})|我的/iu;

/** Ohne Zeichen, die das Programm ablehnt, siehe page-entries.js. */
const clean = (text) => text.replace(/[\p{Cc}\p{Cf}<>@]/gu, "").trim();

/** Feld zu einem Spaltennamen: "person" und "skip" für alles, was nicht gebraucht wird, "" für Unbekanntes. */
function fieldOf(label) {
  const plain = plainHeading(label.replace(/:\s*$/, ""));
  if (!plain) return "";
  if (PERSON.test(plain)) return "person";
  if (NOT_PRICE.test(plain)) return "skip";
  if (NET.test(plain)) return "amount";
  if (NOT_DEAL.test(plain)) return "skip";
  return ["date", "name", "fee", "count", "status", "kind", "amount"].find((field) => HEADINGS[field].some((test) => test.test(plain))) ?? "";
}

const isKind = (text) => text.length <= 40 && text.split(" ").length <= 4 && (SWAP.test(text) || kindOf(text) !== null);
const isStatus = (text) => text.length <= 40 && text.split(" ").length <= 5 && isFinished(text) !== null;
/** Benennt nur den Wert daneben: „Preis“, „Verkäufer:“, „Listed on“. „Completed“ und „Sold“ sind dagegen selbst eine Angabe. */
const isLabel = (text) => text.length <= 30 && (/(\b(on|at|am|until|bis|since|seit|date)|:)$/i.test(text) || (fieldOf(text) !== "" && !isStatus(text) && !isKind(text)));
/** „Du hast AK-47 | Redline gekauft für“ -> „AK-47 | Redline“. */
const sentence = (text) => text.replace(/^(?:(?:you |du hast |hast )?(?:bought|purchased|sold|buy|sell|gekauft|verkauft|kauf|verkauf|purchase|sale)\b(?: of| von)?:?|du hast)\s+(.+?)(?:\s(?:from|to|for|on|für|von|an|am)(?:\s.*)?)?$/i, "$1").replace(/(\s+(gekauft|verkauft|for|für|at|um|on|am))+\s*$/i, "").replace(/^\d{1,3}\s?[x×]\s+/, "").trim();

// ---------- Eine Zeile

/** Sammelt, was sich in einer Zeile erkennen lässt, noch ohne Entscheidung. */
function readRow({ node, cells }, heads, now) {
  let column = 0;
  const columns = cells.map((cell) => {
    const from = column;
    column += cell.w ?? 1;
    return from;
  });
  const row = { node, names: [], traits: {}, dates: [], amounts: [], fee: "", kinds: [], states: [], count: "", plain: [], gave: false, got: false, clock: "" };
  let [before, nr] = [null, 0];
  const readState = (text, isState = isStatus(text), kind = isKind(text)) => {
    if (isState) row.states.push(text);
    // „Storniert“ ist ein Status, keine eigene Art.
    if (kind && !(isState && kindOf(text) === "other")) row.kinds.push(text);
    return isState || kind;
  };

  for (const leaf of leavesOf(node)) {
    const at = cells.findIndex((cell) => inside(leaf.node, cell));
    const own = leaf.text.match(/^(\p{L}[\p{L} .-]{1,24}):\s+(?=\S)/u);
    // „Preis“ über oder neben dem Wert benennt ihn wie eine Spalte.
    const beside = before && !before.used && isLabel(before.text) ? before.text : "";
    const label = leaf.label || (at >= 0 && heads?.[columns[at]]) || own?.[1] || beside;
    const field = fieldOf(label);
    const text = own && fieldOf(own[1]) ? leaf.text.slice(own[0].length) : leaf.text;
    const free = !leaf.image && !leaf.button;
    leaf.used = Boolean(field && label === beside);
    before = leaf;
    leaf.nr = nr++;
    if (field === "person" || leaf.struck) continue;
    if (GAVE.test(text)) row.gave = true;
    if (GOT.test(text)) row.got = true;
    if (!field && isLabel(text)) continue;

    const shown = leaf.image || field === "name" ? null : findWhen(text, now);
    const when = (!leaf.image && (leaf.when || leaf.title) && findWhen(leaf.when || leaf.title, now)) || shown;
    const beyond = shown?.rest ?? (when === shown ? "" : text);
    if (when && (field === "date" || beyond.length <= 30) && !moneyIn(beyond)) {
      leaf.used = true;
      if (field !== "skip" && !NOT_DEAL.test(`${label} ${beyond}`)) row.dates.push({ text: when.text, rough: when.rough, yearless: when.yearless, kind: kindOf(beyond) ?? kindOf(label), named: field === "date" });
      continue;
    }
    if (isClock(text)) {
      leaf.used = true;
      row.clock ||= text;
      continue;
    }
    const money = leaf.image ? null : moneyIn(shown?.rest ?? text, leaf.coin);
    if (money && (["", "amount", "fee", "skip"].includes(field) || money.amounts.some((amount) => hasCurrency(amount.text)))) {
      leaf.used = true;
      const about = field || fieldOf(money.rest);
      if (about === "skip" || about === "person" || NOT_PRICE.test(plainHeading(money.rest))) continue;
      const currency = headingCurrency(label);
      const amounts = money.amounts.map(({ text: amount, coin }) => ({ coin, text: currency && !coin && !hasCurrency(amount) ? `${amount} ${currency}` : amount, label: field === "amount" ? clean(label.replace(/:\s*$/, "")).slice(0, 30) : "" }));
      if (about === "fee") row.fee ||= amounts[0].text;
      else row.amounts.push(...amounts);
      const item = readItem(sentence(money.rest));
      if (item) row.names.push({ item, leaf });
      // „You bought“ aus dem ganzen Satz, sonst das kurze „Bought for“ vor dem Preis.
      const verb = item ? money.rest.replace(sentence(money.rest), " ").trim() : money.rest;
      if (kindOf(verb) && (item || isKind(verb))) row.kinds.push(verb);
      // „Du hast X für 5 € gekauft, 24.12.2026“
      if (shown && !NOT_DEAL.test(beyond)) row.dates.push({ text: shown.text, rough: shown.rough, yearless: shown.yearless, kind: null, named: false });
      continue;
    }
    if (field === "amount" && /^[-+−–]?\s?\d[\d.,' ]*$/.test(text)) {
      const currency = headingCurrency(label);
      row.amounts.push({ text: currency && !leaf.coin ? `${text} ${currency}` : text, coin: leaf.coin, label: clean(label).slice(0, 30) });
      continue;
    }
    if (field === "skip") continue;
    if (field === "kind" || field === "status") {
      if (!free) continue;
      leaf.used = true;
      if (field === "kind") row.kinds.push(text);
      else readState(text, true);
      continue;
    }
    const pieces = field === "count" ? text.match(/^\D{0,3}(\d{1,5})\D{0,8}$/) : text.match(/^(?:[x×]\s?(\d{1,4})|(\d{1,4})\s?(?:[x×]|stück|pcs|pieces))$/i);
    if (pieces) {
      row.count ||= pieces.slice(1).find(Boolean);
      continue;
    }
    const traits = leaf.button ? null : readTraits(text);
    if (traits) {
      leaf.used = true;
      row.traits = { ...traits, ...row.traits };
      continue;
    }
    const item = readItem(sentence(text), field === "name" && free);
    if (item) {
      row.count ||= text.match(/^(\d{1,3})\s?[x×]\s/)?.[1] ?? "";
      row.names.push({ item, leaf });
    } else if (!(free && !leaf.link && !field && readState(text)) && free) row.plain.push(leaf);
  }
  return row;
}

/** Verschiedene Artikel in einer Zeile, ohne Aufkleber und Anhänger am Stück. */
function itemsIn(row) {
  const items = row.names.filter(({ item, leaf }) => item.firm && !item.guess && !leaf.image && (!item.type || item.finish)).map(({ item }) => item);
  const main = items.some((item) => item.type) ? items.filter((item) => item.type) : items;
  return [...new Map(main.map((item) => [`${item.type ?? ""}${item.finish || item.base}`.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ""), writeItem(item)])).values()];
}

/** Name aus dem besten Textstück und dem, was daneben steht. Bei Ein- und Auszahlungen steht dort oft ein Konto, das bleibt hier. */
function nameOf(row, usualWay) {
  if (kindOf(row.kinds.join(" ")) === "other" && row.names.every(({ item }) => item.guess)) return "";
  const wear = row.traits.wear ?? row.names.find(({ item }) => item.wear)?.item.wear;
  const rank = ({ item, leaf }) => (item.guess ? 6 : item.type && !item.finish ? 3 : 0) + (leaf.image ? 2 : 0) + (item.firm ? 0 : 1);
  const best = row.names.filter(({ item }) => item.firm || wear).sort((a, b) => rank(a) - rank(b))[0];
  if (!best) {
    const usual = row.plain.find((leaf) => leaf.way === usualWay);
    const item = usual && readItem(usual.text, true);
    return item ? writeItem(item, row.traits) : "";
  }
  const { item, leaf } = best;
  if (!item.type || item.finish || !wear) return writeItem(item, row.traits);
  // Waffe und Lackierung stehen getrennt: Die Lackierung ist das nächste freie Stück im selben Teil der Zeile, sonst das davor.
  // Was weiter weg steht, könnte der Name eines Handelspartners sein.
  const near = (other) => {
    let shared = leaf.node;
    while (!inside(other.node, shared)) shared = shared.up;
    return shared !== row.node || other.nr === leaf.nr + 1;
  };
  const free = [...row.names.filter((other) => other.item.guess).map((other) => other.leaf), ...row.plain].filter((other) => other.text.length <= 40 && /\p{L}{2}/u.test(other.text) && !fieldOf(other.text) && near(other)).sort((a, b) => a.nr - b.nr);
  const finish = free.find((other) => other.nr > leaf.nr) ?? free.at(-1);
  return writeItem(item, row.traits, finish?.text);
}

// ---------- Was um die Liste herum steht

const isTitle = (node) => /^h[1-6]$/.test(node.t) || node.r === "heading" || node.t === "caption" || node.t === "legend";
const brief = (node) => textOf(node).slice(0, 80);

/** Überschriften ohne reine Tage und Artikelnamen. */
const titlesOf = (nodes, now) => nodes.filter(isTitle).map((node) => ({ node, text: brief(node) })).filter(({ text }) => text && !findWhen(text, now) && !readItem(text)?.firm);

/** Kurze Texte ringsum, das Genaueste zuerst: gewählte Reiter, was direkt darüber steht, erste Überschrift, Adresse. */
function surroundings(page, nodes, titles, list) {
  const [first] = list.rows.map((row) => row.node);
  const outside = (node) => !list.rows.some((row) => inside(node, row.node));
  const tabs = nodes.filter((node) => node.on && outside(node) && !inside(first, node)).map(textOf).filter((text) => text && text.length <= 40);
  const before = titles.filter(({ node }) => node.at < first.at && outside(node)).map(({ text }) => text);
  // Die Beschriftung direkt über der Liste ist nicht immer eine echte Überschrift.
  let above = "";
  for (let node = list.box, steps = 0; node.up && steps < 3 && !above; node = node.up, steps++) {
    const siblings = childrenOf(node.up);
    const text = siblings.indexOf(node) > 0 ? textOf(siblings[siblings.indexOf(node) - 1]) : "";
    if (text.length <= 40 && !findWhen(text, page.now)) above = text;
  }
  const near = [above, before.at(-1)].filter(Boolean).join(" / ");
  const path = page.path.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[^\p{L}\p{N}]+/gu, " ").toLowerCase();
  return { near, path, sources: [tabs.join(" / "), near, before[0] ?? "", path] };
}

const classOf = (text) => {
  const rest = text.replace(OFFERS, " ");
  return { history: HISTORY.test(rest), offers: rest !== text };
};

/** "own" für die eigene Historie, sonst der Grund, warum nicht. */
function judge({ near, sources, path }, title, typed) {
  if (PUBLIC.test(near) && !OWN.test(near)) return "public";
  const isOwn = OWN.test(`${near} ${path}`);
  if (!isOwn && RECENT.test(near)) return "public";
  if (!isOwn && ITEM_CHART.test(near) && /\b(items?|listing|products?|skins?|goods|detail)\b/.test(path)) return "public";
  // Im Titel wirbt fast jede Seite mit „Buy & sell skins“, da zählen nur eindeutige Wörter.
  const all = [...sources, /histor|verlauf|transa[ck]tion|\borders\b|bestellungen|purchases/i.test(title) ? title : ""].map(classOf);
  const clear = all.find(({ history, offers }) => history !== offers);
  if (clear?.history || (!clear && all.some(({ history }) => history))) return "own";
  // Im eigenen Konto reicht auch, dass jede Zeile selbst Kauf oder Verkauf nennt.
  if (typed && OWN.test(path) && all.indexOf(clear) !== 0 && all.indexOf(clear) !== 1) return "own";
  return clear ? "offers" : "unknown";
}

const pageKind = ({ sources }) => sources.map(kindOf).find((kind) => kind === "purchase" || kind === "sale") ?? "";

/** Tag, Art und Status, die nicht in der Zeile, sondern über ihrer Gruppe stehen: „24. Dezember“ oder der Kopf einer Bestellung. */
function fromGroup(row, list, rows, holders, now) {
  const found = { date: null, kinds: [], states: [], side: "" };
  for (let node = row.node, steps = 0; node.up && steps < 5; node = node.up, steps++) {
    // Innerhalb der Liste gehört ein Kopf zu seiner Gruppe. Darüber steht alles Mögliche, etwa „Stand: 24.12.2026“.
    const within = inside(node.up, list.box);
    const group = within && node.up !== list.box;
    const siblings = childrenOf(node.up);
    for (let i = siblings.indexOf(node) - 1; i >= 0; i--) {
      const other = siblings[i];
      const head = rows.get(other);
      if (head?.name || holders.has(other)) continue;
      const leaves = leavesOf(other);
      if (!leaves.length || leaves.length > 15) continue;
      const dates = leaves.map((leaf) => ({ leaf, when: findWhen(leaf.when || leaf.title || leaf.text, now) })).filter(({ leaf, when }) => when && !NOT_DEAL.test(leaf.text));
      const pure = within && dates.length === 1 && leaves.length <= 2 && (!dates[0].when.rest || WEEKDAY.test(dates[0].when.rest));
      if (head) {
        // Eine Zeile ohne Artikel ist der Kopf für die darunter, etwa „Kauf, 24.12.2026“ und dann die Artikel.
        if (dates.length === 1 && !row.dates.length) {
          head.leads = true;
          found.date ??= dates[0].when;
          if (!found.kinds.length) found.kinds = head.kinds;
          if (!found.states.length) found.states = head.states;
        }
      } else {
        const order = leaves.some((leaf) => /\border|bestell|kauf|purchase|transa[ck]tion/i.test(leaf.text));
        if (dates.length === 1 && (pure || group || order)) found.date ??= dates[0].when;
        if (!found.side && leaves.length <= 2) found.side = leaves.some(({ text }) => GAVE.test(text)) ? "gave" : leaves.some(({ text }) => GOT.test(text)) ? "got" : "";
        const words = leaves.filter((leaf) => !leaf.button && (group || (within && leaves.length === 1))).map((leaf) => leaf.text);
        if (!found.kinds.length) found.kinds = words.filter((text) => isKind(text) && !(isStatus(text) && kindOf(text) === "other"));
        if (!found.states.length) found.states = words.filter(isStatus);
      }
      if (found.date && !group) return found;
    }
    if (!within && steps > 2) break;
  }
  return found;
}

// ---------- Die ganze Liste

function kindWord(texts, usual) {
  const kinds = new Set(texts.map(kindOf).filter(Boolean));
  if (kinds.has("other")) return KINDS.other;
  if (kinds.size === 1) return KINDS[[...kinds][0]];
  if (texts.some((text) => SWAP.test(text))) return KINDS.swap;
  return texts.length ? KINDS.unknown : KINDS[usual] ?? "";
}

function stateWord(texts) {
  if (!texts.length) return "";
  const states = texts.map(isFinished);
  if (states.includes(false)) return texts.some((text) => /cancel|abgebroch|storn|refund|erstatt|fail|fehl|rever|expired|abgelaufen|declin|reject|abgelehnt|return|zurück|取消|退款|失败/i.test(text)) ? STATES.undone : STATES.open;
  return states.includes(true) ? STATES.done : STATES.unknown;
}

/** Der Tag des Geschäfts. Stehen mehrere da und sagt nichts, welcher gilt, ist er nur ungefähr bekannt. */
function dateOf(dates, kind) {
  const [fitting, named] = [dates.filter((date) => date.kind && KINDS[date.kind] === kind), dates.filter((date) => date.named)];
  const list = fitting.length ? fitting : named.length ? named : dates;
  if (new Set(list.map((date) => date.text.slice(0, 10))).size > 1) return { ...list[0], rough: MOST_DAYS_OFF };
  return list.find((date) => date.text.includes(":")) ?? list[0] ?? null;
}

/** Die Uhrzeit steht oft als eigenes Stück neben dem Tag. */
const withClock = (date, clock, now) => (date && clock && !date.rough && !date.text.includes(":") ? { ...date, text: findWhen(`${date.text} ${clock}`, now)?.text ?? date.text } : date);

/** Bezeichnungen der Beträge. Mehrere ohne Bezeichnung heißen "" und zählen nach ihrer Reihenfolge. */
function labelsOf(rows) {
  const amounts = rows.flatMap((row) => row.amounts);
  const named = [...new Set(amounts.map((amount) => amount.label))];
  if (named.length > 1 && named.length <= MOST_AMOUNTS && !named.includes("")) return { labels: named, byLabel: true };
  const most = Math.min(MOST_AMOUNTS, Math.max(...rows.map((row) => row.amounts.length)));
  return { labels: Array(most).fill(""), byLabel: false };
}

/** Genau das geht ans Programm, nichts sonst. */
const entryOf = ({ name, date, rough, amounts, fee, kind, status, count }) =>
  ({ name: clean(name).slice(0, 150), date, rough, amounts: amounts.map((amount) => amount.slice(0, 40)), fee: fee.slice(0, 40), kind, status, count });

/** { size, entries, labels, missed } oder { size, problem }. */
function readList(page, nodes, titles, list) {
  const rows = list.rows.map((row) => readRow(row, list.heads, page.now));
  const ways = Map.groupBy(rows.map((row) => row.names.find(({ item, leaf }) => item.firm && !item.guess && !leaf.image)?.leaf.way).filter(Boolean), (way) => way);
  const usualWay = [...ways].sort((a, b) => b[1].length - a[1].length)[0]?.[0];
  const read = rows.map((row) => ({ ...row, name: nameOf(row, usualWay) }));
  const named = read.filter((row) => row.name);
  const size = named.length;
  if (!size) return { size, problem: "nothing" };
  if (!named.some((row) => row.amounts.length)) return { size, problem: named.some((row) => row.dates.length) ? "unpriced" : "nothing" };

  const all = new Map(read.map((row) => [row.node, row]));
  const holders = new Set();
  for (const row of rows) for (let node = row.node.up; node && !holders.has(node); node = node.up) holders.add(node);
  const groups = named.map((row) => fromGroup(row, list, all, holders, page.now));
  const kindsOf = (row, i) => (row.kinds.length ? row.kinds : groups[i].kinds);
  const around = surroundings(page, nodes, titles, list);
  const typed = named.filter((row, i) => ["purchase", "sale"].includes(kindOf(kindsOf(row, i).join(" ")))).length * 2 >= size;
  const verdict = judge(around, page.title, typed);
  if (verdict !== "own") return { size, problem: verdict };
  if (named.filter((row, i) => row.dates.length || groups[i].date).length * 2 < size) return { size, problem: "undated" };

  const usual = pageKind(around);
  const { labels, byLabel } = labelsOf(named);
  // Gegeben und bekommen: Die Preise daneben hat niemand bezahlt.
  const sides = named.map((row, i) => (row.gave ? (row.got ? "both" : "gave") : row.got ? "got" : groups[i].side));
  const swaps = sides.includes("both") || (sides.includes("gave") && sides.includes("got"));
  const deals = named.map((row, i) => {
    const items = itemsIn(row);
    // Welcher Teil des Betrags zu welchem Artikel gehört, sagt die Seite dann nicht.
    const bundle = items.length > 1;
    const kind = swaps && sides[i] ? KINDS.swap : bundle ? KINDS.bundle : kindWord(kindsOf(row, i), usual);
    return {
      ...row, name: bundle ? items.join(", ") : row.name, kind, status: stateWord(row.states.length ? row.states : groups[i].states), date: withClock(dateOf(row.dates, kind) ?? groups[i].date, row.clock, page.now),
      amounts: labels.map((label, n) => (byLabel ? row.amounts.find((amount) => amount.label === label) : row.amounts[n])),
    };
  });
  if (deals.every((deal) => deal.kind === KINDS.swap)) return { size, problem: "swaps" };
  if (deals.flatMap((deal) => deal.amounts).every((amount) => !amount || amount.coin)) return { size, problem: "coins" };
  if (deals.every((deal) => deal.status === STATES.open)) return { size, problem: "offers" };

  // Nennen alle Jahreszahlen auf der Seite frühere Jahre, fehlt sie nur beim laufenden. Dann ist das Jahr eindeutig.
  const thisYear = String(new Date(page.now).getFullYear());
  const years = deals.map(({ date }) => (date && !date.yearless ? date.text.match(/\d{4}/)?.[0] : null)).filter(Boolean);
  const omitted = years.length > 0 && years.every((year) => year < thisYear);
  const { currency } = siteOf(page.host);
  const written = (amount) => {
    if (!amount) return "";
    if (amount.coin) return COIN.test(amount.text) ? amount.text : `${amount.text} Coins`;
    const signs = readAmount(amount.text)?.currencies ?? [];
    return signs.length > 1 && signs.includes(currency) ? `${amount.text} ${currency}` : amount.text;
  };
  return {
    size, labels, missed: read.filter((row) => !row.name && !row.leads && row.amounts.length).length,
    entries: deals.map(({ date, amounts, ...deal }) => entryOf({ ...deal, date: date?.text ?? "", rough: Math.min(MOST_DAYS_OFF, date?.rough || (date?.yearless && !(omitted && date.text.startsWith(thisYear)) ? 1 : 0)), amounts: amounts.map(written) })),
  };
}

/** Der wichtigste Grund zuerst, falls mehrere Listen auf der Seite nichts taugen. */
const PROBLEMS = ["swaps", "coins", "undated", "offers", "public", "unknown", "unpriced", "nothing"];

/**
 * Seite -> { entries, labels, missed, others, cut } oder { problem }. `labels` benennt die Beträge einer Zeile, `missed` zählt Zeilen
 * ohne erkennbaren Artikel, `others` Einträge aus weiteren Listen, die nicht dabei sind.
 */
export function readPage(page) {
  if (!page?.tree) return { problem: "nothing" };
  const nodes = prepare(page.tree);
  const titles = titlesOf(nodes, page.now);
  const read = (list) => ({ ...readList(page, nodes, titles, list), box: list.box });
  const tables = findTables(nodes).map(read);
  const sectionOf = (row) => {
    const text = titles.findLast(({ node }) => node.at < row.at)?.text ?? "";
    const { history, offers } = classOf(text);
    return [kindOf(text), PUBLIC.test(text) || RECENT.test(text), history, offers].join(" ");
  };
  const lists = [...tables, ...findCards(nodes, tables.filter((table) => table.size).map((table) => table.box), sectionOf, page.now).map(read)];
  const good = lists.filter((list) => list.entries).sort((a, b) => b.size - a.size);
  if (!good.length) return { problem: PROBLEMS.find((problem) => lists.some((list) => list.problem === problem)) ?? "nothing" };
  const labels = good[0].labels;
  const same = good.filter((list) => list.labels.join("|") === labels.join("|"));
  const entries = same.flatMap((list) => list.entries);
  const sum = (part, key) => part.reduce((total, list) => total + list[key], 0);
  return { entries: entries.slice(0, MOST_ENTRIES), labels, missed: sum(same, "missed"), others: sum(good.filter((list) => !same.includes(list)), "size"), cut: Boolean(page.cut) || entries.length > MOST_ENTRIES };
}
