import { plural, t } from "./lib/i18n.js";
import { ALL_SOURCES, MANUAL, analyze, monthlyFlow, toCsv } from "./lib/ledger.js";
import { cardName } from "./lib/cards.js";
import { drawChart, drawFlow } from "./lib/chart.js";
import { SALE_FEE } from "./lib/csfloat.js";
import { bar, barPart } from "./lib/result.js";
import { lookFinder, shopItem, symbolOf } from "./lib/item-look.js";
import { searcher } from "./lib/search.js";
import { $, el, eur, eurAxis, formatDay, itemImage, money, num, radioGroup, shareText, showTooltip, signed, swatch, tableParts, textRow } from "./lib/ui.js";
import { entryLink, editEntry, placeOf } from "./view-entry.js";

const KIND = { purchase: t`Kauf`, sale: t`Verkauf`, refund: t`Erstattung` };
/** Die Richtung zeigt ein Pfeil, denn Rot und Grün stehen in der App für Verlust und Gewinn. */
const KIND_ARROW = { purchase: "↓", sale: "↑", refund: "↩" };
const PAGE = 50;
const sum = (o) => ALL_SOURCES.reduce((total, s) => total + o[s.id], 0);

const view = { period: "all", shown: PAGE, listed: [] };
let state;
let setMode;
let setEntriesView;
let findLook;
/** Skins, zu denen `findLook` gehört. Mit neuen Daten kommt immer auch eine neue Liste. */
let looksFrom = null;

const isManual = (e) => e.source === MANUAL.id;
/** Eigene Einträge stehen nur da, wenn es welche gibt. */
const shownSources = () => ALL_SOURCES.filter((s) => s !== MANUAL || state.manual.length);
const current = () => analyze(state.entries, view.period, new Date(), state.cash);

function renderPeriods() {
  const years = [...new Set(state.entries.filter((e) => e.date).map((e) => e.date.getFullYear()))].sort((a, b) => b - a);
  const options = [["all", t`Gesamt`], ["12m", t`Letzte 12 Monate`], ...years.map((y) => [String(y), String(y)])];
  if (!options.some(([v]) => v === view.period)) view.period = "all";
  $("period").replaceChildren(...options.map(([value, textContent]) => el("option", { value, textContent, selected: value === view.period })));
}

/** Quelle mit eigenem Geld und Käufen. Was nicht aus eigenem Geld kam, haben Verkaufserlöse bezahlt. */
function sourceRow(a, { id, name }, scale, known, note) {
  const [spent, own] = [Math.round(a.spent[id]), Math.round(a.own[id])];
  const total = sum(a.spent);
  const part = Math.min(spent, Math.max(0, own));
  const reused = spent - part;
  const row = el("li", {},
    el("div", { className: "result-line" },
      el("h4", {}, name, el("small", { textContent: spent > 0 ? t`${shareText(spent / total)} aller Käufe` : t`keine Käufe` })),
      el("p", { className: "result-gain" }, el("b", { textContent: known ? eur(own) : "?" }), el("small", {}, ...(known && part ? [el("i", { className: "own" })] : []), t`eigenes Geld`))),
    ...(spent > 0 ? [
      bar(known ? [...(part ? [barPart("own", part, scale)] : []), ...(reused ? [barPart("reused", reused, scale)] : [])] : [barPart("reused", spent, scale)]),
      el("div", { className: "result-line" },
        el("span", {}, `${t`Käufe`} `, el("b", { textContent: eur(spent) })),
        ...(known && reused ? [el("span", {}, el("i"), `${t`aus Verkaufserlösen bezahlt`} `, el("b", { textContent: eur(reused) }))] : [])),
    ] : []),
    ...(note ? [el("p", { className: "sub", textContent: note })] : []));
  row.style.setProperty("--source", `var(--${id})`);
  return row;
}

function renderFigures(a) {
  $("total").textContent = eur(a.totalOwn);
  $("total-word").textContent = t`${eur(a.totalOwn / a.months)} pro Monat`;
  const moves = plural(a.deposits, "Einzahlung", "Einzahlungen") + (a.withdrawals ? ` ${t`abzüglich ${plural(a.withdrawals, "Auszahlung", "Auszahlungen")}`}` : "");
  const known = Boolean(state.ledger.csfloat?.cash);
  const note = state.ledger.csfloat?.note;
  const plus = (id) => (a.earned[id] > a.spent[id] ? t`Deine Verkäufe brachten nach Gebühren ${eur(a.earned[id])}, mehr als die Käufe kosteten.` : "");
  const sources = shownSources();
  const how = {
    market: plus("market"), manual: plus("manual"),
    csfloat: known ? t`${moves}, ohne Einzahlungsgebühren.` : note ? `${note} ${t`Benutzt du CSFloat nicht, musst du nichts tun.`}` : t`Einzahlungen noch nicht geladen, sie fehlen in der Summe.`,
  };
  const scale = Math.max(1, ...sources.map((s) => a.spent[s.id]));
  $("origin").replaceChildren(...sources.map((s) => sourceRow(a, s, scale, s.id !== "csfloat" || known, how[s.id])));
  const tiles = [
    [t`Alle Käufe zusammen (${num(a.purchases)})`, eur(a.totalSpent)],
  ];
  if (state.mode === "both") tiles.push([t`Alle Verkäufe nach Gebühren (${num(a.sales)})`, eur(a.totalEarned)]);
  $("tiles").replaceChildren(...tiles.map(([label, value]) =>
    el("div", {}, el("dt", { textContent: label }), el("dd", { textContent: value }))));
}

function hover(bucket, x, y) {
  if (!bucket) return showTooltip(null);
  const lines = (values, label) => [
    { value: eur(sum(values)), label },
    ...ALL_SOURCES.filter((s) => Math.round(values[s.id])).map((s) => ({ value: eur(values[s.id]), label: s.name, color: s.id })),
  ];
  showTooltip(bucket.title, [...lines(bucket.spent, t`Käufe`), ...(state.mode === "both" ? lines(bucket.earned, t`Verkäufe`) : [])], x, y);
}

function renderChart(a) {
  const both = state.mode === "both";
  const unit = a.yearly ? t`Jahr` : t`Monat`;
  const sources = shownSources();
  $("chart-title").textContent = a.yearly
    ? (both ? t`Käufe und Verkäufe pro Jahr` : t`Käufe pro Jahr`)
    : (both ? t`Käufe und Verkäufe pro Monat` : t`Käufe pro Monat`);
  $("chart-legend").replaceChildren(...sources.map((s) => el("li", {}, swatch(s.id), s.name)));
  drawChart($("chart"), {
    buckets: a.buckets, sources, showEarned: both, yearly: a.yearly, format: eur, formatAxis: eurAxis, onHover: hover,
    label: `${$("chart-title").textContent}.${both ? ` ${t`Käufe zeigen nach oben, Verkäufe nach unten.`}` : ""} ${t`Mit den Pfeiltasten durchgehen, alle Werte stehen auch in der Tabelle darunter.`}`,
  });
  const head = [unit, ...sources.map((s) => s.name), t`Käufe gesamt`, ...(both ? [t`Verkäufe`] : [])];
  $("chart-table").replaceChildren(el("table", {}, ...tableParts(head, [...a.buckets].reverse().map((b) =>
    textRow([b.title, ...sources.map((s) => eur(b.spent[s.id])), eur(sum(b.spent)), ...(both ? [eur(sum(b.earned))] : [])])))));
}

function hoverFlow(month, x, y) {
  if (!month) return showTooltip(null);
  showTooltip(month.title, [
    { value: eur(month.spent), label: t`Ausgaben`, color: "line-series" },
    { value: eur(month.earned), label: t`Einnahmen`, color: "text" },
    { value: signed(month.earned - month.spent), label: t`Differenz` },
  ], x, y);
}

/** Immer Monate und immer beide Linien, egal was oben bei der Ansicht gewählt ist. */
function renderFlow() {
  const months = monthlyFlow(state.entries, view.period, new Date(), state.cash);
  drawFlow($("flow"), {
    months, format: eur, formatAxis: eurAxis, onHover: hoverFlow,
    label: t`Ausgaben und Einnahmen pro Monat als Linien, Einnahmen gestrichelt. Mit den Pfeiltasten durchgehen, alle Werte stehen auch in der Tabelle darunter.`,
  });
  $("flow-table").replaceChildren(el("table", {}, ...tableParts([t`Monat`, t`Ausgaben`, t`Einnahmen`, t`Differenz`], [...months].reverse().map((m) =>
    textRow([`${m.label} ${m.year}`, eur(m.spent), eur(m.earned), signed(m.earned - m.spent)])))));
}

/** Bilder aus allem, was gespeichert ist. Der Inventarverlauf kennt auch Schlüssel und Pässe. */
function collectLooks() {
  const { market, csfloat } = state.ledger;
  const named = (icons, colors) => Object.entries(icons ?? {}).map(([name, icon]) => ({ name, icon, color: colors?.[name] }));
  return lookFinder([
    state.items ?? [], state.skins, named(csfloat?.icons, csfloat?.colors), named(market?.icons, market?.colors),
    Object.entries(state.looks).map(([name, look]) => ({ name, ...look })),
  ]);
}

const itemOf = (e) => (e.source === "shop" ? shopItem(e.name) : { name: e.name, count: e.count ?? 1 });
const amountText = (e) => (e.kind === "purchase" ? "" : "+") + eur(e.eur);
/** Woher ein Eintrag stammt. Eingetragene Orte können lang sein. */
const origin = (e) => [swatch(e.source), el("span", { className: "place", title: placeOf(e), textContent: placeOf(e) })];
/** Betrag in der Währung des Geschäfts. Beim Datei-Import steht er in `original`. */
function originalAmount(e) {
  const { cents, currency } = e.original ?? e;
  return currency === "EUR" ? [] : [el("small", { textContent: money(cents, currency) })];
}

function entryImage(e, size) {
  const { name } = itemOf(e);
  const look = findLook(name);
  // Nur Doppler haben ein eigenes Bild am Eintrag, denn unter einem Namen gibt es mehrere.
  return itemImage(e.icon ?? look?.icon, size, look?.color, symbolOf(name));
}

function entryRow(e) {
  return el("tr", {},
    el("td", { textContent: formatDay(e.date) }),
    el("td", { className: "wrap" }, el("span", { className: "entry" }, entryImage(e, 128), isManual(e) ? entryLink(e, e.count > 1 ? `${num(e.count)}× ${e.name}` : e.name) : el("span", { textContent: e.name }))),
    el("td", {}, ...origin(e)),
    el("td", {}, el("span", { textContent: KIND_ARROW[e.kind], ariaHidden: "true" }), ` ${KIND[e.kind]}`),
    el("td", { textContent: amountText(e) }, ...originalAmount(e)));
}

function entryCard(e) {
  const { name, count } = itemOf(e);
  const card = isManual(e) ? el("button", { type: "button", className: "card", title: t`Eintrag ändern` }) : el("div", { className: "card" });
  if (isManual(e)) card.addEventListener("click", () => editEntry(e.id));
  card.append(
    entryImage(e, 256),
    ...(count > 1 ? [el("span", { className: "badge", textContent: `${num(count)}×` })] : []),
    el("span", { className: `badge trade ${e.kind}` }, el("span", { textContent: KIND_ARROW[e.kind], ariaHidden: "true" }), ` ${KIND[e.kind]}`),
    cardName(name),
    el("span", { className: "entry-amount" }, el("b", { textContent: amountText(e) }), ...originalAmount(e)),
    el("span", { className: "entry-origin" }, el("span", { textContent: formatDay(e.date) }), el("span", {}, ...origin(e))));
  return el("li", {}, card);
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
    (!match || match(e.place ? `${e.name} ${e.place}` : e.name)));
  visible.sort($("sort").value === "amount" ? (x, y) => y.eur - x.eur : (x, y) => y.time - x.time);
  view.listed = visible;
  const spent = visible.reduce((s, e) => s + (e.kind === "purchase" ? e.eur : e.kind === "refund" ? -e.eur : 0), 0);
  const earned = visible.reduce((s, e) => s + (e.kind === "sale" ? e.eur : 0), 0);
  $("list-summary").textContent = visible.length
    ? `${plural(visible.length, "Eintrag", "Einträge")}, ${t`Käufe`} ${eur(spent)}${state.mode === "both" ? `, ${t`Verkäufe`} ${eur(earned)}` : ""}`
    : t`Keine Einträge gefunden.`;
  $("csv").disabled = !visible.length;
  const tiles = state.entriesView === "tiles";
  const shown = visible.slice(0, view.shown);
  $("list-box").hidden = tiles || !shown.length;
  $("list-cards").hidden = !tiles;
  $("list").replaceChildren(...(tiles ? [] : tableParts([t`Datum`, t`Artikel`, t`Quelle`, t`Art`, t`Betrag`], shown.map(entryRow))));
  $("list-cards").replaceChildren(...(tiles ? shown.map(entryCard) : []));
  if (!tiles) keepTableRoles($("list"));
  $("more").hidden = visible.length <= view.shown;
}

function renderNotes() {
  const notes = [];
  const unusable = state.entries.filter((e) => e.eur === null).length;
  if (unusable) notes.push(t`${num(unusable)} Einträge fehlen in allen Summen, weil Betrag, Datum oder Euro-Kurs unklar ist.`);
  const float = state.ledger.csfloat;
  if (float?.open) notes.push(t`${num(float.open)} offene CSFloat-Trades zählen erst, wenn sie abgeschlossen sind.`);
  const lost = state.cash.filter((c) => c.eur === null).length;
  if (lost) notes.push(t`${num(lost)} CSFloat-Einzahlungen fehlen, weil Datum oder Euro-Kurs unklar ist.`);
  if (float?.unknownTypes?.length) notes.push(t`Unbekannte CSFloat-Buchungen, nicht eingerechnet: ${float.unknownTypes.join(", ")}.`);
  const gross = state.entries.filter((e) => e.gross).length;
  if (gross) notes.push(t`Bei ${num(gross)} CSFloat-Verkäufen fehlt die Gutschrift, dort sind ${shareText(SALE_FEE)} Gebühr geschätzt.`);
  const taxed = state.entries.filter((e) => e.taxed).length;
  if (taxed) notes.push(t`Bei ${num(taxed)} Marktkäufen weist Steam eine Steuer gesondert aus. Sie ist mitgezählt.`);
  $("notes").replaceChildren(...notes.map((textContent) => el("li", { textContent })));
}

export function renderSpending() {
  renderPeriods();
  setMode(state.mode);
  setEntriesView(state.entriesView);
  if (looksFrom !== state.skins) findLook = collectLooks();
  looksFrom = state.skins;
  const a = current();
  renderFigures(a);
  renderChart(a);
  renderFlow();
  renderList(a);
  renderNotes();
}

export function initSpending(shared, saveChoice) {
  state = shared;
  $("source").replaceChildren(el("option", { value: "", textContent: t`Alle Quellen` }),
    ...ALL_SOURCES.map((s) => el("option", { value: s.id, textContent: s.name })));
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
