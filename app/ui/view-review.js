/** Jahresrückblick: das Wichtigste eines Jahres auf einer Seite, auch als Bild. */
import { t } from "./lib/i18n.js";
import { priceAt, today } from "./lib/prices.js";
import { VALUE, resultRow, resultText } from "./lib/result.js";
import { reviewYear, reviewYears } from "./lib/review.js";
import { $, delta, el, eur, formatDay, num, tile } from "./lib/ui.js";
import { drawReview } from "./review-image.js";
import { countText, craftRow, craftWords, valuedCrafts } from "./view-crafts.js";
import { pastSeries, waitingForPast } from "./view-past.js";
import { openByName, skinRow } from "./view-skins.js";

const DAY = 864e5;
const view = { year: null };
let state;
/** Was gerade zu sehen ist, für das Bild. */
let shown = null;

/** Wert des Inventars am Anfang und Ende des Jahres, null ohne Verlauf bis dahin. */
function stockOf(year) {
  if (!state.past) return null;
  const from = Date.UTC(year - 1, 11, 31) / DAY;
  const to = Math.min(today(), Date.UTC(year, 11, 31) / DAY);
  const { first, complete } = state.past;
  // Vor dem ersten Eintrag war das Inventar leer, aber nur, wenn der Verlauf vollständig ist.
  if (to < first || (from < first && !complete)) return null;
  const values = pastSeries(from < first ? [to] : [from, to]).map((point) => Math.round(point.value));
  return { start: from < first ? 0 : values[0], end: values.at(-1), running: to === today() };
}

const dealNote = ({ buy, value, sold }) => (sold ? t`Am ${formatDay(buy.date)} für ${eur(buy.eur)} gekauft, für ${eur(value)} verkauft`
  : t`Am ${formatDay(buy.date)} für ${eur(buy.eur)} gekauft, heute ${eur(value)} wert`);

const dealRow = (deal) => skinRow(deal.skin, deal.skin.name, dealNote(deal),
  el("span", { className: "result-gain" }, delta(deal.diff), el("small", { textContent: resultText(deal.diff, deal.diff / Math.round(deal.buy.eur)) })), () => openByName(deal.skin.name));

const box = (title, ...content) => el("section", {}, el("h3", { textContent: title }), ...content);
const nothing = (textContent) => el("p", { className: "sub", textContent });

function craftBox(title, kind, sum, craft) {
  const words = craftWords(kind);
  const total = sum.count + sum.open;
  if (!total) return box(title, nothing(kind === "opened" ? t`In diesem Jahr hast du keine Kiste geöffnet.` : t`In diesem Jahr hast du keinen Trade-Up gemacht.`));
  return box(title,
    el("div", { className: "result-line" }, el("span", { textContent: `${countText(total, words)}${sum.count ? t`, ${eur(sum.cost)} bezahlt` : ""}` }),
      ...(sum.count ? [el("p", { className: "result-gain" }, delta(sum.diff))] : [])),
    ...(craft ? [craftRow(craft, `${kind === "opened" ? t`Bester Inhalt` : t`Bester Trade-Up`}, ${formatDay(new Date(craft.time))}${t`, ${eur(craft.value)} wert`}`)] : []));
}

export function renderReview() {
  const crafts = valuedCrafts();
  const years = reviewYears(state.entries, state.cash, crafts);
  $("review-content").hidden = $("review-save").hidden = $("review-year").hidden = !years.length;
  $("review-empty").hidden = years.length > 0;
  if (!years.length) return;
  if (!years.includes(view.year)) [view.year] = years;
  const { year } = view;
  $("review-year").replaceChildren(...years.map((value) => el("option", { value, textContent: value, selected: value === year })));
  $("review-title").textContent = t`Dein CS-Jahr ${year}`;

  const review = reviewYear({ entries: state.entries, cash: state.cash, skins: state.skins, crafts, year, prices: state.prices, priceNow: (name) => priceAt(state.prices[name], today()) });
  const stock = stockOf(year);
  const running = year === new Date().getFullYear();
  shown = { ...review, stock };

  $("review-result").replaceChildren(
    el("div", { className: "result-total" },
      el("h3", { textContent: running ? t`Eigenes Geld bis heute` : t`Eigenes Geld` }),
      el("p", { className: "hero", textContent: eur(review.own) }),
      el("p", { className: "sub", textContent: review.own < 0 ? t`Du hast mehr herausgeholt als hineingesteckt.` : t`Käufe, die du mit Verkaufserlösen bezahlt hast, zählen hier nicht.` }),
      el("dl", { className: "tiles" }, ...[[t`Käufe (${num(review.purchases)})`, eur(review.spent)], [t`Verkäufe (${num(review.sales)})`, eur(review.earned)]].map(tile))),
    el("ul", { className: "result-parts" },
      el("li", {}, el("div", { className: "result-line" }, el("h4", { textContent: t`Teuerster Monat` }),
        el("p", { className: "result-gain" }, el("b", { textContent: review.month ? eur(review.month.spent) : "–" }), el("small", { textContent: review.month?.title ?? t`keine Käufe` })))),
      resultRow({
        title: t`Wert deines Inventars`, small: "", count: stock ? 1 : 0, cost: stock?.start ?? 0, diff: stock ? stock.end - stock.start : 0, words: VALUE,
        costLabel: t`Am Jahresanfang`, valueLabel: stock?.running ? t`Heute` : t`Am Jahresende`, none: t`Der Inventarverlauf reicht nicht bis zu diesem Jahr zurück.`,
        note: stock ? t`Mit allem, was du gekauft, verkauft und bekommen hast.` : "",
      })));

  $("review-deals").replaceChildren(
    box(t`Bester Kauf`, review.best ? dealRow(review.best) : nothing(review.unsure ? t`Kein Kauf mit sicherem Ergebnis liegt im Plus.` : t`Kein Kauf dieses Jahres liegt im Plus.`)),
    box(t`Schlechtester Kauf`, review.worst ? dealRow(review.worst) : nothing(review.unsure ? t`Kein Kauf mit sicherem Ergebnis liegt im Minus.` : t`Kein Kauf dieses Jahres liegt im Minus.`)));
  $("review-crafts").replaceChildren(
    craftBox(t`Kisten`, "opened", review.opened, review.opened.best),
    craftBox(t`Trade-Ups`, "tradeup", review.tradeups, review.tradeups.top));

  const notes = [t`Gewinn und Verlust gelten pro Stück. Was du noch hast, zählt mit dem heutigen Preis auf CSFloat.`];
  if (review.unsure) notes.push(review.unsure === 1 ? t`Ein Kauf eines Dopplers steht nicht zur Wahl für den besten und schlechtesten Kauf, weil die Phase nicht sicher ist.`
    : t`${num(review.unsure)} Käufe von Dopplern stehen nicht zur Wahl für den besten und schlechtesten Kauf, weil die Phase nicht sicher ist.`);
  if (state.past && waitingForPast()) notes.push(t`Es laden noch Preise. Die Werte können sich deshalb noch ändern.`);
  $("review-notes").replaceChildren(...notes.map((textContent) => el("li", { textContent })));
}

async function saveImage() {
  const { year } = shown;
  const blob = await drawReview(shown);
  const url = URL.createObjectURL(blob);
  el("a", { href: url, download: `skinledger-${year}.png` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function initReview(shared) {
  state = shared;
  $("review-year").addEventListener("change", () => {
    view.year = Number($("review-year").value);
    renderReview();
  });
  $("review-save").addEventListener("click", async () => {
    $("review-save").disabled = true;
    await saveImage().catch(console.error);
    $("review-save").disabled = false;
  });
}
