/**
 * Hält fest, was wann im Inventar lag. Gespeichert wird der letzte Bestand (`counts`) und jede
 * Änderung seitdem als `{ from, to, diff: { Name: ±Anzahl } }`. `looks` merkt sich Bild und
 * Farbe, damit auch längst verkaufte Artikel noch angezeigt werden können.
 */
export function recordStock(stock, items, now = Date.now()) {
  const counts = Object.fromEntries(items.map((i) => [i.name, i.count]));
  const looks = { ...stock?.looks, ...Object.fromEntries(items.map((i) => [i.name, { icon: i.icon, color: i.color }])) };
  if (!stock) return { since: now, at: now, counts, changes: [], looks };
  const diff = {};
  for (const name of new Set([...Object.keys(stock.counts), ...Object.keys(counts)])) {
    const change = (counts[name] ?? 0) - (stock.counts[name] ?? 0);
    if (change) diff[name] = change;
  }
  const changes = Object.keys(diff).length ? [...stock.changes, { from: stock.at, to: now, diff }] : stock.changes;
  return { since: stock.since, at: now, counts, changes, looks };
}

/**
 * Geht vom Bestand `counts` aus rückwärts durch Zu- und Abgänge (neueste zuerst):
 * Was dazukam, war vorher nicht da, was wegging, war vorher noch da. Ergibt den Bestand vor
 * allen Ereignissen nach `time`. `short` nennt Artikel, die dabei unter null fielen, bei denen
 * im Verlauf also etwas fehlt.
 */
export function rewind(counts, events, time = -Infinity) {
  const before = { ...counts };
  const short = {};
  for (const event of events) {
    if (event.time <= time) continue;
    for (const { name, change } of event.items) {
      const count = (before[name] ?? 0) - change;
      if (count < 0) short[name] = (short[name] ?? 0) - count;
      before[name] = Math.max(0, count);
    }
  }
  for (const name of Object.keys(before)) if (!before[name]) delete before[name];
  return { counts: before, short };
}
