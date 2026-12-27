/** Vorschläge für „Wo?“ bei eigenen Einträgen und beim Import. */
import { SITES } from "./lib/sites.js";

const PLACES = ["Skinport", "BUFF163", "SkinBaron", "DMarket", "CS.MONEY", "BitSkins", "Waxpeer", "Freunde", ...SITES.map((site) => site.name)];

/** Orte, zuletzt benutzte zuerst, dann die üblichen. „Buff163“ und „BUFF163“ sind derselbe. */
export function placesOf(list) {
  const places = new Map();
  for (const place of [...list.toReversed().map((e) => e.place).filter(Boolean), ...PLACES]) if (!places.has(place.toLowerCase())) places.set(place.toLowerCase(), place);
  return [...places.values()];
}
