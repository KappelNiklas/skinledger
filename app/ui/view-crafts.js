/** Bereich „Kisten“: was geöffnete Kisten und Trade-Ups gekostet und gebracht haben. */
import { byBox, sumCrafts, valueCrafts } from "./lib/crafts.js";
import { lacksPhase } from "./lib/phases.js";
import { priceAt } from "./lib/prices.js";
import { gainBar, resultRow, resultText } from "./lib/result.js";
import { $, delta, el, eur, formatDay, num, radioGroup } from "./lib/ui.js";
import { openByName, skinRow } from "./view-skins.js";

const PAGE = 30;
const BOXES = 8;
const TEXT = {
  opened: {
    title: "Was deine Kisten gebracht haben", list: "Jede Öffnung", got: "Inhalt wert", best: "Wertvollster Inhalt",
    one: "Öffnung", many: "Öffnungen", none: "Hier steht jede Kiste, die du geöffnet hast. Im Inventarverlauf von Steam ist bisher keine.",
  },
  tradeup: {
    title: "Was deine Trade-Ups gebracht haben", list: "Jeder Trade-Up", got: "Ergebnis wert", best: "Wertvollstes Ergebnis",
    one: "Trade-Up", many: "Trade-Ups", none: "Hier steht jeder Trade-Up, den du gemacht hast. Im Inventarverlauf von Steam ist bisher keiner.",
  },
};

const view = { kind: "opened", period: "all", shown: PAGE, allBoxes: false };
let state;
let setKind;

/** Preise ändern sich beim Laden laufend, deshalb wird bei jedem Zeichnen neu bewertet. */
export const valuedCrafts = () => valueCrafts(state.crafts, (name, day) => priceAt(state.prices[name], day));

export const lookOf = (name) => state.skins.find((skin) => skin.name === name) ?? state.looks[name] ?? {};
const yearOf = (craft) => new Date(craft.time).getFullYear();
const listText = (items) => items.map(({ name, count }) => (count > 1 ? `${num(count)}× ${name}` : name)).join(", ");
export const countText = (n, { one, many }) => `${num(n)} ${n === 1 ? one : many}`;
export const craftWords = (kind) => TEXT[kind];

const gainSide = (diff, cost) => el("span", { className: "result-gain" }, delta(diff), el("small", { textContent: resultText(diff, cost && diff / cost) }));

/** Zeile für ein Ergebnis. `note` steht unter dem Namen. */
export function craftRow(craft, note) {
  const name = craft.results.reduce((best, item) => ((lookOf(item.name).icon && !lookOf(best.name).icon) ? item : best)).name;
  const side = craft.diff === null ? el("span", { className: "result-gain" }, el("small", { textContent: "Preis fehlt" })) : gainSide(craft.diff, Math.round(craft.cost));
  return skinRow(lookOf(name), listText(craft.results), note, side, () => openByName(name),
    ...(craft.diff === null ? [] : [gainBar(Math.round(craft.cost), Math.round(craft.value), undefined, "thin")]));
}

function craftNote(craft) {
  const from = craft.kind === "opened" ? `aus ${craft.box ?? "unbekannter Kiste"}` : `aus ${listText(craft.used)}`;
  const money = craft.diff === null ? "" : `, ${eur(craft.cost)}${craft.guessed ? " (geschätzt)" : ""} bezahlt, ${eur(craft.value)} wert`;
  return `${formatDay(new Date(craft.time))}, ${from}${money}`;
}

function renderPeriods(crafts) {
  const years = [...new Set(crafts.map(yearOf))].sort((a, b) => b - a).map(String);
  if (view.period !== "all" && !years.includes(view.period)) view.period = "all";
  $("craft-period").replaceChildren(...[["all", "Gesamt"], ...years.map((year) => [year, year])]
    .map(([value, textContent]) => el("option", { value, textContent, selected: value === view.period })));
}

function renderSum(sum, words) {
  const { best } = sum;
  $("craft-result").replaceChildren(
    el("div", { className: "result-total" },
      el("h3", { textContent: words.title }),
      ...(sum.count ? [
        el("p", { className: "hero" }, delta(sum.diff)),
        el("p", { className: "result-word", textContent: resultText(sum.diff, sum.cost && sum.diff / sum.cost) }),
        el("p", { className: "sub", textContent: `${countText(sum.count, words)}, davon ${num(sum.won)} mit Gewinn.` }),
      ] : [el("p", { className: "sub", textContent: "Die Preise dafür fehlen noch." })])),
    el("div", { className: "result-side" },
      el("ul", { className: "result-parts" }, resultRow({
        title: "Im Vergleich", small: "", count: sum.count, cost: sum.cost, diff: sum.diff, costLabel: "Bezahlt", valueLabel: words.got, none: "Noch nichts zu vergleichen.",
      })),
      ...(best ? [el("h4", { textContent: words.best }), skinRow(lookOf(best.results[0].name), listText(best.results), formatDay(new Date(best.time)),
        el("b", { className: "result-price", textContent: eur(best.value) }), () => openByName(best.results[0].name))] : [])));
}

function renderBoxes(crafts) {
  const boxes = view.kind === "opened" ? byBox(crafts) : [];
  $("craft-boxes-box").hidden = !boxes.length;
  $("craft-boxes").replaceChildren(...boxes.slice(0, view.allBoxes ? undefined : BOXES).map(({ box, count, open, cost, value, diff }) => {
    const note = `${num(count + open)}× geöffnet${count ? `, ${eur(cost)} bezahlt, Inhalt ${eur(value)} wert` : ""}`;
    const side = count ? gainSide(diff, cost) : el("span", { className: "result-gain" }, el("small", { textContent: "Preis fehlt" }));
    return el("li", {}, skinRow(box ? lookOf(box) : {}, box ?? "Unbekannte Kiste", note, side, () => box && openByName(box), ...(count ? [gainBar(cost, value, undefined, "thin")] : [])));
  }));
  $("craft-boxes-more").hidden = view.allBoxes || boxes.length <= BOXES;
}

function renderList(crafts, words) {
  const order = {
    recent: (a, b) => b.time - a.time,
    // Ohne Preis immer am Ende.
    up: (a, b) => (a.diff === null) - (b.diff === null) || b.diff - a.diff,
    down: (a, b) => (a.diff === null) - (b.diff === null) || a.diff - b.diff,
    value: (a, b) => (b.value ?? -1) - (a.value ?? -1),
  }[$("craft-sort").value];
  $("craft-list-title").textContent = words.list;
  $("craft-list").replaceChildren(...crafts.toSorted(order).slice(0, view.shown).map((craft) => el("li", {}, craftRow(craft, craftNote(craft)))));
  $("craft-more").hidden = crafts.length <= view.shown;
}

function renderNotes(crafts, sum) {
  const notes = [];
  const count = (test) => crafts.filter(test).length;
  const at = (n) => `Bei ${n === 1 ? (view.kind === "opened" ? "einer Öffnung" : "einem Trade-Up") : countText(n, TEXT[view.kind])}`;
  if (view.kind === "opened") {
    const [free, guessed] = [count((c) => c.free), count((c) => c.guessed)];
    if (free) notes.push(`${at(free)} war die Kiste nicht gekauft, zum Beispiel ein Drop. Sie zählt mit 0 €.`);
    if (guessed) notes.push(`${at(guessed)} fehlt der Kauf des Schlüssels. Sein Preis ist geschätzt.`);
  } else {
    const guessed = count((c) => c.guessed);
    if (guessed) notes.push(`${at(guessed)} hast du nicht alle Skins gekauft. Die übrigen zählen mit ihrem Preis an dem Tag.`);
  }
  const dopplers = count((c) => c.diff !== null && [...c.results, ...c.used].some(({ name }) => lacksPhase(name)));
  if (dopplers) notes.push(`${at(dopplers)} ist die Phase eines Dopplers nicht bekannt. Dort gilt der Preis für alle Phasen zusammen.`);
  if (sum.open) notes.push(`Nicht mitgezählt, weil ein Preis fehlt oder noch lädt: ${num(sum.open)}.`);
  notes.push("Hast du das Ergebnis verkauft, zählt dein Erlös, sonst der heutige Preis auf CSFloat.");
  if (state.history?.older) notes.push("Ältere Teile des Verlaufs fehlen noch. Klicke auf „Aktualisieren“, um weiterzuladen.");
  $("craft-notes").replaceChildren(...notes.map((textContent) => el("li", { textContent })));
}

export function renderCrafts() {
  setKind(view.kind);
  const words = TEXT[view.kind];
  const mine = valuedCrafts().filter((craft) => craft.kind === view.kind);
  renderPeriods(mine);
  const crafts = mine.filter((craft) => view.period === "all" || yearOf(craft) === Number(view.period));
  $("craft-empty").hidden = crafts.length > 0;
  $("craft-content").hidden = !crafts.length;
  $("craft-period").disabled = !mine.length;
  if (!crafts.length) {
    $("craft-reason").textContent = state.history?.events?.length ? words.none : "Klicke auf „Aktualisieren“, dann holt SkinLedger deinen Inventarverlauf von Steam.";
    return;
  }
  const sum = sumCrafts(crafts);
  renderSum(sum, words);
  renderBoxes(crafts);
  renderList(crafts, words);
  renderNotes(crafts, sum);
}

export function initCrafts(shared) {
  state = shared;
  const again = (change) => () => {
    Object.assign(view, { shown: PAGE, allBoxes: false }, change());
    renderCrafts();
  };
  setKind = radioGroup("craft-kind", (kind) => again(() => ({ kind }))());
  $("craft-period").addEventListener("change", again(() => ({ period: $("craft-period").value })));
  $("craft-sort").addEventListener("input", again(() => ({ allBoxes: view.allBoxes })));
  $("craft-more").addEventListener("click", again(() => ({ shown: view.shown + PAGE, allBoxes: view.allBoxes })));
  $("craft-boxes-more").addEventListener("click", again(() => ({ shown: view.shown, allBoxes: true })));
}
