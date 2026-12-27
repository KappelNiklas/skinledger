import { plural, t } from "./lib/i18n.js";

/**
 * Große Preissprünge im eigenen Bestand als reine Rechnung, Preise in US-Cent. So täuscht der
 * Wechselkurs keinen Sprung vor. Gespeichert wird { share, at, items }: ab wie viel Prozent gemeldet
 * wird (0 ist aus), die letzte gezählte Prüfung und je Artikel
 * { days: [[Tag, niedrigster, höchster Preis, Prüfungen]], wait, alerted, up, down }.
 * Die Datei importiert nichts, siehe alerts.js. Anzeige und Abruf stehen in view-alerts.js.
 */
const DAY = 864e5;
const WEEK_DAYS = 7;
const WEEK = WEEK_DAYS * DAY;
/** Zwei Prüfungen kurz nacheinander sehen dasselbe Angebot und bestätigen nichts. */
const APART = 30 * 60000;
/** Weniger wert ist Kleinkram, in Euro-Cent. Es zählt der Preis vor dem Sprung. */
export const LEAST = 500;
const SHARES = [0, 10, 20, 30];
/** Öffnet die Liste der Sprünge in den Einstellungen statt eines Artikels. */
export const JUMPS = "#jumps";
const MOST_LINES = 3;

/**
 * Für alle Doppler-Phasen zusammen gibt es nur ein Angebot, ein Sprung kann da nur eine andere Phase sein.
 * Eine einzelne Phase hat oft nur wenige Angebote, dort springt der Preis schon, wenn eines verkauft ist.
 */
const hasPhases = (name) => /\bDoppler\b/.test(name);

export const noJumps = (share = 0) => ({ share, at: null, items: {} });

/** Nur Brauchbares aus dem Speicher. */
export const cleanJumps = (saved) => (SHARES.includes(saved?.share) && saved.share && saved.items ? { ...noJumps(), ...saved } : noJumps());

/**
 * Preis vor einer Woche: { low, high }, sonst der älteste seitdem. Ein Anstieg muss den höchsten
 * übertreffen, ein Fall den niedrigsten. Ein einzelnes viel zu billiges Angebot von damals zählt so
 * nicht. Gab es an dem Tag nur eine Prüfung, gilt der nächste Tag mit.
 */
function before(days, day) {
  const past = days.filter(([d]) => d < day);
  const used = past[0]?.[3] > 1 ? past.slice(0, 1) : past.slice(0, 2);
  if (!used.length || (used.length === 1 && used[0][3] < 2)) return null;
  return { low: Math.min(...used.map((d) => d[1])), high: Math.max(...used.map((d) => d[2])) };
}

function jumpOf(days, day, price, share) {
  const was = before(days, day);
  if (!was) return null;
  if (price * 100 >= was.high * (100 + share)) return { side: "up", from: was.high, to: price };
  if (price * 100 <= was.low * (100 - share)) return { side: "down", from: was.low, to: price };
  return null;
}

function withPrice(days, day, price) {
  const last = days.at(-1);
  if (last?.[0] !== day) return [...days, [day, price, price, 1]];
  return [...days.slice(0, -1), [day, Math.min(last[1], price), Math.max(last[2], price), last[3] + 1]];
}

const isRecent = (time, now, span) => time <= now && now - time < span;

/**
 * Vergleicht die Preise { Name: US-Cent } der Artikel `owned` mit denen vor einer Woche. Gemeldet
 * wird, was die nächste Prüfung bestätigt, je Artikel und Richtung einmal pro Woche. `rate` sind
 * US-Dollar je Euro, `alerted` die Artikel, deren Preisalarm gerade gemeldet wurde.
 */
export function checkJumps(jumps, { owned, prices, rate, now, alerted = [] }) {
  const day = Math.floor(now / DAY);
  const counts = !isRecent(jumps.at, now, APART);
  const items = {};
  const hits = [];
  for (const name of owned) {
    if (hasPhases(name)) continue;
    const old = jumps.items[name];
    const item = { ...old, days: (old?.days ?? []).filter(([d]) => d <= day && d >= day - WEEK_DAYS) };
    if (alerted.includes(name)) item.alerted = now;
    const price = prices[name];
    if (counts && price > 0) {
      const jump = jumpOf(item.days, day, price, jumps.share);
      if (jump && item.wait === jump.side && !isRecent(item[jump.side]?.at, now, WEEK)) {
        item[jump.side] = { at: now, from: jump.from, to: jump.to };
        // Den Preisalarm dazu gab es schon. Der Sprung gilt damit als gemeldet.
        if (!isRecent(item.alerted, now, DAY)) hits.push({ name, ...jump });
      }
      item.wait = jump?.side ?? null;
      item.days = withPrice(item.days, day, price);
    }
    const told = ["up", "down"].some((side) => isRecent(item[side]?.at, now, WEEK));
    if (told || item.days.some(([, , high]) => high >= LEAST * rate)) items[name] = item;
  }
  return { jumps: { ...jumps, at: counts ? now : jumps.at, items }, hits: hits.sort((a, b) => percent(b) - percent(a)) };
}

export const percent = ({ from, to }) => Math.round(Math.abs(to / from - 1) * 100);

/** Was in der letzten Woche gemeldet wurde, das Neueste zuerst: [{ name, side, at, from, to }]. */
export const recentJumps = (jumps, now) => Object.entries(jumps.items)
  .flatMap(([name, item]) => ["up", "down"].filter((side) => isRecent(item[side]?.at, now, WEEK)).map((side) => ({ name, side, ...item[side] })))
  .sort((a, b) => b.at - a.at || percent(b) - percent(a));

/** Eine Meldung für alle Sprünge einer Prüfung. `eur` macht aus US-Cent einen Text in Euro. */
export function describeJumps(hits, eur) {
  const prices = ({ from, to }) => t`${eur(to)} statt ${eur(from)}`;
  if (hits.length === 1) {
    const [hit] = hits;
    return { title: hit.side === "up" ? t`${hit.name} ist diese Woche um ${percent(hit)} % gestiegen` : t`${hit.name} ist diese Woche um ${percent(hit)} % gefallen`, body: t`Günstigstes Angebot: ${prices(hit)}`, open: hit.name };
  }
  const lines = hits.slice(0, MOST_LINES).map((hit) => `${hit.name}: ${hit.side === "up" ? "+" : "−"}${percent(hit)} %, ${prices(hit)}`);
  const more = hits.length - lines.length;
  return { title: plural(hits.length, "großer Preissprung diese Woche", "große Preissprünge diese Woche"), body: [...lines, ...(more ? [t`und ${more} weitere`] : [])].join("\n"), open: JUMPS };
}
