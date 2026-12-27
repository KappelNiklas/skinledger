import { t } from "./i18n.js";
import { GAIN, gainBar, resultText } from "./result.js";
import { delta, el, itemImage, num, signed, splitName } from "./ui.js";

/** Auch wonach es auf der Karte aussieht, soll sich finden lassen, etwa „Kiste“ bei „Glove Case“. */
export const searchText = (name) => `${name} ${splitName(name).kind}`;

/**
 * Gewinn in Worten, damit er nicht nur an Farbe und Vorzeichen hängt. Der Betrag gilt pro Stück. Ein nur vermuteter
 * (`gain.unsure`) steht ohne Farbe da.
 */
export function gainText(gain, { note = "", words = GAIN } = {}) {
  if (!gain) return el("span", { className: "gain flat", textContent: t`Kaufpreis unbekannt` });
  const cents = Math.round(gain.diff);
  if (gain.unsure) {
    return el("span", { className: "gain flat", title: t`Die Phase dieses Dopplers steht nicht fest. Kauf oder Preis können zu einer anderen gehören, dann ist das Ergebnis ein ganz anderes.` },
      el("span", { textContent: t`Unsicher: ${resultText(cents, gain.ratio, words) + note}` }), ...(cents ? [el("span", { className: "delta", textContent: `≈ ${signed(cents)}` })] : []));
  }
  return el("span", { className: `gain ${cents > 0 ? "up" : cents < 0 ? "down" : "flat"}` },
    el("span", { textContent: resultText(cents, gain.ratio, words) + note }), ...(cents ? [delta(cents)] : []));
}

/** Schmaler Balken über dem Ergebnis: was von `from` übrig ist oder dazukam. Ohne Vergleich bleibt er leer. */
export const cardBar = (from, to) => (from === null || to === null ? el("span", { className: "result-bar" }) : gainBar(Math.round(from), Math.round(to)));

/** Name auf einer Karte in drei Zeilen. */
export function cardName(name) {
  const { kind, title, detail } = splitName(name);
  return el("span", { className: "card-name" }, el("span", { className: "kind", textContent: kind }), el("strong", { textContent: title }), el("span", { className: "kind", textContent: detail || "\u00a0" }));
}

/** Karte für einen Artikel im Inventar, `pairs` sind [Bezeichnung, Betrag], `change` ist [vorher, nachher]. */
export function itemCard({ name, icon, color, count, pairs, change, footer, onOpen }) {
  const button = el("button", { type: "button", className: "card" },
    itemImage(icon, 256, color),
    ...(count > 1 ? [el("span", { className: "badge", textContent: `${num(count)}×` })] : []),
    cardName(name),
    el("span", { className: "pairs" }, ...pairs.map(([label, value]) => el("span", {}, el("small", { textContent: label }), " ", el("b", { textContent: value })))),
    cardBar(...change), footer);
  button.addEventListener("click", onOpen);
  return el("li", {}, button);
}

/** Gleich gebliebene Karten bleiben stehen, sonst flackern beim Tippen die Bilder. */
export function showCards(list, cards) {
  const old = new Map([...list.children].map((li) => [li.textContent, li]));
  const next = cards.map((li) => (old.get(li.textContent)?.isEqualNode(li) ? old.get(li.textContent) : li));
  if (next.length !== list.children.length || next.some((li, i) => li !== list.children[i])) list.replaceChildren(...next);
}

/** Gleicher Text wird nicht neu gesetzt, sonst liest ein Screenreader ihn bei jedem Zeichnen vor. */
export const showText = (node, text) => node.textContent !== text && (node.textContent = text);

/** Leert ein Suchfeld wie das x darin. */
export function clearSearch(input) {
  input.value = "";
  input.dispatchEvent(new Event("input"));
  input.focus();
}

/** Leere Ansicht mit Weg zurück. `actions` sind [Beschriftung, Funktion], ohne `content` verschwindet sie. */
export function showNothing(host, input, content) {
  host.hidden = !content;
  if (!content) return;
  const { title, text, actions = [] } = content;
  const buttons = [...actions, [t`Suche leeren`, () => clearSearch(input)]].map(([textContent, run], i) => {
    const button = el("button", { type: "button", className: i < actions.length ? "" : "quiet", textContent });
    button.addEventListener("click", () => {
      run();
      // Der Knopf ist danach weg, der Fokus soll es nicht sein.
      input.focus();
    });
    return button;
  });
  const parts = [el("h3", { textContent: title }), el("p", { textContent: text }), el("div", { className: "row" }, ...buttons)];
  if (host.textContent !== parts.map((p) => p.textContent).join("")) host.replaceChildren(...parts);
}
