import { rateOn } from "./lib/rates.js";
import { dayToDate, priceAt, today } from "./lib/prices.js";
import { basisOf, changeOf, inventorySeries, paidFor, sampleDays } from "./lib/portfolio.js";
import { drawLine, sparkline } from "./lib/chart.js";
import { $, delta, el, eur, eurAxis, formatDay, itemImage, num, radioGroup, showTooltip, tableParts, textRow } from "./lib/ui.js";

const SOURCE = { market: "Steam-Markt", csfloat: "CSFloat" };
const RANGE_TEXT = { buy: "seit Kauf", 30: "in einem Monat", 91: "in 3 Monaten", 182: "in 6 Monaten", 365: "in einem Jahr", 1095: "in 3 Jahren", max: "seit Beginn" };
const PAGE = 40;
const MOVERS = 5;

const view = { inventoryRange: "365", status: "all", shown: PAGE, detail: null, detailRange: "buy" };
let state;
let setInventoryRange;
let setStatus;
let setDetailRange;

const seriesOf = (skin) => state.prices[skin.name];
const daysOf = (range) => (range === "buy" ? null : Number(range));

/** CSFloat-Preis eines Artikels in Euro-Cent, mit dem neuesten bekannten Kurs. */
function floatPrice(name) {
  const usd = state.inventory?.floatPrices?.[name];
  const rate = rateOn(new Date(), state.rates);
  return usd && rate ? usd / rate : null;
}

/** Ein Wert pro Monat, der letzte des Monats, neueste zuerst. */
function monthTable(host, points, label) {
  const months = new Map();
  for (const p of points) months.set(dayToDate(p.day).toISOString().slice(0, 7), p);
  host.replaceChildren(el("table", {}, ...tableParts(["Tag", label],
    [...months.values()].reverse().map((p) => textRow([formatDay(dayToDate(p.day)), eur(p.value)])))));
}

// ---------- Inventar

function renderInventoryChart(items, range) {
  const now = today();
  const points = inventorySeries(items, state.prices, sampleDays(now - Number(range), now));
  const [start, end] = [points[0].value, points.at(-1).value];
  $("inventory-total").textContent = eur(end);
  $("inventory-delta").replaceChildren(delta(end - start, start ? end / start - 1 : 0), ` ${RANGE_TEXT[range]}`);
  drawLine($("inventory-chart"), {
    points, formatAxis: eurAxis, height: 260,
    label: `Wert deines heutigen Inventars, ${RANGE_TEXT[range]} von ${eur(start)} auf ${eur(end)}. Mit den Pfeiltasten durchgehen, Monatswerte stehen in der Tabelle darunter.`,
    onHover: (p, x, y) => (p ? showTooltip(formatDay(dayToDate(p.day)), [{ value: eur(p.value), label: "Wert" }], x, y) : showTooltip(null)),
  });
  monthTable($("inventory-table"), points, "Wert");
}

function renderInventoryTiles(items, priced) {
  const onFloat = items.filter((i) => floatPrice(i.name) !== null);
  const floatTotal = onFloat.reduce((sum, i) => sum + i.count * floatPrice(i.name), 0);
  const top = priced.map((i) => ({ name: i.name, price: priceAt(state.prices[i.name], today()) })).sort((a, b) => b.price - a.price)[0];
  $("inventory-tiles").replaceChildren(...[
    ["Wert auf CSFloat", onFloat.length ? eur(floatTotal) : "unbekannt", "zum jeweils niedrigsten Angebot"],
    ["Artikel", num(items.reduce((n, i) => n + i.count, 0)), `${num(items.length)} verschiedene`],
    ...(top ? [["Wertvollster Artikel", eur(top.price), top.name]] : []),
  ].map(([label, value, note]) =>
    el("div", {}, el("dt", { textContent: label }), el("dd", { textContent: value }, el("small", { textContent: note })))));
}

function renderMovers(range) {
  const moves = state.skins.filter((s) => s.owned)
    .map((skin) => ({ skin, change: changeOf(skin, seriesOf(skin), Number(range)) }))
    .filter((m) => m.change)
    .map((m) => ({ ...m, total: m.change.diff * m.skin.owned }))
    .sort((a, b) => b.total - a.total);
  const list = (rows, empty) => (rows.length ? rows.map(({ skin, change, total }) => {
    const each = eur(change.current);
    const button = el("button", { type: "button", className: "mover" }, itemImage(skin.icon, 96),
      el("span", { className: "name" }, skin.name, el("small", { textContent: skin.owned > 1 ? `${num(skin.owned)} Stück, je ${each}` : each })),
      delta(total, change.ratio));
    button.addEventListener("click", () => openSkin(skin, range === "182" || range === "1095" ? "max" : range));
    return el("li", {}, button);
  }) : [el("li", { className: "sub", textContent: empty })]);
  $("winners").replaceChildren(...list(moves.filter((m) => Math.round(m.total) > 0).slice(0, MOVERS), "In diesem Zeitraum ist nichts gestiegen."));
  $("losers").replaceChildren(...list(moves.filter((m) => Math.round(m.total) < 0).reverse().slice(0, MOVERS), "In diesem Zeitraum ist nichts gefallen."));
}

export function renderInventory() {
  const items = state.inventory?.items;
  $("inventory-empty").hidden = Boolean(items?.length);
  $("inventory-content").hidden = !items?.length;
  if (!items?.length) {
    $("inventory-reason").textContent = state.inventory?.error
      ?? (items ? "In deinem Inventar liegt nichts, was sich verkaufen lässt." : "Klicke oben auf „Aktualisieren“, dann holt SkinLedger dein Inventar von Steam.");
    return;
  }
  const range = view.inventoryRange;
  setInventoryRange(range);
  const priced = items.filter((i) => state.prices[i.name]?.d.length);
  const waiting = items.filter((i) => !state.prices[i.name]).length;
  $("inventory-label").textContent = `Wert deines Inventars am Steam-Markt${waiting ? `, erst ${num(items.length - waiting)} von ${num(items.length)} Artikeln geladen` : ""}`;
  if (priced.length) {
    renderInventoryChart(items, range);
  } else {
    $("inventory-total").textContent = "…";
    $("inventory-delta").textContent = waiting ? "Die Preisverläufe werden noch geladen." : "Steam kennt für keinen dieser Artikel einen Preis.";
    $("inventory-chart").replaceChildren();
    $("inventory-table").replaceChildren();
  }
  renderInventoryTiles(items, priced);
  renderMovers(range);

  const notes = [];
  const none = items.length - priced.length - waiting;
  if (none) notes.push(`Ohne Preisverlauf am Steam-Markt und deshalb nicht im Wert enthalten: ${num(none)} von ${num(items.length)} Artikeln.`);
  if (state.inventory.protectedMissing) notes.push("Artikel, die nach einem Trade noch geschützt sind, hat Steam nicht geliefert. Sie fehlen hier.");
  $("inventory-notes").replaceChildren(...notes.map((textContent) => el("li", { textContent })));
}

// ---------- Skins

function statusText(skin) {
  if (skin.status === "owned") return skin.owned > 1 ? `${num(skin.owned)}× im Inventar` : "Im Inventar";
  return { sold: "Verkauft", gone: "Nicht mehr da", unknown: "Gekauft" }[skin.status];
}

const buyDay = (skin) => {
  const basis = basisOf(skin);
  return basis.length ? today(basis[0].date.getTime()) : null;
};

function skinRow(skin, change, range) {
  const series = seriesOf(skin);
  const price = priceAt(series, today());
  const basis = basisOf(skin);
  const dir = !change || !Math.round(change.diff) ? "flat" : change.diff > 0 ? "up" : "down";
  const from = range === "buy" ? buyDay(skin) ?? today() - 365 : today() - Number(range);
  const spark = series?.d.length
    ? sparkline(sampleDays(from, today(), 45).map((day) => ({ value: priceAt(series, day) })), dir)
    : el("span", { className: "spark" });
  const paid = basis.length ? `gekauft für ${eur(paidFor(skin))}${basis.length > 1 ? " im Schnitt" : ""}` : "kein Kauf gefunden";
  const button = el("button", { type: "button", className: "skin-row" },
    itemImage(skin.icon, 96),
    el("span", { className: "name" }, skin.name,
      el("small", {}, el("span", { className: `badge ${skin.status}`, textContent: statusText(skin) }), " ", paid)),
    spark,
    el("span", { className: "price" }, price !== null ? eur(price) : series ? "kein Preis" : "lädt …",
      change ? delta(change.diff, change.ratio, { withAmount: false }) : el("span", { className: "delta flat", textContent: "–" })));
  button.addEventListener("click", () => openSkin(skin, range));
  return el("li", {}, button);
}

export function renderSkins() {
  setStatus(view.status);
  const range = $("skin-range").value;
  const words = $("skin-search").value.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = state.skins
    .filter((s) => (view.status === "all" || (view.status === "owned") === (s.status === "owned")) && words.every((w) => s.name.toLowerCase().includes(w)))
    .map((skin) => ({ skin, change: changeOf(skin, seriesOf(skin), daysOf(range)), price: priceAt(seriesOf(skin), today()) ?? -1 }));
  const last = (r) => r.skin.buys.at(-1)?.time ?? 0;
  const byName = (a, b) => a.skin.name.localeCompare(b.skin.name, "de");
  const order = {
    price: (a, b) => b.price - a.price,
    // Artikel ohne bekannte Änderung stehen immer am Ende.
    up: (a, b) => !a.change - !b.change || (b.change?.ratio ?? 0) - (a.change?.ratio ?? 0),
    down: (a, b) => !a.change - !b.change || (a.change?.ratio ?? 0) - (b.change?.ratio ?? 0),
    recent: (a, b) => last(b) - last(a),
    name: byName,
  }[$("skin-sort").value];
  rows.sort((a, b) => order(a, b) || byName(a, b));
  const rising = rows.filter((r) => r.change && Math.round(r.change.diff) > 0).length;
  const falling = rows.filter((r) => r.change && Math.round(r.change.diff) < 0).length;
  $("skin-summary").textContent = rows.length
    ? `Verschiedene Artikel: ${num(rows.length)}, ${RANGE_TEXT[range]} gestiegen: ${num(rising)}, gefallen: ${num(falling)}. Verglichen werden Steam-Preise pro Stück.`
    : "Keine Skins gefunden.";
  $("skin-list").replaceChildren(...rows.slice(0, view.shown).map((r) => skinRow(r.skin, r.change, range)));
  $("skin-more").hidden = rows.length <= view.shown;
}

// ---------- Einzelner Skin

function renderDetailHead(skin, sinceBuy) {
  $("skin-image").replaceChildren(itemImage(skin.icon, 192));
  $("skin-name").textContent = skin.name;
  const parts = [statusText(skin)];
  if (skin.sold && skin.status !== "sold") parts.push(`${num(skin.sold)} verkauft`);
  if (skin.gone && skin.status !== "gone" && skin.status !== "unknown") parts.push(`${num(skin.gone)} nicht mehr da`);
  $("skin-status").textContent = parts.join(", ");
  $("skin-link").href = `https://steamcommunity.com/market/listings/730/${encodeURIComponent(skin.name)}`;

  const facts = [];
  const paid = paidFor(skin);
  if (paid !== null) facts.push([basisOf(skin).length > 1 ? "Bezahlt im Schnitt" : "Bezahlt", eur(paid)]);
  if (sinceBuy) facts.push(["Steam-Preis beim Kauf", eur(sinceBuy.before)]);
  const float = floatPrice(skin.name);
  if (float !== null) facts.push(["Heute auf CSFloat ab", eur(float)]);
  if (skin.sales.length) facts.push(["Verkauft für", eur(skin.sales.reduce((s, e) => s + e.eur, 0) / skin.sales.length)]);
  $("skin-facts").replaceChildren(...facts.map(([label, value]) =>
    el("div", {}, el("dt", { textContent: label }), el("dd", { textContent: value }))));
}

function renderDetailChart(skin, series, trades, range, sinceBuy) {
  const now = today();
  // Direkt nach dem Kauf wäre der Verlauf nur ein Punkt, etwas Vorlauf macht ihn lesbar.
  const wanted = { buy: Math.min((buyDay(skin) ?? now) - 7, now - 14), max: series.d[0] }[range] ?? now - Number(range);
  const points = sampleDays(Math.max(series.d[0], wanted), now, 500).map((day) => ({ day, value: priceAt(series, day) }));
  if (points.length < 2) points.unshift({ day: now - 1, value: points[0].value });
  const [start, end] = [points[0].value, points.at(-1).value];
  const change = range === "buy" ? sinceBuy : { diff: end - start, ratio: start ? end / start - 1 : 0 };
  $("skin-price").textContent = eur(end);
  $("skin-delta").replaceChildren(delta(change.diff, change.ratio), ` ${RANGE_TEXT[range]}, am Steam-Markt`);
  const markers = trades.map((e) => ({ day: today(e.date.getTime()), kind: e.kind, entry: e }));
  drawLine($("skin-chart"), {
    points, markers, formatAxis: eurAxis, height: 220,
    label: `Steam-Preis von ${skin.name}, ${RANGE_TEXT[range]}. Mit den Pfeiltasten durchgehen, Monatswerte stehen in der Tabelle darunter.`,
    onHover: (p, x, y, at) => (p
      ? showTooltip(formatDay(dayToDate(p.day)), [{ value: eur(p.value), label: "Steam-Preis" },
        ...at.map(({ entry: e }) => ({ value: eur(e.eur), label: `${e.kind === "sale" ? "verkauft" : "gekauft"} (${SOURCE[e.source]})` }))], x, y)
      : showTooltip(null)),
  });
  const visible = new Set(markers.filter((m) => m.day >= points[0].day).map((m) => m.kind));
  $("skin-legend").replaceChildren(...[["purchase", "Kauf"], ["sale", "Verkauf"]].filter(([kind]) => visible.has(kind))
    .map(([kind, label]) => el("li", {}, el("i", { className: `key ${kind}` }), label)));
  monthTable($("skin-table"), points, "Steam-Preis");
}

function renderDetail() {
  showTooltip(null);
  const skin = view.detail;
  const series = seriesOf(skin);
  const hasBuy = buyDay(skin) !== null;
  $("range-buy").hidden = !hasBuy;
  if (view.detailRange === "buy" && !hasBuy) view.detailRange = "365";
  setDetailRange(view.detailRange);
  const sinceBuy = changeOf(skin, series, null);
  renderDetailHead(skin, sinceBuy);

  const trades = [...skin.buys, ...skin.sales].sort((a, b) => b.time - a.time);
  $("skin-trades-box").hidden = !trades.length;
  $("skin-trades").replaceChildren(...tableParts(["Datum", "Art", "Quelle", "Betrag"], trades.map((e) =>
    textRow([formatDay(e.date), e.kind === "sale" ? "Verkauf" : "Kauf", SOURCE[e.source], eur(e.eur)]))));

  if (series?.d.length) return renderDetailChart(skin, series, trades, view.detailRange, sinceBuy);
  $("skin-price").textContent = series ? "Kein Steam-Preis" : "Preis lädt …";
  $("skin-delta").replaceChildren();
  $("skin-chart").replaceChildren(el("p", { className: "sub", textContent: series ? "Steam hat für diesen Artikel keinen Preisverlauf." : "Der Preisverlauf wird noch geladen." }));
  $("skin-legend").replaceChildren();
  $("skin-table").replaceChildren();
}

function openSkin(skin, range) {
  view.detail = skin;
  view.detailRange = range;
  if (!$("skin").open) $("skin").showModal();
  renderDetail();
}

/** Nach neuen Daten: denselben Skin mit frischen Werten zeigen. */
export function refreshDetail() {
  if (!$("skin").open) return;
  view.detail = state.skins.find((s) => s.name === view.detail.name) ?? view.detail;
  renderDetail();
}

export function initSkins(shared) {
  state = shared;
  setInventoryRange = radioGroup("inventory-range", (range) => {
    view.inventoryRange = range;
    renderInventory();
  });
  setStatus = radioGroup("skin-status", (status) => {
    view.status = status;
    view.shown = PAGE;
    renderSkins();
  });
  setDetailRange = radioGroup("detail-range", (range) => {
    view.detailRange = range;
    renderDetail();
  });
  for (const id of ["skin-range", "skin-sort", "skin-search"]) {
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
