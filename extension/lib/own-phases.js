import { itemMoves, matchBuys, matchSales } from "./fate.js";
import { hasPhase, lacksPhase, marketName, withPhase } from "./phases.js";
import { WITH_PARTNER, net, realEvents } from "./stock.js";

// Ordnet eigene Käufe, Verkäufe, Bestände und den Inventarverlauf den Doppler-Phasen zu. Danach steht
// die Phase im Namen, und alles Weitere rechnet mit ihr wie mit jedem anderen Artikel.

function mergeItems(items) {
  const byName = new Map();
  for (const item of items) {
    const same = byName.get(item.name);
    const pieces = [...(same?.pieces ?? []), ...(item.pieces ?? [])];
    byName.set(item.name, same ? { ...item, ...same, count: same.count + item.count, ...(pieces.length ? { pieces } : {}) } : item);
  }
  return [...byName.values()];
}

/**
 * Setzt ein, was sicher ist: Inventar und CSFloat nennen die Nummer der Lackierung. Beim Steam-Markt
 * fehlt sie, dort gilt sie auch als bekannt, wenn das Bild dasselbe ist wie bei einem dieser Stücke.
 */
export function namePhases(entries, items) {
  const paints = new Map();
  const look = ({ name, icon }) => `${name}|${icon}`;
  for (const one of [...entries, ...(items ?? [])]) if (one.paint && one.icon) paints.set(look(one), one.paint);
  const named = (one) => {
    if (!lacksPhase(one.name)) return one;
    const name = withPhase(one.name, one.paint ?? paints.get(look(one)));
    return name === one.name ? one : { ...one, name };
  };
  return { entries: entries.map(named), items: items && mergeItems(items.map(named)) };
}

/** Verschiebt Stücke ohne Phase zu den Namen in `found`: Map(Name mit Phase -> { count, guessed }). */
function movePlain(items, found) {
  const next = items.map((item) => ({ ...item }));
  for (const [name, { count: wanted, guessed }] of found) {
    const plain = next.find((item) => item.name === marketName(name));
    const count = Math.min(plain?.count ?? 0, wanted);
    if (count <= 0) continue;
    plain.count -= count;
    // Welches Stück gemeint ist, steht nur fest, wenn es alle sind.
    const { pieces, ...rest } = plain;
    next.push({ ...rest, name, count, ...(pieces?.length === count ? { pieces } : {}), ...(guessed ? { guessed } : {}) });
  }
  return mergeItems(next.filter((item) => item.count > 0));
}

/** Bilder derselben Zeit beginnen bei Steam gleich. Unterscheiden sie sich dann, ist es eine andere Phase. */
const differs = (icon, other) => Boolean(icon && other) && icon !== other && icon.slice(0, 20) === other.slice(0, 20);

/** Jeder Zu- und Abgang eines Artikels einzeln, älteste zuerst: { gain, time, event, deal, name }. `changes` kommt aus dem Verlauf. Geschäfte ohne Spur im Verlauf kommen dazu. */
function unitsOf(market, deals, changes, moves) {
  const units = changes.flatMap(({ change, time, event }) => Array.from({ length: Math.abs(change) }, () => ({ gain: change > 0, time, event, name: null })));
  for (const [kind, pieces, match] of [["purchase", moves.got.get(market) ?? [], matchBuys], ["sale", moves.lost.get(market) ?? [], matchSales]]) {
    const mine = deals.filter((deal) => deal.entry.kind === kind);
    match(pieces, mine.map((deal) => deal.entry)).forEach((at, i) => {
      const gain = kind === "purchase";
      let unit = at < 0 ? null : units.find((u) => u.event === pieces[at].event && u.gain === gain && !u.deal);
      if (!unit) units.push(unit = { gain, time: mine[i].entry.time, event: null });
      Object.assign(unit, { deal: mine[i], name: hasPhase(mine[i].entry.name) ? mine[i].entry.name : null });
    });
  }
  return units.sort((a, b) => a.time - b.time || (b.event ?? 0) - (a.event ?? 0) || b.gain - a.gain);
}

/**
 * Geht vom heutigen Bestand rückwärts durch die Zu- und Abgänge eines Artikels und ergänzt fehlende
 * Phasen: Was dazukam, muss danach da gewesen sein. Dabei gilt wie überall, dass zuerst ging, was
 * zuerst kam. `open` sind Stücke, deren Phase noch offen ist, zu Beginn die im Inventar.
 * Liefert, ob auch eine andere Zuordnung möglich wäre. Eine Lackierung, die SkinLedger nicht kennt,
 * bleibt ohne Phase.
 */
function fillNames(units, stock, open) {
  let unsure = false;
  const have = new Map(stock.map(({ name, count }) => [name, count]));
  const add = (map, name, n) => map.set(name, (map.get(name) ?? 0) + n);
  // Bekannte Zugänge, deren Stück an jeder Stelle noch da sein müsste: je Phase ihre Stellen, älteste zuerst.
  const before = [];
  let there = {};
  units.forEach(({ name, gain }, i) => {
    before.push(there);
    if (name) there = { ...there, [name]: gain ? [...(there[name] ?? []), i] : (there[name] ?? []).slice(1) };
  });
  const fits = ({ deal }, name) => !deal?.entry.paint && (deal?.entry.source !== "market" || !differs(deal.entry.icon, stock.find((item) => item.name === name)?.icon));
  const assign = (unit, name) => Object.assign(unit, { name, guessed: true });

  for (let i = units.length - 1; i >= 0; i--) {
    const unit = units[i];
    const { name, gain } = unit;
    if (!gain) {
      if (name) add(have, name, 1);
      else open.push(unit);
    } else if (name) {
      if (have.get(name) > 0) add(have, name, -1);
      else {
        const fitting = open.filter((other) => fits(other, name));
        unsure ||= fitting.length > 1;
        if (fitting.length) assign(open.splice(open.indexOf(fitting[0]), 1)[0], name);
      }
    } else {
      const fitting = [...have.keys()].filter((one) => have.get(one) > 0 && fits(unit, one));
      const known = (one) => before[i][one] ?? [];
      // Zuerst Phasen, von denen sonst ein Zugang fehlt.
      let choice = fitting.filter((one) => have.get(one) > known(one).length);
      if (!choice.length && !open.length) {
        // Dann ist eines der bekannten Stücke inzwischen weg und dieses kam dafür: am ehesten für das älteste.
        const oldest = (one) => known(one).at(-have.get(one));
        const leftAfter = (at) => units.slice(at, i).some((other) => !other.gain && !other.name);
        choice = fitting.filter((one) => leftAfter(oldest(one)));
        if (!choice.length) choice = fitting.filter((one) => leftAfter(units.findIndex((other) => other.gain && other.name === one)));
        choice.sort((a, b) => oldest(a) - oldest(b));
        unsure ||= choice.length > 0;
      }
      if (choice.length) {
        unsure ||= choice.length > 1;
        assign(unit, choice[0]);
        add(have, choice[0], -1);
      } else open.shift();
    }
  }
  const names = new Set([...stock, ...units].map(({ name }) => name));
  return names.has(null) || (unsure && names.size > 1);
}

/** Schreibt die gefundenen Phasen in den Verlauf. `labels`: Map("Stelle|Artikel" -> Namen der Stücke). */
function nameHistory(history, families, real, labels) {
  const events = [...history.events];
  // Am Ende des Handelsschutzes trägt Steam Ertauschtes noch einmal ein. Es muss dann genauso heißen wie beim Trade.
  const received = new Map([...families].map((market) => [market, []]));
  for (let i = events.length - 1; i >= 0; i--) {
    const { about, items } = history.events[i];
    for (const { name: market, change } of net(items)) {
      if (!families.has(market)) continue;
      const names = labels.get(`${i}|${market}`) ?? [];
      const waiting = received.get(market);
      const again = change - (real[i].items.find((item) => item.name === market)?.change ?? 0);
      if (again > 0) names.push(...waiting.splice(0, again));
      else if (change > 0 && WITH_PARTNER.test(about)) waiting.push(...names);
      const first = items.find((item) => item.name === market);
      events[i] = { ...events[i], items: [...events[i].items.filter((item) => item.name !== market), ...names.map((name) => ({ ...first, name, change: Math.sign(change) }))] };
    }
  }
  return events;
}

/**
 * Ergänzt, was sich aus Bestand und Reihenfolge ergibt. `entries` sind einzelne Stücke, alles mit den
 * Namen aus namePhases. Wäre auch eine andere Zuordnung möglich, tragen Geschäfte und Bestand `guessed`,
 * und `history.unsure` nennt die Stellen im Verlauf als "Stelle|Name".
 * Was offen bleibt, behält den Namen ohne Phase. Jedes Stück zählt genau einmal.
 */
export function guessPhases(entries, items, history) {
  const stock = history?.stock && namePhases([], history.stock.items).items;
  const families = new Set([...entries, ...(items ?? []), ...(stock ?? [])].filter(({ name }) => hasPhase(name)).map(({ name }) => marketName(name)));
  if (!families.size) return { entries, items, history };
  const real = history?.events?.length ? realEvents(history.events).events : [];
  const moves = itemMoves(history);
  const nextEntries = [...entries];
  const labels = new Map();
  const unsure = new Set();
  const foundItems = new Map();
  // Einmal alles durchgehen statt für jeden Doppler von vorn.
  const dealsOf = Map.groupBy(entries.map((entry, index) => ({ entry, index }))
    .filter(({ entry }) => entry.source !== "shop" && entry.time && (entry.kind === "purchase" || entry.kind === "sale")), ({ entry }) => marketName(entry.name));
  const changesOf = Map.groupBy(real.flatMap(({ time, items }, event) => items.map(({ name, change }) => ({ name, change, time, event }))), ({ name }) => name);
  for (const market of families) {
    const units = unitsOf(market, dealsOf.get(market) ?? [], changesOf.get(market) ?? [], moves);
    const mine = (items ?? []).filter((item) => marketName(item.name) === market);
    const unnamed = Array.from({ length: mine.find((item) => item.name === market && !item.paint)?.count ?? 0 }, () => ({}));
    const isUnsure = fillNames(units, mine.filter((item) => item.name !== market), [...unnamed]);
    for (const { name } of unnamed) if (name) foundItems.set(name, { count: (foundItems.get(name)?.count ?? 0) + 1, guessed: isUnsure });
    for (const { deal, event, name, guessed } of units) {
      if (deal && guessed) nextEntries[deal.index] = { ...deal.entry, name, ...(isUnsure ? { guessed } : {}) };
      if (event === null) continue;
      labels.set(`${event}|${market}`, [...(labels.get(`${event}|${market}`) ?? []), name ?? market]);
      if (guessed && isUnsure) unsure.add(`${event}|${name}`);
    }
  }
  const nextItems = items && movePlain(items, foundItems);
  if (!history?.events?.length) return { entries: nextEntries, items: nextItems, history };

  const events = nameHistory(history, families, real, labels);
  const looks = { ...history.looks };
  const still = new Set(events.flatMap((event) => net(event.items).map((item) => item.name)));
  for (const name of still) if (hasPhase(name)) looks[name] ??= { ...looks[marketName(name)], ...iconOf(name, nextItems, nextEntries) };
  // Ist jedes Stück einer Phase zugeordnet, braucht der Name ohne Phase auch keinen Preis mehr.
  const unsureNames = new Set([...unsure].map((key) => marketName(key.slice(key.indexOf("|") + 1))));
  for (const market of families) if (!still.has(market) && !unsureNames.has(market)) delete looks[market];
  return { entries: nextEntries, items: nextItems, history: { ...history, events, looks, unsure, ...(stock ? { stock: { ...history.stock, items: alignStock(stock, nextItems ?? []) } } : {}) } };
}

function iconOf(name, items, entries) {
  const icon = items?.find((item) => item.name === name)?.icon ?? entries.find((entry) => entry.name === name && entry.icon)?.icon;
  return icon ? { icon } : {};
}

/** Der Bestand zum Verlauf kann von vor der Trennung nach Phasen stammen. Dann gilt, was heute da ist. */
function alignStock(stock, items) {
  const missing = items.filter(({ name }) => hasPhase(name)).map(({ name, count }) => [name, { count: count - (stock.find((item) => item.name === name)?.count ?? 0) }]);
  return movePlain(stock, new Map(missing));
}
