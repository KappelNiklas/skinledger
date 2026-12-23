import { countBy, dateRange, describeShape } from "./util.js";
import { realEvents, rewinder } from "./stock.js";

// Beschreibt für die Diagnose, wie Steam den Inventarverlauf liefert. Artikelnamen,
// Handelspartner, Beträge und IDs dürfen dabei nie herauskommen.

function kindOf(name) {
  const kinds = [[/^Sticker/, "Sticker"], [/^(Sealed )?Graffiti/, "Graffiti"], [/^Charm/, "Anhänger"], [/^Patch/, "Aufnäher"], [/^Music Kit/, "Musik"],
    [/Key$/, "Schlüssel"], [/Storage Unit|Name Tag|Pass|Coin|Medal|Badge/, "Zubehör"], [/Case|Capsule|Package|Terminal/, "Behälter"], [/ \| /, "Skin"]];
  return kinds.find(([test]) => test.test(name))?.[1] ?? "anderes";
}

function sumByKind(counts) {
  const out = {};
  for (const [name, count] of counts) out[kindOf(name)] = (out[kindOf(name)] ?? 0) + count;
  return out;
}

const top = (counts, max) => Object.fromEntries(Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, max));
const signed = ({ change, context }) => `${change > 0 ? "+" : "-"}${/^\d{1,2}$/.test(context) ? context : "?"}`;

/**
 * Was der Verlauf in den zwölf Tagen nach einem bekannten Kauf oder Verkauf zum selben Artikel
 * zeigt, etwa "You traded with • +16 Tag 0 > Traded +2 Tag 7".
 */
function followTrades(ledger, events) {
  const oldest = events.at(-1)?.time ?? Infinity;
  const report = {};
  for (const source of ["market", "csfloat"]) {
    for (const kind of ["purchase", "sale"]) {
      const known = (ledger?.[source]?.entries ?? []).filter((e) => e.kind === kind && e.time > oldest);
      if (!known.length) continue;
      const paths = known.map((trade) => events.toReversed()
        .filter((e) => e.time > trade.time - 1.5 * 36e5 && e.time < trade.time + 12 * 864e5)
        .flatMap((e) => e.items.filter((i) => i.name === trade.name).map((i) => `${e.about} ${signed(i)} Tag ${Math.max(0, Math.floor((e.time - trade.time) / 864e5))}`))
        .slice(0, 4).join(" > ") || "nichts");
      report[`${source} ${kind}`] = { known: known.length, paths: top(countBy(paths, (p) => p), 8) };
    }
  }
  return report;
}

/** Sammelt beim Laden den Aufbau der Seiten. */
export function historyShape() {
  const classes = {};
  const attributes = new Set();
  const variables = new Set();
  const rowsPerPage = [];
  const responses = [];
  return {
    add({ html = "", descriptions, ...rest }, events) {
      rowsPerPage.push(events.length);
      const doc = new DOMParser().parseFromString(html, "text/html");
      for (const row of doc.querySelectorAll(".tradehistoryrow")) {
        for (const node of [row, ...row.querySelectorAll("*")]) {
          for (const name of node.classList) if (/^[a-z_-]{1,40}$/i.test(name)) classes[name] = (classes[name] ?? 0) + 1;
          for (const name of node.getAttributeNames()) if (/^data-[a-z-]+$/.test(name)) attributes.add(name);
        }
      }
      if (rowsPerPage.length === 1) for (const [name] of html.matchAll(/\bg_\w+(?=\s*=)/g)) variables.add(name);
      else responses.push({ ...rest, withDescriptions: Boolean(descriptions) });
    },
    report: () => ({ pages: rowsPerPage.length, rowsPerPage: rowsPerPage.slice(0, 8), classes: top(classes, 40), attributes: [...attributes], variables: [...variables], response: describeShape(responses) }),
  };
}

/** `stock` ist das heutige Inventar als { Name: Anzahl }, `ledger` sind die gespeicherten Käufe. */
export function historyReport(history, { stock, protectedMissing, ledger }) {
  const items = history.flatMap((e) => e.items);
  const texts = {};
  for (const e of history) {
    const text = (texts[e.about] ??= { n: 0, items: {} });
    text.n++;
    for (const item of e.items) text.items[signed(item)] = (text.items[signed(item)] ?? 0) + Math.abs(item.change);
  }
  const { events, released } = realEvents(history);
  const back = stock && rewinder(stock, events);
  const atStart = back?.to(-Infinity);
  return {
    oldest: dateRange(history.map((e) => ({ date: new Date(e.time) }))).oldest?.toISOString().slice(0, 7) ?? null,
    outOfOrder: history.filter((e, i) => i && e.time > history[i - 1].time).length,
    items: items.length, withName: items.filter((i) => i.name).length, withoutSign: items.filter((i) => !i.change).length,
    texts: Object.fromEntries(Object.entries(texts).sort((a, b) => b[1].n - a[1].n).slice(0, 40)),
    released,
    check: back && { today: sumByKind(Object.entries(stock)), missing: sumByKind(Object.entries(back.short)), leftAtStart: sumByKind(atStart), protectedMissing },
    trades: followTrades(ledger, history),
  };
}
