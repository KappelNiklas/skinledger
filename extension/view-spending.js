import { SOURCES, analyze, toCsv } from "./lib/ledger.js";
import { drawChart } from "./lib/chart.js";
import { lookFinder, shopItem, symbolOf } from "./lib/item-look.js";
import { searcher } from "./lib/search.js";
import { $, el, eur, eurAxis, formatDay, itemImage, money, num, radioGroup, showTooltip, splitName, swatch, tableParts, textRow } from "./lib/ui.js";

const NAMES = Object.fromEntries(SOURCES.map((s) => [s.id, s.name]));
const KIND = { purchase: "Kauf", sale: "Verkauf", refund: "Erstattung" };
/** Die Richtung zeigt ein Pfeil, denn Rot und Grün stehen in der App für Verlust und Gewinn. */
const KIND_ARROW = { purchase: "↓", sale: "↑", refund: "↩" };
const PAGE = 50;
const sum = (o) => SOURCES.reduce((total, s) => total + o[s.id], 0);

const view = { period: "all", shown: PAGE, listed: [] };
let state;
let setMode;
let setEntriesView;
let findLook;

const current = () => analyze(state.entries, view.period, new Date(), state.cash);

function renderPeriods() {
  const years = [...new Set(state.entries.filter((e) => e.date).map((e) => e.date.getFullYear()))].sort((a, b) => b - a);
  const options = [["all", "Gesamt"], ["12m", "Letzte 12 Monate"], ...years.map((y) => [String(y), String(y)])];
  if (!options.some(([v]) => v === view.period)) view.period = "all";
  $("period").replaceChildren(...options.map(([value, textContent]) => el("option", { value, textContent, selected: value === view.period })));
}

function renderFigures(a) {
  $("total").textContent = eur(a.totalOwn);
  const minus = (id) => (Math.round(a.earned[id]) ? `Käufe ${eur(a.spent[id])} minus Verkäufe ${eur(a.earned[id])}` : `Käufe ${eur(a.spent[id])}`);
  const count = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;
  const moves = [count(a.deposits, "Einzahlung", "Einzahlungen"), ...(a.withdrawals ? [`abzüglich ${count(a.withdrawals, "Auszahlung", "Auszahlungen")}`] : [])].join(" ");
  const known = Boolean(state.ledger.csfloat?.cash);
  const how = { market: minus("market"), shop: minus("shop"), csfloat: known ? `${moves}, ohne Einzahlungsgebühren` : "Einzahlungen noch nicht geladen, fehlen in der Summe" };
  $("origin").replaceChildren(el("tbody", {}, ...SOURCES.map((s) => el("tr", {},
    el("td", {}, s.name, el("small", { textContent: how[s.id] })),
    el("td", { textContent: s.id === "csfloat" && !known ? "?" : eur(a.own[s.id]) })))));
  const tiles = [
    ["Eigenes Geld pro Monat", eur(a.totalOwn / a.months)],
    [`Alle Käufe zusammen (${num(a.purchases)})`, eur(a.totalSpent)],
  ];
  if (state.mode === "both") tiles.push([`Alle Verkäufe nach Gebühren (${num(a.sales)})`, eur(a.totalEarned)]);
  $("tiles").replaceChildren(...tiles.map(([label, value]) =>
    el("div", {}, el("dt", { textContent: label }), el("dd", { textContent: value }))));
}

function renderSplit(a) {
  const total = SOURCES.reduce((t, s) => t + Math.max(0, a.spent[s.id]), 0);
  const share = (s) => (total ? Math.max(0, a.spent[s.id]) / total : 0);
  const percent = (s) => `${Math.round(share(s) * 100)} %`;
  $("split").replaceChildren(...SOURCES.filter((s) => share(s) > 0).map((s) => {
    const part = el("div", { textContent: share(s) >= 0.14 ? percent(s) : "", title: `${s.name}: ${eur(a.spent[s.id])}, ${percent(s)}` });
    part.style.flex = `${share(s)} 1 0`;
    part.style.background = `var(--${s.id})`;
    return part;
  }));
  $("split").hidden = !total;
  $("split").setAttribute("aria-label", SOURCES.map((s) => `${s.name} ${eur(a.spent[s.id])}, ${percent(s)}`).join("; "));
  $("split-legend").replaceChildren(...SOURCES.map((s) =>
    el("li", {}, swatch(s.id), s.name, el("b", { textContent: eur(a.spent[s.id]) }))));
}

function hover(bucket, x, y) {
  if (!bucket) return showTooltip(null);
  const lines = (values, label) => [
    { value: eur(sum(values)), label },
    ...SOURCES.filter((s) => Math.round(values[s.id])).map((s) => ({ value: eur(values[s.id]), label: s.name, color: s.id })),
  ];
  showTooltip(bucket.title, [...lines(bucket.spent, "Käufe"), ...(state.mode === "both" ? lines(bucket.earned, "Verkäufe") : [])], x, y);
}

function renderChart(a) {
  const both = state.mode === "both";
  const unit = a.yearly ? "Jahr" : "Monat";
  $("chart-title").textContent = both ? `Käufe und Verkäufe pro ${unit}` : `Käufe pro ${unit}`;
  $("chart-legend").replaceChildren(...SOURCES.map((s) => el("li", {}, swatch(s.id), s.name)));
  drawChart($("chart"), {
    buckets: a.buckets, sources: SOURCES, showEarned: both, yearly: a.yearly, format: eur, formatAxis: eurAxis, onHover: hover,
    label: `${$("chart-title").textContent}.${both ? " Käufe zeigen nach oben, Verkäufe nach unten." : ""} Mit den Pfeiltasten durchgehen, alle Werte stehen auch in der Tabelle darunter.`,
  });
  const head = [unit, ...SOURCES.map((s) => s.name), "Käufe gesamt", ...(both ? ["Verkäufe"] : [])];
  $("chart-table").replaceChildren(el("table", {}, ...tableParts(head, [...a.buckets].reverse().map((b) =>
    textRow([b.title, ...SOURCES.map((s) => eur(b.spent[s.id])), eur(sum(b.spent)), ...(both ? [eur(sum(b.earned))] : [])])))));
}

/** Bilder aus allem, was gespeichert ist. Der Inventarverlauf kennt auch Schlüssel und Pässe. */
function collectLooks() {
  const { market, csfloat } = state.ledger;
  const named = (icons, colors) => Object.entries(icons ?? {}).map(([name, icon]) => ({ name, icon, color: colors?.[name] }));
  return lookFinder([
    state.inventory?.items ?? [], state.skins, named(csfloat?.icons, csfloat?.colors), named(market?.icons, market?.colors),
    Object.entries(state.history?.looks ?? {}).map(([name, look]) => ({ name, ...look })),
  ]);
}

const itemOf = (e) => (e.source === "shop" ? shopItem(e.name) : { name: e.name, count: 1 });
const amountText = (e) => (e.kind === "purchase" ? "" : "+") + eur(e.eur);
const originalAmount = (e) => (e.currency === "EUR" ? [] : [el("small", { textContent: money(e.cents, e.currency) })]);

function entryImage(e, size) {
  const { name } = itemOf(e);
  const look = findLook(name);
  return itemImage(look?.icon, size, look?.color, symbolOf(name));
}

function entryRow(e) {
  return el("tr", {},
    el("td", { textContent: formatDay(e.date) }),
    el("td", { className: "wrap" }, el("span", { className: "entry" }, entryImage(e, 128), el("span", { textContent: e.name }))),
    el("td", { textContent: NAMES[e.source] }),
    el("td", { textContent: KIND[e.kind] }),
    el("td", { textContent: amountText(e) }, ...originalAmount(e)));
}

function entryCard(e) {
  const { name, count } = itemOf(e);
  const { kind, title, detail } = splitName(name);
  return el("li", {}, el("div", { className: "card" },
    entryImage(e, 256),
    ...(count > 1 ? [el("span", { className: "badge", textContent: `${num(count)}×` })] : []),
    el("span", { className: `badge trade ${e.kind}` }, el("span", { textContent: KIND_ARROW[e.kind], ariaHidden: "true" }), ` ${KIND[e.kind]}`),
    el("span", { className: "card-name" }, el("span", { className: "kind", textContent: kind }), el("strong", { textContent: title }), el("span", { className: "kind", textContent: detail || "\u00a0" })),
    el("span", { className: "entry-amount" }, el("b", { textContent: amountText(e) }), ...originalAmount(e)),
    el("span", { className: "entry-origin" }, el("span", { textContent: formatDay(e.date) }), el("span", {}, swatch(e.source), NAMES[e.source]))));
}

/** Auf schmalen Bildschirmen ordnet CSS die Zellen neu an, ohne Rollen wäre es dann keine Tabelle mehr. */
function keepTableRoles(table) {
  const roles = { thead: "rowgroup", tbody: "rowgroup", tr: "row", th: "columnheader", td: "cell" };
  table.role = "table";
  for (const [tag, role] of Object.entries(roles)) for (const node of table.querySelectorAll(tag)) node.role = role;
}

function renderList(a) {
  const match = searcher($("search").value);
  const source = $("source").value;
  const visible = a.entries.filter((e) =>
    (state.mode === "both" || e.kind !== "sale") && (!source || e.source === source) &&
    (!match || match(e.name)));
  visible.sort($("sort").value === "amount" ? (x, y) => y.eur - x.eur : (x, y) => y.time - x.time);
  view.listed = visible;
  const spent = visible.reduce((s, e) => s + (e.kind === "purchase" ? e.eur : e.kind === "refund" ? -e.eur : 0), 0);
  const earned = visible.reduce((s, e) => s + (e.kind === "sale" ? e.eur : 0), 0);
  $("list-summary").textContent = visible.length
    ? `${num(visible.length)} ${visible.length === 1 ? "Eintrag" : "Einträge"}, Käufe ${eur(spent)}${state.mode === "both" ? `, Verkäufe ${eur(earned)}` : ""}`
    : "Keine Einträge gefunden.";
  $("csv").disabled = !visible.length;
  const tiles = state.entriesView === "tiles";
  const shown = visible.slice(0, view.shown);
  $("list-box").hidden = tiles || !shown.length;
  $("list-cards").hidden = !tiles;
  $("list").replaceChildren(...(tiles ? [] : tableParts(["Datum", "Artikel", "Quelle", "Art", "Betrag"], shown.map(entryRow))));
  $("list-cards").replaceChildren(...(tiles ? shown.map(entryCard) : []));
  if (!tiles) keepTableRoles($("list"));
  $("more").hidden = visible.length <= view.shown;
}

function renderNotes() {
  const notes = [];
  const unusable = state.entries.filter((e) => e.eur === null).length;
  if (unusable) notes.push(`${num(unusable)} Einträge fehlen in allen Summen, weil Betrag, Datum oder Euro-Kurs unklar ist.`);
  const float = state.ledger.csfloat;
  if (float?.open) notes.push(`${num(float.open)} offene CSFloat-Trades zählen erst, wenn sie abgeschlossen sind.`);
  const lost = state.cash.filter((c) => c.eur === null).length;
  if (lost) notes.push(`${num(lost)} CSFloat-Einzahlungen fehlen, weil Datum oder Euro-Kurs unklar ist.`);
  if (float?.unknownTypes?.length) notes.push(`Unbekannte CSFloat-Buchungen, nicht eingerechnet: ${float.unknownTypes.join(", ")}.`);
  const gross = state.entries.filter((e) => e.gross).length;
  if (gross) notes.push(`Bei ${num(gross)} CSFloat-Verkäufen fehlt die Gebühr, dort zählt der volle Verkaufspreis.`);
  const taxed = state.entries.filter((e) => e.taxed).length;
  if (taxed) notes.push(`Bei ${num(taxed)} Marktkäufen weist Steam eine Steuer gesondert aus. Sie ist mitgezählt.`);
  $("notes").replaceChildren(...notes.map((textContent) => el("li", { textContent })));
}

export function renderSpending() {
  renderPeriods();
  setMode(state.mode);
  setEntriesView(state.entriesView);
  findLook = collectLooks();
  const a = current();
  renderFigures(a);
  renderSplit(a);
  renderChart(a);
  renderList(a);
  renderNotes();
}

export function initSpending(shared, saveChoice) {
  state = shared;
  $("source").replaceChildren(el("option", { value: "", textContent: "Alle Quellen" }),
    ...SOURCES.map((s) => el("option", { value: s.id, textContent: s.name })));
  setMode = radioGroup("mode", (mode) => {
    state.mode = mode;
    view.shown = PAGE;
    renderSpending();
    saveChoice();
  });
  setEntriesView = radioGroup("entries-view", (entriesView) => {
    state.entriesView = entriesView;
    renderList(current());
    saveChoice();
  });
  $("period").addEventListener("change", (e) => {
    view.period = e.target.value;
    view.shown = PAGE;
    renderSpending();
  });
  for (const id of ["search", "source", "sort"]) {
    $(id).addEventListener("input", () => {
      view.shown = PAGE;
      renderList(current());
    });
  }
  $("more").addEventListener("click", () => {
    view.shown += PAGE;
    renderList(current());
  });
  $("csv").addEventListener("click", () => {
    const url = URL.createObjectURL(new Blob([toCsv(view.listed)], { type: "text/csv;charset=utf-8" }));
    el("a", { href: url, download: "skinledger.csv" }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  });
}
