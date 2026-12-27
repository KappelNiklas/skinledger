/** Was ein Verkauf heute nach Gebühren bringt, als reine Rechnung in Euro-Cent. Anzeige: view-sale.js. */
import { t } from "./lib/i18n.js";

/** Käufer zahlen den Betrag des Verkäufers plus 5 % für Steam und 10 % für CS2, siehe Steams Markt-FAQ. */
const STEAM_FEES = [0.05, 0.1];
/** Höchstpreis eines Angebots und höchstes Guthaben in US-Dollar, in Euro gelten bei Steam ähnliche Werte. */
const MOST_USD = 1800;
const WALLET_USD = 2000;

/** Gerechnet wie in Steams economy_common.js: jede Gebühr abgerundet, mindestens 1 Cent. */
const withFees = (net) => net + STEAM_FEES.reduce((sum, fee) => sum + Math.max(1, Math.floor(net * fee)), 0);

/** Was vom Marktpreis beim Verkäufer ankommt. Das sind rund 13 % weniger, nicht 15 %, weil die Gebühren obendrauf kommen. */
export function steamNet(price) {
  // Durchs Abrunden beider Gebühren bleiben bis zu 2 Cent mehr, als der Prozentsatz verspricht.
  let net = Math.ceil((price + 2) / 1.15);
  while (net > 0 && withFees(net) > price) net--;
  return net;
}

/** CSFloat rundet seine Gebühr auf den nächsten Cent auf. Der kleine Abzug fängt Rechenfehler wie 7,000000001 ab. */
export const floatNet = (price, fee) => Math.round(price) - Math.ceil(Math.round(price) * fee - 1e-6);

/** Steams Grenzen in Euro-Cent, auf volle 50 € abgerundet, denn die genauen Werte nennt Steam nicht. */
export function steamLimits(usdPerEur) {
  const euro = (usd) => Math.floor(usd / usdPerEur / 50) * 5000;
  return { most: euro(MOST_USD), wallet: euro(WALLET_USD) };
}

/** Wo mehr herauskommt. Die höhere Zahl allein ist kein Rat: Steam zahlt nur Guthaben. */
export function saleVerdict(float, steam, eur) {
  if (float === null || steam === null) return "";
  if (steam > float) return t`Mehr Geld: Steam (+${eur(steam - float)}), aber nur als Guthaben.`;
  if (float > steam) return t`Mehr Geld: CSFloat (+${eur(float - steam)}), auszahlbar.`;
  return t`Beide bringen gleich viel, auszahlen lässt sich nur das Geld von CSFloat.`;
}
