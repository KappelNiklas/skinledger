/**
 * Dateien einer entpackten Erweiterung gelten sofort, das Manifest mit den Berechtigungen aber
 * erst nach dem Neuladen unter brave://extensions. true heißt: Das steht noch aus. Hat sich an
 * den Berechtigungen nichts geändert, reicht es, die Seite neu zu laden.
 */
export async function needsReload() {
  const rights = (manifest) => JSON.stringify([...manifest.permissions, ...manifest.host_permissions].sort());
  try {
    return rights(await manifestOnDisk()) !== rights(chrome.runtime.getManifest());
  } catch {
    return false;
  }
}

export const manifestOnDisk = async () => (await fetch(chrome.runtime.getURL("manifest.json"), { cache: "no-store" })).json();

/** undefined, wenn der Ordner nicht mehr da ist. */
export const folderVersion = () => manifestOnDisk().then(({ version }) => version, () => undefined);

export const openExtensionPage = () => chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` });

const NEEDED = ["https://steamcommunity.com/*", "https://store.steampowered.com/*", "https://login.steampowered.com/*", "https://csfloat.com/*", "https://data-api.ecb.europa.eu/*"];

/** Seiten, auf die Brave der Erweiterung den Zugriff nicht erlaubt. */
export async function blockedSites() {
  const allowed = await Promise.all(NEEDED.map((origin) => chrome.permissions.contains({ origins: [origin] }).catch(() => true)));
  return NEEDED.filter((_, i) => !allowed[i]).map((origin) => new URL(origin.replace("*", "")).hostname);
}
