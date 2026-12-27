/**
 * Handelsseiten für die Vorschläge bei „Wo?“ und für „Diese Seite übernehmen“. Stand 27.12.2026, nur öffentliche Seiten gelesen.
 *   forbids   Die Nutzungsbedingungen verbieten ausdrücklich, Daten automatisch auszulesen.
 *   file      Dort gibt es einen eigenen Export als Datei.
 *   currency  Meint ein Zeichen wie „¥“ mehrere Währungen, ist es dort diese.
 */
export const SITES = [
  { name: "Skinport", host: "skinport.com" },
  { name: "BUFF163", host: "buff.163.com", forbids: true, file: true, currency: "CNY" },
  { name: "SkinBaron", host: "skinbaron.de" },
  { name: "DMarket", host: "dmarket.com" },
  { name: "CS.MONEY", host: "cs.money", forbids: true },
  { name: "Waxpeer", host: "waxpeer.com", forbids: true, file: true },
  { name: "LIS-Skins", host: "lis-skins.com" },
  { name: "market.csgo.com", host: "market.csgo.com" },
  { name: "Tradeit.gg", host: "tradeit.gg" },
  { name: "white.market", host: "white.market", forbids: true },
  { name: "SkinsMonkey", host: "skinsmonkey.com" },
  { name: "PirateSwap", host: "pirateswap.com" },
  { name: "Mannco.store", host: "mannco.store" },
  { name: "SkinSwap", host: "skinswap.com" },
  { name: "skin.land", host: "skin.land" },
  { name: "avan.market", host: "avan.market" },
  { name: "aim.market", host: "aim.market" },
  { name: "Skin.Place", host: "skin.place" },
  { name: "BUFF Market", host: "buff.market", file: true },
  { name: "CSBoard", host: "csboard.com", forbids: true },
  { name: "Skinflow", host: "skinflow.gg", forbids: true, file: true },
  { name: "CS.TRADE", host: "cs.trade" },
  { name: "ShadowPay", host: "shadowpay.com", forbids: true },
  { name: "SkinVault", host: "skinvault.gg", forbids: true },
  { name: "Skinout", host: "skinout.gg", forbids: true },
  { name: "moon.market", host: "moon.market" },
  { name: "skins.com", host: "skins.com", forbids: true, file: true },
  { name: "UUSkins", host: "uuskins.com" },
  { name: "ExeSkins", host: "exeskins.com", forbids: true },
  { name: "SkinsOne", host: "skinsone.com", forbids: true },
  { name: "NTSkins", host: "ntskins.com" },
  { name: "HaloSkins", host: "haloskins.com" },
  { name: "Trackly", host: "trackly.gg", forbids: true },
  { name: "Dupe", host: "dupe.fi", forbids: true },
  { name: "Skinsell", host: "skinsell.com" },
  { name: "Skinsell", host: "skinsell.gg", forbids: true },
  { name: "AceSkin", host: "ace.skin" },
  { name: "BalticSkins", host: "balticskins.com" },
];

const matches = (host, site) => host === site || host.endsWith(`.${site}`);
/** Bekannte Seite zu einem Rechnernamen, sonst eine mit dem Namen selbst. */
export const siteOf = (host) => SITES.find((site) => matches(host, site.host)) ?? { name: host.replace(/^www\./, "").slice(0, 40), host };
/** Diese Seiten liest SkinLedger auf eigenem Weg vollständig. */
export const isLoaded = (host) => ["steamcommunity.com", "steampowered.com", "csfloat.com"].some((site) => matches(host, site));
