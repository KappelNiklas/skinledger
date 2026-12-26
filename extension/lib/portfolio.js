import { fatesOf, itemMoves, notBought, notSold } from "./fate.js";
import { lacksPhase, marketName } from "./phases.js";
import { priceAt, today } from "./prices.js";

const average = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);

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
 *
 * Was in einer Lagereinheit liegt oder am Markt angeboten ist, liefert Steam nicht mit dem Inventar.
 * Es bildet den Posten „stored“ und zählt in `owned` mit. `stored` ist seine Anzahl, `still` nennt
 * die Bewegungen im Verlauf, bei denen es nur den Platz gewechselt hat. `allSales` muss stimmen:
 * Fehlen Marktverkäufe, sähe Verkauftes sonst wie noch angeboten aus.
 *
 * Eine Doppler-Phase steht im Namen und ist damit ein eigener Skin, siehe own-phases.js. Welches Stück
 * bei `history.unsure` kam oder ging, ist nur vermutet, deshalb bleiben Herkunft und Verbleib dort offen.
 * `guessed` am Skin heißt, dass schon die Phase im Bestand nur vermutet ist.
 */
export function buildSkins(entries, items, icons = {}, colors = {}, history = null, floatPrices = {}, { allSales = true } = {}) {
  const skins = new Map();
  const get = (name) => {
    if (!skins.has(name)) skins.set(name, { name, icon: icons[name] ?? null, color: colors[name] ?? colors[marketName(name)] ?? null, owned: 0, buys: [], sales: [], got: [], lost: [], stored: 0, still: [] });
    return skins.get(name);
  };
  for (const item of items ?? []) {
    const skin = get(item.name);
    skin.owned = item.count;
    skin.icon = item.icon ?? skin.icon;
    skin.color = item.color ?? skin.color;
    if (item.guessed) skin.guessed = true;
  }
  for (const e of entries) {
    if (e.source === "shop" || e.eur === null) continue;
    if (e.kind === "purchase") get(e.name).buys.push(e);
    else if (e.kind === "sale") get(e.name).sales.push(e);
    else continue;
    // Bei Dopplern hat jede Phase ihr eigenes Bild.
    if (e.icon) get(e.name).icon ??= e.icon;
  }
  const moves = itemMoves(history);
  // Eingelagertes kann älter sein als der Verlauf, dann fehlt sein Zugang.
  for (const [name, pieces] of [...moves.got, ...[...moves.lost].map(([name, lost]) => [name, lost.filter((piece) => piece.kind === "storage")])]) {
    // Medaillen und andere unverkäufliche Artikel zeigt SkinLedger nirgends.
    const look = history.looks?.[name];
    if (!pieces.length || !(skins.has(name) || look?.sellable || floatPrices[name])) continue;
    const skin = get(name);
    skin.icon ??= look?.icon ?? null;
    skin.color ??= look?.color ?? null;
  }
  const isUnsure = ({ name, event }) => history?.unsure?.has(`${event}|${name}`);
  for (const skin of skins.values()) {
    skin.icon ??= icons[marketName(skin.name)] ?? null;
    skin.got = notBought(moves.got.get(skin.name), skin.buys).map((piece) => (isUnsure(piece) ? { ...piece, kind: "unclear", other: null } : piece));
    skin.lost = notSold(moves.lost.get(skin.name), skin.sales).map((piece) => (isUnsure(piece) ? { ...piece, sure: false } : piece));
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
    const [kept, freeKept] = [fates, freeFates].map((list) => away(list, allSales));
    const places = { storage: kept.storage + freeKept.storage, listed: kept.listed + freeKept.listed };
    // Nur eingelagert, nie bekommen und nicht im Inventar: Das Stück ist älter als der Verlauf.
    if (!skin.owned && skin.lost.every((piece) => piece.kind === "storage")) places.storage = skin.lost.length;
    skin.stored = places.storage + places.listed;
    skin.still = [...(moves.stored.get(skin.name) ?? []), ...skin.lost.filter((piece) => piece.kind === "listed").slice(-places.listed || Infinity).map(({ event }) => ({ event, change: -1 }))];
    const [left1, left2] = [gone.length - kept.storage - kept.listed, rest.length - freeKept.storage - freeKept.listed];
    if (skin.stored) skin.lots.splice(skin.owned ? 1 : 0, 0, lot(skin, "stored", skin.stored, gone.slice(left1), [], { got: rest.slice(left2), places }));
    if (left1) skin.lots.push(lot(skin, "gone", left1, gone.slice(0, left1), [], { fates: kept.others }));
    if (left2) skin.lots.push(lot(skin, "gone", left2, [], [], { got: rest.slice(0, left2), free: true, fates: freeKept.others }));
    skin.owned += skin.stored;
  }
  return [...skins.values()].filter((s) => s.lots.length);
}

/** Trennt, was noch da ist, vom Rest: { storage, listed, others }. */
function away(fates, allSales) {
  const kinds = allSales ? ["storage", "listed"] : ["storage"];
  const count = (wanted) => (kinds.includes(wanted) ? fates.find(({ kind }) => kind === wanted)?.count ?? 0 : 0);
  return { storage: count("storage"), listed: count("listed"), others: fates.filter(({ kind }) => !kinds.includes(kind)) };
}

/** Das Inventar von Steam samt dem, was gerade woanders liegt: `count` ist alles, `stored` davon nicht im Inventar. */
export function allItems(items, skins) {
  if (!items) return null;
  const known = new Map(items.map((item) => [item.name, item]));
  const more = skins.filter((skin) => skin.stored && !known.has(skin.name)).map(({ name, icon, color }) => ({ name, icon, color, count: 0 }));
  const stored = new Map(skins.map((skin) => [skin.name, skin.stored]));
  return [...items, ...more].map((item) => ({ ...item, count: item.count + (stored.get(item.name) ?? 0), stored: stored.get(item.name) ?? 0 }));
}

/** Preise eines Postens gelten pro Stück, Verkäufe nach Gebühren. */
function lot(skin, status, count, buys, sales, { got = [], free = false, fates = [], places = null } = {}) {
  const paid = average(buys.map((e) => e.eur));
  const soldFor = average(sales.map((e) => e.eur));
  return { skin, status, count, buys, sales, got, free, fates, places, paid, soldFor, last: Math.max(0, ...[...buys, ...sales, ...got].map((e) => e.time)) };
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

/** Ob der heutige Preis zu einer anderen Doppler-Phase gehören kann als das Stück. `general` siehe updateSeries in dashboard.js. */
export const isPriceUnsure = (skin, series) => lacksPhase(skin.name) || Boolean(skin.guessed || series?.general);

/**
 * Ob der Gewinn eines Postens nur vermutet ist: Bei Dopplern vom Steam-Markt kann der Kauf zu einer anderen
 * Phase gehören, und die kostet womöglich ein Vielfaches.
 */
export const isGainUnsure = ({ status, skin, buys, sales }, series) => [...buys, ...sales].some((e) => e.guessed)
  || (status === "sold" ? lacksPhase(skin.name) && skin.buys.length > 1 : isPriceUnsure(skin, series));

/** gainOf mit dem heutigen Preis, dazu `unsure`, siehe isGainUnsure. */
export function gainToday(lot, series) {
  const gain = gainOf(lot, priceAt(series, today()));
  return gain && { ...gain, unsure: isGainUnsure(lot, series) };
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
    } else if (l.status === "owned" || l.status === "stored") {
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
