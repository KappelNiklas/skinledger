import { t } from "./i18n.js";
import { readPiece } from "./item-details.js";
import { lacksPhase, withPhase } from "./phases.js";
import { SourceError, request, sleep } from "./util.js";
import { rarityColor } from "./steam-market.js";

const HOST = "https://steamcommunity.com";
const PAGE_SIZE = 1000;
const PAUSE_MS = 3000;
const MAX_PAGES = 20;
/** Frisch getauschte Artikel stehen bei CS bis zum Ende des Handelsschutzes in Kontext 16. */
const MAIN = "2";
const PROTECTED = "16";

function check(res) {
  if (res.status === 429) {
    throw new SourceError(t`Steam bremst gerade beim Inventar. Warte etwas und versuche es dann erneut.`);
  }
  if (res.status === 401 || res.status === 403) {
    throw new SourceError(t`Steam zeigt dein Inventar nicht. Melde dich bei steamcommunity.com an und versuche es dann erneut.`);
  }
  if (!res.ok) throw new SourceError(t`Das Steam-Inventar antwortet mit Fehler ${res.status}.`);
}

/** SteamID des angemeldeten Kontos; null ohne Anmeldung. */
export async function findSteamId({ signal, fetchFn } = {}) {
  let res;
  try {
    res = await request(`${HOST}/my/?xml=1`, { credentials: "include", signal }, fetchFn);
  } catch (error) {
    // Ist die Anmeldung abgelaufen, leitet Steam auf eine Seite um, die SkinLedger nicht lesen darf.
    if (error.name === "AbortError") throw error;
    return null;
  }
  if (res.status === 429) check(res);
  if (!res.ok || /\/login/.test(res.url)) return null;
  return res.url?.match(/\/profiles\/(\d{17})/)?.[1] ?? (await res.text()).match(/<steamID64>(\d{17})</)?.[1] ?? null;
}

async function loadContext(steamId, context, { signal, fetchFn, pauseMs = PAUSE_MS }) {
  const items = [];
  let start = "";
  for (let page = 0; page < MAX_PAGES; page++) {
    const url = `${HOST}/inventory/${steamId}/730/${context}?l=english&count=${PAGE_SIZE}${start && `&start_assetid=${start}`}`;
    let res;
    try {
      res = await request(url, { credentials: "include", signal }, fetchFn);
    } catch (error) {
      if (error.name === "AbortError") throw error;
      // Ein öffentliches Inventar geht auch, wenn die Anmeldung gerade abgelaufen ist.
      res = await request(url, { credentials: "omit", signal }, fetchFn);
    }
    check(res);
    const body = await res.json().catch(() => null);
    if (!body?.success) throw new SourceError(t`Steam hat das Inventar nicht lesbar geliefert.`);
    const descriptions = new Map((body.descriptions ?? []).map((d) => [`${d.classid}_${d.instanceid}`, d]));
    const properties = new Map((body.asset_properties ?? []).map((a) => [a.assetid, a.asset_properties]));
    for (const asset of body.assets ?? []) {
      const d = descriptions.get(`${asset.classid}_${asset.instanceid}`);
      if (!d) continue;
      const { paint, ...piece } = readPiece(properties.get(asset.assetid), d);
      items.push({
        id: asset.assetid,
        name: d.market_hash_name,
        icon: d.icon_url,
        color: rarityColor(d),
        count: Number(asset.amount) || 1,
        sellable: d.marketable === 1 || context === PROTECTED,
        ...(lacksPhase(d.market_hash_name) && paint ? { paint } : {}),
        ...(Object.keys(piece).length ? { piece } : {}),
      });
    }
    if (!body.more_items) return items;
    if (!body.last_assetid || body.last_assetid === start) break;
    start = body.last_assetid;
    await sleep(pauseMs, signal);
  }
  throw new SourceError(t`Das Steam-Inventar ließ sich nicht vollständig laden.`);
}

/**
 * Gleiche Artikel zusammengefasst: [{ name, icon, color, count, sellable, paint, pieces }]. Doppler sind nach
 * Phase getrennt, `paint` ist ihre Nummer. Phasen, die SkinLedger nicht kennt, bleiben zusammen. `pieces` nennt Float, Muster und Sticker einzelner Stücke.
 */
export function groupItems(items) {
  const groups = new Map();
  const seen = new Set();
  for (const { id, name, icon, color, count, sellable, paint, piece } of items) {
    if (seen.has(id)) continue;
    seen.add(id);
    const key = withPhase(name, paint);
    const group = groups.get(key) ?? { name, icon, color, count: 0, sellable: false, ...(paint ? { paint } : {}) };
    group.count += count;
    group.sellable ||= sellable;
    if (piece) (group.pieces ??= []).push(piece);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export async function loadInventory(options) {
  const steamId = (await findSteamId(options)) ?? options.fallbackId;
  if (!steamId) {
    throw new SourceError(t`Nicht bei Steam angemeldet. Öffne steamcommunity.com, melde dich an und versuche es dann erneut.`);
  }
  const items = await loadContext(steamId, MAIN, options);
  let protectedMissing = false;
  try {
    items.push(...(await loadContext(steamId, PROTECTED, options)));
  } catch (error) {
    if (error.name === "AbortError") throw error;
    protectedMissing = true;
  }
  return { items: groupItems(items), protectedMissing };
}
