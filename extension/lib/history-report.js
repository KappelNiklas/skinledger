import { countBy, dateRange, describeShape } from "./util.js";
import { rewind } from "./stock.js";

// Beschreibt für die Diagnose, wie Steam den Inventarverlauf liefert. Artikelnamen,
// Handelspartner, Beträge und IDs dürfen dabei nie herauskommen.

/** Nur diese Wörter bleiben in Ereignistexten stehen. Alles andere könnte ein Name sein. */
const WORDS = new Set(`
a an and are as at back because been by for from had has have in into is it its no not of off on onto or other out over
that the their them they this to up was were when which with without you your
item items container containers unlocked unlock opened open purchased purchase bought buy sold sell sale listed listing listings
community market steam store shop game games in-game ingame counter-strike cs valve server support
trade traded trades trading offer offers exchange exchanged swapped swap
hold held cancelled canceled cancellation cancel expired expire expiration returned return returns received receive
gift gifted given gave got get gets drop dropped drops earned earn new rank level leveled leveling awarded award awards reward rewards rewarded
used use uses using consumed consume crafted craft crafting contract recycled
sticker stickers patch patches charm charms keychain graffiti spray sealed unsealed applied apply removed remove scraped scrape attached attach detached detach
name tag tags renamed rename named nametag stattrak swap tool music kit
storage unit units casket moved move moves deposited deposit withdrawn withdraw stored placed put taken retrieved
deleted delete destroyed destroy lost discarded deployed created create added add
mission missions operation operations pass passes coin coins star stars redeemed redeem activated activate armory credit credits
restored restore restoration rolled rollback reversed reverse reversal reverted revert protection protected escrow delivered delivery deliver
upgraded upgrade graduated completed complete collection collections weapon weapons case cases key keys souvenir package packages viewer
wallet free weekly daily bonus terminal inspected inspect changed change transaction transactions pending failed
ein eine einen einem einer eines der die das den dem des und oder von vom aus auf an am in im ins für mit zu zum zur durch bei beim
sie ihr ihre ihren ihrem ihrer dein deine deinen deinem deiner du haben hat wurde wurden ist sind war nicht wieder zurück neu neuer neue neuen
gegenstand gegenstände gegenständen artikel behälter kiste kisten schlüssel geöffnet öffnen freigeschaltet gekauft kauf verkauft verkauf angeboten angebot angebote
communitymarkt markt spiel handel gehandelt getauscht tausch handelsangebot abgebrochen storniert abgelaufen zurückgegeben zurückgezogen erhalten
geschenk geschenkt verschenkt bekommen verdient rang stufe aufgestiegen belohnung belohnungen verwendet benutzt verbraucht hergestellt
aufkleber angebracht entfernt abgekratzt namensschild umbenannt lagereinheit verschoben eingelagert entnommen gelöscht gelöschte
operationspass mission münze sterne eingelöst aktiviert wiederhergestellt rückgängig gemacht rückgabe handelsschutz geschützt zugestellt hinzugefügt sammlung
`.trim().split(/\s+/));

/** "You traded with <a>Name</a>." -> "You traded with •" */
export function maskText(node) {
  if (!node) return "(ohne Text)";
  const copy = node.cloneNode(true);
  copy.querySelectorAll("a").forEach((link) => link.replaceWith(" • "));
  const words = copy.textContent.match(/[\p{L}\p{N}’'-]+|•/gu) ?? [];
  return words.map((w) => (WORDS.has(w.toLowerCase()) ? w : "•")).join(" ").replace(/•(?: •)+/g, "•") || "(leer)";
}

const pattern = (value) => value.replace(/\d/g, "9").replace(/\p{L}/gu, "a") || "(leer)";

function kindOf(name) {
  const kinds = [[/^Sticker/, "Sticker"], [/^(Sealed )?Graffiti/, "Graffiti"], [/^Charm/, "Anhänger"], [/^Patch/, "Aufnäher"], [/^Music Kit/, "Musik"],
    [/Key$/, "Schlüssel"], [/Storage Unit|Name Tag|Pass|Coin|Medal|Badge/, "Zubehör"], [/Case|Capsule|Package|Terminal/, "Behälter"], [/ \| /, "Skin"]];
  return kinds.find(([test]) => test.test(name))?.[1] ?? "anderes";
}

function sumByKind(counts) {
  const out = {};
  for (const [name, count] of Object.entries(counts)) out[kindOf(name)] = (out[kindOf(name)] ?? 0) + count;
  return out;
}

const top = (counts, max) => Object.fromEntries(Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, max));

/** Findet bekannte Käufe und Verkäufe im Verlauf wieder und zeigt, um wie viele Stunden die Uhrzeiten abweichen. */
function compareTrades(ledger, events) {
  const oldest = Math.min(...events.map((e) => e.time ?? Infinity));
  const report = {};
  for (const source of ["market", "csfloat"]) {
    for (const kind of ["purchase", "sale"]) {
      const known = (ledger?.[source]?.entries ?? []).filter((e) => e.kind === kind && e.time > oldest);
      if (!known.length) continue;
      const sign = kind === "purchase" ? 1 : -1;
      const gaps = known.map((trade) => events
        .filter((e) => e.time && e.items.some((i) => i.name === trade.name && Math.sign(i.change) === sign))
        .map((e) => (e.time - trade.time) / 36e5)
        .sort((a, b) => Math.abs(a) - Math.abs(b))[0]);
      const label = (hours) => (hours === undefined ? "nie" : Math.abs(hours) < 24 ? `${Math.round(hours * 2) / 2} h` : Math.abs(hours) < 240 ? "1 bis 10 Tage" : "über 10 Tage");
      report[`${source} ${kind}`] = { known: known.length, gaps: top(countBy(gaps, label), 14) };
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
    add({ html = "", descriptions, ...rest }, rows) {
      rowsPerPage.push(rows.length);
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
export function historyReport(events, { stock, protectedMissing, ledger }) {
  const items = events.flatMap((e) => e.items);
  const texts = {};
  for (const e of events) {
    const text = (texts[maskText(e.about)] ??= { n: 0, plus: 0, minus: 0 });
    text.n++;
    for (const { change } of e.items) text[change > 0 ? "plus" : "minus"] += Math.abs(change);
  }
  const back = stock && rewind(stock, events);
  return {
    oldest: dateRange(events.map((e) => ({ date: e.time && new Date(e.time) }))).oldest?.toISOString().slice(0, 7) ?? null,
    dates: countBy(events, (e) => pattern(e.dateText)), clocks: countBy(events, (e) => pattern(e.clockText)),
    withDate: events.filter((e) => e.time).length,
    outOfOrder: events.filter((e, i) => i && e.time > events[i - 1].time).length,
    items: items.length, withName: items.filter((i) => i.name).length, withoutSign: items.filter((i) => !i.change).length,
    eventsWithoutItems: events.filter((e) => !e.items.length).length,
    apps: countBy(items, (i) => i.appid),
    texts: Object.fromEntries(Object.entries(texts).sort((a, b) => b[1].n - a[1].n).slice(0, 40)),
    rewind: back && { today: sumByKind(stock), missing: sumByKind(back.short), leftAtStart: sumByKind(back.counts), protectedMissing },
    trades: compareTrades(ledger, events),
  };
}
