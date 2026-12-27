import { locale, t } from "./lib/i18n.js";
import { hasPhase, lacksPhase, marketName, paintOf, phaseNames } from "./lib/phases.js";
import { dayToDate, priceAt, today } from "./lib/prices.js";
import { changeOf, gainToday, inventorySeries, isPriceUnsure, sampleDays, totals } from "./lib/portfolio.js";
import { cardBar, cardName, gainText, searchText, showCards, showNothing, showText } from "./lib/cards.js";
import { drawLine, sparkline } from "./lib/chart.js";
import { SALE_FEE } from "./lib/csfloat.js";
import { ORIGIN_NAMES, fateBadge, fateText, goneTime, maybeSold, originText } from "./lib/fate.js";
import { PRICE, VALUE, barPart, bar, resultRow, resultText, showResult } from "./lib/result.js";
import { symbolOf } from "./lib/item-look.js";
import { searcher } from "./lib/search.js";
import { $, delta, el, eur, eurAxis, formatDay, itemImage, num, radioGroup, shareText, showTooltip, splitName, tableParts, textRow, tile } from "./lib/ui.js";
import { browserStatus } from "./browser.js";
import { alertMark, showAlerts } from "./view-alerts.js";
import { entryLink, newEntry, newSale, placeOf } from "./view-entry.js";
import { initFound, renderFound } from "./view-found.js";
import { showSale } from "./view-sale.js";
import { showWish, wishOf } from "./view-wishes.js";
import { initPast, pastDay, pastSeries, renderPast, showDay, waitingForPast } from "./view-past.js";
import { renderWorth } from "./view-worth.js";

const RANGE_TEXT = { 30: t`in einem Monat`, 91: t`in 3 Monaten`, 182: t`in 6 Monaten`, 365: t`in einem Jahr`, 1095: t`in 3 Jahren`, max: t`seit Beginn` };
const STATUS = { all: t`Alle`, owned: t`Im Inventar`, sold: t`Verkauft`, gone: t`Nicht mehr da` };
/** Auswahl „Herkunft“: welche Zugänge dazugehören, siehe ORIGIN_NAMES. */
const ORIGINS = { opened: ["opened", "terminal"], drop: ["drop", "reward"], tradeup: ["tradeup"], trade: ["trade", "gift"] };
const PAGE = 48;
/** So viele einzelne Stücke zeigt das Fenster eines Skins. */
const PIECES = 20;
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
const isLoading = (name) => !state.hasHistory(name);

/** Ein Wert pro Monat, der letzte des Monats, neueste zuerst. */
function monthTable(host, points, label) {
  const months = new Map();
  for (const p of points) months.set(dayToDate(p.day).toISOString().slice(0, 7), p);
  host.replaceChildren(el("table", {}, ...tableParts([t`Tag`, label],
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
  const span = from > wanted ? t`seit ${formatDay(dayToDate(from))}` : RANGE_TEXT[range];
  const days = sampleDays(from, now);
  const points = real ? pastSeries(days) : inventorySeries(items, state.prices, days);
  const [start, end] = [points[0].value, points.at(-1).value];
  $("inventory-total").textContent = eur(end);
  $("inventory-delta").replaceChildren(
    delta(end - start, { chip: true }),
    real || !start ? ` ${span}${real ? t`, mit Käufen und Verkäufen` : ""}` : ` ${resultText(end - start, end / start - 1, VALUE)} ${span}`);
  const what = real ? t`Wert deines Inventars an jedem Tag` : t`Wert deiner heutigen Artikel`;
  drawLine($("inventory-chart"), {
    points, formatAxis: eurAxis, height: 280,
    label: t`${what}, ${span} von ${eur(start)} auf ${eur(end)}. Mit den Pfeiltasten durchgehen${state.past ? t`, Enter zeigt das Inventar des Tages` : ""}, Monatswerte stehen in der Tabelle darunter.`,
    onHover: (p, x, y) => (p ? showTooltip(formatDay(dayToDate(p.day)), [{ value: eur(p.value), label: real ? t`Wert` : t`Wert der heutigen Artikel` }], x, y) : showTooltip(null)),
    ...(state.past ? { picked: pastDay(), onPick: pickDay } : {}),
  });
  $("inventory-explain").textContent = real
    ? t`Zeigt, was an jedem Tag wirklich in deinem Inventar lag. Klicke auf einen Tag oder wähle unten ein Datum, um die Skins von damals zu sehen.`
    : t`Zeigt, was die Artikel, die du heute besitzt, früher wert waren. Käufe und Verkäufe verändern die Linie deshalb nicht, nur die Preise.`;
  monthTable($("inventory-table"), points, t`Wert`);
}

function pickDay(day) {
  showDay(day);
  renderInventory();
  $("past").scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

const feeNote = (cents) => t`Noch nicht abgezogen: ${eur(cents * SALE_FEE)} CSFloat-Gebühr (${shareText(SALE_FEE)}), falls du alles verkaufst.`;

/** Was heute im Inventar liegt, verglichen mit dem Kaufpreis. */
const openResult = (sum, title) => ({
  title, count: sum.held, cost: sum.openCost, diff: sum.open, valueLabel: t`Heute wert`,
  note: feeNote(sum.openCost + sum.open), none: t`Kein Skin mit bekanntem Kaufpreis und heutigem Preis.`,
});

/** Zeile mit Bild, die einen Skin öffnet. */
export function skinRow({ icon, color }, name, note, side, onOpen, ...more) {
  const button = el("button", { type: "button", className: "mover" }, itemImage(icon, 128, color),
    el("span", { className: "name" }, name, el("small", { textContent: note })), side, ...more);
  button.addEventListener("click", onOpen);
  return button;
}

/** „12 in Lagereinheiten, 2 am Steam-Markt angeboten“ */
function storedText() {
  const places = state.skins.flatMap((skin) => skin.lots).filter((lot) => lot.status === "stored").map((lot) => lot.places);
  const sum = (place) => places.reduce((n, p) => n + p[place], 0);
  return [[sum("storage"), t`in Lagereinheiten`], [sum("listed"), t`am Steam-Markt angeboten`]].filter(([n]) => n).map(([n, text]) => `${num(n)} ${text}`).join(", ");
}

function renderInventoryResult(items, priced) {
  // Eine nur vermutete Phase soll hier nicht als wertvollster Artikel stehen.
  const top = priced.filter((i) => !i.guessed).map((i) => ({ ...i, price: priceAt(state.prices[i.name], today()) })).sort((a, b) => b.price - a.price)[0];
  const count = items.reduce((n, i) => n + i.count, 0);
  const stored = items.some((i) => i.stored);
  $("inventory-result").replaceChildren(
    el("ul", { className: "result-parts" }, resultRow(openResult(totals(state.skins, state.prices), t`Ergebnis seit Kauf`))),
    el("div", { className: "result-side" },
      ...(top ? [el("h4", { textContent: t`Wertvollster Artikel` }),
        skinRow(top, top.name, top.count > 1 ? t`${num(top.count)} Stück, Preis pro Stück` : t`1 Stück`, el("b", { className: "result-price", textContent: eur(top.price) }), () => openByName(top.name))] : []),
      el("p", { className: "result-line" }, stored ? t`Gehört dir` : t`Im Inventar`, el("span", {}, el("b", { textContent: t`${num(count)} Stück` }), t`, ${num(items.length)} verschiedene`)),
      ...(stored ? [el("p", { className: "sub", textContent: t`Davon nicht im Inventar: ${storedText()}.` })] : [])));
}

function renderMovers(range) {
  const moves = state.skins.filter((s) => s.owned && !isPriceUnsure(s, seriesOf(s)))
    .map((skin) => ({ skin, change: changeOf(seriesOf(skin), Number(range)) }))
    .filter((m) => m.change)
    .map((m) => ({ ...m, total: m.change.diff * m.skin.owned }))
    .sort((a, b) => b.total - a.total);
  const up = moves.filter((m) => Math.round(m.total) > 0).slice(0, MOVERS);
  const down = moves.filter((m) => Math.round(m.total) < 0).reverse().slice(0, MOVERS);
  // Beide Listen haben denselben Maßstab, so lassen sich Gewinner und Verlierer vergleichen.
  const scale = Math.max(1, ...[...up, ...down].map((m) => Math.abs(m.total)));
  const list = (rows, empty) => (rows.length ? rows.map(({ skin, change, total }) => {
    const each = eur(change.current);
    return el("li", {}, skinRow(skin, skin.name, skin.owned > 1 ? t`${num(skin.owned)} Stück, je ${each}` : each,
      el("span", { className: "result-gain" }, delta(total), el("small", { textContent: resultText(total, change.ratio, PRICE) })),
      () => openLot(skin.lots[0], { 182: "365", 1095: "max" }[range] ?? range),
      bar([barPart(total > 0 ? "up" : "down", Math.abs(total), scale)], "thin")));
  }) : [el("li", { className: "sub", textContent: empty })]);
  $("winners").replaceChildren(...list(up, t`In diesem Zeitraum ist nichts gestiegen.`));
  $("losers").replaceChildren(...list(down, t`In diesem Zeitraum ist nichts gefallen.`));
  // Eine leere Liste soll neben einer vollen keine große leere Fläche sein.
  $("movers").classList.toggle("single", !up.length !== !down.length);
  $("movers").classList.toggle("falling", !up.length && down.length > 0);
}

export function renderInventory() {
  const { items } = state;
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
      ?? (items ? t`In deinem Inventar liegt nichts, was sich verkaufen lässt.` : t`Klicke auf „Aktualisieren“, dann holt SkinLedger dein Inventar von Steam.`);
    return;
  }
  const range = view.inventoryRange;
  setInventoryRange(range);
  const priced = items.filter((i) => state.prices[i.name]);
  const real = inventoryMode() === "real";
  const waiting = items.filter((i) => isLoading(i.name)).length;
  const [open, all] = real ? [waitingForPast(), state.past.looks.size] : [waiting, items.length];
  $("inventory-label").textContent = t`Wert deines Inventars auf CSFloat${open ? t`, Verlauf für ${num(all - open)} von ${num(all)} Artikeln geladen` : ""}`;
  $("inventory-modes").hidden = !state.past;
  setInventoryMode(inventoryMode());
  if (priced.length) {
    renderInventoryChart(items, range);
  } else {
    $("inventory-total").textContent = t`…`;
    $("inventory-delta").textContent = waiting ? t`Die Preise werden noch geladen.` : t`CSFloat kennt für keinen dieser Artikel einen Preis.`;
    $("inventory-chart").replaceChildren();
    $("inventory-table").replaceChildren();
  }
  renderInventoryResult(items, priced);
  renderMovers(range);
  renderWorth();

  const notes = [];
  const none = items.filter((i) => !isLoading(i.name) && !state.prices[i.name]).length;
  if (none) notes.push(t`Ohne Preis auf CSFloat und deshalb nicht im Wert enthalten: ${num(none)} von ${num(items.length)} Artikeln.`);
  const dopplers = items.filter((i) => state.prices[i.name] && (lacksPhase(i.name) || state.prices[i.name].general)).length;
  if (dopplers) notes.push(dopplers === 1 ? t`Bei einem Doppler fehlt die Phase oder ihr Preis. Er zählt mit dem Preis für alle Phasen zusammen.`
    : t`Bei ${num(dopplers)} Dopplern fehlt die Phase oder ihr Preis. Sie zählen mit dem Preis für alle Phasen zusammen.`);
  if (state.skins.some((s) => s.owned && seriesOf(s) && isPriceUnsure(s, seriesOf(s)))) notes.push(t`Doppler, deren Phase oder Preis nicht sicher ist, stehen nicht unter „Am stärksten gestiegen“ und „Am stärksten gefallen“.`);
  if (state.inventory.protectedMissing) notes.push(t`Artikel, die nach einem Trade noch geschützt sind, hat Steam nicht geliefert. Sie fehlen hier.`);
  $("inventory-notes").replaceChildren(...notes.map((textContent) => el("li", { textContent })));
}

// ---------- Skins

function statusText({ status, count, fates, places, skin }) {
  const times = count > 1 ? `${num(count)}× ` : "";
  if (status === "gone") {
    const text = fateBadge(fates, skin.name);
    return times + (times && text !== t`Trade-Up` ? text[0].toLowerCase() + text.slice(1) : text);
  }
  if (status === "stored") {
    if (places.storage && places.listed) return t`${num(count)}× gelagert oder am Markt`;
    if (!times) return places.storage ? t`In Lagereinheit` : t`Am Markt`;
    return times + (places.storage ? t`in Lagereinheit` : t`am Markt`);
  }
  const text = { owned: t`Im Inventar`, sold: t`Verkauft`, unknown: t`Gekauft` }[status];
  return times + (times && status === "owned" ? t`im Inventar` : times && status === "sold" ? t`verkauft` : text);
}

const badge = (lot) => el("span", { className: `badge ${lot.status}`, textContent: statusText(lot) });
const isHeld = (lot) => lot.status === "owned" || lot.status === "stored";
const firstDay = (lot) => (lot.buys.length ? today(lot.buys[0].date.getTime()) : null);

function pairs(lot, price) {
  const today = price !== null ? eur(price) : isLoading(lot.skin.name) ? t`lädt …` : t`kein Preis`;
  if (lot.status === "none") return [[t`Heute`, today]];
  const origin = lot.paid === null ? originText(lot.got) : null;
  return [
    origin ? [t`Herkunft`, origin] : [t`Gekauft`, lot.paid === null ? "–" : eur(lot.paid)],
    ...(lot.status === "sold" ? [[t`Verkauft`, eur(lot.soldFor)]] : []),
    [t`Heute`, today],
  ];
}

function skinCard({ lot, price, gain }) {
  const { skin } = lot;
  const series = seriesOf(skin);
  const from = Math.min(firstDay(lot) ?? today() - 365, today() - 30);
  const values = series?.d.length > 1 ? sampleDays(from, today(), 60).map((day) => priceAt(series, day)) : [];
  const footer = lot.status === "gone"
    ? el("span", { className: "gain flat", textContent: fateText(lot.fates, skin.name) })
    : !gain && originText(lot.got) ? el("span", { className: "gain flat", textContent: t`Nicht gekauft` }) : gainText(gain);
  const button = el("button", { type: "button", className: "card" },
    itemImage(skin.icon, 256, skin.color, symbolOf(skin.name)),
    badge(lot), ...alertMark(skin.name),
    cardName(skin.name),
    sparkline(values),
    el("span", { className: "pairs" }, ...pairs(lot, price).map(([label, value]) => el("span", {}, el("small", { textContent: label }), " ", el("b", { textContent: value })))),
    cardBar(...(gain && !gain.unsure ? [lot.paid, lot.status === "sold" ? lot.soldFor : price] : [null, null])), footer);
  button.addEventListener("click", () => openLot(lot, "buy"));
  if (!maybeSold(lot)) return el("li", {}, button);
  const sold = el("button", { type: "button", className: "quiet", textContent: t`Verkauf eintragen`, ariaLabel: t`Verkauf von ${skin.name} eintragen` });
  sold.addEventListener("click", () => enterSale(lot));
  return el("li", { className: "with-action" }, button, sold);
}

/** Fragt, für wie viel und wo ein verschwundenes Stück verkauft wurde. */
function enterSale(lot) {
  const { skin } = freshLot(lot);
  newSale(skin.name, goneTime(skin.lost));
}

/** Käufe ohne geladenes Inventar stehen mit unter „Nicht mehr da“. */
const hasOrigin = (lot, origin) => origin === "all" || (origin === "bought" ? lot.buys.length > 0 : lot.got.some((piece) => ORIGINS[origin].includes(piece.kind)));
const hasStatus = (lot, status) => status === "all" || lot.status === status || (status === "gone" && lot.status === "unknown") || (status === "owned" && lot.status === "stored");

/** Leere Ansicht der Suche. Gibt es Treffer unter einem anderen Status, führt ein Knopf dorthin. */
function nothingInSkins(found) {
  const query = $("skin-search").value.trim();
  const others = ["owned", "sold", "gone"].map((status) => [status, found.filter((lot) => hasStatus(lot, status)).length]).filter(([, count]) => count);
  if (!others.length && $("skin-origin").value !== "all") {
    return {
      title: t`Nichts gefunden zu „${query}“`, text: t`Gesucht wird nur bei der gewählten Herkunft.`,
      actions: [[t`Jede Herkunft`, () => {
        $("skin-origin").value = "all";
        renderSkins();
      }]],
    };
  }
  if (!others.length) {
    return { title: t`Nichts gefunden zu „${query}“`, text: t`Hier stehen alle Artikel, die du je gekauft, bekommen oder verkauft hast. Prüfe die Schreibweise oder such mit weniger Wörtern.` };
  }
  return {
    title: t`Nichts unter „${STATUS[view.status]}“`,
    text: t`Zu „${query}“ gibt es aber Treffer unter ${others.map(([status]) => t`„${STATUS[status]}“`).join(t` und `)}.`,
    actions: others.map(([status, count]) => [`${STATUS[status]} (${num(count)})`, () => showStatus(status)]),
  };
}

function showStatus(status) {
  view.status = status;
  view.shown = PAGE;
  renderSkins();
}

function renderResult() {
  const sum = totals(state.skins, state.prices);
  showResult($("skin-totals"), [
    {
      title: t`Verkauft`, count: sum.sold, cost: sum.realizedCost, diff: sum.realized, valueLabel: t`Erlös`,
      note: sum.fee ? t`Schon abgezogen: ${eur(sum.fee)} CSFloat-Gebühr (${shareText(sum.fee / sum.feeBase)}).` : "",
      none: t`Noch kein Verkauf, zu dem der Kaufpreis bekannt ist.`,
    },
    openResult(sum, t`Im Inventar`),
  ]);
}

export function renderSkins() {
  setStatus(view.status);
  renderResult();

  const match = searcher($("skin-search").value);
  const found = state.skins.filter((s) => !match || match(searchText(s.name))).flatMap((s) => s.lots).filter((lot) => hasOrigin(lot, $("skin-origin").value));
  const rows = found.filter((lot) => hasStatus(lot, view.status))
    .map((lot) => ({ lot, price: priceNow(lot.skin), gain: gainToday(lot, seriesOf(lot.skin)) }));
  const byName = (a, b) => a.lot.skin.name.localeCompare(b.lot.skin.name, locale);
  // Posten ohne bekannten Gewinn stehen immer am Ende, davor die mit einem nur vermuteten.
  const place = ({ gain }) => (!gain ? 2 : gain.unsure ? 1 : 0);
  const order = {
    price: (a, b) => (b.price ?? -1) - (a.price ?? -1),
    up: (a, b) => place(a) - place(b) || (b.gain?.diff ?? 0) - (a.gain?.diff ?? 0),
    down: (a, b) => place(a) - place(b) || (a.gain?.diff ?? 0) - (b.gain?.diff ?? 0),
    recent: (a, b) => b.lot.last - a.lot.last,
    name: byName,
  }[$("skin-sort").value];
  rows.sort((a, b) => order(a, b) || byName(a, b));
  // Die Ergebnisse gelten für alle Skins. Bei Suche und Auswahl machen sie den Treffern Platz.
  $("skin-totals").hidden = Boolean(match) || $("skin-origin").value !== "all";
  const count = new Set(rows.map((r) => r.lot.skin)).size;
  showText($("skin-found"), match ? `${t`${num(count)} Artikel gefunden`}${rows.length > count ? t`, auf ${num(rows.length)} Karten nach Status getrennt` : ""}.` : "");
  $("skin-summary").textContent = rows.length
    ? t`Preise gelten pro Stück, „Heute“ ist der Preis auf CSFloat. Verkäufe sind nach Gebühren gerechnet.`
    : match ? "" : t`Keine Skins gefunden.`;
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
  const text = range === "buy" ? t`am Markt seit deinem Kauf` : `${t`am Markt`} ${RANGE_TEXT[range]}`;
  // Die Linie beginnt etwas vor dem Kauf, verglichen wird mit dem Kauftag selbst.
  const before = range === "buy" ? priceAt(series, firstDay(lot)) : start;
  $("skin-delta").replaceChildren(delta(end - before, { chip: true }), ` ${resultText(end - before, before ? end / before - 1 : 0, PRICE)} ${text}`);
  const markers = dealsOf(skin).map((e) => ({ day: today(e.date.getTime()), kind: e.kind, value: e.eur, entry: e }));
  drawLine($("skin-chart"), {
    points, markers, formatAxis: eurAxis, height: 230,
    reference: range === "buy" ? lot.paid : undefined,
    label: t`CSFloat-Preis von ${skin.name}, ${text}. Mit den Pfeiltasten durchgehen, Monatswerte stehen in der Tabelle darunter.`,
    onHover: (p, x, y, at) => (p
      ? showTooltip(formatDay(dayToDate(p.day)), [{ value: eur(p.value), label: t`CSFloat-Preis` },
        ...at.map(({ entry: e }) => ({ value: eur(e.eur), label: `${e.count > 1 ? t`pro Stück, ${num(e.count)}× ` : ""}${e.kind === "sale" ? t`verkauft` : t`gekauft`} (${placeOf(e)})` }))], x, y)
      : showTooltip(null)),
  });
  const visible = new Set(markers.filter((m) => m.day >= points[0].day).map((m) => m.kind));
  if (range === "buy") visible.add("paid");
  $("skin-legend").replaceChildren(...[["purchase", t`Kauf`], ["sale", t`Verkauf`], ["paid", lot.buys.length > 1 ? t`Kaufpreis im Schnitt` : t`Kaufpreis`]].filter(([kind]) => visible.has(kind))
    .map(([kind, label]) => el("li", {}, el("i", { className: `key ${kind}` }), label)));
  monthTable($("skin-table"), points, t`CSFloat-Preis`);
}

/** Käufe und Verkäufe eines Skins. Ein eigener Eintrag über mehrere Stück steht hier nur einmal, sein `eur` gilt pro Stück. */
function dealsOf({ buys, sales }) {
  const seen = new Set();
  return [...buys, ...sales].filter((e) => !e.id || (!seen.has(e.id) && seen.add(e.id)));
}

/** Käufe, Verkäufe und was sonst mit einem Skin geschah, neueste zuerst. */
function journal(skin) {
  const rows = [
    ...dealsOf(skin).map((e) => ({ time: e.time, what: e.kind === "sale" ? t`Verkauf` : t`Kauf`, detail: `${placeOf(e)}${e.float ? t`, Float ${floatText(e.float)}` : ""}`, amount: eur(e.eur * (e.count ?? 1)), pieces: e.count, entry: e.id && e })),
    ...skin.got.map((p) => ({ time: p.time, what: t`Zugang: ${ORIGIN_NAMES[p.kind]}`, detail: p.other ? t`aus ${p.other}` : "", amount: "" })),
    ...skin.lost.map((p) => ({ time: p.time, what: fateText([{ kind: p.kind, count: 1, sure: p.sure }], skin.name), detail: p.other ? t`ergab ${p.other}` : "", amount: "" })),
  ].sort((a, b) => b.time - a.time);
  // Zehn gleiche Stücke in einem Trade-Up sind eine Zeile. Geschäfte bleiben einzeln.
  const merged = [];
  for (const row of rows) {
    const before = merged.at(-1);
    if (before && !row.amount && before.time === row.time && before.what === row.what && before.detail === row.detail) before.count++;
    else merged.push({ ...row, count: row.pieces ?? 1 });
  }
  return merged;
}

const floatText = (float) => float.toLocaleString(locale, { minimumFractionDigits: 4, maximumFractionDigits: 6 });
const own = (skin) => state.items?.find((item) => item.name === skin.name);

/** Was beim Preis eines Dopplers zu wissen ist, sonst leer. */
function phaseText(skin) {
  const { name } = skin;
  if (lacksPhase(name)) {
    const gems = phaseNames(name).filter((phase) => !/ Phase \d /.test(phase)).map((phase) => phase.match(/Doppler (.+) \(/)[1]);
    return [
      gems.length > 1
        ? t`Die Phase ist nicht bekannt. Der Preis gilt für alle Phasen zusammen, meist für die günstigste. ${gems.slice(0, -1).join(", ")} und ${gems.at(-1)} sind viel mehr wert.`
        : t`Die Phase ist nicht bekannt. Der Preis gilt für alle Phasen zusammen, meist für die günstigste. ${gems[0]} ist viel mehr wert.`,
      // Vor Version 1.3.0 hat SkinLedger die Phase nicht gelesen.
      ...(own(skin) && !own(skin).pieces ? [t`Ein Klick auf „Aktualisieren“ liest sie aus deinem Inventar.`] : []),
    ].join(" ");
  }
  if (!hasPhase(name)) return "";
  return [
    ...(seriesOf(skin)?.general ? [t`Für diese Phase ist gerade kein Preis bekannt. Gezeigt wird der für alle Phasen zusammen, meist der der günstigsten.`] : []),
    ...([...skin.buys, ...skin.sales, own(skin)].some((one) => one?.guessed)
      ? [t`Bei Käufen und Verkäufen am Steam-Markt steht keine Phase. SkinLedger hat sie aus deinem Bestand und der Reihenfolge erschlossen, ein Geschäft kann deshalb zu einer anderen Phase gehören.`] : []),
  ].join(" ");
}

/** Float, Muster und Aufgeklebtes der eigenen Stücke. Beides ändert den Preis des Skins hier nicht. */
function renderPieces(skin) {
  const pieces = (own(skin)?.pieces ?? []).toSorted((a, b) => (a.float ?? 1) - (b.float ?? 1));
  $("skin-pieces").hidden = !pieces.length;
  $("piece-list").replaceChildren(...pieces.slice(0, PIECES).map(({ float, pattern, attached = [] }) => el("li", {},
    ...(float ? [el("p", {}, "Float ", el("b", { textContent: floatText(float) }), el("small", { textContent: t`Muster ${pattern}` }))] : []),
    ...(attached.length ? [el("ul", {}, ...attached.map((name) => {
      const price = state.offerEur(name);
      return el("li", { className: "result-line" }, el("span", { textContent: name }), el("span", { textContent: price === null ? t`kein Preis` : eur(price) }));
    }))] : []))));
  $("piece-note").textContent = [
    pieces.length > PIECES ? t`Und ${num(pieces.length - PIECES)} weitere.` : "",
    pieces.some((piece) => piece.attached) ? t`Sticker und Anhänger stehen mit ihrem günstigsten Angebot auf CSFloat da, so als wären sie einzeln. Im Preis des Skins sind sie nicht enthalten.` : "",
  ].filter(Boolean).join(" ");
}

function renderDetail() {
  showTooltip(null);
  const { lot } = view;
  const { skin } = lot;
  const series = seriesOf(skin);
  const price = priceNow(skin);
  const { kind, title, detail } = splitName(skin.name);
  $("skin-image").replaceChildren(itemImage(skin.icon, 360, skin.color, symbolOf(skin.name)));
  $("skin-kind").textContent = kind;
  $("skin-name").textContent = detail ? `${title}, ${detail}` : title;
  $("skin-status").replaceChildren(...skin.lots.map(badge));
  $("skin-link").href = `https://csfloat.com/search?market_hash_name=${encodeURIComponent(marketName(skin.name))}${hasPhase(skin.name) ? `&paint_index=${paintOf(skin.name)}` : ""}`;
  $("skin-phase").textContent = phaseText(skin);
  $("skin-phase").hidden = !$("skin-phase").textContent;
  const gain = gainToday(lot, series);
  const sold = lot.status === "sold";
  $("skin-result").hidden = !gain;
  // Der Grund steht darunter, siehe phaseText.
  $("skin-result").classList.toggle("unsure", Boolean(gain?.unsure));
  $("skin-result").replaceChildren(...(gain ? [resultRow({
    title: `${gain.unsure ? t`Unsicheres Ergebnis` : t`Ergebnis`}${lot.count > 1 ? t` pro Stück` : ""}`, small: statusText(lot), count: lot.count, cost: lot.paid, diff: gain.diff,
    valueLabel: sold ? t`Verkauft für` : t`Heute wert`,
    // Die Gebühr steht sonst gleich darunter in der Verkaufshilfe.
    note: isHeld(lot) ? "" : !sold ? t`Bei einem Verkauf auf CSFloat gehen davon noch ${eur(price * SALE_FEE)} Gebühr ab (${shareText(SALE_FEE)}).`
      : price !== null ? t`Nach Gebühren gerechnet. Heute liegt der Preis auf CSFloat bei ${eur(price)}.` : t`Nach Gebühren gerechnet.`,
  })] : []));
  // Ohne Kaufpreis oder heutigen Preis gibt es nichts zu vergleichen, dann stehen dort nur die bekannten Beträge.
  $("skin-facts").hidden = Boolean(gain);
  $("skin-facts").replaceChildren(...(gain ? [] : [...pairs(lot, price), ...(lot.status === "gone" ? [[t`Verbleib`, fateText(lot.fates, skin.name)]] : [])].map(tile)));

  $("skin-gone").hidden = !maybeSold(lot);
  $("skin-gone-text").textContent = lot.count > 1 ? t`Hast du davon etwas verkauft? Trag für jedes Stück ein, für wie viel und wo.` : t`Hast du ihn verkauft? Trag ein, für wie viel und wo.`;
  const held = [lot, ...skin.lots].find(isHeld) ?? null;
  $("skin-sale").classList.toggle("unsure", Boolean(held && gainToday(held, series)?.unsure));
  showSale(held, held && priceNow(held.skin), { loading: isLoading(skin.name), rates: state.rates, general: Boolean(series?.general) });
  renderPieces(skin);
  $("range-buy").hidden = firstDay(lot) === null;
  if (view.detailRange === "buy" && firstDay(lot) === null) view.detailRange = "365";
  setDetailRange(view.detailRange);
  showAlerts(skin.name);
  showWish(skin.name);
  const rows = journal(skin);
  $("skin-trades-box").hidden = !rows.length;
  $("skin-trades").replaceChildren(...tableParts([t`Datum`, t`Was`, t`Einzelheiten`, t`Betrag`], rows.map((r) => {
    const row = textRow([formatDay(new Date(r.time)), r.count > 1 ? `${num(r.count)}× ${r.what}` : r.what, r.detail, r.amount]);
    if (r.entry) row.children[2].replaceChildren(entryLink(r.entry, r.detail));
    return row;
  })));
  $("skin-note").textContent = series?.scaled
    ? t`Dieser Skin wird oft mit teuren Stickern verkauft. Der Verlauf ist deshalb auf das günstigste Angebot umgerechnet, ältere Werte sind nur ungefähr.`
    : "";

  if (series && !isLoading(skin.name) && series.d.length > 1) return renderDetailChart(lot, series, view.detailRange);
  $("skin-delta").replaceChildren();
  $("skin-chart").replaceChildren(el("p", { className: "sub", textContent: isLoading(skin.name) ? t`Der Preisverlauf ist noch nicht geladen.${browserStatus().connected ? "" : t` Dafür muss dein Browser mit der Erweiterung offen sein.`}` : t`CSFloat kennt für diesen Artikel keinen Preisverlauf.` }));
  $("skin-legend").replaceChildren();
  $("skin-table").replaceChildren();
}

/** Derselbe Posten mit den neuesten Daten. */
function freshLot(lot) {
  const fresh = state.skins.find((s) => s.name === lot.skin.name);
  // Ist für etwas Verschwundenes gerade der Verkauf eingetragen, geht es dort weiter.
  const next = lot.status === "gone" ? "sold" : lot.status;
  return fresh?.lots.find((l) => l.status === lot.status && l.free === lot.free) ?? fresh?.lots.find((l) => l.status === next && l.free === lot.free) ?? fresh?.lots.find((l) => l.status === lot.status) ?? fresh?.lots[0] ?? lot;
}

function openLot(lot, range) {
  view.lot = freshLot(lot);
  view.detailRange = range;
  if (!$("skin").open) $("skin").showModal();
  renderDetail();
  $("skin").scrollTop = 0;
  onOpen(lot.skin.name);
}

/** Name des Artikels im Fenster. */
export const shownSkin = () => view.lot.skin.name;

/** Nach neuen Daten: denselben Skin mit frischen Werten zeigen. */
export function refreshDetail() {
  if (!$("skin").open) return;
  // Mit dem letzten eigenen Eintrag kann auch der Artikel verschwinden.
  const { skin } = view.lot;
  if (skin.lots.length && !state.skins.some((s) => s.name === skin.name)) return $("skin").close();
  view.lot = freshLot(view.lot);
  renderDetail();
}

/** Auch Artikel, die in keiner Liste stehen, haben einen Preisverlauf. */
export function openByName(name) {
  const known = state.skins.find((s) => s.name === name);
  if (known) return openLot(known.lots[0], "buy");
  // Ein Alarm kann für einen Doppler ohne Phase gelten, dann zeigt er das Bild einer Phase.
  const past = state.past?.looks.get(name);
  const look = past ?? state.skins.find((s) => marketName(s.name) === name) ?? wishOf(name);
  const skin = { name, icon: look?.icon, color: look?.color, owned: 0, buys: [], sales: state.entries.filter((e) => e.name === name && e.kind === "sale" && e.eur !== null), got: [], lost: [], lots: [] };
  // Was nie da war, ist auch nicht weg.
  openLot({ skin, status: past || skin.sales.length ? "gone" : "none", count: 1, buys: [], sales: [], got: [], free: true, fates: [], paid: null, soldFor: null, last: 0 }, "365");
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
  for (const id of ["skin-sort", "skin-origin", "skin-search"]) {
    $(id).addEventListener("input", () => {
      view.shown = PAGE;
      renderSkins();
    });
  }
  $("skin-more").addEventListener("click", () => {
    view.shown += PAGE;
    renderSkins();
  });
  $("skin-gone-entry").addEventListener("click", () => enterSale(view.lot));
  $("skin-entry").addEventListener("click", () => newEntry(view.lot.skin.name));
  $("skin-close").addEventListener("click", () => $("skin").close());
  $("skin").addEventListener("click", (e) => e.target === $("skin") && $("skin").close());
  $("skin").addEventListener("close", () => showTooltip(null));
}
