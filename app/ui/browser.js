/**
 * Alles, was die Browser-Erweiterung für das Programm erledigt. Die Funktionen zum Laden heißen
 * wie die in lib/ledger.js und lib/prices.js und liefern dasselbe, sie laufen nur im Browser.
 */
import { language, t } from "./lib/i18n.js";
import { compareVersions, extensionTask } from "./extension-version.js";
import { BRIDGE } from "./lib/bridge.js";
import { SourceError } from "./lib/util.js";

/** So lange braucht die Erweiterung höchstens, um das Programm zu bemerken. */
const WAIT_MS = 40000;
export const NO_BROWSER = t`Die Browser-Erweiterung meldet sich nicht. Öffne den Browser, in dem sie installiert ist, und versuche es dann erneut.`;

let status = { connected: false };
let last = 0;
const running = new Map();
const listeners = new Set();

export const browserStatus = () => ({ ...status, tooOld: status.connected && status.bridge !== BRIDGE });
/** Meldet jeden Wechsel und gleich zu Beginn den aktuellen Stand. */
export function onBrowserStatus(listener) {
  listeners.add(listener);
  listener(browserStatus());
}

function update(next) {
  status = next;
  if (!status.connected) {
    for (const { reject } of running.values()) reject(new SourceError(t`Die Verbindung zum Browser ist abgebrochen. Lass ihn beim Laden offen.`));
    running.clear();
  }
  for (const listener of listeners) listener(browserStatus());
}
native.onStatus(update);
native.status().then(update);

/** Nimmt Einträge einer Webseite an und sagt, was daran nicht ging. Siehe view-import.js. */
let takePage = null;
export const onPage = (listener) => (takePage = listener);

native.onMessage(({ id, event, args, result, error, page }) => {
  // Das Einzige, was die Erweiterung von sich aus schickt.
  if (page !== undefined) return takePage && typeof id === "string" && id.length < 60 ? native.send({ taken: id, problem: takePage(page) }) : undefined;
  const call = running.get(id);
  // Antworten auf Aufträge von vor dem Neuladen des Fensters gehören zu niemandem mehr.
  if (!call) return;
  if (event) return call.options[event](...args);
  running.delete(id);
  if (!error) call.resolve(result);
  else call.reject(error.known ? new SourceError(error.message) : new Error(error.message));
});

/** Wartet, bis die Erweiterung verbunden ist. false, wenn sie sich nicht meldet. */
export function browserReady() {
  if (status.connected) return Promise.resolve(true);
  return new Promise((resolve) => {
    const finish = (connected) => {
      clearTimeout(timer);
      listeners.delete(check);
      resolve(connected);
    };
    const check = ({ connected }) => connected && finish(true);
    const timer = setTimeout(finish, WAIT_MS, false);
    listeners.add(check);
  });
}

/** Funktionen in `options` bekommen Zwischenstände. */
function ask(call, args = [], options = {}) {
  if (!status.connected) return Promise.reject(new SourceError(NO_BROWSER));
  const id = `${performance.timeOrigin}-${++last}`;
  const events = Object.keys(options).filter((key) => typeof options[key] === "function");
  const plain = Object.fromEntries(Object.entries(options).filter(([key]) => !events.includes(key)));
  return new Promise((resolve, reject) => {
    running.set(id, { resolve, reject, options });
    native.send({ id, call, args: [...args, plain], events, language });
  });
}

const messageOf = (error) => {
  if (error instanceof SourceError) return error.message;
  console.error(error);
  return t`Fehler in SkinLedger: ${error.message}`;
};

// Bricht die Verbindung ab, bleibt wie bei jedem anderen Fehler der letzte Stand erhalten.

export const syncSource = (id, previous, options) =>
  ask("syncSource", [id, previous ?? null], options).catch((error) => ({ entries: [], syncedAt: null, complete: false, ...previous, error: messageOf(error) }));

export function syncHistory(previous, { save, ...options }) {
  let saved = { events: [], looks: {}, older: null, syncedAt: null, ...previous };
  const keep = (part) => {
    saved = { ...saved, ...part };
    save(part);
  };
  return ask("syncHistory", [previous], { ...options, save: keep }).catch((error) => ({ ...saved, error: messageOf(error) }));
}

export const syncInventory = (previous, names, options) =>
  ask("syncInventory", [previous, names], options).catch((error) => ({ items: null, floatPrices: {}, protectedMissing: false, syncedAt: null, ...previous, error: messageOf(error) }));

export const syncRates = (ledger, known) => ask("syncRates", [ledger, known]);
export const loadPrice = (name, options) => ask("loadPrice", [name], options);

const shipped = fetch("manifest.json").then((response) => response.json());
/** Aufgabe für den Nutzer, siehe extension-version.js. Ohne `install` zählt nur das Protokoll. */
export const taskFor = async (install) => extensionTask({ ...install, shipped: (await shipped).version, bridge: status.bridge - BRIDGE });
/** Ab dieser Version liest die Erweiterung Doppler je Phase. */
const PHASES_SINCE = "1.3.0";
/** Ab dieser Version liest sie CSFloat auch ohne Key, über die Anmeldung im Browser. */
const LOGIN_SINCE = "1.4.0";
/** { outdated, blocked, task, phases, floatLogin }, siehe lib/install.js. Die letzten beiden richten sich nach dem Ordner, denn von dort kommt reader.js immer frisch. */
export async function installState() {
  const install = await ask("install");
  return { outdated: install.outdated, blocked: install.blocked, task: await taskFor(install), phases: compareVersions(install.folder, PHASES_SINCE) >= 0, floatLogin: compareVersions(install.folder, LOGIN_SINCE) >= 0 };
}
export const openExtensionPage = () => ask("openExtensionPage");
/** Stand aus der Zeit, als SkinLedger noch ganz im Browser lief: { data, look }. */
export const savedInBrowser = () => ask("saved");
export const clearBrowser = () => ask("clear");
