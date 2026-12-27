import { locale, t } from "./lib/i18n.js";
import { itemCard, gainText, searchText, showCards, showNothing, showText } from "./lib/cards.js";
import { gainToday } from "./lib/portfolio.js";
import { priceAt, today } from "./lib/prices.js";
import { $, el, eur, num, radioGroup, showTooltip } from "./lib/ui.js";
import { bindDay, dayText, pastCard, pastDay, pastItems, showDayField } from "./view-past.js";

const PAGE = 48;

const view = { scope: "today", shown: PAGE };
let state;
let openSkin;
let rerender;
let setScope;

function todayItems() {
  return (state.items ?? []).map((item) => ({ ...item, now: priceAt(state.prices[item.name], today()) }))
    .sort((a, b) => (b.now ?? -1) - (a.now ?? -1) || a.name.localeCompare(b.name, locale));
}

function todayCard({ name, icon, color, count, now }) {
  const price = (factor) => (now !== null ? eur(Math.round(now) * factor) : state.hasHistory(name) ? t`kein Preis` : t`lädt …`);
  // Beim Aktualisieren ist das Inventar kurz neuer als die daraus gebauten Skins.
  const lot = state.skins.find((s) => s.name === name)?.lots[0];
  const gain = lot ? gainToday(lot, state.prices[name]) : null;
  return itemCard({
    name, icon, color, count, onOpen: () => openSkin(name),
    pairs: [[t`Pro Stück`, price(1)], [t`Gesamt`, price(count)]],
    change: [gain?.unsure ? null : lot?.paid ?? null, now],
    footer: now === null ? el("span", { className: "gain flat", textContent: "\u00a0" }) : gainText(gain, { note: count > 1 ? t` pro Stück` : "" }),
  });
}

function summary(items, past) {
  const priced = items.filter((i) => i.now !== null);
  const sum = (field) => eur(priced.reduce((total, i) => total + Math.round(i[field]) * i.count, 0));
  const value = !priced.length ? "" : past ? t`, damals zusammen ${sum("then")}, heute ${sum("now")}` : t`, zusammen ${sum("now")}`;
  const open = items.length - priced.length;
  return t`${num(items.length)} Artikel gefunden: ${num(items.reduce((n, i) => n + i.count, 0))} Stück${value}.`
    + (open ? t` Ohne Preis und nicht mitgezählt: ${num(open)} Artikel.` : "");
}

/** Statt der Inventarseite nur Treffer, wahlweise von heute oder vom gewählten Tag. */
export function renderFound(match) {
  const hasToday = Boolean(state.items?.length);
  const day = pastDay();
  const both = hasToday && day !== null;
  const scope = both ? view.scope : hasToday ? "today" : "past";
  const past = scope === "past";
  const find = (items) => items.filter((i) => match(searchText(i.name)));
  const hits = {
    today: hasToday ? find(todayItems()) : [],
    past: both || past ? find(pastItems(day)) : [],
  };
  const items = hits[scope];

  $("found-scopes").hidden = !both;
  setScope(scope);
  if (both) $("found-day-name").textContent = dayText(day);
  for (const id of ["today", "past"]) $(`found-${id}-count`).textContent = num(hits[id].length);
  $("found-title").textContent = past ? t`Dein Inventar am ${dayText(day)}` : t`Dein Inventar heute`;
  $("found-day-field").hidden = !past;
  if (past) showDayField($("found-day"));

  showText($("found-summary"), items.length ? summary(items, past) : t`0 Artikel gefunden.`);
  showCards($("found-list"), items.slice(0, view.shown).map(past ? pastCard : todayCard));
  $("found-more").hidden = items.length <= view.shown;

  const query = $("inventory-search").value.trim();
  const other = past ? "today" : "past";
  const nothing = hits[other].length ? {
    title: past ? t`An diesem Tag nicht in deinem Inventar` : t`Heute nicht in deinem Inventar`,
    text: past ? t`Heute gibt es zu „${query}“ aber ${num(hits[other].length)} Treffer.` : t`Am ${dayText(day)} gab es zu „${query}“ aber ${num(hits[other].length)} Treffer.`,
    actions: [[past ? t`Heutige Treffer zeigen` : t`Treffer vom ${dayText(day)} zeigen`, () => showScope(other)]],
  } : {
    title: t`Nichts gefunden zu „${query}“`,
    text: `${both ? t`Weder heute noch am ${dayText(day)} lag so etwas in deinem Inventar.` : t`So etwas liegt nicht in deinem Inventar.`} ${t`Prüfe die Schreibweise oder such mit weniger Wörtern.`}`,
  };
  showNothing($("found-nothing"), $("inventory-search"), items.length ? null : nothing);
}

function showScope(scope) {
  view.scope = scope;
  view.shown = PAGE;
  rerender();
}

export function initFound(shared, { onOpen, onChange }) {
  state = shared;
  openSkin = onOpen;
  rerender = onChange;
  setScope = radioGroup("found-scope", showScope);
  bindDay($("found-day"), onChange);
  $("inventory-search").addEventListener("input", () => {
    view.shown = PAGE;
    // Das Diagramm verschwindet bei der Suche, sein Tooltip muss mit.
    showTooltip(null);
    onChange();
  });
  $("found-more").addEventListener("click", () => {
    view.shown += PAGE;
    onChange();
  });
}
