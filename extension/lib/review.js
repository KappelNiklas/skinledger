import { sumCrafts } from "./crafts.js";
import { analyze, monthlyFlow } from "./ledger.js";

/**
 * Was jeder Kauf eines Jahres bis heute gebracht hat: [{ skin, buy, value, diff, sold }]. Verkauftes
 * zählt mit dem Erlös, Vorhandenes mit dem heutigen Preis. Was weg ist, hat kein Ergebnis.
 */
export function dealsOf(skins, year, priceNow) {
  return skins.flatMap((skin) => skin.lots.filter((lot) => lot.status !== "gone" && lot.status !== "unknown").flatMap((lot) => lot.buys.map((buy, i) => {
    const sold = lot.status === "sold";
    const value = sold ? lot.sales[i].eur : priceNow(skin.name);
    return { skin, buy, value, sold, diff: value === null ? null : Math.round(value) - Math.round(buy.eur) };
  }))).filter(({ buy, diff }) => diff !== null && buy.date.getFullYear() === year);
}

const pickBy = (list, better) => list.reduce((best, item) => (!best || better(item, best) ? item : best), null);

/** Alles für den Rückblick auf ein Jahr. `crafts` sind bewertet, siehe valueCrafts. */
export function reviewYear({ entries, cash, skins, crafts, priceNow, year, now = new Date() }) {
  const sums = analyze(entries, String(year), now, cash);
  const deals = dealsOf(skins, year, priceNow);
  const best = pickBy(deals, (a, b) => a.diff > b.diff);
  const worst = pickBy(deals, (a, b) => a.diff < b.diff);
  const month = pickBy(monthlyFlow(entries, String(year), now, cash), (a, b) => a.spent > b.spent);
  const mine = crafts.filter((craft) => new Date(craft.time).getFullYear() === year);
  const tradeups = mine.filter((craft) => craft.kind === "tradeup");
  return {
    year, own: sums.totalOwn, spent: sums.totalSpent, earned: sums.totalEarned, purchases: sums.purchases, sales: sums.sales,
    month: month?.spent > 0 ? month : null,
    best: best?.diff > 0 ? best : null, worst: worst?.diff < 0 ? worst : null,
    opened: sumCrafts(mine.filter((craft) => craft.kind === "opened")),
    tradeups: { ...sumCrafts(tradeups), top: pickBy(tradeups.filter((craft) => craft.diff !== null), (a, b) => a.diff > b.diff) },
  };
}

/** Jahre mit Geschäften, Ein- oder Auszahlungen oder Öffnungen, neueste zuerst. */
export const reviewYears = (entries, cash, crafts) =>
  [...new Set([...entries, ...cash].filter((e) => e.date && e.eur !== null).map((e) => e.date.getFullYear()).concat(crafts.map((c) => new Date(c.time).getFullYear())))].sort((a, b) => b - a);
