import { t } from "./i18n.js";
import { delta, el, eur, num, shareText } from "./ui.js";

/** Wie das Ergebnis heißt: [mehr, weniger, gleich]. */
export const GAIN = [t`Gewinn`, t`Verlust`, t`Weder Gewinn noch Verlust`];
export const PRICE = [t`teurer`, t`günstiger`, t`Preis unverändert`];
export const VALUE = [t`mehr`, t`weniger`, t`Wert unverändert`];

/** Das Ergebnis in Worten. „-15 %“ allein ließe sich auch als Gebühr lesen. */
export function resultText(diff, ratio, [more, less, same] = GAIN) {
  if (!Math.round(diff)) return same;
  const word = diff > 0 ? more : less;
  return ratio ? `${shareText(Math.abs(ratio))} ${word}` : word;
}

/** Ein Stück Balken, `cents` im Verhältnis zu `scale`. */
export function barPart(className, cents, scale) {
  const node = el("span", { className });
  node.style.width = `${(cents / scale) * 100}%`;
  return node;
}

export const bar = (parts, className = "") => el("span", { className: `result-bar ${className}`, ariaHidden: "true" }, ...parts);

/** Voll ist der kleinere Betrag. Was gegenüber `cost` fehlt oder dazukam, ist abgesetzt. */
export function gainBar(cost, value, scale = Math.max(1, cost, value), className) {
  return bar([
    barPart("kept", Math.min(cost, value), scale),
    ...(value === cost ? [] : [barPart(value > cost ? "up" : "down", Math.abs(value - cost), scale)]),
  ], className);
}

/** Mit gerundeten Beträgen rechnen, damit die gezeigten Zahlen genau aufgehen. */
function rounded(part) {
  const [cost, diff] = [Math.round(part.cost), Math.round(part.diff)];
  return { ...part, cost, diff, value: cost + diff };
}

/**
 * Vorher, nachher und der Unterschied: { title, small, count, cost, diff, costLabel, valueLabel,
 * note, none, words }, Beträge in Cent. Ohne `count` steht dort nur `none`.
 */
export function resultRow(part, scale) {
  const { title, count, cost, diff, value, valueLabel, note, none, words, costLabel = t`Gekauft für`, small = t`${num(count)} Stück` } = rounded(part);
  const head = el("h4", {}, title, ...(count && small ? [el("small", { textContent: small })] : []));
  if (!count) return el("li", {}, head, el("p", { className: "sub", textContent: none }));
  // Das Farbfeld gehört zum vollen Teil des Balkens, also zum kleineren der beiden Beträge.
  const key = (wanted) => (wanted ? [el("i")] : []);
  return el("li", {},
    el("div", { className: "result-line" }, head,
      el("p", { className: "result-gain" }, delta(diff), el("small", { textContent: resultText(diff, cost && diff / cost, words) }))),
    gainBar(cost, value, scale),
    el("div", { className: "result-line" },
      el("span", {}, ...key(diff > 0), `${costLabel} `, el("b", { textContent: eur(cost) })),
      el("span", {}, ...key(diff <= 0), `${valueLabel} `, el("b", { textContent: eur(value) }))),
    ...(note ? [el("p", { className: "sub", textContent: note })] : []));
}

/** Gesamtergebnis groß, daneben woraus es entsteht. Beide Balken haben denselben Maßstab. */
export function showResult(host, parts) {
  const rows = parts.map(rounded);
  const sum = (field) => rows.reduce((total, r) => total + r[field], 0);
  const [count, cost, diff, value] = ["count", "cost", "diff", "value"].map(sum);
  const scale = Math.max(1, ...rows.flatMap((r) => [r.cost, r.value]));
  host.replaceChildren(
    el("div", { className: "result-total" },
      el("h3", { textContent: t`Dein Ergebnis` }),
      ...(count ? [
        el("p", { className: "hero" }, delta(diff)),
        el("p", { className: "result-word", textContent: resultText(diff, cost && diff / cost) }),
        el("p", { className: "sub", textContent: t`${num(count)} Stück für ${eur(cost)} gekauft. Erlös und heutiger Wert zusammen: ${eur(value)}.` }),
      ] : [el("p", { className: "sub", textContent: t`Sobald zu einem Skin Kaufpreis und Verkauf oder heutiger Preis bekannt sind, steht hier dein Gewinn oder Verlust.` })])),
    el("ul", { className: "result-parts" }, ...rows.map((r) => resultRow(r, scale))));
}
