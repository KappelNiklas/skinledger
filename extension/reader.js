/**
 * Unsichtbare Seite, offen solange das Programm läuft. Sie führt dessen Aufträge aus: Nur hier im
 * Browser gelten die Anmeldungen bei Steam und CSFloat. Gespeichert wird hier nichts, das macht das Programm.
 */
import { ADDRESS, BRIDGE } from "./lib/bridge.js";
import { backgroundTask } from "./lib/background-task.js";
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

async function run({ id, call, args, events }) {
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

const opened = new Promise((resolve) => {
  socket.addEventListener("open", () => {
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
