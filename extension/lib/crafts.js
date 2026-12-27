import { locale } from "./i18n.js";
import { originOf } from "./fate.js";
import { shopItem } from "./item-look.js";
import { marketName } from "./phases.js";
import { today } from "./prices.js";
import { realEvents } from "./stock.js";

// Geöffnete Kisten und Trade-Ups: was hineinging, was es kostete und was dabei herauskam.

const DAY = 864e5;
/** So viel kostet ein Schlüssel im Spiel. Gilt nur, wenn gar kein Schlüsselkauf bekannt ist. */
const KEY_CENTS = 235;
const isKey = (name) => /\bKey$/.test(name);
const keyName = (name) => name.toLowerCase().replace(/keys$/, "key");

/** Listen je Zeitpunkt und Artikel, die sich Stück für Stück leeren. Steam nennt keine Exemplare. */
function pieceMap() {
  const map = new Map();
  const at = (time, name) => `${time}|${name}`;
  return {
    add: (time, name, value) => map.set(at(time, name), [...(map.get(at(time, name)) ?? []), value]),
    take: (time, name) => map.get(at(time, name))?.shift() ?? null,
  };
}

/** Käufe aller Schlüssel im Steam-Shop: `take(name, time)` liefert den Preis des nächsten passenden. */
function keyPrices(entries) {
  const byName = new Map();
  const all = [];
  for (const e of entries) {
    if (e.source !== "shop" || e.kind !== "purchase" || e.eur === null) continue;
    const { name, count } = shopItem(e.name);
    if (!/\bkeys?$/i.test(name)) continue;
    const each = { time: e.time, eur: e.eur / count };
    all.push(each);
    byName.set(keyName(name), [...(byName.get(keyName(name)) ?? []), ...Array(count).fill(each)]);
  }
  for (const list of byName.values()) list.sort((a, b) => a.time - b.time);
  return (name, time) => {
    const own = byName.get(keyName(name));
    if (own?.length && own[0].time <= time + DAY) return { eur: own.shift().eur, guessed: false };
    const near = all.reduce((best, key) => (!best || Math.abs(key.time - time) < Math.abs(best.time - time) ? key : best), null);
    return { eur: near?.eur ?? KEY_CENTS, guessed: true };
  };
}

/**
 * Jede Öffnung und jeder Trade-Up aus dem Verlauf, neueste zuerst: { time, kind, box, used, results }.
 * `used`: [{ name, count, paid }], `paid` nennt je Stück den Kaufpreis oder null, wenn es nicht
 * gekauft wurde. `results`: [{ name, count, sales }], `sales` je Stück den Erlös oder null.
 * Zugeordnet wird wie in buildSkins: Was zuerst gekauft wurde, ging zuerst weg.
 */
export function traceCrafts(history, skins, entries) {
  if (!history?.events?.length) return [];
  const paid = pieceMap();
  const sold = pieceMap();
  for (const skin of skins) {
    const buys = skin.lots.filter((lot) => lot.status === "gone").flatMap((lot) => lot.buys).sort((a, b) => a.time - b.time);
    const gone = skin.lost.filter((piece) => piece.kind !== "storage" && piece.kind !== "listed").sort((a, b) => a.time - b.time);
    for (const { time } of gone) paid.add(time, skin.name, buys.length && buys[0].time <= time + DAY ? buys.shift().eur : null);
    const sales = skin.lots.find((lot) => lot.status === "sold" && lot.free)?.sales ?? [];
    skin.got.forEach((piece, i) => sold.add(piece.time, skin.name, sales[i]?.eur ?? null));
  }
  const keys = keyPrices(entries);
  const crafts = [];
  const real = realEvents(history.events).events;
  for (let i = real.length - 1; i >= 0; i--) {
    const { time, items } = real[i];
    const { about } = history.events[i];
    const gained = items.filter((item) => item.change > 0);
    const gone = items.filter((item) => item.change < 0);
    // Kommen mehrere Doppler als Ergebnis in Frage, bleibt die Phase offen.
    const shown = (name) => (history.unsure?.has(`${i}|${name}`) ? marketName(name) : name);
    const kind = gained.length && !/\brental\b/i.test(about) ? originOf(about, gained, gone) : null;
    if (kind !== "opened" && kind !== "tradeup") continue;
    const used = gone.map(({ name, change }) => ({
      name: shown(name), count: -change,
      paid: Array.from({ length: -change }, () => {
        const eur = paid.take(time, name);
        return eur === null && kind === "opened" && isKey(name) ? keys(name, time) : { eur, guessed: false };
      }),
    }));
    crafts.push({
      time, kind, used, box: kind === "opened" ? gone.find(({ name }) => !isKey(name))?.name ?? null : null,
      results: gained.map(({ name, change }) => ({ name: shown(name), count: change, sales: Array.from({ length: change }, () => sold.take(time, name)) })),
    });
  }
  return crafts.reverse();
}

const sumOf = (list) => list.reduce((total, value) => (total === null || value === null ? null : total + value), 0);

/**
 * Ergänzt { cost, value, diff, guessed, free }. `priceOn(name, day)` liefert Euro-Cent oder null.
 * Der Inhalt zählt mit dem Erlös, sonst mit dem heutigen Preis. Nicht gekaufte Kisten kosten nichts
 * (`free`), nicht gekaufte Skins im Trade-Up so viel, wie sie an dem Tag wert waren (`guessed`).
 */
export function valueCrafts(crafts, priceOn, now = today()) {
  return crafts.map((craft) => {
    let [guessed, free] = [false, false];
    const cost = sumOf(craft.used.flatMap(({ name, paid }) => paid.map((piece) => {
      guessed ||= piece.guessed;
      if (piece.eur !== null) return piece.eur;
      if (craft.kind === "opened") {
        free = true;
        return 0;
      }
      guessed = true;
      return priceOn(name, today(craft.time));
    })));
    const value = sumOf(craft.results.flatMap(({ name, sales }) => sales.map((eur) => eur ?? priceOn(name, now))));
    return { ...craft, cost, value, diff: cost === null || value === null ? null : Math.round(value) - Math.round(cost), guessed, free };
  });
}

/** Summen über alles, was sich bewerten lässt: { count, open, cost, value, diff, won, best }. */
export function sumCrafts(crafts) {
  const known = crafts.filter((craft) => craft.diff !== null);
  const sum = (field) => known.reduce((total, craft) => total + Math.round(craft[field]), 0);
  return {
    count: known.length, open: crafts.length - known.length, cost: sum("cost"), value: sum("value"), diff: sum("diff"),
    won: known.filter((craft) => craft.diff > 0).length,
    best: known.reduce((best, craft) => (!best || craft.value > best.value ? craft : best), null),
  };
}

/** Dasselbe je Kistenart, die am häufigsten geöffnete zuerst: [{ box, ...sumCrafts }]. */
export function byBox(crafts) {
  const boxes = Map.groupBy(crafts, (craft) => craft.box);
  return [...boxes].map(([box, list]) => ({ box, ...sumCrafts(list) }))
    .sort((a, b) => b.count + b.open - a.count - a.open || (a.box ?? "").localeCompare(b.box ?? "", locale));
}
