import { t } from "./i18n.js";

/** Fehler mit einer Meldung, die direkt im Dashboard stehen darf. */
export class SourceError extends Error {}

/**
 * fetch mit Meldungen, die den Grund nennen. Der Browser unterscheidet nicht zwischen
 * „kein Netz“ und „Umleitung auf eine nicht erlaubte Seite“. Letzteres macht Steam, wenn die
 * Anmeldung abgelaufen ist, deshalb prüft ein zweiter Versuch, ob eine Umleitung dahintersteckt.
 */
export async function request(url, init = {}, fetchFn = fetch) {
  const host = new URL(url).hostname;
  try {
    return await fetchFn(url, init);
  } catch (error) {
    if (error.name === "AbortError") throw error;
  }
  let retry;
  try {
    if (init.method && init.method !== "GET") throw new TypeError();
    retry = await fetchFn(url, { ...init, redirect: "manual" });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new SourceError(t`Keine Verbindung zu ${host}. Prüfe dein Internet und ob ein Werbeblocker oder VPN die Seite blockiert.`);
  }
  if (retry.type !== "opaqueredirect") return retry;
  throw new SourceError(t`Deine Anmeldung bei ${host} ist abgelaufen. Öffne die Seite einmal in einem neuen Tab, melde dich falls nötig an und klicke dann auf „Aktualisieren“.`);
}

export function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Führt `job` für alle Einträge aus, höchstens `size` gleichzeitig und in dieser Reihenfolge
 * begonnen. Nach einem Fehler beginnt nichts Neues; er wird geworfen, sobald alles Laufende
 * fertig ist.
 */
export async function pool(items, size, job) {
  let next = 0;
  let failed = null;
  const worker = async () => {
    while (!failed && next < items.length) {
      try {
        await job(items[next++]);
      } catch (error) {
        failed ??= { error };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
  if (failed) throw failed.error;
}

/** Sekunden, Millisekunden oder ISO-Text -> Date, sonst null. */
export function toDate(value) {
  if (value === null || value === undefined || value === "" || value === 0) return null;
  const n = Number(value);
  const date = Number.isFinite(n) ? new Date(n > 1e11 ? n : n * 1000) : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Sucht einen Schlüssel beliebig tief; frühere Namen in `keys` gewinnen. */
export function deepFind(obj, keys) {
  for (const key of keys) {
    const queue = [obj];
    while (queue.length) {
      const node = queue.shift();
      if (!node || typeof node !== "object") continue;
      if (!Array.isArray(node) && node[key] !== undefined && node[key] !== null) return node[key];
      queue.push(...Object.values(node));
    }
  }
  return undefined;
}

/** "1.234,56€", "$1,234.56", "49,--€" -> Betrag in Cent, sonst null. */
export function parseMoney(text) {
  const match = String(text ?? "").replace(/[\s\u00a0]/g, "").match(/\d[\d.,]*(?:--)?/);
  if (!match) return null;
  const raw = match[0].replace("--", "00").replace(/[.,]$/, "");
  const decimals = raw.match(/[.,](\d{1,2})$/);
  const whole = (decimals ? raw.slice(0, decimals.index) : raw).replace(/\D/g, "");
  return Number(whole) * 100 + (decimals ? Number(decimals[1].padEnd(2, "0")) : 0);
}

const MONTHS = {
  jan: 0, feb: 1, mar: 2, "mär": 2, mrz: 2, apr: 3, may: 4, mai: 4, jun: 5, jul: 6,
  aug: 7, sep: 8, oct: 9, okt: 9, nov: 10, dec: 11, dez: 11,
};

/** Steam-Datum auf Deutsch oder Englisch ("5. Dez. 2023", "Dec 5, 2023") -> Date. */
export function parseSteamDate(text) {
  const t = String(text ?? "").toLowerCase();
  const year = t.match(/\b(20\d\d)\b/);
  const month = t.match(/[a-zä]{3,}/);
  const day = t.replace(/\b20\d\d\b/, "").match(/\b(\d{1,2})\b/);
  if (!year || !month || !day) return null;
  const m = MONTHS[month[0].slice(0, 3)];
  return m === undefined ? null : new Date(Number(year[1]), m, Number(day[1]));
}

/** Kurzer Fingerabdruck, um Einträge wiederzuerkennen, ohne sie doppelt zu speichern. */
export function fingerprint(text) {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** So viele Fingerabdrücke der neuesten Einträge merkt sich jede Quelle. */
export const HEAD = 50;
const SURE = 10;

/**
 * Stelle, ab der die geladenen Einträge (neueste zuerst) vom letzten Mal bekannt sind, sonst -1.
 * Weil sich gleich aussehende Einträge wiederholen können, muss eine ganze Reihe passen,
 * mindestens `need` Einträge.
 */
export function knownFrom(prints, { head = [], need = 0 } = {}) {
  if (!head.length) return -1;
  const least = Math.min(head.length, Math.max(SURE, need));
  for (let at = 0; at + least <= prints.length; at++) {
    const length = Math.min(head.length, prints.length - at);
    let i = 0;
    while (i < length && prints[at + i] === head[i]) i++;
    if (i === length) return at;
  }
  return -1;
}

const ENUM_KEY = /(type|status|state|action|currency|currencyid|role|appid)$/i;

/**
 * Beschreibt nur den Aufbau der Daten: Feldnamen und Typen. Werte erscheinen
 * ausschließlich bei technischen Codes wie Status oder Währung, nie bei
 * Artikelnamen, Beträgen oder IDs.
 */
export function describeShape(items) {
  const fields = new Map();
  const visit = (value, path, key) => {
    const type = value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
    if (path) {
      if (!fields.has(path)) fields.set(path, { types: new Set(), count: 0, values: new Map() });
      const field = fields.get(path);
      field.types.add(type);
      field.count++;
      const isCode = type === "number" || type === "boolean" || /^[a-z_]{1,30}$|^\d{1,7}$/i.test(value);
      if (ENUM_KEY.test(key) && type !== "object" && type !== "array" && isCode) {
        field.values.set(String(value), (field.values.get(String(value)) ?? 0) + 1);
      }
    }
    if (type === "array") value.forEach((v) => visit(v, `${path}[]`, ""));
    else if (type === "object") {
      for (const [k, v] of Object.entries(value)) {
        const name = /\d{4,}/.test(k) || /^\d+$/.test(k) ? "*" : k;
        visit(v, path ? `${path}.${name}` : name, name);
      }
    }
  };
  items.forEach((item) => visit(item, "", ""));
  const out = {};
  for (const [path, f] of fields) {
    let line = `${[...f.types].join("|")} x${f.count}`;
    if (f.values.size && f.values.size <= 15) {
      line += ` {${[...f.values].map(([v, n]) => `${v}: ${n}`).join(", ")}}`;
    }
    out[path] = line;
  }
  return out;
}

export function dateRange(entries) {
  const times = entries.filter((e) => e.date).map((e) => e.date.getTime());
  if (!times.length) return { oldest: null, newest: null };
  return {
    oldest: new Date(times.reduce((a, b) => Math.min(a, b))),
    newest: new Date(times.reduce((a, b) => Math.max(a, b))),
  };
}

export function countBy(items, fn) {
  const out = {};
  for (const item of items) {
    const key = fn(item);
    out[key] = (out[key] ?? 0) + 1;
  }
  return out;
}
