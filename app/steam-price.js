/**
 * Heutiger Preis am Steam-Markt in Euro, ohne Anmeldung. Steam bremst bei zu vielen Abrufen den
 * ganzen Anschluss, deshalb wird nur beim Öffnen eines Skins gefragt und jede Antwort behalten.
 * Die Datei braucht Electron nicht, damit die Tests sie laden können.
 */
import { parseMoney } from "../extension/lib/util.js";

const URL_START = "https://steamcommunity.com/market/priceoverview/?appid=730&currency=3&market_hash_name=";
const MINUTE = 60000;
const KEEP_MS = 60 * MINUTE;
/** Nach einem Fehler nicht bei jedem Neuzeichnen wieder fragen. */
const RETRY_MS = MINUTE;
/** Steam nennt keine Grenze. Erfahrungsgemäß bremst es ab etwa 20 Abrufen pro Minute. */
const PER_MINUTE = 12;
/** So lange bleibt es nach „zu viele Anfragen“ (429) still. */
const PAUSE_MS = 15 * MINUTE;
const TIMEOUT_MS = 15000;

const isName = (name) => typeof name === "string" && /^[^\p{C}]{1,200}$/u.test(name);

/** Günstigstes Angebot oder, falls niedriger, der mittlere Verkaufspreis des letzten Tages. null ohne beides. */
export function readPrice(body) {
  const prices = [body.lowest_price, body.median_price].filter((text) => /€/.test(text)).map(parseMoney).filter((cents) => cents > 0);
  return prices.length ? Math.min(...prices) : null;
}

/** Liefert name -> { cents }, `cents` ist null ohne Angebot. null heißt: gerade nicht abrufbar. */
export function steamPrices(fetchFn, clock = Date.now) {
  const known = new Map();
  let calls = [];
  let pausedUntil = 0;

  async function load(name) {
    const res = await fetchFn(URL_START + encodeURIComponent(name), { credentials: "omit", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (res.status === 429) pausedUntil = clock() + PAUSE_MS;
    const body = res.ok ? await res.json() : null;
    return body?.success ? { cents: readPrice(body) } : null;
  }

  return async (name) => {
    if (!isName(name)) return null;
    const now = clock();
    const saved = known.get(name);
    if (saved && now < saved.until) return saved.answer;
    calls = calls.filter((at) => now - at < MINUTE);
    if (now < pausedUntil || calls.length >= PER_MINUTE) return null;
    calls.push(now);
    const entry = { until: now + KEEP_MS };
    entry.answer = load(name).catch(() => null).then((answer) => {
      if (!answer) entry.until = clock() + RETRY_MS;
      return answer;
    });
    known.set(name, entry);
    return entry.answer;
  };
}
