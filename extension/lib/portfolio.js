import { fatesOf, itemMoves, notBought, notSold } from "./fate.js";
import { priceAt, today } from "./prices.js";

export const average = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);

/**
 * Ordnet Käufe und Verkäufe je Artikelname zu. Verkauft gilt zuerst, was zuerst gekauft
 * wurde; was noch im Inventar liegt, sind die jüngsten übrigen Käufe. Käufe, die weder
 * verkauft wurden noch im Inventar liegen, sind weg. Was aus ihnen wurde, steht in `fates`.
 *
 * Aus dem Inventarverlauf `history` kommt dazu, was nie gekauft wurde: Drops, Kisteninhalte,
 * Ertauschtes. Es zählt erst, wenn alle Käufe zugeordnet sind, und ändert so nichts am Ergebnis.
 *
 * Jeder Skin bekommt daraus Posten (`lots`): Bestand, Verkauftes und Verschwundenes, die beiden
 * letzten getrennt nach gekauft und nicht gekauft (`free`). So steht neben einem Kaufpreis nie
 * der Verkauf eines anderen Stücks. `got` und `lost` eines Skins sind Zu- und Abgänge ohne Geschäft.
 */
export function buildSkins(entries, items, icons = {}, colors = {}, history = null, floatPrices = {}) {
  const skins = new Map();
  const get = (name) => {
    if (!skins.has(name)) skins.set(name, { name, icon: icons[name] ?? null, color: colors[name] ?? null, owned: 0, buys: [], sales: [], got: [], lost: [] });
    return skins.get(name);
  };
  for (const item of items ?? []) {
    const skin = get(item.name);
    skin.owned = item.count;
    skin.icon = item.icon ?? skin.icon;
    skin.color = item.color ?? skin.color;
  }
  for (const e of entries) {
    if (e.source === "shop" || e.eur === null) continue;
    if (e.kind === "purchase") get(e.name).buys.push(e);
    else if (e.kind === "sale") get(e.name).sales.push(e);
  }
  const moves = itemMoves(history);
  for (const [name, pieces] of moves.got) {
    // Medaillen und andere unverkäufliche Artikel zeigt SkinLedger nirgends.
    const look = history.looks?.[name];
    if (!pieces.length || !(skins.has(name) || look?.sellable || floatPrices[name])) continue;
    const skin = get(name);
    skin.icon ??= look?.icon ?? null;
    skin.color ??= look?.color ?? null;
  }
  for (const skin of skins.values()) {
    skin.got = notBought(moves.got.get(skin.name), skin.buys);
    skin.lost = notSold(moves.lost.get(skin.name), skin.sales);
    skin.buys.sort((a, b) => a.time - b.time);
    skin.sales.sort((a, b) => a.time - b.time);
    // Ein Verkauf kann nur etwas verbrauchen, das vorher gekauft wurde.
    const left = [...skin.buys];
    const pairs = [];
    const freeSales = [];
    for (const sale of skin.sales) {
      if (left.length && left[0].time <= sale.time) pairs.push({ buy: left.shift(), sale });
      else freeSales.push(sale);
    }
    const held = skin.owned ? left.slice(-skin.owned) : [];
    const gone = left.slice(0, left.length - held.length);
    // Ebenso bei Stücken ohne Kauf: Die ältesten sind verkauft, die jüngsten noch da.
    const rest = [...skin.got];
    const freeSold = rest.splice(0, freeSales.length);
    const freeHeld = rest.splice(Math.max(0, rest.length - (skin.owned - held.length)));
    skin.lots = [];
    if (skin.owned) skin.lots.push(lot(skin, "owned", skin.owned, held, [], { got: freeHeld }));
    if (pairs.length) skin.lots.push(lot(skin, "sold", pairs.length, pairs.map((p) => p.buy), pairs.map((p) => p.sale)));
    if (freeSales.length) skin.lots.push(lot(skin, "sold", freeSales.length, [], freeSales, { got: freeSold, free: true }));
    // Ohne geladenes Inventar lässt sich nicht sagen, was noch da ist.
    if (!items && gone.length) skin.lots.push(lot(skin, "unknown", gone.length, gone, []));
    if (!items) continue;
    const first = Math.min(...[...skin.buys, ...skin.got].map((e) => e.time));
    const [fates, freeFates] = fatesOf(skin.lost, [gone.length, rest.length], first);
    if (gone.length) skin.lots.push(lot(skin, "gone", gone.length, gone, [], { fates }));
    if (rest.length) skin.lots.push(lot(skin, "gone", rest.length, [], [], { got: rest, free: true, fates: freeFates }));
  }
  return [...skins.values()].filter((s) => s.lots.length);
}

/** Preise eines Postens gelten pro Stück, Verkäufe nach Gebühren. */
function lot(skin, status, count, buys, sales, { got = [], free = false, fates = [] } = {}) {
  const paid = average(buys.map((e) => e.eur));
  const soldFor = average(sales.map((e) => e.eur));
  return { skin, status, count, buys, sales, got, free, fates, paid, soldFor, last: Math.max(0, ...[...buys, ...sales, ...got].map((e) => e.time)) };
}

/**
 * Gewinn pro Stück gegenüber dem bezahlten Preis: { diff, ratio }. Verkauftes zählt mit dem
 * Erlös, alles andere mit dem heutigen Preis. Verschwundenes hat keinen Gewinn.
 */
export function gainOf({ status, paid, soldFor }, price) {
  const value = status === "sold" ? soldFor : status === "gone" ? null : price;
  if (paid === null || value === null) return null;
  // Mit den gerundeten Beträgen rechnen, die auch angezeigt werden.
  return { diff: Math.round(value) - Math.round(paid), ratio: paid ? value / paid - 1 : 0 };
}

/** Preisänderung am Markt in den letzten `days` Tagen, unabhängig von eigenen Käufen. */
export function changeOf(series, days, now = today()) {
  const current = priceAt(series, now);
  if (current === null) return null;
  const before = priceAt(series, now - days);
  return { before, current, diff: current - before, ratio: before ? current / before - 1 : 0 };
}

/**
 * Gewinn aus Verkäufen und auf dem Papier, jeweils nur wo der Kaufpreis bekannt ist. `fee` ist
 * die schon abgezogene CSFloat-Gebühr, `feeBase` der Verkaufspreis, auf den sie anfiel.
 */
export function totals(skins, prices, now = today()) {
  const sum = { realized: 0, realizedCost: 0, sold: 0, open: 0, openCost: 0, held: 0, fee: 0, feeBase: 0 };
  for (const l of skins.flatMap((s) => s.lots)) {
    if (l.paid === null) continue;
    if (l.status === "sold") {
      sum.sold += l.count;
      sum.realizedCost += l.paid * l.count;
      sum.realized += (l.soldFor - l.paid) * l.count;
      for (const e of l.sales.filter((s) => s.feeCents)) {
        sum.fee += (e.eur * e.feeCents) / e.cents;
        sum.feeBase += (e.eur * (e.cents + e.feeCents)) / e.cents;
      }
    } else if (l.status === "owned") {
      const price = priceAt(prices[l.skin.name], now);
      if (price === null) continue;
      // Im Bestand können mehr Stücke liegen, als Käufe bekannt sind.
      sum.held += l.buys.length;
      sum.openCost += l.paid * l.buys.length;
      sum.open += (price - l.paid) * l.buys.length;
    }
  }
  return sum;
}

/** Tage von `from` bis `to`, höchstens etwa `max` Punkte, der letzte Tag ist immer dabei. */
export function sampleDays(from, to, max = 370) {
  const step = Math.max(1, Math.ceil((to - from) / max));
  const days = [];
  for (let day = to; day >= from; day -= step) days.push(day);
  return days.reverse();
}

/** Wert der heutigen Artikel an jedem dieser Tage. Artikel ohne Preis fehlen. */
export function inventorySeries(items, prices, days) {
  const priced = items.filter((i) => prices[i.name]);
  return days.map((day) => ({ day, value: priced.reduce((sum, i) => sum + i.count * priceAt(prices[i.name], day), 0) }));
}
