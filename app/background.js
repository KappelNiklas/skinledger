/**
 * Was Preisalarme und Sprünge von Windows brauchen: Preise ohne Browser, Meldungen, das Symbol neben der
 * Uhr und den Start mit Windows. Gerechnet wird im Fenster, siehe ui/view-alerts.js.
 * Deshalb wird es beim Schließen nur versteckt und rechnet unsichtbar weiter.
 */
import { locale, t } from "../extension/lib/i18n.js";
import path from "node:path";
import { Menu, Notification, Tray, app, ipcMain, nativeImage, net, powerMonitor } from "electron";
import { loadPhaseList, loadPriceList } from "../extension/lib/csfloat.js";
import { hasPhase } from "../extension/lib/phases.js";
import { loadRates } from "../extension/lib/rates.js";
import { SourceError } from "../extension/lib/util.js";
import { ecbRates } from "./ecb-rates.js";

const ICON = path.join(import.meta.dirname, "..", "extension", "icon128.png");
/** So startet Windows das Programm: ohne Fenster. */
export const HIDDEN = "--hidden";
/** Wer mehrere Alarme nacheinander setzt, soll die große Liste nicht jedes Mal laden. */
const KEEP_MS = 10 * 60000;
const TIMEOUT_MS = 60000;
const KEEP_NOTES = 20;
const DAY = 864e5;

export const wantsHidden = (argv) => argv.includes(HIDDEN);

const online = () => ({ fetchFn: (url, init) => net.fetch(url, init), signal: AbortSignal.timeout(TIMEOUT_MS) });
/** Ohne Netz bleibt es still, das Fenster versucht es später noch einmal. */
const quiet = (error) => {
  if (!(error instanceof SourceError)) console.error(error);
  return null;
};

let list = null;
/** Dasselbe je Doppler-Phase. Geladen wird es nur, wenn jemand nach einer Phase fragt. */
let phases = null;
const isOld = (saved, fresh) => fresh || !saved || Date.now() - saved.at > KEEP_MS;
/** Günstigste Angebote in US-Cent: { at, offers }. Ein fehlender Artikel oder Preis fehlt auch hier. */
async function loadOffers(names, fresh) {
  if (isOld(list, fresh)) list = { offers: await loadPriceList(online()), at: Date.now() };
  if (names.some(hasPhase) && isOld(phases, fresh)) {
    // Fällt nur diese Liste aus, gehen die übrigen Artikel trotzdem.
    const offers = await loadPhaseList(online()).catch(quiet);
    phases = offers && { offers, at: Date.now() };
  }
  const rows = names.map((name) => [name, (hasPhase(name) ? phases : list)?.offers.get(name)]).filter(([, cents]) => Number.isFinite(cents) && cents > 0);
  return { at: list.at, offers: Object.fromEntries(rows) };
}

/** Alle Artikelnamen der Liste, als Vorschläge für eigene Einträge. Neue gibt es selten, ein Stand vom selben Tag reicht. */
async function itemNames() {
  if (!list || Date.now() - list.at > DAY) list = { offers: await loadPriceList(online()), at: Date.now() };
  return [...list.offers.keys()];
}

/** `show` holt das Fenster nach vorn, `send` schickt ihm eine Nachricht. */
export function startBackground({ show, send }) {
  let hidden = wantsHidden(process.argv);
  let on = hidden;
  let quitting = false;
  let tray = null;
  // Verwirft der Speicher eine Meldung, tut ihr Klick nichts mehr.
  const notes = [];

  function showTray() {
    if (tray) return;
    tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 32, height: 32, quality: "best" }));
    tray.setToolTip("SkinLedger");
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: t`Öffnen`, click: show },
      { label: t`Preise jetzt prüfen`, click: () => send("check", true) },
      { type: "separator" },
      { label: t`Beenden`, click: () => app.quit() },
    ]));
    tray.on("click", show);
  }

  function setAutostart() {
    if (!app.isPackaged) return;
    const args = [HIDDEN];
    // Ein vorhandener Eintrag bleibt unberührt, denn im Task-Manager kann er abgeschaltet sein.
    if (!on || !app.getLoginItemSettings({ args }).openAtLogin) app.setLoginItemSettings({ openAtLogin: on, args });
  }

  function setBackground(wanted, checkedAt) {
    on = wanted;
    setAutostart();
    if (on) {
      showTray();
      tray.setToolTip(checkedAt ? `SkinLedger\n${t`Preise geprüft: ${new Date(checkedAt).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" })}`}` : "SkinLedger");
      return;
    }
    tray?.destroy();
    tray = null;
    // Unsichtbar und ohne Symbol käme sonst niemand mehr heran.
    if (hidden) app.quit();
  }

  function notify({ title, body, open }) {
    const note = new Notification({ title: title.slice(0, 200), body: body.slice(0, 600) });
    note.on("click", () => {
      show();
      send("open", open);
    });
    notes.push(note);
    if (notes.length > KEEP_NOTES) notes.shift();
    note.show();
  }

  // Daran erkennt Windows, zu welchem Programm Meldungen gehören. Muss zur appId in package.json passen.
  app.setAppUserModelId(app.isPackaged ? "de.skinledger.app" : process.execPath);
  if (hidden) showTray();
  app.on("before-quit", () => (quitting = true));
  powerMonitor.on("resume", () => send("check", false));

  const isText = (value) => typeof value === "string";
  ipcMain.handle("offers", (event, names, fresh) => (Array.isArray(names) ? loadOffers(names.filter(isText), fresh === true).catch(quiet) : null));
  ipcMain.handle("item-names", () => itemNames().catch(quiet));
  ipcMain.handle("rates", (event, since) => loadRates(Number.isFinite(since) ? new Date(since) : new Date(), online()).catch(quiet));
  ipcMain.handle("ecb-rates", (event, currency, since) => (/^[A-Z]{3}$/.test(currency) && Number.isFinite(since) ? ecbRates(currency, since, online()).catch(quiet) : null));
  ipcMain.handle("hidden", () => hidden);
  ipcMain.on("notify", (event, note) => [note?.title, note?.body, note?.open].every(isText) && notify(note));
  ipcMain.on("background", (event, wanted, checkedAt) => setBackground(wanted === true, Number.isFinite(checkedAt) ? checkedAt : null));

  return {
    isHidden: () => hidden,
    /** Schließen versteckt das Fenster, solange Preise geprüft werden. */
    watch(window) {
      const setHidden = (value) => {
        hidden = value;
        window.webContents.setAudioMuted(value);
        send("hidden", value);
      };
      window.webContents.setAudioMuted(hidden);
      window.on("show", () => hidden && setHidden(false));
      // Damit Preise weiter laden, zeichnet das Fenster auch minimiert. Der Schnee soll es nicht.
      window.on("minimize", () => send("minimized", true));
      window.on("restore", () => send("minimized", false));
      window.on("close", (event) => {
        // Ein verstecktes Fenster schließt niemand von Hand, dann will Windows oder ein Installer wirklich beenden.
        if (!on || quitting || hidden) return;
        event.preventDefault();
        window.hide();
        setHidden(true);
      });
      window.on("session-end", () => (quitting = true));
    },
  };
}
