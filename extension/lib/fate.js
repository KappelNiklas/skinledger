import { t } from "./i18n.js";
import { realEvents } from "./stock.js";

// Liest aus dem Inventarverlauf, woher Artikel kamen und was aus ihnen wurde. Grundlage sind Steams
// englische Ereignistexte (ItemHistory_… in csgo_english.txt), so wie maskText sie stehen lässt.

const DAY = 864e5;
const STICKS = /^(?:Sticker|Patch|Charm) \|/;
/** Behälter und ihre Schlüssel, aber nicht „AK-47 | Case Hardened“. */
const CONTAINER = /^[^|]*\b(?:Case|Capsule|Package|Pack|Box|Terminal)\b/;
const isSkin = (name) => / \| /.test(name) && !STICKS.test(name);

/** Bei diesen Ereignissen kommt etwas zurück, das schon einmal da war. */
const RETURNED = /returned to you|^removed listing/i;
const ROLLED_BACK = /rolled back|undid/i;

/** Woher ein Zugang stammt. Die Reihenfolge zählt. */
const ORIGINS = [
  [/^(?:You purchased|You bought|Received from the Community Market)/i, "market"],
  [/^Unlocked a container/i, "opened"],
  [/^Crafted/i, "tradeup"],
  [/^Purchased from the store/i, "shop"],
  [/^Purchased from/i, "terminal"],
  [/\bdrop\b/i, "drop"],
  [/\bgift\b/i, "gift"],
  [/^(?:You traded with|Traded\b)/i, "trade"],
  [/^(?:Earned|Mission reward|Received by)/i, "reward"],
];

/** Was ein Abgang bedeutet. null heißt: kein Abgang, die Waffe hat zum Beispiel nur einen Sticker bekommen. */
const LOSSES = [
  [/^(?:Crafted|Used in Trade)/i, () => "tradeup"],
  [/^(?:Unlocked a container|Used to unlock|Container unlocked)/i, () => "opened"],
  [/^Sticker applied/i, (name) => (STICKS.test(name) ? "applied" : null)],
  [/^Name Tag applied/i, (name) => (name === "Name Tag" ? "applied" : null)],
  [/^(?:Sticker|Name Tag) removed/i, () => null],
  [/^Moved to Storage/i, () => "storage"],
  [/^(?:You listed|Listed on|Created listing)/i, () => "listed"],
  [/^(?:You sold|Sold on)/i, () => "sold"],
  [/^(?:You traded with|Traded\b)/i, (name, gained) => (gained.length ? "swapped" : "given")],
  [/\bas Gift/i, () => "given"],
  [/^(?:You deleted|Deleted|Destroyed)/i, () => "deleted"],
  [/^(?:Unsealed|Swapped|Used to swap|Expired)/i, () => "used"],
];

/** Sagt der Text nichts, verrät oft die Zusammensetzung, was es war. */
function shapeOf(gained, lost) {
  if (gained.length && lost.some((i) => CONTAINER.test(i.name))) return "opened";
  const total = lost.reduce((sum, i) => sum - i.change, 0);
  return [5, 10].includes(total) && gained.length === 1 && lost.every((i) => isSkin(i.name)) ? "tradeup" : null;
}

function guessLoss(name, about, items, shape) {
  if (shape) return shape;
  if (STICKS.test(name) && items.some((i) => i.change > 0 && i.name && !STICKS.test(i.name))) return "applied";
  return /^Used\b/i.test(about) ? "used" : "unclear";
}

/** Nimmt das letzte Stück mit einem dieser Gründe wieder heraus und liefert es. */
function undo(list, kinds) {
  const at = list?.findLastIndex((piece) => kinds.includes(piece.kind)) ?? -1;
  return at >= 0 ? list.splice(at, 1)[0] : null;
}

/** Woher etwas bei diesem Ereignis kam: "opened", "tradeup", "drop" und so weiter. */
export const originOf = (about, gained, gone) => ORIGINS.find(([test]) => test.test(about))?.[1] ?? shapeOf(gained, gone) ?? "unclear";

/**
 * Jedes Stück, das kam oder ging, einzeln und älteste zuerst: { got, lost }, beides Map(Name -> Stücke).
 * `got`: { name, time, kind, other, event }, `other` nennt die Kiste, `event` ist die Stelle im
 * Verlauf. `lost` hat zusätzlich `sure`, dort nennt `other`, was aus der Kiste oder dem Trade-Up kam.
 * `stored`: Map(Name -> [{ event, change }]) mit allem, was in Lagereinheiten ging oder zurückkam.
 */
export function itemMoves(history) {
  const got = new Map();
  const lost = new Map();
  const stored = new Map();
  if (!history?.events?.length) return { got, lost, stored };
  const store = (name, event, change) => stored.set(name, [...(stored.get(name) ?? []), { event, change }]);
  const add = (map, count, piece) => map.set(piece.name, [...(map.get(piece.name) ?? []), ...Array(count).fill(piece)]);
  // Ohne die doppelten Einträge am Ende des Handelsschutzes, siehe realEvents.
  const real = realEvents(history.events).events;
  for (let i = real.length - 1; i >= 0; i--) {
    const { time, items } = real[i];
    const { about, items: raw } = history.events[i];
    const gained = items.filter((item) => item.change > 0);
    const gone = items.filter((item) => item.change < 0);
    const shape = shapeOf(gained, gone);
    const origin = originOf(about, gained, gone);
    const box = origin === "opened" ? gone.find((item) => !/\bKey$/.test(item.name))?.name ?? null : null;
    for (const { name, change } of gained) {
      let count = change;
      const back = RETURNED.test(about) ? ["listed"] : ROLLED_BACK.test(about) ? ["given", "swapped"] : origin === "unclear" ? ["storage"] : [];
      for (let piece; count && back.length && (piece = undo(lost.get(name), back)); count--) {
        if (piece.kind === "storage") store(name, i, 1);
      }
      if (count && !RETURNED.test(about) && !ROLLED_BACK.test(about)) add(got, count, { name, time, kind: origin, other: box, event: i });
    }
    const rule = LOSSES.find(([test]) => test.test(about))?.[1];
    for (const { name, change } of gone) {
      if (ROLLED_BACK.test(about)) {
        for (let n = change; n < 0; n++) undo(got.get(name), ["trade"]);
        continue;
      }
      const kind = rule ? rule(name, gained) : guessLoss(name, about, raw, shape);
      const result = ["opened", "tradeup"].includes(kind) && gained.length === 1 ? gained[0].name : null;
      // Der Verkauf folgt auf ein Angebot, das Stück ging aber nur einmal weg.
      if (kind === "sold") for (let n = change; n < 0; n++) undo(lost.get(name), ["listed"]);
      if (kind === "storage") store(name, i, change);
      if (kind) add(lost, -change, { name, time, kind, sure: Boolean(rule), other: result, event: i });
    }
  }
  return { got, lost, stored };
}

/** Welche Zu- und Abgänge zu einem Geschäft passen, die wahrscheinlichste Art zuerst. */
const BOUGHT_AS = { market: ["market", "unclear"], csfloat: ["trade", "unclear"], manual: ["trade", "unclear"] };
const SOLD_AS = { market: ["sold", "listed", "unclear"], csfloat: ["given", "swapped", "unclear"], manual: ["given", "swapped", "unclear"] };

/** Findet zu jedem Geschäft den zeitlich nächsten Zu- oder Abgang, der dazu passt: seine Stelle in `pieces`, sonst -1. */
function match(pieces, trades, kindsOf) {
  const used = new Set();
  return trades.map((trade) => {
    for (const kind of kindsOf[trade.source] ?? []) {
      let best = -1;
      pieces.forEach((piece, i) => {
        if (!used.has(i) && piece.kind === kind && (best < 0 || Math.abs(piece.time - trade.time) < Math.abs(pieces[best].time - trade.time))) best = i;
      });
      if (best < 0) continue;
      used.add(best);
      return best;
    }
    return -1;
  });
}
export const matchBuys = (pieces, buys) => match(pieces, buys, BOUGHT_AS);
export const matchSales = (pieces, sales) => match(pieces, sales, SOLD_AS);

const without = (pieces, places) => {
  const used = new Set(places);
  return pieces.filter((_, i) => !used.has(i));
};

/**
 * Zugänge, die nicht als Kauf bekannt sind. Marktkäufe stehen vollständig unter den Käufen. Was selbst
 * eingetragen ist, kam wie bei CSFloat als Trade: Der Kauf ersetzt ihn, sonst zählte das Stück doppelt.
 */
export const notBought = (pieces = [], buys) =>
  without(pieces, matchBuys(pieces, buys)).filter((piece) => piece.kind !== "market");

/** Abgänge, die nicht als Verkauf bekannt sind. */
export const notSold = (pieces = [], sales) => without(pieces, matchSales(pieces, sales));

/** Eingelagertes und Angebotenes kann zurückgekommen und erst danach verbraucht worden sein. */
const RANK = { listed: 1, unclear: 2, storage: 3 };

/**
 * Verteilt die Abgänge `lost` auf Gruppen verschwundener Stücke, `sizes` nennt ihre Größen.
 * Ergebnis je Gruppe: [{ kind, count, sure }], das Häufigste zuerst. Steam nennt keine einzelnen
 * Exemplare. Kommen mehrere Gründe in Frage, ist deshalb keiner davon sicher.
 */
export function fatesOf(lost, sizes, since = -Infinity) {
  const total = sizes.reduce((a, b) => a + b, 0);
  const usable = lost.filter((piece) => piece.time >= since - DAY)
    .sort((a, b) => (RANK[a.kind] ?? 0) - (RANK[b.kind] ?? 0) || a.time - b.time);
  const several = new Set(usable.map((piece) => piece.kind)).size > 1;
  const open = several && (usable.length > total || sizes.filter(Boolean).length > 1);
  return sizes.map((size) => {
    const fates = new Map();
    for (let i = 0; i < size; i++) {
      const { kind, sure } = usable.shift() ?? { kind: "unclear", sure: false };
      const fate = fates.get(kind) ?? { kind, count: 0, sure: !open };
      fate.count++;
      fate.sure &&= sure;
      fates.set(kind, fate);
    }
    return [...fates.values()].sort((a, b) => b.count - a.count);
  });
}

/** So geht weg, was auf einer anderen Seite oder an Freunde verkauft wird. Den Steam-Markt lädt SkinLedger selbst. */
const MAYBE_SOLD = ["given", "swapped", "unclear"];
/** Ob unter den verschwundenen Stücken eines Postens ein Verkauf sein kann, den niemand eingetragen hat. */
export const maybeSold = ({ status, fates }) => status === "gone" && fates.some(({ kind }) => MAYBE_SOLD.includes(kind));
/** Wann das nächste davon wegging, null wenn der Verlauf es nicht verrät. Ein Verkauf gilt immer für das älteste. */
export const goneTime = (lost) => lost.find(({ kind }) => MAYBE_SOLD.includes(kind))?.time ?? null;

/** [kurz für das Schild, ausführlich] */
const FATES = {
  tradeup: [t`Trade-Up`, t`im Trade-Up verwendet`],
  opened: [t`Geöffnet`, t`geöffnet`],
  applied: [t`Angebracht`, t`angebracht`],
  swapped: [t`Weggetauscht`, t`weggetauscht`],
  given: [t`Abgegeben`, t`per Trade abgegeben`],
  storage: [t`Eingelagert`, t`in eine Lagereinheit gelegt`],
  listed: [t`Am Markt`, t`am Steam-Markt angeboten`],
  sold: [t`Verkauft`, t`am Steam-Markt verkauft`],
  deleted: [t`Gelöscht`, t`gelöscht`],
  used: [t`Verbraucht`, t`verbraucht`],
  unclear: [t`Nicht mehr da`, t`Verbleib unklar`],
};
const wordsFor = (kind, name) => (kind === "opened" && /\bKey$/.test(name) ? [t`Verbraucht`, t`zum Öffnen verbraucht`] : FATES[kind]);
const capital = (text) => text[0].toUpperCase() + text.slice(1);

export const fateBadge = (fates, name) => (fates?.length === 1 ? wordsFor(fates[0].kind, name)[0] : FATES.unclear[0]);

/** „Im Trade-Up verwendet“ oder „3× geöffnet, 1× vermutlich weggetauscht“. */
export const fateText = (fates, name) => capital((fates?.length ? fates : [{ kind: "unclear", count: 1, sure: false }])
  .map(({ kind, count, sure }, _, all) => `${all.length > 1 ? `${count}× ` : ""}${sure || kind === "unclear" ? "" : `${t`vermutlich`} `}${wordsFor(kind, name)[1]}`).join(", "));

export const ORIGIN_NAMES = {
  opened: t`Kisteninhalt`, drop: t`Drop`, reward: t`Belohnung`, tradeup: t`Trade-Up`, trade: t`Ertauscht`,
  gift: t`Geschenk`, shop: t`Steam-Shop`, terminal: t`Terminal`, unclear: t`Unbekannt`,
};

export function originText(got) {
  const kinds = [...new Set((got ?? []).map((piece) => piece.kind))];
  return kinds.length > 1 ? t`Verschieden` : ORIGIN_NAMES[kinds[0]] ?? null;
}
