import { dayToDate, priceAt, today } from "./lib/prices.js";
import { changeOf, gainOf, inventorySeries, sampleDays, totals } from "./lib/portfolio.js";
import { gainText, searchText, showCards, showNothing, showText } from "./lib/cards.js";
import { drawLine, sparkline } from "./lib/chart.js";
import { searcher } from "./lib/search.js";
import { $, delta, el, eur, eurAxis, formatDay, itemImage, num, radioGroup, showTooltip, splitName, tableParts, textRow, tile } from "./lib/ui.js";
import { initFound, renderFound } from "./view-found.js";
import { initPast, pastDay, pastSeries, renderPast, showDay, waitingForPast } from "./view-past.js";

const SOURCE = { market: "Steam-Markt", csfloat: "CSFloat" };
const RANGE_TEXT = { 30: "in einem Monat", 91: "in 3 Monaten", 182: "in 6 Monaten", 365: "in einem Jahr", 1095: "in 3 Jahren", max: "seit Beginn" };
const STATUS = { all: "Alle", owned: "Im Inventar", sold: "Verkauft", gone: "Nicht mehr da" };
const PAGE = 48;
const MOVERS = 5;

const view = { inventoryRange: "365", inventoryMode: "real", status: "all", shown: PAGE, lot: null, detailRange: "buy" };
let state;
let onOpen;
let setInventoryRange;
let setInventoryMode;
let setStatus;
let setDetailRange;

const seriesOf = (skin) => state.prices[skin.name];
const priceNow = (skin) => priceAt(seriesOf(skin), today());
/** null heißt: Verlauf noch nicht geladen. Danach entscheidet, ob es einen Preis gibt. */
const isLoading = (name) => !state.rawPrices[name];

/** Ein Wert pro Monat, der letzte des Monats, neueste zuerst. */
function monthTable(host, points, label) {
  const months = new Map();
  for (const p of points) months.set(dayToDate(p.day).toISOString().slice(0, 7), p);
  host.replaceChildren(el("table", {}, ...tableParts(["Tag", label],
    [...months.values()].reverse().map((p) => textRow([formatDay(dayToDate(p.day)), eur(p.value)])))));
}

// ---------- Inventar

/** "real": was das Inventar an jedem Tag enthielt und wert war. "same": die heutigen Artikel. */
const inventoryMode = () => (state.past ? view.inventoryMode : "same");

function renderInventoryChart(items, range) {
  const now = today();
  const real = inventoryMode() === "real";
  const wanted = now - Number(range);
  // Vor dem ersten Eintrag gab es kein Inventar. Ein Tag Vorlauf, damit immer eine Linie entsteht.
  const from = real ? Math.min(Math.max(wanted, state.past.first), now - 1) : wanted;
  const span = from > wanted ? `seit ${formatDay(dayToDate(from))}` : RANGE_TEXT[range];
  const days = sampleDays(from, now);
  const points = real ? pastSeries(days) : inventorySeries(items, state.prices, days);
  const [start, end] = [points[0].value, points.at(-1).value];
  $("inventory-total").textContent = eur(end);
  $("inventory-delta").replaceChildren(
    delta(end - start, real || !start ? null : end / start - 1, { chip: true }), ` ${span}${real ? ", mit Käufen und Verkäufen" : ""}`);
  const what = real ? "Wert deines Inventars an jedem Tag" : "Wert deiner heutigen Artikel";
  drawLine($("inventory-chart"), {
    points, formatAxis: eurAxis, height: 280,
    label: `${what}, ${span} von ${eur(start)} auf ${eur(end)}. Mit den Pfeiltasten durchgehen${state.past ? ", Enter zeigt das Inventar des Tages" : ""}, Monatswerte stehen in der Tabelle darunter.`,
    onHover: (p, x, y) => (p ? showTooltip(formatDay(dayToDate(p.day)), [{ value: eur(p.value), label: real ? "Wert" : "Wert der heutigen Artikel" }], x, y) : showTooltip(null)),
    ...(state.past ? { picked: pastDay(), onPick: pickDay } : {}),
  });
  $("inventory-explain").textContent = real
    ? "Zeigt, was an jedem Tag wirklich in deinem Inventar lag. Klicke auf einen Tag oder wähle unten ein Datum, um die Skins von damals zu sehen."
    : "Zeigt, was die Artikel, die du heute besitzt, früher wert waren. Käufe und Verkäufe verändern die Linie deshalb nicht, nur die Preise.";
  monthTable($("inventory-table"), points, "Wert");
}

function pickDay(day) {
  showDay(day);
  renderInventory();
  $("past").scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

function gainTile(label, diff, cost, count) {
  return [label, count ? delta(diff, cost ? diff / cost : 0) : "–", count ? `${num(count)} Stück, gekauft für ${eur(cost)}` : "kein Kauf bekannt"];
}

function renderInventoryTiles(items, priced) {
  const sum = totals(state.skins, state.prices);
  const top = priced.map((i) => ({ name: i.name, price: priceAt(state.prices[i.name], today()) })).sort((a, b) => b.price - a.price)[0];
  $("inventory-tiles").replaceChildren(...[
    gainTile("Ergebnis seit Kauf", sum.open, sum.openCost, sum.held),
    ["Artikel", num(items.reduce((n, i) => n + i.count, 0)), `${num(items.length)} verschiedene`],
    ...(top ? [["Wertvollster Artikel", eur(top.price), top.name]] : []),
  ].map(tile));
}

function renderMovers(range) {
  const moves = state.skins.filter((s) => s.owned)
    .map((skin) => ({ skin, change: changeOf(seriesOf(skin), Number(range)) }))
    .filter((m) => m.change)
    .map((m) => ({ ...m, total: m.change.diff * m.skin.owned }))
    .sort((a, b) => b.total - a.total);
  const list = (rows, empty) => (rows.length ? rows.map(({ skin, change, total }) => {
    const each = eur(change.current);
    const button = el("button", { type: "button", className: "mover" }, itemImage(skin.icon, 128, skin.color),
      el("span", { className: "name" }, skin.name, el("small", { textContent: skin.owned > 1 ? `${num(skin.owned)} Stück, je ${each}` : each })),
      delta(total, change.ratio));
    button.addEventListener("click", () => openLot(skin.lots[0], { 182: "365", 1095: "max" }[range] ?? range));
    return el("li", {}, button);
  }) : [el("li", { className: "sub", textContent: empty })]);
  $("winners").replaceChildren(...list(moves.filter((m) => Math.round(m.total) > 0).slice(0, MOVERS), "In diesem Zeitraum ist nichts gestiegen."));
  $("losers").replaceChildren(...list(moves.filter((m) => Math.round(m.total) < 0).reverse().slice(0, MOVERS), "In diesem Zeitraum ist nichts gefallen."));
}

export function renderInventory() {
  const items = state.inventory?.items;
  const searchable = Boolean(items?.length || state.past);
  const match = searchable ? searcher($("inventory-search").value) : null;
  $("inventory-finder").hidden = !searchable;
  $("inventory-found").hidden = !match;
  $("inventory-empty").hidden = Boolean(items?.length || match);
  $("inventory-content").hidden = !items?.length || Boolean(match);
  $("inventory-ranges").hidden = !items?.length;
  $("inventory-ranges").classList.remove("away");
  $("found-scopes").hidden = true;
  if (match) {
    $("past").hidden = true;
    renderFound(match);
    // Der Zeitraum gilt nur fürs Diagramm. Sein Platz bleibt, damit das Suchfeld beim Tippen nicht springt.
    $("inventory-ranges").hidden ||= !$("found-scopes").hidden;
    $("inventory-ranges").classList.add("away");
    return;
  }
  renderPast();
  if (!items?.length) {
    $("inventory-reason").textContent = state.inventory?.error
      ?? (items ? "In deinem Inventar liegt nichts, was sich verkaufen lässt." : "Klicke auf „Aktualisieren“, dann holt SkinLedger dein Inventar von Steam.");
    return;
  }
  const range = view.inventoryRange;
  setInventoryRange(range);
  const priced = items.filter((i) => state.prices[i.name]);
  const real = inventoryMode() === "real";
  const waiting = items.filter((i) => isLoading(i.name)).length;
  const [open, all] = real ? [waitingForPast(), state.past.looks.size] : [waiting, items.length];
  $("inventory-label").textContent = `Wert deines Inventars auf CSFloat${open ? `, Verlauf für ${num(all - open)} von ${num(all)} Artikeln geladen` : ""}`;
  $("inventory-modes").hidden = !state.past;
  setInventoryMode(inventoryMode());
  if (priced.length) {
    renderInventoryChart(items, range);
  } else {
    $("inventory-total").textContent = "…";
    $("inventory-delta").textContent = waiting ? "Die Preise werden noch geladen." : "CSFloat kennt für keinen dieser Artikel einen Preis.";
    $("inventory-chart").replaceChildren();
    $("inventory-table").replaceChildren();
  }
  renderInventoryTiles(items, priced);
  renderMovers(range);

  const notes = [];
  const none = items.filter((i) => !isLoading(i.name) && !state.prices[i.name]).length;
  if (none) notes.push(`Ohne Preis auf CSFloat und deshalb nicht im Wert enthalten: ${num(none)} von ${num(items.length)} Artikeln.`);
  if (state.inventory.protectedMissing) notes.push("Artikel, die nach einem Trade noch geschützt sind, hat Steam nicht geliefert. Sie fehlen hier.");
  $("inventory-notes").replaceChildren(...notes.map((textContent) => el("li", { textContent })));
}

// ---------- Skins

function statusText({ status, count }) {
  const times = count > 1 ? `${num(count)}× ` : "";
  const text = { owned: "Im Inventar", sold: "Verkauft", gone: "Nicht mehr da", unknown: "Gekauft" }[status];
  return times + (times && status === "owned" ? "im Inventar" : times && status === "sold" ? "verkauft" : times && status === "gone" ? "nicht mehr da" : text);
}

const badge = (lot) => el("span", { className: `badge ${lot.status}`, textContent: statusText(lot) });
const firstDay = (lot) => (lot.buys.length ? today(lot.buys[0].date.getTime()) : null);

function pairs(lot, price) {
  const today = price !== null ? eur(price) : isLoading(lot.skin.name) ? "lädt …" : "kein Preis";
  return [
    ["Gekauft", lot.paid === null ? "–" : eur(lot.paid)],
    ...(lot.status === "sold" ? [["Verkauft", eur(lot.soldFor)]] : []),
    ["Heute", today],
  ];
}

function skinCard({ lot, price, gain }) {
  const { skin } = lot;
  const { kind, title, detail } = splitName(skin.name);
  const series = seriesOf(skin);
  const from = Math.min(firstDay(lot) ?? today() - 365, today() - 30);
  const values = series?.d.length > 1 ? sampleDays(from, today(), 60).map((day) => priceAt(series, day)) : [];
  const move = values.length ? Math.round(values.at(-1) - values[0]) : 0;
  const footer = lot.status === "gone"
    ? el("span", { className: "gain flat", textContent: "Kein Verkauf gefunden" })
    : gainText(gain);
  const button = el("button", { type: "button", className: "card" },
    itemImage(skin.icon, 256, skin.color),
    badge(lot),
    el("span", { className: "card-name" }, el("span", { className: "kind", textContent: kind }), el("strong", { textContent: title }), el("span", { className: "kind", textContent: detail || "\u00a0" })),
    sparkline(values, move > 0 ? "up" : move < 0 ? "down" : "flat"),
    el("span", { className: "pairs" }, ...pairs(lot, price).map(([label, value]) => el("span", {}, el("small", { textContent: label }), " ", el("b", { textContent: value })))),
    footer);
  button.addEventListener("click", () => openLot(lot, "buy"));
  return el("li", {}, button);
}

/** Käufe ohne geladenes Inventar stehen mit unter „Nicht mehr da“. */
const hasStatus = (lot, status) => status === "all" || lot.status === status || (status === "gone" && lot.status === "unknown");

/** Leere Ansicht der Suche. Gibt es Treffer unter einem anderen Status, führt ein Knopf dorthin. */
function nothingInSkins(found) {
  const query = $("skin-search").value.trim();
  const others = ["owned", "sold", "gone"].map((status) => [status, found.filter((lot) => hasStatus(lot, status)).length]).filter(([, count]) => count);
  if (!others.length) {
    return { title: `Nichts gefunden zu „${query}“`, text: "Hier stehen alle Artikel, die du gekauft hast oder besitzt. Prüfe die Schreibweise oder such mit weniger Wörtern." };
  }
  return {
    title: `Nichts unter „${STATUS[view.status]}“`,
    text: `Zu „${query}“ gibt es aber Treffer unter ${others.map(([status]) => `„${STATUS[status]}“`).join(" und ")}.`,
    actions: others.map(([status, count]) => [`${STATUS[status]} (${num(count)})`, () => showStatus(status)]),
  };
}

function showStatus(status) {
  view.status = status;
  view.shown = PAGE;
  renderSkins();
}

export function renderSkins() {
  setStatus(view.status);
  const sum = totals(state.skins, state.prices);
  $("skin-totals").replaceChildren(...[
    gainTile("Ergebnis aus Verkäufen", sum.realized, sum.realizedCost, sum.sold),
    gainTile("Ergebnis im Inventar", sum.open, sum.openCost, sum.held),
    gainTile("Zusammen", sum.realized + sum.open, sum.realizedCost + sum.openCost, sum.sold + sum.held),
  ].map(tile));

  const match = searcher($("skin-search").value);
  const found = state.skins.filter((s) => !match || match(searchText(s.name))).flatMap((s) => s.lots);
  const rows = found.filter((lot) => hasStatus(lot, view.status))
    .map((lot) => ({ lot, price: priceNow(lot.skin), gain: gainOf(lot, priceNow(lot.skin)) }));
  const byName = (a, b) => a.lot.skin.name.localeCompare(b.lot.skin.name, "de");
  const order = {
    price: (a, b) => (b.price ?? -1) - (a.price ?? -1),
    // Posten ohne bekannten Gewinn stehen immer am Ende.
    up: (a, b) => !a.gain - !b.gain || (b.gain?.diff ?? 0) - (a.gain?.diff ?? 0),
    down: (a, b) => !a.gain - !b.gain || (a.gain?.diff ?? 0) - (b.gain?.diff ?? 0),
    recent: (a, b) => b.lot.last - a.lot.last,
    name: byName,
  }[$("skin-sort").value];
  rows.sort((a, b) => order(a, b) || byName(a, b));
  // Die Ergebnisse gelten für alle Skins. Bei der Suche machen sie den Treffern Platz.
  $("skin-totals").hidden = Boolean(match);
  const count = new Set(rows.map((r) => r.lot.skin)).size;
  showText($("skin-found"), match ? `${num(count)} Artikel gefunden${rows.length > count ? `, auf ${num(rows.length)} Karten nach Status getrennt` : ""}.` : "");
  $("skin-summary").textContent = rows.length
    ? "Preise gelten pro Stück, „Heute“ ist der Preis auf CSFloat. Verkäufe sind nach Gebühren gerechnet."
    : match ? "" : "Keine Skins gefunden.";
  showNothing($("skin-nothing"), $("skin-search"), match && !rows.length ? nothingInSkins(found) : null);
  showCards($("skin-list"), rows.slice(0, view.shown).map(skinCard));
  $("skin-more").hidden = rows.length <= view.shown;
}

// ---------- Einzelner Skin

function renderDetailChart(lot, series, range) {
  const { skin } = lot;
  const now = today();
  // Direkt nach dem Kauf wäre der Verlauf nur ein Punkt, etwas Vorlauf macht ihn lesbar.
  const wanted = { buy: Math.min((firstDay(lot) ?? now) - 7, now - 30), max: series.d[0] }[range] ?? now - Number(range);
  const points = sampleDays(Math.max(series.d[0], wanted), now, 500).map((day) => ({ day, value: priceAt(series, day) }));
  if (points.length < 2) points.unshift({ day: now - 1, value: points[0].value });
  const [start, end] = [points[0].value, points.at(-1).value];
  const text = range === "buy" ? "am Markt seit deinem Kauf" : `am Markt ${RANGE_TEXT[range]}`;
  // Die Linie beginnt etwas vor dem Kauf, verglichen wird mit dem Kauftag selbst.
  const before = range === "buy" ? priceAt(series, firstDay(lot)) : start;
  $("skin-delta").replaceChildren(delta(end - before, before ? end / before - 1 : 0, { chip: true }), ` ${text}`);
  const markers = [...skin.buys, ...skin.sales].map((e) => ({ day: today(e.date.getTime()), kind: e.kind, value: e.eur, entry: e }));
  drawLine($("skin-chart"), {
    points, markers, formatAxis: eurAxis, height: 230,
    reference: range === "buy" ? lot.paid : undefined,
    label: `CSFloat-Preis von ${skin.name}, ${text}. Mit den Pfeiltasten durchgehen, Monatswerte stehen in der Tabelle darunter.`,
    onHover: (p, x, y, at) => (p
      ? showTooltip(formatDay(dayToDate(p.day)), [{ value: eur(p.value), label: "CSFloat-Preis" },
        ...at.map(({ entry: e }) => ({ value: eur(e.eur), label: `${e.kind === "sale" ? "verkauft" : "gekauft"} (${SOURCE[e.source]})` }))], x, y)
      : showTooltip(null)),
  });
  const visible = new Set(markers.filter((m) => m.day >= points[0].day).map((m) => m.kind));
  if (range === "buy") visible.add("paid");
  $("skin-legend").replaceChildren(...[["purchase", "Kauf"], ["sale", "Verkauf"], ["paid", lot.buys.length > 1 ? "Kaufpreis im Schnitt" : "Kaufpreis"]].filter(([kind]) => visible.has(kind))
    .map(([kind, label]) => el("li", {}, el("i", { className: `key ${kind}` }), label)));
  monthTable($("skin-table"), points, "CSFloat-Preis");
}

function renderDetail() {
  showTooltip(null);
  const { lot } = view;
  const { skin } = lot;
  const series = seriesOf(skin);
  const price = priceNow(skin);
  const { kind, title, detail } = splitName(skin.name);
  $("skin-image").replaceChildren(itemImage(skin.icon, 360, skin.color));
  $("skin-kind").textContent = kind;
  $("skin-name").textContent = detail ? `${title}, ${detail}` : title;
  $("skin-status").replaceChildren(...skin.lots.map(badge));
  $("skin-link").href = `https://csfloat.com/search?market_hash_name=${encodeURIComponent(skin.name)}`;
  const gain = gainOf(lot, price);
  $("skin-facts").replaceChildren(...[
    ...pairs(lot, price),
    ...(gain ? [[(gain.diff < 0 ? "Verlust" : "Gewinn") + (lot.count > 1 ? " pro Stück" : ""), delta(gain.diff, gain.ratio)]] : []),
  ].map(tile));

  $("range-buy").hidden = firstDay(lot) === null;
  if (view.detailRange === "buy" && firstDay(lot) === null) view.detailRange = "365";
  setDetailRange(view.detailRange);
  const trades = [...skin.buys, ...skin.sales].sort((a, b) => b.time - a.time);
  $("skin-trades-box").hidden = !trades.length;
  $("skin-trades").replaceChildren(...tableParts(["Datum", "Art", "Quelle", "Betrag"], trades.map((e) =>
    textRow([formatDay(e.date), e.kind === "sale" ? "Verkauf" : "Kauf", SOURCE[e.source], eur(e.eur)]))));
  $("skin-note").textContent = series?.scaled
    ? "Dieser Skin wird oft mit teuren Stickern verkauft. Der Verlauf ist deshalb auf das günstigste Angebot umgerechnet, ältere Werte sind nur ungefähr."
    : "";

  if (series && !isLoading(skin.name) && series.d.length > 1) return renderDetailChart(lot, series, view.detailRange);
  $("skin-delta").replaceChildren();
  $("skin-chart").replaceChildren(el("p", { className: "sub", textContent: isLoading(skin.name) ? "Der Preisverlauf ist noch nicht geladen." : "CSFloat kennt für diesen Artikel keinen Preisverlauf." }));
  $("skin-legend").replaceChildren();
  $("skin-table").replaceChildren();
}

/** Derselbe Posten mit den neuesten Daten. */
function freshLot(lot) {
  const fresh = state.skins.find((s) => s.name === lot.skin.name);
  return fresh?.lots.find((l) => l.status === lot.status) ?? fresh?.lots[0] ?? lot;
}

function openLot(lot, range) {
  view.lot = freshLot(lot);
  view.detailRange = range;
  if (!$("skin").open) $("skin").showModal();
  renderDetail();
  $("skin").scrollTop = 0;
  onOpen(lot.skin.name);
}

/** Nach neuen Daten: denselben Skin mit frischen Werten zeigen. */
export function refreshDetail() {
  if (!$("skin").open) return;
  view.lot = freshLot(view.lot);
  renderDetail();
}

/** Auch Artikel, die nie gekauft wurden, etwa ein verkaufter Drop, haben einen Preisverlauf. */
function openByName(name) {
  const known = state.skins.find((s) => s.name === name);
  if (known) return openLot(known.lots[0], "buy");
  const look = state.past?.looks.get(name);
  const skin = { name, icon: look?.icon, color: look?.color, owned: 0, buys: [], sales: state.entries.filter((e) => e.name === name && e.kind === "sale" && e.eur !== null), lots: [] };
  openLot({ skin, status: "gone", count: 1, buys: [], sales: [], paid: null, soldFor: null, last: 0 }, "365");
}

export function initSkins(shared, refreshPrice) {
  state = shared;
  onOpen = refreshPrice;
  initPast(shared, { onOpen: openByName, onDay: renderInventory });
  initFound(shared, { onOpen: openByName, onChange: renderInventory });
  setInventoryMode = radioGroup("inventory-mode", (mode) => {
    view.inventoryMode = mode;
    renderInventory();
  });
  setInventoryRange = radioGroup("inventory-range", (range) => {
    view.inventoryRange = range;
    renderInventory();
  });
  setStatus = radioGroup("skin-status", showStatus);
  setDetailRange = radioGroup("detail-range", (range) => {
    view.detailRange = range;
    renderDetail();
  });
  for (const id of ["skin-sort", "skin-search"]) {
    $(id).addEventListener("input", () => {
      view.shown = PAGE;
      renderSkins();
    });
  }
  $("skin-more").addEventListener("click", () => {
    view.shown += PAGE;
    renderSkins();
  });
  $("skin-close").addEventListener("click", () => $("skin").close());
  $("skin").addEventListener("click", (e) => e.target === $("skin") && $("skin").close());
  $("skin").addEventListener("close", () => showTooltip(null));
}
