import { isCheap, priceAt, today } from "./lib/prices.js";
import { stockOn } from "./lib/stock.js";
import { $, delta, el, eur, formatDay, itemImage, num, splitName, tile } from "./lib/ui.js";

const PAGE = 48;
const DEFAULT_DAYS_AGO = 30;

const view = { day: null, shown: PAGE };
let state;
let openSkin;

/** Tage sind durchgehend gezählt und haben keine Zeitzone, deshalb überall UTC. */
const isoDay = (day) => new Date(day * 864e5).toISOString().slice(0, 10);
const dayText = (day) => formatDay(new Date(`${isoDay(day)}T12:00`));

const clampDay = (day) => Math.min(today(), Math.max(state.past.first, day));
export const pastDay = () => (state.past ? clampDay(view.day ?? today() - DEFAULT_DAYS_AGO) : null);

/** Bestände an diesen Tagen. Für heute gilt das zuletzt geladene Inventar. */
function stocks(days) {
  const past = stockOn(days, state.past.counts, state.past.events);
  if (past.at(-1).day === today() && state.inventory?.items) past.at(-1).stock = new Map(state.inventory.items.map((i) => [i.name, i.count]));
  return past;
}

/** Wert, den das Inventar an jedem dieser Tage wirklich hatte. */
export const pastSeries = (days) => stocks(days).map(({ day, stock }) => {
  let value = 0;
  for (const [name, count] of stock) value += count * (priceAt(state.prices[name], day) ?? 0);
  return { day, value };
});

/** Der Verlauf fehlt noch, bei billigen Artikeln wird er gar nicht erst geladen. */
const isWaiting = (name) => !state.rawPrices[name] && !isCheap(state.inventory?.floatPrices?.[name]);
export const waitingForPast = () => [...state.past.looks.keys()].filter(isWaiting).length;

function itemCard({ name, count, then, now }) {
  const look = state.past.looks.get(name);
  const { kind, title, detail } = splitName(name);
  const price = (value) => (value !== null ? eur(value) : isWaiting(name) ? "lädt …" : "kein Preis");
  const button = el("button", { type: "button", className: "card" },
    itemImage(look?.icon, 256, look?.color),
    ...(count > 1 ? [el("span", { className: "badge", textContent: `${num(count)}×` })] : []),
    el("span", { className: "card-name" }, el("span", { className: "kind", textContent: kind }), el("strong", { textContent: title }), el("span", { className: "kind", textContent: detail || "\u00a0" })),
    el("span", { className: "pairs" }, ...[["Damals", price(then)], ["Heute", price(now)]]
      .map(([label, value]) => el("span", {}, el("small", { textContent: label }), " ", el("b", { textContent: value })))),
    then === null
      ? el("span", { className: "gain flat", textContent: "\u00a0" })
      : el("span", { className: `gain ${{ 1: "up", 0: "flat", "-1": "down" }[Math.sign(Math.round(now) - Math.round(then))]}` },
        el("span", { textContent: "Seitdem" }), delta(Math.round(now) - Math.round(then), then ? now / then - 1 : 0)));
  button.addEventListener("click", () => openSkin(name));
  return el("li", {}, button);
}

export function renderPast() {
  $("past").hidden = !state.past;
  if (!state.past) return;
  const day = pastDay();
  const now = today();
  $("past-day").min = isoDay(state.past.first);
  $("past-day").max = isoDay(now);
  // Beim Tippen steht im Feld kurz ein halbes Datum, das darf nicht überschrieben werden.
  if (document.activeElement !== $("past-day")) $("past-day").value = isoDay(day);
  $("past-title").textContent = day === now ? "Dein Inventar heute" : `Dein Inventar am ${dayText(day)}`;

  const items = [...stocks([day])[0].stock].map(([name, count]) => {
    const waiting = isWaiting(name);
    const at = (when) => (waiting ? null : priceAt(state.prices[name], when));
    return { name, count, then: at(day), now: at(now) };
  }).sort((a, b) => (b.then ?? -1) - (a.then ?? -1) || a.name.localeCompare(b.name, "de"));
  const priced = items.filter((i) => i.then !== null);
  const sum = (field) => priced.reduce((total, i) => total + i.count * i[field], 0);
  const [then, current] = [sum("then"), sum("now")];
  $("past-tiles").replaceChildren(...[
    ["Wert an diesem Tag", eur(then)],
    ["Artikel", num(items.reduce((total, i) => total + i.count, 0)), `${num(items.length)} verschiedene`],
    ["Dieselben Artikel heute", eur(current), delta(Math.round(current) - Math.round(then), then ? current / then - 1 : 0)],
  ].map(tile));

  $("past-list").replaceChildren(...items.slice(0, view.shown).map(itemCard));
  $("past-more").hidden = items.length <= view.shown;
  const notes = [];
  if (!items.length) notes.push("An diesem Tag lag nichts in deinem Inventar, was sich verkaufen lässt.");
  const waiting = items.filter((i) => isWaiting(i.name)).length;
  const none = items.length - priced.length - waiting;
  if (waiting) notes.push(`Für ${num(waiting)} Artikel wird der Preisverlauf noch geladen. Sie fehlen so lange im Wert.`);
  if (none) notes.push(`Ohne Preis auf CSFloat und deshalb nicht im Wert enthalten: ${num(none)} Artikel.`);
  if (items.some((i) => !state.rawPrices[i.name] && isCheap(state.inventory?.floatPrices?.[i.name]))) notes.push("Bei Artikeln für wenige Cent gilt auch für damals der heutige Preis.");
  if (state.past.unclear) notes.push(`Bei ${num(state.past.unclear)} Stücken zeigt Steam nur, dass sie dazukamen, nicht wann sie gingen, etwa in eine Lagereinheit. Sie fehlen hier.`);
  if (!state.past.complete) notes.push("Ältere Teile des Verlaufs fehlen noch. Klicke auf „Aktualisieren“, um weiterzuladen.");
  $("past-notes").replaceChildren(...notes.map((textContent) => el("li", { textContent })));
}

/** Zeigt einen Tag, zum Beispiel nach einem Klick ins Diagramm. */
export function showDay(day) {
  view.day = day;
  view.shown = PAGE;
}

export function initPast(shared, { onOpen, onDay }) {
  state = shared;
  openSkin = onOpen;
  $("past-day").addEventListener("change", () => {
    const day = Date.parse($("past-day").value) / 864e5;
    if (!Number.isFinite(day) || !state.past || day !== clampDay(day)) return;
    showDay(day);
    onDay();
  });
  $("past-day").addEventListener("blur", () => state.past && ($("past-day").value = isoDay(pastDay())));
  $("past-more").addEventListener("click", () => {
    view.shown += PAGE;
    renderPast();
  });
}
