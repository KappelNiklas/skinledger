import { SourceError, parseSteamDate, request, sleep } from "./util.js";

const START = "https://steamcommunity.com/my/inventoryhistory/";
const APP = "730";
const PAUSE_MS = 2500;
const BLOCKED_MS = 20000;
const RETRIES = 3;
const MAX_PAGES = 400;

const text = (node) => (node?.textContent ?? "").replace(/\s+/g, " ").trim();

/** Liest `name = {…};` aus dem Quelltext der Seite. Strichpunkte und Klammern in Texten stören nicht. */
export function readVariable(html, name) {
  const start = html.search(new RegExp(`\\b${name}\\s*=\\s*[\\[{]`));
  if (start < 0) return null;
  const from = html.slice(start).search(/[[{]/) + start;
  let depth = 0;
  let quoted = false;
  for (let i = from; i < html.length; i++) {
    const c = html[i];
    if (quoted) {
      if (c === "\\") i++;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === "{" || c === "[") depth++;
    else if ((c === "}" || c === "]") && --depth === 0) {
      try {
        return JSON.parse(html.slice(from, i + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** "2:46pm", "14:46" -> [Stunde, Minute], sonst null. */
export function parseClock(value) {
  const match = String(value ?? "").match(/(\d{1,2}):(\d\d)\s*([ap]m)?/i);
  if (!match) return null;
  const [hour, half] = [Number(match[1]), match[3]?.toLowerCase()];
  return [half ? (hour % 12) + (half === "pm" ? 12 : 0) : hour, Number(match[2])];
}

function signOf(node) {
  const sign = text(node);
  return /\+/.test(sign) ? 1 : /[-–−]/.test(sign) ? -1 : 0;
}

/**
 * Zeilen einer Seite: [{ time, dateText, clockText, about, items: [{ name, icon, change }] }].
 * `change` ist positiv für Zugänge und negativ für Abgänge. Bei Artikeln, deren Beschreibung
 * Steam nicht mitliefert, ist `name` null.
 */
export function parseHistory(html, descriptions) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  return [...doc.querySelectorAll(".tradehistoryrow")].map((row) => {
    const clockText = text(row.querySelector(".tradehistory_timestamp"));
    const dateText = text(row.querySelector(".tradehistory_date")).replace(clockText, "").trim();
    const date = parseSteamDate(dateText);
    const clock = parseClock(clockText);
    if (date && clock) date.setHours(...clock);
    const items = [...row.querySelectorAll(".history_item")].map((node) => {
      const { appid, classid, instanceid, amount } = (node.matches("[data-classid]") ? node : node.querySelector("[data-classid]") ?? node).dataset;
      const description = descriptions?.[appid]?.[`${classid}_${instanceid || 0}`];
      return {
        appid: appid ?? null,
        name: description?.market_hash_name ?? null,
        icon: description?.icon_url ?? null,
        change: signOf(node.closest(".tradehistory_items")?.querySelector(".tradehistory_items_plusminus")) * (Number(amount) || 1),
      };
    });
    return { time: date?.getTime() ?? null, dateText, clockText, about: row.querySelector(".tradehistory_event_description"), items };
  });
}

function check(res) {
  if (/\/login/.test(new URL(res.url || START).pathname) || res.status === 401 || res.status === 403) {
    throw new SourceError("Nicht bei Steam angemeldet. Öffne steamcommunity.com, melde dich an und versuche es dann erneut.");
  }
  if (res.status === 429) {
    throw new SourceError("Steam bremst gerade wegen zu vieler Anfragen. Warte einige Stunden und versuche es dann erneut.");
  }
  if (!res.ok) throw new SourceError(`Der Steam-Inventarverlauf antwortet mit Fehler ${res.status}.`);
}

/**
 * Lädt den Inventarverlauf für CS, neueste Einträge zuerst, so wie es Steams eigene Seite mit
 * dem Knopf „Mehr laden“ macht. Bricht das Laden ab, kommen die bisherigen Einträge samt `error`.
 */
export async function loadInventoryHistory({ signal, onProgress = () => {}, onWait = () => {}, onPage = () => {}, fetchFn, pauseMs = PAUSE_MS, blockedMs = BLOCKED_MS }) {
  const open = (url, headers) => request(url, { credentials: "include", headers, signal }, fetchFn);
  const query = `?l=english&app%5B%5D=${APP}`;
  let res = await open(START + query);
  check(res);
  // Steam leitet von /my/ auf das eigene Profil um. Dabei kann der Spielfilter verloren gehen.
  const page = new URL(res.url || START);
  if (!/\/inventoryhistory\/?$/.test(page.pathname)) throw new SourceError("Steam hat statt des Inventarverlaufs eine andere Seite geöffnet.");
  const base = page.origin + page.pathname.replace(/\/?$/, "/");
  if (res.url && !page.searchParams.has("app[]")) {
    res = await open(base + query);
    check(res);
  }
  const html = await res.text();
  const items = parseHistory(html, readVariable(html, "g_rgHistoryInventory"));
  let cursor = readVariable(html, "g_historyCursor");
  if (!items.length && !/inventory_history|tradehistory/.test(html)) {
    throw new SourceError("Der Inventarverlauf sieht anders aus als erwartet. Steam hat ihn vermutlich umgebaut.");
  }
  onPage({ html }, items);
  onProgress(items.length);

  const sessionid = html.match(/g_sessionID\s*=\s*"([^"]+)"/)?.[1];
  try {
    for (let count = 0; cursor; count++) {
      if (count >= MAX_PAGES) throw new SourceError(`Nach ${MAX_PAGES} Seiten angehalten.`);
      const params = new URLSearchParams({ ajax: "1", l: "english", "app[]": APP });
      for (const [key, value] of Object.entries(cursor)) params.set(`cursor[${key}]`, value);
      if (sessionid) params.set("sessionid", sessionid);
      let more;
      for (let attempt = 0; ; attempt++) {
        await sleep(attempt ? blockedMs * attempt : pauseMs, signal);
        more = await open(`${base}?${params}`, { "x-requested-with": "XMLHttpRequest" });
        if (more.status !== 429 || attempt >= RETRIES) break;
        onWait();
      }
      check(more);
      const data = await more.json().catch(() => null);
      if (!data?.success) throw new SourceError("Steam hat ältere Einträge des Inventarverlaufs nicht geliefert.");
      const rows = parseHistory(data.html ?? "", data.descriptions);
      onPage(data, rows);
      items.push(...rows);
      onProgress(items.length);
      const next = data.cursor ?? null;
      if (next && JSON.stringify(next) === JSON.stringify(cursor)) throw new SourceError("Steam liefert keine älteren Einträge mehr.");
      cursor = next;
    }
  } catch (error) {
    return { items, total: null, error };
  }
  return { items, total: items.length, error: null };
}
