import { t } from "./lib/i18n.js";
import { latestRate } from "./alerts.js";
import { SALE_FEE } from "./lib/csfloat.js";
import { hasPhase, lacksPhase, marketName } from "./lib/phases.js";
import { $, delta, el, eur, eurAxis } from "./lib/ui.js";
import { floatNet, saleVerdict, steamLimits, steamNet } from "./sale.js";

/** Ungefähre Beträge ohne Nachkommastellen. */
const about = eurAxis(100);
const LOADING = t`Preis wird geladen …`;
/** Letzte Antwort je Artikel, damit beim Neuzeichnen nichts flackert. Fehlt sie, lädt der Preis noch. */
const answers = new Map();
let current = null;

/** Ein Marktplatz: Betrag nach Gebühren und Vergleich mit dem Kaufpreis, sonst der Grund, warum er fehlt. */
function place(title, kind, { price, net, reason }, paid) {
  const head = el("h4", {}, title, el("small", { textContent: kind }));
  if (net === null) return el("li", {}, head, el("p", { className: "sub", textContent: reason }));
  return el("li", {}, head,
    el("p", { className: "sale-net" }, el("b", { textContent: eur(net) }),
      ...(paid === null ? [] : [el("span", {}, delta(net - Math.round(paid)), t` zum Kaufpreis`)])),
    el("p", { className: "sub", textContent: t`Preis ${eur(price)}, davon ${eur(price - net)} Gebühr` }));
}

function steamSide(price, limits, answer) {
  if (price > limits.most) return { net: null, reason: t`Zu teuer für den Steam-Markt, dort sind höchstens etwa ${about(limits.most)} erlaubt.` };
  if (answer === undefined) return { net: null, reason: LOADING };
  if (answer === null) return { net: null, reason: t`Preis gerade nicht abrufbar.` };
  if (answer.cents === null) return { net: null, reason: t`Gerade kein Preis am Steam-Markt.` };
  return { price: answer.cents, net: steamNet(answer.cents) };
}

function render() {
  const { lot, price, loading, limits, general } = current;
  const { name } = lot.skin;
  const float = price === null ? { net: null, reason: loading ? LOADING : t`CSFloat kennt gerade keinen Preis.` }
    : { price: Math.round(price), net: floatNet(price, SALE_FEE) };
  const steam = steamSide(price, limits, answers.get(marketName(name)));
  // Steam nennt nur den Preis der günstigsten Phase. Mit dem einer anderen lässt er sich nicht vergleichen.
  const comparable = !hasPhase(name) || general;
  $("sale-places").replaceChildren(place("CSFloat", "auszahlbar", float, lot.paid), place(t`Steam-Markt`, t`nur Guthaben`, steam, comparable ? lot.paid : null));
  $("sale-verdict").textContent = comparable ? saleVerdict(float.net, steam.net, eur) : "";
  $("sale-note").textContent = [
    !comparable && steam.net !== null && t`Der Steam-Markt trennt nicht nach Doppler-Phasen, sein Preis gilt für die günstigste. Deine Phase kann dort mehr bringen.`,
    (lacksPhase(name) || general) && t`Die Phase zählt hier nicht: Gerechnet ist mit dem Preis für alle zusammen, meist dem der günstigsten.`,
    steam.price > limits.most / 2 && t`Steam lässt den Verkauf nur zu, wenn dein Guthaben danach nicht über etwa ${about(limits.wallet)} liegt.`,
    t`Steam-Guthaben lässt sich nicht auszahlen. CSFloat nimmt beim Auszahlen noch 0,5 bis 2,5 %, je nach deinen bisherigen Verkäufen, und für den Umtausch in Euro womöglich 0,6 bis 1 %.`,
  ].filter(Boolean).join(" ");
}

async function load(name) {
  let answer = null;
  try {
    answer = await native.steamPrice(name);
  } catch (error) {
    console.error(error);
  }
  answers.set(name, answer);
  if (current && marketName(current.lot.skin.name) === name) render();
}

/**
 * Zeigt, was ein Stück heute bringt. `lot` ist der Posten, den die Person noch hat, sonst null.
 * `price` ist sein heutiger Preis auf CSFloat in Euro-Cent, bei `general` der für alle Doppler-Phasen.
 */
export function showSale(lot, price, { loading, rates, general = false }) {
  $("skin-sale").hidden = !lot;
  current = lot && { lot, price, loading, general, limits: steamLimits(latestRate(rates)?.value ?? 1) };
  if (!lot) return;
  render();
  // Was dort nicht verkauft werden darf, braucht keinen Abruf. Zwischengespeichert wird in steam-price.js.
  if (!(price > current.limits.most)) load(marketName(lot.skin.name));
}
