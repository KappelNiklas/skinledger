import { t } from "./i18n.js";
import { HEAD, SourceError, fingerprint, knownFrom, parseSteamDate, request, sleep } from "./util.js";
import { maskText } from "./event-text.js";
import { rarityColor } from "./steam-market.js";

const START = "https://steamcommunity.com/my/inventoryhistory/";
const APP = "730";
const PAUSE_MS = 2500;
const BLOCKED_MS = 20000;
const RETRIES = 3;
const MAX_PAGES = 400;

const text = (node) => (node?.textContent ?? "").replace(/\s+/g, " ").trim();

/** Liest `name = {…};` aus dem Quelltext der Seite. Strichpunkte und Klammern in Texten stören nicht. */
export function readVariable(html, name) {
  // Steht die Variable mehrfach da, etwa erst leer, zählt die letzte Zuweisung.
  const last = [...html.matchAll(new RegExp(`\\b${name}\\s*=\\s*(?=[\\[{])`, "g"))].at(-1);
  if (!last) return null;
  const from = last.index + last[0].length;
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
 * Eine Seite als `events`: [{ time, about, items: [{ name, change, context }] }], neueste zuerst.
 * `change` ist positiv für Zugänge und negativ für Abgänge, `context` ist "16" für Artikel im
 * Handelsschutz. Bei Artikeln, deren Beschreibung Steam nicht mitliefert, ist `name` null.
 * `looks` enthält Bild und Farbe je Name und ob sich der Artikel verkaufen lässt.
 */
export function parseHistory(html, descriptions) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const looks = {};
  const events = [...doc.querySelectorAll(".tradehistoryrow")].map((row) => {
    const clockText = text(row.querySelector(".tradehistory_timestamp"));
    const dateText = text(row.querySelector(".tradehistory_date")).replace(clockText, "").trim();
    const date = parseSteamDate(dateText);
    const clock = parseClock(clockText);
    if (date && clock) date.setHours(...clock);
    const items = [...row.querySelectorAll(".history_item")].map((node) => {
      const { appid, classid, instanceid, contextid, amount } = node.dataset;
      const description = descriptions?.[appid]?.[`${classid}_${instanceid || 0}`];
      const name = description?.market_hash_name || null;
      if (name) looks[name] = { icon: description.icon_url ?? null, color: rarityColor(description), sellable: looks[name]?.sellable || description.marketable === 1 };
      return { name, change: signOf(node.closest(".tradehistory_items")?.querySelector(".tradehistory_items_plusminus")) * (Number(amount) || 1), context: contextid ?? null };
    });
    return { time: date?.getTime() ?? null, about: maskText(row.querySelector(".tradehistory_event_description")), items };
  });
  if (events.some((e) => e.time === null)) throw new SourceError(t`Der Inventarverlauf enthält unlesbare Datumsangaben. Steam hat ihn vermutlich umgebaut.`);
  return { events, looks };
}

const printOf = (event) => fingerprint(JSON.stringify([event.time, event.about, event.items.map((i) => [i.name, i.change])]));

function mergeLooks(older, newer) {
  const looks = { ...older, ...newer };
  // Im Handelsschutz gilt ein Artikel vorübergehend als unverkäuflich.
  for (const name of Object.keys(newer)) if (older[name]?.sellable && !newer[name].sellable) looks[name] = { ...newer[name], sellable: true };
  return looks;
}

function check(res) {
  if (/\/login/.test(new URL(res.url || START).pathname) || res.status === 401 || res.status === 403) {
    throw new SourceError(t`Nicht bei Steam angemeldet. Öffne steamcommunity.com, melde dich an und versuche es dann erneut.`);
  }
  if (res.status === 429) {
    throw new SourceError(t`Steam bremst gerade wegen zu vieler Anfragen. Warte einige Stunden und versuche es dann erneut.`);
  }
  if (!res.ok) throw new SourceError(t`Der Steam-Inventarverlauf antwortet mit Fehler ${res.status}.`);
}

/** Steams Verlaufsseite für CS. Sie nennt die eigene Profiladresse, über die es dann weitergeht. */
async function openHistory(open) {
  const query = `?l=english&app%5B%5D=${APP}`;
  let res = await open(START + query);
  check(res);
  const page = new URL(res.url || START);
  if (!/\/inventoryhistory\/?$/.test(page.pathname)) throw new SourceError(t`Steam hat statt des Inventarverlaufs eine andere Seite geöffnet.`);
  const base = page.origin + page.pathname.replace(/\/?$/, "/");
  // Steam leitet von /my/ auf das eigene Profil um. Dabei kann der Spielfilter verloren gehen.
  if (res.url && !page.searchParams.has("app[]")) {
    res = await open(base + query);
    check(res);
  }
  const html = await res.text();
  if (!/inventory_history|tradehistory/.test(html)) {
    throw new SourceError(t`Der Inventarverlauf sieht anders aus als erwartet. Steam hat ihn vermutlich umgebaut.`);
  }
  return { base, html };
}

/**
 * Lädt den Inventarverlauf für CS, neueste Einträge zuerst, so wie es Steams eigene Seite mit
 * dem Knopf „Mehr laden“ macht. Ergebnis: { events, looks, older, fresh, error }. `older` ist
 * die Stelle, ab der ältere Einträge noch fehlen, null heißt: bis zum Anfang geladen. Ohne
 * `fresh` ist das Laden gescheitert, bevor die neuesten Einträge lückenlos da waren.
 *
 * Mit `known` (einem früheren Ergebnis) wird nur geladen, was seitdem dazukam oder damals noch
 * fehlte. `save` bekommt jeden brauchbaren Zwischenstand, damit nach einem Abbruch nichts
 * von vorn beginnt.
 */
export async function loadInventoryHistory({ signal, onProgress = () => {}, onWait = () => {}, onPage = () => {}, save = async () => {}, known, fetchFn, pauseMs = PAUSE_MS, blockedMs = BLOCKED_MS }) {
  const open = (url, headers) => request(url, { credentials: "include", headers, signal }, fetchFn);
  const { base, html } = await openHistory(open);
  let { events, looks } = parseHistory(html, readVariable(html, "g_rgDescriptions") ?? readVariable(html, "g_rgHistoryInventory"));
  let cursor = readVariable(html, "g_historyCursor");
  const sessionid = html.match(/g_sessionID\s*=\s*"([^"]+)"/)?.[1];
  onPage({ html }, events);
  if (events.some((e) => e.items.some((i) => !i.name))) {
    // Ohne Namen sind die Einträge wertlos. Von jetzt an nachgeladen liefert Steam sie mit Beschreibung.
    [events, looks, cursor] = [[], {}, { time: Math.floor(Date.now() / 1000), time_frac: 0, s: "0" }];
  }

  const head = (known?.events ?? []).slice(0, HEAD).map(printOf);
  let joined = !head.length;
  try {
    for (let count = 0; ; count++) {
      if (!joined) {
        const at = knownFrom(events.map(printOf), { head });
        if (at >= 0) {
          joined = true;
          events = [...events.slice(0, at), ...known.events];
          looks = mergeLooks(known.looks, looks);
          cursor = known.older;
        }
      }
      onProgress(events.length);
      if (!cursor) return { events, looks, older: null, fresh: true, error: null };
      if (count >= MAX_PAGES) throw new SourceError(t`Nach ${MAX_PAGES} Seiten angehalten.`);
      if (joined) await save({ events, looks, older: cursor });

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
      if (!data?.success) throw new SourceError(t`Steam hat ältere Einträge des Inventarverlaufs nicht geliefert.`);
      if (data.cursor && JSON.stringify(data.cursor) === JSON.stringify(cursor)) throw new SourceError(t`Steam liefert keine älteren Einträge mehr.`);
      const page = parseHistory(data.html ?? "", data.descriptions);
      onPage(data, page.events);
      events = [...events, ...page.events];
      looks = mergeLooks(page.looks, looks);
      cursor = data.cursor ?? null;
    }
  } catch (error) {
    return { events, looks, older: cursor, fresh: joined, error };
  }
}
