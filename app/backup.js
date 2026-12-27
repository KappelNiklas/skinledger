/**
 * Automatische Sicherung: Ordnerwahl und Dateien. Das Fenster liefert nur den Inhalt, Ordner und
 * Dateiname entstehen hier. Die Wahl steht in einer eigenen Datei, denn sie gilt nur für diesen PC.
 */
import { t } from "../extension/lib/i18n.js";
import { open, readFile, readdir, rename, rm, stat } from "node:fs/promises";
import { readFileSync } from "node:fs";
import path from "node:path";
import { app, dialog, ipcMain, shell } from "electron";
import { parseBackup } from "./ui/backup-file.js";
import { PERIODS, autoName, countParts, hasShrunk, surplus } from "./ui/backup-plan.js";

/** Immer derselbe Name, damit nach einem Absturz höchstens eine halbe Datei liegen bleibt. */
const TEMP = "skinledger-automatisch.tmp";

/** Erst daneben schreiben, dann umbenennen. So steht unter dem richtigen Namen nie eine halbe Datei. */
async function writeWhole(file, text, temp = `${file}.tmp`) {
  try {
    const handle = await open(temp, "w");
    try {
      await handle.writeFile(text);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temp, file);
  } catch (error) {
    await rm(temp, { force: true }).catch(() => {});
    throw error;
  }
}

const isFolder = (folder) => stat(folder).then((found) => found.isDirectory(), () => false);
const read = (text) => parseBackup(text, Infinity);

/** Löscht alte eigene Dateien, aber keine, in der deutlich mehr steht als in der neuen. */
async function cleanUp(folder, written, parts) {
  for (const name of surplus(await readdir(folder), written)) {
    const file = path.join(folder, name);
    try {
      if (!hasShrunk(countParts(read(await readFile(file, "utf8")).data), parts)) await rm(file);
    } catch (error) {
      // Was sich nicht lesen lässt, bleibt liegen.
      console.error(error);
    }
  }
}

/** `file` merkt sich Ordner und Zeitraum, `getWindow` nennt das Fenster für die Ordnerwahl. */
export function startBackup({ file, getWindow }) {
  let state = { folder: null, days: 0, savedAt: null, since: null };
  try {
    const { folder, days, savedAt, since } = JSON.parse(readFileSync(file, "utf8"));
    if (typeof folder === "string" && path.isAbsolute(folder) && PERIODS.includes(days)) state = { folder, days, savedAt, since };
  } catch {
    // Noch nichts gewählt.
  }
  let stored = Promise.resolve();
  const update = async (changes) => {
    state = { ...state, ...changes };
    // Nacheinander, damit am Ende der neueste Stand in der Datei steht.
    stored = stored.then(() => writeWhole(file, JSON.stringify(state))).catch(console.error);
    await stored;
    return state;
  };

  async function choose(days) {
    const { canceled, filePaths: [folder] } = await dialog.showOpenDialog(getWindow(), {
      title: t`Ordner für die automatische Sicherung`, buttonLabel: t`Ordner wählen`, defaultPath: state.folder ?? app.getPath("documents"), properties: ["openDirectory"],
    });
    if (canceled || !folder || folder === state.folder) return state;
    // Im neuen Ordner liegt noch nichts, also wird gleich gesichert.
    return update({ folder, days, savedAt: null, since: Date.now() });
  }

  async function setDays(days) {
    if (!PERIODS.includes(days)) return state;
    if (days && !state.folder) return choose(days);
    return update({ days, ...(days && !state.days ? { since: Date.now() } : {}) });
  }

  async function save(text) {
    const { folder, days } = state;
    if (!folder || !days) return null;
    let parts;
    try {
      // Eine Sicherung, die sich nicht laden lässt, soll gar nicht erst entstehen.
      parts = countParts(read(text).data);
    } catch (error) {
      console.error(error);
      return "failed";
    }
    // Ein fehlender Ordner wird nicht angelegt, dahinter steckt meist ein Laufwerk, das gerade fehlt.
    if (!(await isFolder(folder))) return "folder";
    const name = autoName();
    try {
      await writeWhole(path.join(folder, name), text, path.join(folder, TEMP));
    } catch (error) {
      console.error(error);
      return (await isFolder(folder)) ? "write" : "folder";
    }
    await cleanUp(folder, name, parts).catch(console.error);
    if (state.folder === folder) await update({ savedAt: Date.now() });
    return null;
  }

  /** Nach dem Neuladen des Fensters kann noch eine Sicherung laufen, die nächste wartet dann. */
  let last = Promise.resolve();
  ipcMain.handle("backup-save", (event, text) => {
    last = last.catch(() => {}).then(async () => {
      const problem = await save(String(text));
      return { problem, state };
    });
    return last;
  });
  ipcMain.handle("backup-state", () => state);
  ipcMain.handle("backup-days", (event, days) => setDays(days));
  // Wer zum ersten Mal einen Ordner wählt, will auch sichern.
  ipcMain.handle("backup-choose", () => choose(state.folder ? state.days : 7));
  ipcMain.handle("backup-show", async () => Boolean(state.folder && await isFolder(state.folder)) && !(await shell.openPath(state.folder)));
}
