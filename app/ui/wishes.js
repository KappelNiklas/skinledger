/**
 * Wunschliste als reine Rechnung, Preise in Euro-Cent. Ein Wunsch ist { name, at, had, start, icon, color }:
 * `at` ist der Tag des Hinzufügens, `start` das günstigste Angebot von damals, null, solange keins bekannt
 * war. `icon` fehlt, bis das Bild gesucht wurde. Der Zielpreis ist ein gewöhnlicher Preisalarm und steht
 * deshalb nicht hier, siehe alerts.js. `skins` sind die eigenen, die zum Wunsch passen. Die Datei importiert
 * nichts, damit die Tests sie ohne das Programm laden können. Anzeige und Speichern stehen in view-wishes.js.
 */

export const findWish = (list, name) => list.find((wish) => wish.name === name) ?? null;
export const removeWish = (list, name) => list.filter((wish) => wish.name !== name);

function startOfDay(time) {
  const day = new Date(time);
  return day.setHours(0, 0, 0, 0);
}
/** Eigene Einträge kennen nur den Tag, deshalb zählt der ganze Tag des Hinzufügens. */
const buysSince = (skin, at) => skin.buys.filter((e) => e.time >= startOfDay(at));
const gotSince = (skin, at) => skin.got.filter((piece) => piece.time >= startOfDay(at));

/** Bestand und Zugänge seit `at`. Wächst die Zahl über `had`, ist der Wunsch erfüllt, auch wenn das Stück schon wieder weg ist. */
const countHad = (skins, at) => skins.reduce((sum, skin) => sum + skin.owned + buysSince(skin, at).length + gotSince(skin, at).length, 0);

export const makeWish = (name, skins, now = Date.now()) => ({ name, at: now, had: countHad(skins, now), start: null });
/** Der Wunsch bleibt, auch wenn die Person den Skin jetzt hat. */
export const keepWish = (wish, skins) => ({ ...wish, had: countHad(skins, wish.at) });

/** null, solange der Skin fehlt, sonst { buy }: der jüngste Kauf seit dem Hinzufügen oder null, etwa nach einem Tausch. */
export function fulfilled(wish, skins) {
  if (countHad(skins, wish.at) <= wish.had) return null;
  const buys = skins.flatMap((skin) => buysSince(skin, wish.at));
  return { buy: buys.sort((a, b) => b.time - a.time)[0] ?? null };
}

/** Trägt den ersten bekannten Preis ein. Ohne Neues kommt dieselbe Liste zurück. */
export function withStart(list, priceOf) {
  const next = list.map((wish) => {
    const price = wish.start === null ? priceOf(wish.name) : null;
    return price ? { ...wish, start: price } : wish;
  });
  return next.some((wish, i) => wish !== list[i]) ? next : list;
}

/** Änderung seit dem Hinzufügen: { diff, ratio } oder null. */
export const changeSince = ({ start }, price) => (start === null || price === null ? null : { diff: price - start, ratio: price / start - 1 });
