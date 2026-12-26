const DAY = 864e5;

/** Zu- und Abgänge eines Ereignisses je Artikel verrechnet, zum Beispiel wenn nur ein Sticker aufgeklebt wurde. */
export function net(items) {
  const sums = new Map();
  for (const { name, change } of items) if (name) sums.set(name, (sums.get(name) ?? 0) + change);
  return [...sums].filter(([, change]) => change).map(([name, change]) => ({ name, change }));
}

export const WITH_PARTNER = /^You traded with/i;
const WITHOUT_PARTNER = /^Traded\b/i;

/**
 * Macht aus dem Verlauf (neueste zuerst) echte Zu- und Abgänge. Steam trägt getauschte Artikel
 * doppelt ein: beim Trade und noch einmal ohne Handelspartner, wenn nach sieben Tagen der
 * Handelsschutz endet. Das zweite Mal kommt nichts dazu. `released` zählt diese Einträge.
 */
export function realEvents(history) {
  const received = new Map();
  let released = 0;
  const events = history.toReversed().map((event) => {
    let items = net(event.items);
    if (WITHOUT_PARTNER.test(event.about)) {
      items = items.flatMap((item) => {
        let { change } = item;
        for (const earlier of received.get(item.name) ?? []) {
          if (change <= 0 || event.time - earlier.time < 6 * DAY) break;
          const same = Math.min(change, earlier.count);
          earlier.count -= same;
          change -= same;
          released += same;
        }
        return change ? [{ ...item, change }] : [];
      });
    }
    if (WITH_PARTNER.test(event.about)) {
      for (const { name, change } of items) {
        if (change > 0) received.set(name, [...(received.get(name) ?? []), { time: event.time, count: change }]);
      }
    }
    return { time: event.time, items };
  });
  return { events: events.reverse(), released };
}

/**
 * Geht vom Bestand `counts` aus rückwärts durch Zu- und Abgänge (neueste zuerst): Was dazukam,
 * war vorher nicht da, was wegging, war vorher noch da. `to(time)` liefert den Bestand zu einem
 * Zeitpunkt und darf nur mit immer früheren Zeiten aufgerufen werden. `short` nennt Artikel, die
 * dabei unter null fielen, bei denen im Verlauf also ein Abgang fehlt.
 */
export function rewinder(counts, events) {
  const stock = new Map(Object.entries(counts));
  const short = {};
  let next = 0;
  return {
    short,
    to(time) {
      for (; next < events.length && events[next].time > time; next++) {
        for (const { name, change } of events[next].items) {
          const count = (stock.get(name) ?? 0) - change;
          if (count < 0) short[name] = (short[name] ?? 0) - count;
          if (count > 0) stock.set(name, count);
          else stock.delete(name);
        }
      }
      return stock;
    },
  };
}

/** Mitternacht nach diesem Tag, in der Zeitzone des Nutzers. */
export function endOfDay(day) {
  const date = new Date(day * DAY);
  return new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1).getTime();
}

/**
 * Ruft `use(Bestand, Tag)` für das Ende jedes dieser Tage (aufsteigend) auf und liefert die Ergebnisse.
 * Der Bestand (Map: Name -> Anzahl) gilt nur während des Aufrufs, ihn jedes Mal zu kopieren wäre teuer.
 */
export function eachStock(days, counts, events, use) {
  const back = rewinder(counts, events);
  return days.toReversed().map((day) => use(back.to(endOfDay(day)), day)).reverse();
}

/**
 * Alles, was für frühere Bestände nötig ist, oder null, solange der Verlauf fehlt.
 * `history.stock` ist das Inventar, das zum Stand des Verlaufs passt: { at, items }.
 *
 * Ergebnis: `events` sind die echten Zu- und Abgänge verkäuflicher Artikel bis dahin, `counts`
 * der Bestand am Ende, `looks` Bild und Farbe je Artikel (Map), `first` der erste Tag.
 * `unclear` zählt Stücke, die der Verlauf kommen, aber nicht wieder gehen sah.
 *
 * Mit `skins` (siehe buildSkins) bleibt Eingelagertes und Angebotenes im Bestand: Es gehört dem
 * Nutzer ja weiter, nur Steam führt es als Abgang.
 */
export function buildPast(history, floatPrices = {}, skins = []) {
  if (!history?.events.length || !history.stock) return null;
  const { at, items } = history.stock;
  const counts = Object.fromEntries(items.map((i) => [i.name, i.count]));
  // Medaillen, Lagereinheiten und Ähnliches zeigt SkinLedger auch im heutigen Inventar nicht.
  for (const { name, stored } of skins) if (stored) counts[name] = (counts[name] ?? 0) + stored;
  const still = new Map();
  for (const { name, still: moves } of skins) {
    for (const { event, change } of moves) still.set(`${event}|${name}`, (still.get(`${event}|${name}`) ?? 0) + change);
  }
  const looks = new Map(Object.entries(history.looks).filter(([name, look]) => look.sellable || floatPrices[name] || counts[name]));
  for (const { name, icon, color } of items) looks.set(name, { icon, color });
  const events = realEvents(history.events).events
    .map((e, index) => ({ time: e.time, items: e.items.map((i) => ({ ...i, change: i.change - (still.get(`${index}|${i.name}`) ?? 0) })).filter((i) => i.change && looks.has(i.name)) }))
    .filter((e) => e.time <= at)
    .filter((e) => e.items.length);
  if (!events.length) return null;
  const back = rewinder(counts, events);
  back.to(-Infinity);
  const start = new Date(events.at(-1).time);
  return {
    events, counts, looks, complete: !history.older,
    first: Date.UTC(start.getFullYear(), start.getMonth(), start.getDate()) / DAY,
    unclear: Object.values(back.short).reduce((a, b) => a + b, 0),
  };
}
