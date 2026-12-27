import { plural, t } from "./lib/i18n.js";
import { BackupError, backupName, hasData, packBackup, parseBackup } from "./backup-file.js";
import { $, el, formatDay, num } from "./lib/ui.js";
import { store } from "./store.js";

/** Länger als beim Löschen, denn vor dem zweiten Klick gibt es etwas zu lesen. */
const CONFIRM_MS = 15000;
const BUSY = t`SkinLedger aktualisiert gerade. Warte, bis das fertig ist, und versuche es dann noch einmal.`;

// „Sicherung laden“ gibt es in den Einstellungen und auf den Startseiten.
const loadButtons = document.querySelectorAll("[data-backup-load]");
const statuses = document.querySelectorAll("[data-backup-status]");
let options;
/** Geprüfte Sicherung, die auf den zweiten Klick wartet. */
let waiting = null;
let timer = 0;

function say(text = "", tone = "") {
  for (const status of statuses) {
    status.className = `status ${tone}`;
    status.textContent = text;
    status.hidden = !text;
    if (text && status.checkVisibility()) status.scrollIntoView({ block: "nearest" });
  }
}

function wait(backup) {
  clearTimeout(timer);
  waiting = backup;
  for (const button of loadButtons) {
    button.textContent = backup ? t`Wirklich ersetzen?` : t`Sicherung laden`;
    button.classList.toggle("danger", Boolean(backup));
  }
  if (backup) timer = setTimeout(reset, CONFIRM_MS);
}

function reset() {
  wait(null);
  say();
}

const fail = (error, text) => {
  if (!(error instanceof BackupError)) console.error(error);
  say(error instanceof BackupError ? error.message : text, "bad");
};

async function save() {
  reset();
  if (options.isSyncing()) return say(BUSY, "bad");
  try {
    const saved = await store.all();
    if (!hasData(saved)) return say(t`Es gibt noch keine Daten zum Sichern.`, "bad");
    const text = packBackup(saved, { ...localStorage }, options.schema);
    // Eine Sicherung, die sich nicht laden lässt, soll nicht erst auf dem neuen PC auffallen.
    parseBackup(text, options.schema);
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    el("a", { href: url, download: backupName() }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (error) {
    console.error(error);
    say(t`Die Sicherung ließ sich nicht erstellen.`, "bad");
  }
}

async function restore({ data, look }) {
  if (options.isSyncing()) return say(BUSY, "bad");
  try {
    await store.replace(data, options.keep);
  } catch (error) {
    return fail(error, t`Die Sicherung ließ sich nicht laden. Deine bisherigen Daten sind noch da.`);
  }
  try {
    localStorage.clear();
    for (const [key, value] of Object.entries(look)) localStorage.setItem(key, value);
  } finally {
    location.reload();
  }
}

async function open(file) {
  try {
    const backup = parseBackup(await file.text(), options.schema);
    if (!hasData(await store.all())) return await restore(backup);
    wait(backup);
    say(t`Die Sicherung vom ${formatDay(backup.savedAt)} enthält ${plural(backup.entries, "Eintrag", "Einträge")}. Sie ersetzt alles, was jetzt gespeichert ist.`);
  } catch (error) {
    fail(error, t`Die Datei lässt sich nicht lesen.`);
  }
}

/** `keep` ist der Eintrag im Speicher, der auch nach dem Laden einer Sicherung noch gilt. */
export function initBackup({ schema, keep, isSyncing }) {
  options = { schema, keep, isSyncing };
  $("backup-save").addEventListener("click", save);
  for (const button of loadButtons) {
    button.addEventListener("click", () => {
      const backup = waiting;
      reset();
      if (backup) restore(backup);
      else if (isSyncing()) say(BUSY, "bad");
      else $("backup-file").click();
    });
  }
  $("backup-file").addEventListener("change", ({ target }) => {
    const [file] = target.files;
    if (file) open(file).finally(() => (target.value = "")); // Dieselbe Datei soll sich noch einmal wählen lassen.
  });
  $("settings").addEventListener("close", reset);
}
