// Muss zuerst laden, siehe dort.
import { dataFile, setLanguage } from "./language.js";
import { language, t } from "../extension/lib/i18n.js";
import { readFile, rm, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import path from "node:path";
import { BrowserWindow, Menu, app, ipcMain, nativeTheme, net, protocol, safeStorage, screen, shell } from "electron";
import { startBackup } from "./backup.js";
import { HIDDEN, startBackground, wantsHidden } from "./background.js";
import { loadItemImage } from "./item-image.js";
import { startLink } from "./link.js";
import { steamPrices } from "./steam-price.js";
import { cameBackHidden, startUpdate } from "./update.js";
import { loadWorld } from "./world-index.js";

const ROOT = path.join(import.meta.dirname, "..");
/** Zuerst, was die Oberfläche mit der Erweiterung teilt: lib, Schriften, Farben. Ihr eigenes lib/i18n.js ist nicht für das Fenster. */
const FOLDERS = [path.join(ROOT, "extension"), path.join(ROOT, "app", "ui")];
/** Der Browser kann die Erweiterung nur aus einem echten Ordner laden, nicht aus dem gepackten Programm. */
const EXTENSION = path.join(app.isPackaged ? process.resourcesPath : ROOT, "extension");
const HOME = "app://skinledger/dashboard.html";
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json", ".png": "image/png", ".woff2": "font/woff2", ".mp3": "audio/mpeg" };
// Nach draußen gehen aus dem Fenster nur Artikelbilder. Alles andere laden die Erweiterung und das Programm dahinter: background.js, steam-price.js und world-index.js.
const POLICY = "default-src 'self'; img-src 'self' data: https://community.akamai.steamstatic.com; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'";

protocol.registerSchemesAsPrivileged([{ scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

let window = null;
let link = null;
let background = null;
let update = null;
/** Gesetzt, bis ein zuletzt maximiertes Fenster zum ersten Mal zu sehen ist. */
let maximizeLater = false;

async function serve(request) {
  const url = new URL(request.url);
  const name = path.normalize(decodeURIComponent(url.pathname));
  const type = TYPES[path.extname(name)];
  if (url.host !== "skinledger" || !type) return new Response(null, { status: 404 });
  for (const base of FOLDERS) {
    const file = path.join(base, name);
    if (!file.startsWith(base + path.sep)) break;
    const body = await readFile(file).catch(() => null);
    if (body) return new Response(body, { headers: { "content-type": type, "content-security-policy": POLICY, "cache-control": "no-cache" } });
  }
  return new Response(null, { status: 404 });
}

// ---------- Fenster

function savedBounds() {
  try {
    const { maximized, ...bounds } = JSON.parse(readFileSync(dataFile("window.json"), "utf8"));
    // Der Bildschirm von damals kann inzwischen fehlen.
    const { workArea: area } = screen.getDisplayMatching(bounds);
    const visible = bounds.x < area.x + area.width - 100 && bounds.x + bounds.width > area.x + 100 && bounds.y >= area.y - 10 && bounds.y < area.y + area.height - 100;
    return { maximized, bounds: visible ? bounds : { width: bounds.width, height: bounds.height } };
  } catch {
    return { bounds: { width: 1360, height: 900 } };
  }
}

function reveal() {
  if (maximizeLater) window.maximize();
  else window.show();
  maximizeLater = false;
}

function show() {
  if (!window) return;
  if (window.isMinimized()) window.restore();
  reveal();
  // Windows lässt ein Programm sonst nur in der Taskleiste blinken.
  window.setAlwaysOnTop(true);
  window.focus();
  window.setAlwaysOnTop(false);
}

/** Statt der grauen Titelleiste von Windows nur deren drei Knöpfe, durchsichtig über der Oberfläche. */
const windowButtons = () => ({ color: "#00000000", symbolColor: nativeTheme.shouldUseDarkColors ? "#f5f1f9" : "#1a1320", height: 32 });

function openWindow() {
  const { bounds, maximized } = savedBounds();
  window = new BrowserWindow({
    ...bounds, minWidth: 400, minHeight: 500, show: false, title: "SkinLedger", titleBarStyle: "hidden", titleBarOverlay: windowButtons(),
    icon: path.join(ROOT, "extension", "icon128.png"),
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#0f0c14" : "#f4f1f7",
    // Preise laden auch weiter, während das Fenster minimiert ist.
    webPreferences: { preload: path.join(import.meta.dirname, "preload.cjs"), backgroundThrottling: false, additionalArguments: [`--skinledger-language=${language}`] },
  });
  window.setMenuBarVisibility(false);
  const recolor = () => window?.setTitleBarOverlay(windowButtons());
  nativeTheme.on("updated", recolor);
  // Bei krummer Skalierung wie 125 % öffnet Windows das Fenster ein paar Pixel größer als verlangt.
  // Ohne Ausgleich würde es mit jedem Start wachsen.
  const opened = window.getNormalBounds();
  const extra = { width: opened.width - bounds.width, height: opened.height - bounds.height };
  maximizeLater = Boolean(maximized);
  window.once("ready-to-show", () => background.isHidden() || window.isVisible() || reveal());
  window.on("close", () => {
    const now = window.getNormalBounds();
    const state = { ...now, width: now.width - extra.width, height: now.height - extra.height, maximized: maximizeLater || window.isMaximized() };
    writeFile(dataFile("window.json"), JSON.stringify(state)).catch(console.error);
  });
  background.watch(window);
  update.watch(window);
  window.on("closed", () => {
    nativeTheme.off("updated", recolor);
    window = null;
  });
  // Links öffnen im Browser, das Fenster selbst bleibt immer bei SkinLedger.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) shell.openExternal(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event) => event.url.startsWith(HOME) || event.preventDefault());
  window.loadURL(HOME);
}

// Unsichtbar, aber die Tasten gelten.
const menu = Menu.buildFromTemplate([{
  label: t`Ansicht`,
  submenu: [
    { role: "reload", label: t`Neu laden` }, { role: "forceReload", label: t`Ganz neu laden`, accelerator: "F5" },
    { role: "resetZoom", label: t`Normale Größe` }, { role: "zoomIn", label: t`Größer` }, { role: "zoomIn", accelerator: "CommandOrControl+=", visible: false }, { role: "zoomOut", label: t`Kleiner` },
    { role: "togglefullscreen", label: t`Vollbild` }, { role: "toggleDevTools", label: t`Entwicklerwerkzeuge` },
  ],
}]);

// ---------- CSFloat-Key, von Windows für dieses Benutzerkonto verschlüsselt

const readKey = async () => {
  try {
    return safeStorage.decryptString(await readFile(dataFile("csfloat.key")));
  } catch {
    return "";
  }
};
const writeKey = (key) => (key ? writeFile(dataFile("csfloat.key"), safeStorage.encryptString(key)) : rm(dataFile("csfloat.key"), { force: true }));

if (!app.requestSingleInstanceLock()) app.quit();
else {
  if (app.isPackaged) app.setAsDefaultProtocolClient("skinledger");
  app.on("second-instance", (event, argv) => wantsHidden(argv) || show());
  app.on("window-all-closed", () => app.quit());
  app.whenReady().then(() => {
    protocol.handle("app", serve);
    Menu.setApplicationMenu(menu);
    link = startLink({
      onStatus: (status) => window?.webContents.send("status", status),
      onMessage: (message) => (message.show ? show() : window?.webContents.send("message", message)),
    });
    const steamPrice = steamPrices((url, init) => net.fetch(url, init));
    ipcMain.handle("steam-price", (event, name) => steamPrice(name));
    ipcMain.handle("item-image", (event, name) => loadItemImage(name, (url, init) => net.fetch(url, init)));
    ipcMain.handle("world-index", () => loadWorld((url, init) => net.fetch(url, init)));
    ipcMain.on("language", (event, wanted) => setLanguage(wanted, update.restart));
    ipcMain.handle("status", () => link.status());
    ipcMain.on("send", (event, message) => link.send(message));
    ipcMain.handle("read-key", readKey);
    ipcMain.handle("write-key", (event, key) => writeKey(String(key)));
    ipcMain.handle("extension-folder", () => EXTENSION);
    ipcMain.on("show-extension", () => shell.showItemInFolder(EXTENSION));
    const send = (channel, value) => window?.webContents.send(channel, value);
    startBackup({ file: dataFile("backup.json"), getWindow: () => window });
    const marker = dataFile("update-hidden");
    if (cameBackHidden(marker)) process.argv.push(HIDDEN);
    background = startBackground({ show, send });
    update = startUpdate({ send, isHidden: background.isHidden, marker });
    openWindow();
  });
}
