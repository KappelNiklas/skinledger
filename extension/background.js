import { ADDRESS } from "./lib/bridge.js";
import { blockedSites, folderVersion, needsReload, openExtensionPage } from "./lib/install.js";

const LOOK = "look-for-app";

/**
 * Öffnet die unsichtbare Seite reader.html, sobald das Programm läuft. Sie hält die Verbindung
 * und liest die Daten. Der Hintergrunddienst selbst könnte das nicht: Der Browser beendet ihn
 * nach kurzer Zeit, und Steams Seiten kann er nicht zerlegen.
 */
async function connect() {
  if (await chrome.offscreen.hasDocument()) return true;
  try {
    // Nur ob jemand antwortet, zählt.
    await fetch(`http://${ADDRESS}/`, { mode: "no-cors", cache: "no-store" });
  } catch {
    return false;
  }
  try {
    await chrome.offscreen.createDocument({ url: "reader.html", reasons: ["DOM_PARSER"], justification: "Liest den Kaufverlauf und den Inventarverlauf von Steam." });
  } catch (error) {
    // Zwei Versuche zur selben Zeit: Einer hat die Seite schon geöffnet.
    if (!(await chrome.offscreen.hasDocument())) throw error;
  }
  return true;
}

/** Was reader.html und popup.html selbst nicht dürfen. */
const TASKS = {
  connect,
  install: async () => ({ outdated: await needsReload(), blocked: await blockedSites(), version: chrome.runtime.getManifest().version, folder: await folderVersion() }),
  openExtensionPage: async () => void (await openExtensionPage()),
  // Erst antworten, danach gibt es diesen Dienst nicht mehr.
  reload: async () => void setTimeout(() => chrome.runtime.reload(), 100),
  saved: () => chrome.storage.local.get(null),
  clear: async () => void (await chrome.storage.local.clear()),
};

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message.to !== "background" || !Object.hasOwn(TASKS, message.task)) return;
  TASKS[message.task]().then((result) => reply({ result }), (error) => reply({ error: error.message }));
  return true;
});

async function look() {
  if (!(await chrome.alarms.get(LOOK))) await chrome.alarms.create(LOOK, { periodInMinutes: 0.5 });
  await connect();
}
chrome.runtime.onInstalled.addListener(look);
chrome.runtime.onStartup.addListener(look);
chrome.alarms.onAlarm.addListener(look);
