import { isCheap, priceAt, today } from "./lib/prices.js";
import { stockOn } from "./lib/stock.js";
import { gainText, itemCard } from "./lib/cards.js";
import { PRICE, resultRow } from "./lib/result.js";
import { $, el, eur, formatDay, num } from "./lib/ui.js";

const PAGE = 48;
const DEFAULT_DAYS_AGO = 30;

const view = { day: null, shown: PAGE };
let state;
let openSkin;

/** Tage sind durchgehend gezählt und haben keine Zeitzone, deshalb überall UTC. */
const isoDay = (day) => new Date(day * 864e5).toISOString().slice(0, 10);
export const dayText = (day) => formatDay(new Date(`${isoDay(day)}T12:00`));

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

export function pastCard({ name, count, then, now }) {
  const look = state.past.looks.get(name);
  const price = (value) => (value !== null ? eur(value) : isWaiting(name) ? "lädt …" : "kein Preis");
  return itemCard({
    name, icon: look?.icon, color: look?.color, count, onOpen: () => openSkin(name),
    pairs: [["Damals", price(then)], ["Heute", price(now)]],
    change: [then, now],
    footer: then === null
      ? el("span", { className: "gain flat", textContent: "\u00a0" })
      : gainText({ diff: Math.round(now) - Math.round(then), ratio: then ? now / then - 1 : 0 }, { words: PRICE }),
  });
}

/** Was am Ende dieses Tages im Inventar lag, Teuerstes zuerst. Ohne Preis sind `then` und `now` null. */
export function pastItems(day) {
  return [...stocks([day])[0].stock].map(([name, count]) => {
    const waiting = isWaiting(name);
    const at = (when) => (waiting ? null : priceAt(state.prices[name], when));
    return { name, count, then: at(day), now: at(today()) };
  }).sort((a, b) => (b.then ?? -1) - (a.then ?? -1) || a.name.localeCompare(b.name, "de"));
}

export function showDayField(input) {
  input.min = isoDay(state.past.first);
  input.max = isoDay(today());
  // Beim Tippen steht im Feld kurz ein halbes Datum, das darf nicht überschrieben werden.
  if (document.activeElement !== input) input.value = isoDay(pastDay());
}

export function renderPast() {
  $("past").hidden = !state.past;
  if (!state.past) return;
  const day = pastDay();
  const now = today();
  showDayField($("past-day"));
  $("past-title").textContent = day === now ? "Dein Inventar heute" : `Dein Inventar am ${dayText(day)}`;

  const items = pastItems(day);
  const priced = items.filter((i) => i.then !== null);
  const sum = (field) => priced.reduce((total, i) => total + i.count * i[field], 0);
  const [then, current] = [sum("then"), sum("now")];
  $("past-result").hidden = !items.length;
  $("past-result").replaceChildren(
    el("div", { className: "result-total" },
      el("h3", { textContent: "Wert an diesem Tag" }),
      el("p", { className: "hero", textContent: eur(then) }),
      el("p", { className: "sub", textContent: `${num(items.reduce((total, i) => total + i.count, 0))} Stück, ${num(items.length)} verschiedene Artikel.` })),
    el("ul", { className: "result-parts" }, resultRow({
      title: "Dieselben Artikel seitdem", small: "", count: priced.length, cost: then, diff: Math.round(current) - Math.round(then),
      costLabel: "Damals", valueLabel: "Heute", words: PRICE, none: "Dafür fehlen noch die Preise.",
    })));

  $("past-list").replaceChildren(...items.slice(0, view.shown).map(pastCard));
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

/** Datumsfeld für den gezeigten Tag, unten auf der Seite und bei der Suche. */
export function bindDay(input, onDay) {
  input.addEventListener("change", () => {
    const day = Date.parse(input.value) / 864e5;
    if (!Number.isFinite(day) || !state.past || day !== clampDay(day)) return;
    showDay(day);
    onDay();
  });
  input.addEventListener("blur", () => state.past && (input.value = isoDay(pastDay())));
}

export function initPast(shared, { onOpen, onDay }) {
  state = shared;
  openSkin = onOpen;
  bindDay($("past-day"), onDay);
  $("past-more").addEventListener("click", () => {
    view.shown += PAGE;
    renderPast();
  });
}
