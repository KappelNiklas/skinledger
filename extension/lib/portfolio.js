import { priceAt, today } from "./prices.js";

const dayOf = (date) => today(date.getTime());

/**
 * Ordnet Käufe und Verkäufe je Artikelname zu. Verkauft gilt zuerst, was zuerst gekauft
 * wurde; was noch im Inventar liegt, sind die jüngsten übrigen Käufe. Käufe, die weder
 * verkauft wurden noch im Inventar liegen, sind weg (geöffnet, aufgeklebt, vertauscht).
 */
export function buildSkins(entries, items, icons) {
  const skins = new Map();
  const get = (name) => {
    if (!skins.has(name)) skins.set(name, { name, icon: icons[name] ?? null, owned: 0, buys: [], sales: [] });
    return skins.get(name);
  };
  for (const item of items ?? []) {
    const skin = get(item.name);
    skin.owned = item.count;
    skin.icon = item.icon ?? skin.icon;
  }
  for (const e of entries) {
    if (e.source === "shop" || e.eur === null) continue;
    if (e.kind === "purchase") get(e.name).buys.push(e);
    else if (e.kind === "sale") get(e.name).sales.push(e);
  }
  for (const skin of skins.values()) {
    skin.buys.sort((a, b) => a.time - b.time);
    skin.sales.sort((a, b) => a.time - b.time);
    // Ein Verkauf kann nur etwas verbrauchen, das vorher gekauft wurde.
    const left = [...skin.buys];
    let matched = 0;
    for (const sale of skin.sales) {
      if (left.length && left[0].time <= sale.time) {
        left.shift();
        matched++;
      }
    }
    skin.held = skin.owned ? left.slice(-skin.owned) : [];
    skin.gone = left.length - skin.held.length;
    skin.sold = matched;
    // Ohne geladenes Inventar lässt sich nicht sagen, was noch da ist.
    skin.status = skin.owned ? "owned" : skin.sales.length ? "sold" : items ? "gone" : "unknown";
  }
  // Ohne Kauf und ohne Bestand (nur verkauft, etwa ein Drop) gibt es nichts zu verfolgen.
  return [...skins.values()].filter((s) => s.owned || s.buys.length);
}

/** Die Käufe, auf die sich „seit Kauf“ bezieht: der Bestand, sonst alle Käufe. */
export const basisOf = (skin) => (skin.owned ? skin.held : skin.buys);

const average = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);

/**
 * Preisänderung pro Stück am Steam-Markt. `days` = null heißt seit Kauf. Verglichen wird
 * immer Steam-Preis mit Steam-Preis, denn CSFloat-Preise liegen grundsätzlich niedriger.
 */
export function changeOf(skin, series, days, now = today()) {
  const current = priceAt(series, now);
  if (current === null) return null;
  const basis = basisOf(skin);
  if (days === null && !basis.length) return null;
  const starts = days === null ? basis.map((b) => dayOf(b.date)) : [now - days];
  const before = average(starts.map((day) => priceAt(series, day)));
  return { from: Math.min(...starts), before, current, diff: current - before, ratio: before ? current / before - 1 : 0 };
}

export const paidFor = (skin) => average(basisOf(skin).map((b) => b.eur));

/** Tage von `from` bis `to`, höchstens etwa `max` Punkte, der letzte Tag ist immer dabei. */
export function sampleDays(from, to, max = 370) {
  const step = Math.max(1, Math.ceil((to - from) / max));
  const days = [];
  for (let day = to; day >= from; day -= step) days.push(day);
  return days.reverse();
}

/** Wert der heutigen Artikel an jedem dieser Tage. Artikel ohne Preisverlauf fehlen. */
export function inventorySeries(items, prices, days) {
  const priced = items.filter((i) => prices[i.name]?.d.length);
  return days.map((day) => ({ day, value: priced.reduce((sum, i) => sum + i.count * priceAt(prices[i.name], day), 0) }));
}
