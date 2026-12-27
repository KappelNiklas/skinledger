/** „Hat es sich gelohnt?“ unter Inventar: das eigene Geld in Skins neben demselben Geld im Welt-ETF, siehe worth.js. */
import { locale, t } from "./lib/i18n.js";
import { drawFlow } from "./lib/chart.js";
import { SOURCES } from "./lib/ledger.js";
import { inventorySeries } from "./lib/portfolio.js";
import { converter, dayToDate, priceAt, today } from "./lib/prices.js";
import { $, delta, el, eurAxis, num, showTooltip, tableParts, textRow, tile } from "./lib/ui.js";
import { store } from "./store.js";
import { pastSeries, waitingForPast } from "./view-past.js";
import { balances, floatMoves, investedLike, isWorldDue, keepWorld, monthEnds, ownFlows, verdict } from "./worth.js";

/** Ganze Euro, mehr gibt die Rechnung nicht her. */
const about = (cents) => eurAxis(100)(Math.round(cents / 100) * 100);
function difference(cents) {
  const node = delta(cents);
  node.lastChild.data = `${cents > 0 ? "+" : ""}${about(cents)}`;
  return node;
}
const monthName = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" });
const monthShort = new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" });

let state;
/** Kurse des Welt-ETFs: { tried, d, c }, `tried` ist der letzte Versuch. */
let world;
let loading = false;

/** Lädt erst, wenn jemand die Karte sieht, und höchstens einmal am Tag. Scheitert es, gilt der letzte Stand. */
async function refreshWorld() {
  if (loading || !navigator.onLine || !isWorldDue(world)) return;
  loading = true;
  const fresh = await native.worldIndex().catch(() => null);
  world = { ...keepWorld(world, fresh), tried: Date.now() };
  loading = false;
  await store.set({ world });
  renderWorth();
}

/** Rechnet beide Seiten für jeden Monat, der letzte Eintrag ist heute. */
function compare(flows) {
  const now = today();
  const { past } = state;
  // Fehlen ältere Teile des Inventarverlaufs, wären die Skins von damals zu wenig wert.
  const from = !past ? now : past.complete ? flows[0].day : Math.max(flows[0].day, past.first);
  const months = monthEnds(Math.min(from, now), now);
  const days = months.map((m) => m.day);
  const items = past ? pastSeries(days).map((point) => (point.day < past.first ? 0 : point.value)) : [];
  items[days.length - 1] = inventorySeries(state.items, state.prices, [now])[0].value;
  const toEur = converter(state.rates);
  const account = balances(floatMoves(state.entries, state.ledger.csfloat?.cash ?? []), days).map((cents, i) => (cents && toEur ? toEur(cents, days[i]) : 0));
  const etf = investedLike(flows, (day) => priceAt(world, day), days);
  return months.map((m, i) => {
    const date = dayToDate(m.day);
    return { ...m, label: monthShort.format(date).replace(".", ""), title: m.day === now ? t`Heute` : monthName.format(date), account: account[i], ...etf[i], skins: items[i] + account[i] + etf[i].extra };
  });
}

function notesFor(now, own) {
  const until = monthName.format(dayToDate(world.d.at(-1)));
  const notes = [
    own < 0
      ? t`Dein eigenes Geld sind Käufe bei Steam und eigene Einträge abzüglich Verkäufe, dazu Ein- und Auszahlungen bei CSFloat, unterm Strich ${about(-own)} mehr heraus als hinein. Jeder Betrag geht an seinem Tag auch in den ETF oder wieder heraus.`
      : t`Dein eigenes Geld sind Käufe bei Steam und eigene Einträge abzüglich Verkäufe, dazu Ein- und Auszahlungen bei CSFloat, zusammen ${about(own)}. Jeder Betrag geht an seinem Tag auch in den ETF oder wieder heraus.`,
    t`Bei den Skins zählt dein Inventar mit den heutigen Preisen auf CSFloat${now.account >= 50 ? t` und dein Guthaben dort, nach den Buchungen rund ${about(now.account)}` : ""}. Drops zählen mit, obwohl sie nichts gekostet haben.`,
    t`Steam-Guthaben zählt nicht. Verkaufst du etwas am Steam-Markt, gilt das Geld als zurückbekommen, auch wenn es bei Steam bleibt.`,
    t`Schlüssel, geöffnete Kisten und Pässe haben Geld gekostet und zählen deshalb mit, auch wenn nichts davon übrig ist.`,
  ];
  if (now.extra >= 50) notes.push(t`Du hast rund ${about(now.extra)} mehr herausgeholt, als der ETF bis dahin wert gewesen wäre. Er steht dann bei null, und dieser Betrag zählt bei den Skins dazu.`);
  notes.push(
    t`Der ETF ist nachgebildet: Aktienkurse aus acht großen Industrieländern, nach Börsenwert gewichtet und in Euro. Für Dividenden nach Kosten sind 2 % im Jahr angenommen. Ein echter Fonds kann um bis zu etwa 10 % davon abweichen, deshalb gilt ein kleinerer Abstand als ungefähr gleich. Bekannt sind Monatswerte bis ${until}, danach gilt der letzte.`,
    t`Was ein Verkauf heute kosten würde, auch an Steuern, ist auf keiner Seite abgezogen. Wie es weitergeht, sagt der Vergleich nicht.`);
  const lost = state.entries.filter((e) => e.eur === null).length + state.cash.filter((c) => c.eur === null).length;
  if (lost) notes.push(t`${num(lost)} Einträge fehlen, weil Betrag, Datum oder Euro-Kurs unklar ist.`);
  const open = SOURCES.filter((s) => state.ledger[s.id]?.error).map((s) => s.name);
  if (open.length) notes.push(t`Nicht vollständig geladen: ${open.join(", ")}. Der Vergleich kann deshalb falsch sein.`);
  return [...notes, t`Quellen: Weltbank (CC BY 4.0), OECD und EZB, von SkinLedger umgerechnet.`];
}

/** Warum der Vergleich noch nicht geht, sonst null. */
function reason() {
  const { csfloat } = state.ledger;
  if (csfloat?.entries?.length && !csfloat.cash) return t`Deine Einzahlungen bei CSFloat fehlen noch. Klicke auf „Aktualisieren“, dann geht der Vergleich.`;
  if (world?.d?.length) return null;
  return loading ? t`Die Aktienkurse werden geladen …` : t`Die Aktienkurse ließen sich noch nicht laden. SkinLedger versucht es später wieder.`;
}

function hover(month, x, y) {
  if (!month) return showTooltip(null);
  showTooltip(month.title, [
    { value: about(month.skins), label: t`Skins`, color: "line-series" },
    { value: about(month.etf), label: t`Welt-ETF`, color: "text" },
  ], x, y);
}

export function renderWorth() {
  const flows = ownFlows(state.entries, state.cash);
  const possible = Boolean(flows.length && state.items?.some((i) => state.prices[i.name]));
  $("worth").hidden = !possible;
  if (!possible || $("worth").closest("[hidden]")) return;
  refreshWorld().catch(console.error);
  const why = reason();
  $("worth-content").hidden = $("worth-legend").hidden = Boolean(why);
  if (why) return void ($("worth-lead").textContent = why);

  const months = compare(flows);
  const now = months.at(-1);
  const diff = Math.round((now.skins - now.etf) / 100) * 100;
  const lead = { same: t`Beides läuft ungefähr auf dasselbe hinaus.`, skins: t`Mit Skins stehst du besser da als mit einem Welt-ETF.`, etf: t`Mit einem Welt-ETF stündest du besser da.` }[verdict(now.skins, now.etf)];
  const loads = state.past && waitingForPast() ? t` Es laden noch Preise, die Zahlen können sich noch ändern.` : "";
  $("worth-lead").textContent = t`${lead} Verglichen wird dasselbe Geld an denselben Tagen.${loads}`;
  $("worth-tiles").replaceChildren(...[
    [t`In Skins heute`, t`rund ${about(now.skins)}`, now.extra >= 50 && t`darin ${about(now.extra)} schon herausgeholt`],
    [t`Im Welt-ETF heute`, t`rund ${about(now.etf)}`],
    [t`Unterschied`, difference(diff)],
  ].map(tile));

  // drawFlow kennt zwei Linien: die durchgezogene heißt dort „spent“, die gestrichelte „earned“.
  const enough = months.length > 1;
  $("worth-chart").hidden = $("worth-legend").hidden = $("worth-table").parentElement.hidden = !enough;
  if (enough) {
    drawFlow($("worth-chart"), {
      months: months.map((m) => ({ ...m, spent: m.skins, earned: m.etf })), format: about, formatAxis: eurAxis, onHover: hover,
      label: t`Wert der Skins und desselben Geldes im Welt-ETF am Ende jedes Monats, der ETF gestrichelt. Mit den Pfeiltasten durchgehen, alle Werte stehen auch in der Tabelle darunter.`,
    });
    $("worth-table").replaceChildren(el("table", {}, ...tableParts([t`Monat`, t`Skins`, t`Welt-ETF`], months.toReversed().map((m) => textRow([m.title, about(m.skins), about(m.etf)])))));
  }
  $("worth-notes").replaceChildren(...notesFor(now, flows.reduce((sum, f) => sum + f.cents, 0)).map((textContent) => el("li", { textContent })));
}

export function initWorth(shared, saved) {
  state = shared;
  world = saved ?? null;
}
