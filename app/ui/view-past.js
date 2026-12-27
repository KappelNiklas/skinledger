import { locale, t } from "./lib/i18n.js";
import { isCheap, priceAt, today } from "./lib/prices.js";
import { eachStock } from "./lib/stock.js";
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

/** Wie eachStock. Für heute gilt das zuletzt geladene Inventar. */
const stocks = (days, use) => eachStock(days, state.past.counts, state.past.events, (stock, day) =>
  use(day === today() && state.items ? new Map(state.items.map((i) => [i.name, i.count])) : stock, day));

/** Wert, den das Inventar an jedem dieser Tage wirklich hatte. */
export const pastSeries = (days) => stocks(days, (stock, day) => {
  let value = 0;
  for (const [name, count] of stock) value += count * (priceAt(state.prices[name], day) ?? 0);
  return { day, value };
});

/** Der Verlauf fehlt noch, bei billigen Artikeln wird er gar nicht erst geladen. */
const isWaiting = (name) => !state.hasHistory(name) && !isCheap(state.inventory?.floatPrices?.[name]);
export const waitingForPast = () => [...state.past.looks.keys()].filter(isWaiting).length;

export function pastCard({ name, count, then, now }) {
  const look = state.past.looks.get(name);
  const price = (value) => (value !== null ? eur(value) : isWaiting(name) ? t`lädt …` : t`kein Preis`);
  return itemCard({
    name, icon: look?.icon, color: look?.color, count, onOpen: () => openSkin(name),
    pairs: [[t`Damals`, price(then)], [t`Heute`, price(now)]],
    change: [then, now],
    footer: then === null
      ? el("span", { className: "gain flat", textContent: "\u00a0" })
      : gainText({ diff: Math.round(now) - Math.round(then), ratio: then ? now / then - 1 : 0 }, { words: PRICE }),
  });
}

/** Was am Ende dieses Tages im Inventar lag, Teuerstes zuerst. Ohne Preis sind `then` und `now` null. */
export function pastItems(day) {
  const [stock] = stocks([day], (one) => [...one]);
  return stock.map(([name, count]) => {
    const waiting = isWaiting(name);
    const at = (when) => (waiting ? null : priceAt(state.prices[name], when));
    return { name, count, then: at(day), now: at(today()) };
  }).sort((a, b) => (b.then ?? -1) - (a.then ?? -1) || a.name.localeCompare(b.name, locale));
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
  $("past-title").textContent = day === now ? t`Dein Inventar heute` : t`Dein Inventar am ${dayText(day)}`;

  const items = pastItems(day);
  const priced = items.filter((i) => i.then !== null);
  const sum = (field) => priced.reduce((total, i) => total + i.count * i[field], 0);
  const [then, current] = [sum("then"), sum("now")];
  $("past-result").hidden = !items.length;
  $("past-result").replaceChildren(
    el("div", { className: "result-total" },
      el("h3", { textContent: t`Wert an diesem Tag` }),
      el("p", { className: "hero", textContent: eur(then) }),
      el("p", { className: "sub", textContent: t`${num(items.reduce((total, i) => total + i.count, 0))} Stück, ${num(items.length)} verschiedene Artikel.` })),
    el("ul", { className: "result-parts" }, resultRow({
      title: t`Dieselben Artikel seitdem`, small: "", count: priced.length, cost: then, diff: Math.round(current) - Math.round(then),
      costLabel: t`Damals`, valueLabel: t`Heute`, words: PRICE, none: t`Dafür fehlen noch die Preise.`,
    })));

  $("past-list").replaceChildren(...items.slice(0, view.shown).map(pastCard));
  $("past-more").hidden = items.length <= view.shown;
  const notes = [];
  if (!items.length) notes.push(t`An diesem Tag lag nichts in deinem Inventar, was sich verkaufen lässt.`);
  const waiting = items.filter((i) => isWaiting(i.name)).length;
  const none = items.length - priced.length - waiting;
  if (waiting) notes.push(t`Für ${num(waiting)} Artikel wird der Preisverlauf noch geladen. Sie fehlen so lange im Wert.`);
  if (none) notes.push(t`Ohne Preis auf CSFloat und deshalb nicht im Wert enthalten: ${num(none)} Artikel.`);
  if (items.some((i) => !state.hasHistory(i.name) && isCheap(state.inventory?.floatPrices?.[i.name]))) notes.push(t`Bei Artikeln für wenige Cent gilt auch für damals der heutige Preis.`);
  if (state.past.unclear) notes.push(t`Bei ${num(state.past.unclear)} Stücken zeigt Steam nur, dass sie dazukamen, nicht wann sie gingen, etwa in eine Lagereinheit. Sie fehlen hier.`);
  if (!state.past.complete) notes.push(t`Ältere Teile des Verlaufs fehlen noch. Klicke auf „Aktualisieren“, um weiterzuladen.`);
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
