/**
 * Datenordner und Sprache. main.js lädt diese Datei zuerst: Viele Texte entstehen schon beim Laden der übrigen,
 * dann muss die Sprache feststehen. Eine andere gilt deshalb erst nach einem Neustart.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { app } from "electron";

/** Eigener Datenordner, etwa zum Ausprobieren neben dem echten. */
const folder = app.commandLine.getSwitchValue("user-data-dir");
if (folder) app.setPath("userData", path.resolve(folder));
export const dataFile = (name) => path.join(app.getPath("userData"), name);

const CODES = ["de", "en", "ru", "pl"];
const FILE = dataFile("language.txt");

function savedLanguage() {
  try {
    return readFileSync(FILE, "utf8").trim();
  } catch {
    return null; // Noch nie gewählt.
  }
}

const system = () => app.getPreferredSystemLanguages().map((tag) => tag.slice(0, 2).toLowerCase()).find((code) => CODES.includes(code)) ?? "en";
const saved = savedLanguage();
const current = CODES.includes(saved) ? saved : system();
// Daran erkennen es i18n.js und Chromium, von dem etwa die Kalender kommen.
globalThis.skinledgerLanguage = current;
app.commandLine.appendSwitch("lang", current === "en" ? "en-GB" : current);

/** `restart` startet das Programm auf anderem Weg neu und liefert dann true. */
export function setLanguage(wanted, restart) {
  if (!CODES.includes(wanted) || wanted === current) return;
  writeFileSync(FILE, wanted);
  if (restart()) return;
  app.relaunch({ args: process.argv.slice(1).filter((arg) => arg !== "--hidden") });
  app.quit();
}
