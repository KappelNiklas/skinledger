/**
 * Dateien einer entpackten Erweiterung gelten sofort, das Manifest mit den Berechtigungen aber
 * erst nach dem Neuladen unter brave://extensions. true heißt: Das steht noch aus.
 */
export async function needsReload() {
  try {
    const onDisk = await (await fetch(chrome.runtime.getURL("manifest.json"), { cache: "no-store" })).json();
    return onDisk.version !== chrome.runtime.getManifest().version;
  } catch {
    return false;
  }
}

export const openExtensionPage = () => chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` });

const NEEDED = ["https://steamcommunity.com/*", "https://store.steampowered.com/*", "https://login.steampowered.com/*", "https://csfloat.com/*", "https://data-api.ecb.europa.eu/*"];

/** Seiten, auf die Brave der Erweiterung den Zugriff nicht erlaubt. */
export async function blockedSites() {
  const allowed = await Promise.all(NEEDED.map((origin) => chrome.permissions.contains({ origins: [origin] }).catch(() => true)));
  return NEEDED.filter((_, i) => !allowed[i]).map((origin) => new URL(origin.replace("*", "")).hostname);
}
