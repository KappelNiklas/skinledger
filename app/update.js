/**
 * Neue Versionen: still nachsehen, auf Klick laden, dann ohne Fragen installieren und neu starten.
 * Wann der Neustart nichts unterbricht, weiß nur das Fenster, siehe ui/update.js.
 */
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { app, ipcMain, net } from "electron";

const FIRST_MS = 10000;
const EVERY_MS = 6 * 3600000;
/** Gleich nach dem Start von Windows fehlt oft noch das Netz. */
const OFFLINE_MS = 30 * 60000;
/** So lange darf beim Laden nichts ankommen. electron-updater selbst würde ewig warten. */
const STALL_MS = 60000;

/**
 * Lief das Programm beim Update unsichtbar, soll es auch so wiederkommen. Der Installer kann das nicht
 * weitergeben, deshalb steht es in der Datei `marker`. Sie gilt nur für den Start durch den Installer.
 */
export function cameBackHidden(marker) {
  if (!existsSync(marker)) return false;
  rmSync(marker, { force: true });
  return process.argv.includes("--updated");
}

/** Erst laden, wenn es gebraucht wird: Ein Fehler darin darf den Start nicht verhindern. */
async function createUpdater() {
  const { default: { autoUpdater } } = await import("electron-updater");
  return Object.assign(autoUpdater, {
    logger: null, autoDownload: false, autoInstallOnAppQuit: true, allowPrerelease: false, allowDowngrade: false, disableWebInstaller: true,
    // Der Installer ist am Stück gepackt, siehe package.json. Nur die Änderungen zu laden geht damit nicht.
    disableDifferentialDownload: true,
    // Sonst ginge eine Kennung mit, an der GitHub diesen Rechner wiedererkennen könnte.
    requestHeaders: { "x-user-staging-id": "0" },
  });
}

/** `send` schickt dem Fenster den Stand, `isHidden` sagt, ob es versteckt ist, `marker` siehe oben. */
export function startUpdate({ send, isHidden, marker }) {
  /** phase: none, available, loading, ready, installing. Dazu version, beim Laden percent, nach einem Fehler failed. */
  let state = { phase: "none" };
  let updater = null;
  let file = null;

  const set = (next) => {
    state = next;
    send("update", state);
  };
  const fail = (error) => {
    console.error(error);
    set({ phase: "available", version: state.version, failed: true });
  };

  async function find() {
    updater ??= await createUpdater();
    const found = await updater.checkForUpdates();
    return found?.isUpdateAvailable ? { version: found.updateInfo.version, token: found.cancellationToken } : null;
  }

  async function check() {
    const before = state;
    if (before.phase === "none" || before.phase === "available") {
      try {
        const found = await find();
        // Inzwischen kann der Klick gekommen sein.
        if (state === before && found?.version !== before.version) set(found ? { phase: "available", version: found.version } : { phase: "none" });
      } catch {
        // Ohne Netz oder ohne Veröffentlichung bleibt es still.
      }
    }
    setTimeout(check, net.isOnline() ? EVERY_MS : OFFLINE_MS);
  }

  async function download() {
    if (state.phase !== "available") return;
    const { version } = state;
    set({ phase: "loading", version, percent: 0 });
    let timer = 0;
    let token = null;
    const { promise: stalled, reject } = Promise.withResolvers();
    const alive = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        reject(new Error("Update: Es kommt nichts mehr an."));
        token?.cancel();
      }, STALL_MS);
    };
    const progress = ({ percent }) => {
      alive();
      if (state.phase === "loading") set({ ...state, percent: Math.floor(percent) });
    };
    alive();
    try {
      // Zwischen Fund und Klick können Tage liegen, geladen wird immer die neueste.
      const found = await Promise.race([find(), stalled]);
      if (!found) return set({ phase: "none" });
      token = found.token;
      set({ ...state, version: found.version });
      updater.on("download-progress", progress);
      [file] = await Promise.race([updater.downloadUpdate(token), stalled]);
      set({ phase: "ready", version: found.version });
    } catch (error) {
      fail(error);
    } finally {
      clearTimeout(timer);
      updater?.off("download-progress", progress);
    }
  }

  function install() {
    if (state.phase !== "ready") return;
    // Ein Virenscanner kann die Datei inzwischen entfernt haben. Das Programm würde sich dann nur beenden.
    if (!existsSync(file)) return fail(new Error(`Update: ${file} fehlt.`));
    set({ ...state, phase: "installing" });
    updater.once("error", fail);
    if (isHidden()) writeFileSync(marker, "");
    updater.quitAndInstall(true, true);
  }

  ipcMain.handle("update-state", () => state);
  ipcMain.on("update-download", download);
  ipcMain.on("update-install", install);
  if (app.isPackaged) setTimeout(check, FIRST_MS);

  return {
    /** Beendet das Programm, wenn ein Update bereitliegt: Danach startet das neue. false, wenn es keins gibt. */
    restart() {
      install();
      return state.phase === "installing";
    },
    /** Beim Herunterfahren bliebe die Installation auf halbem Weg stehen. Dann eben beim nächsten Mal. */
    watch: (window) => window.on("session-end", () => updater && (updater.autoInstallOnAppQuit = false)),
  };
}
