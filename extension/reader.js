/**
 * Unsichtbare Seite, offen solange das Programm läuft. Sie führt dessen Aufträge aus: Nur hier im
 * Browser gelten die Anmeldungen bei Steam und CSFloat. Gespeichert wird hier nichts, das macht das Programm.
 */
import { ADDRESS, BRIDGE } from "./lib/bridge.js";
import { backgroundTask } from "./lib/background-task.js";
import { useLanguage } from "./lib/i18n.js";
import { folderVersion } from "./lib/install.js";
import { syncHistory, syncInventory, syncRates, syncSource } from "./lib/ledger.js";
import { loadPrice } from "./lib/prices.js";
import { SourceError } from "./lib/util.js";

/** So lange darf das Programm brauchen, um eine Seite anzunehmen. Eines vor 1.5.0 antwortet nie. */
const TAKE_MS = 5000;

/** Mehr kann das Programm nicht verlangen. Alles davon liest nur. */
const CALLS = {
  syncSource, syncHistory, syncInventory, syncRates, loadPrice,
  // Diese Seite kommt immer frisch aus dem Ordner, background.js erst nach dem Neuladen der Erweiterung.
  // Nur so ist `folder` auch bekannt, solange dort noch 1.0.0 läuft.
  install: async () => ({ folder: await folderVersion(), ...(await backgroundTask("install")) }),
  openExtensionPage: () => backgroundTask("openExtensionPage"),
  // Stand aus der Zeit, als SkinLedger noch ganz im Browser lief.
  saved: async () => ({ data: await backgroundTask("saved"), look: { ...localStorage } }),
  clear: () => backgroundTask("clear"),
};

const socket = new WebSocket(`ws://${ADDRESS}/`);
const send = (message) => socket.readyState === WebSocket.OPEN && socket.send(JSON.stringify(message));

async function run({ id, call, args, events, language }) {
  // Fehler kommen in der Sprache des Programms zurück, das Fenster der Erweiterung benutzt sie auch.
  useLanguage(language);
  try {
    if (!Object.hasOwn(CALLS, call)) throw new Error(`Unbekannter Auftrag ${call}`);
    // Zwischenstände stehen immer im letzten Argument, den Optionen.
    const listeners = Object.fromEntries(events.map((event) => [event, (...values) => send({ id, event, args: values })]));
    const options = { ...args.at(-1), ...listeners };
    send({ id, result: await CALLS[call](...args.slice(0, -1), options) });
  } catch (error) {
    const known = error instanceof SourceError;
    if (!known) console.error(error);
    send({ id, error: { message: error.message, known } });
  }
}

const TRIED = "reloaded-for";
/**
 * Ein Update des Programms tauscht den Ordner der Erweiterung aus. Dann lädt sie sich hier selbst neu, true heißt:
 * Diese Seite ist gleich weg. Je Version nur ein Versuch, sonst ginge es im Kreis, wenn der Browser bei der alten bleibt.
 */
async function reloadIfNew() {
  const { version: running } = await backgroundTask("install");
  const folder = await folderVersion();
  if (!folder || folder === running) {
    localStorage.removeItem(TRIED);
    return false;
  }
  if (localStorage.getItem(TRIED) === folder) return false;
  localStorage.setItem(TRIED, folder);
  // Selbst darf diese Seite es nicht. Ein Hintergrunddienst vor 1.5.0 kennt den Auftrag nicht, dann erledigt es kurz ein eigener Tab.
  await backgroundTask("reload").catch(() => window.open("reload.html"));
  return true;
}

const opened = new Promise((resolve) => {
  socket.addEventListener("open", async () => {
    if (await reloadIfNew().catch(console.error)) return;
    send({ hello: BRIDGE });
    resolve(true);
  });
  // Ist das Programm zu, endet auch diese Seite. background.js öffnet sie wieder.
  socket.addEventListener("close", () => {
    resolve(false);
    window.close();
  });
});
const waiting = new Map();
socket.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  if (message.taken) waiting.get(message.taken)?.(message.problem);
  else run(message);
});

/** Schickt Einträge einer Webseite ans Programm: null, wenn sie dort zu sehen sind, sonst der Grund. */
function sendPage(page) {
  const id = crypto.randomUUID();
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    setTimeout(resolve, TAKE_MS, "silent");
    send({ id, page });
  }).finally(() => waiting.delete(id));
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message.to !== "reader") return;
  opened.then(async (online) => {
    if (message.page) return reply({ problem: online ? await sendPage(message.page) : "offline" });
    if (online && message.show) send({ show: true });
    reply(online);
  });
  return true;
});
