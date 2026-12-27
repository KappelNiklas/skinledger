/** Automatische Sicherung: packt die Daten, wenn es Zeit ist. Ordner und Dateien gehören app/backup.js. */
import { t } from "./lib/i18n.js";
import { packBackup } from "./backup-file.js";
import { describeBackup, isBackupDue, notReady } from "./backup-plan.js";
import { $, el } from "./lib/ui.js";
import { store } from "./store.js";

const CHECK_EVERY_MS = 36e5;

let state = { folder: null, days: 0, savedAt: null, since: null };
/** Warum es zuletzt nicht geklappt hat, siehe REASONS in backup-plan.js. */
let problem = null;
let options;
let running = false;

function render() {
  const { status, bad, note = "" } = describeBackup(state, problem);
  $("auto-backup").value = state.days;
  $("backup-folder").textContent = state.folder ?? "";
  $("backup-folder").hidden = $("backup-show").hidden = !state.folder;
  $("backup-auto-status").textContent = status;
  $("backup-auto-status").hidden = !status;
  $("backup-auto-status").classList.toggle("bad", Boolean(bad));
  const box = $("backup-note");
  if (box.dataset.text === note) return;
  box.dataset.text = note;
  const open = el("button", { type: "button", className: "quiet", textContent: t`Einstellungen öffnen` });
  open.addEventListener("click", () => {
    $("settings").addEventListener("toggle", () => $("auto-backup").scrollIntoView({ block: "center" }), { once: true });
    $("open-settings").click();
  });
  box.replaceChildren(...(note ? [el("li", { className: "bad" }, note, open)] : []));
  box.hidden = !note;
}

/** Ergebnis: warum nichts gesichert wurde, oder null. */
async function save() {
  if (options.isBusy()) return "busy";
  const saved = await store.all();
  const reason = notReady(saved);
  if (reason) return reason;
  const result = await native.saveBackup(packBackup(saved, { ...localStorage }, options.schema));
  state = result.state;
  return result.problem;
}

/** Sichert, falls es Zeit ist. Klappt es nicht, kommt der nächste Versuch in einer Stunde. */
export async function backupIfDue() {
  if (running) return;
  running = true;
  if (!isBackupDue(state)) problem = null;
  try {
    // Wird während des Schreibens ein anderer Ordner gewählt, ist gleich noch einmal zu sichern.
    for (let folder; isBackupDue(state) && folder !== state.folder;) {
      ({ folder } = state);
      const result = await save();
      // Beim Laden bleibt ein früherer Grund stehen, sonst verschwände der Hinweis jedes Mal kurz.
      problem = result === "busy" ? problem ?? result : result;
    }
  } catch (error) {
    console.error(error);
    problem = "failed";
  } finally {
    running = false;
    render();
  }
}

export async function initAutoBackup({ schema, isBusy }) {
  options = { schema, isBusy };
  const controls = [$("auto-backup"), $("backup-choose")];
  const change = async (job) => {
    for (const control of controls) control.disabled = true;
    try {
      state = await job();
    } catch (error) {
      console.error(error);
    } finally {
      for (const control of controls) control.disabled = false;
      render();
    }
    backupIfDue();
  };
  $("auto-backup").addEventListener("change", () => change(() => native.setBackupDays(Number($("auto-backup").value))));
  $("backup-choose").addEventListener("click", () => change(native.chooseBackupFolder));
  $("backup-show").addEventListener("click", async () => {
    if (await native.showBackupFolder()) return;
    $("backup-auto-status").textContent = t`Der Ordner ist gerade nicht erreichbar.`;
    $("backup-auto-status").hidden = false;
  });
  state = await native.backupState();
  render();
  setInterval(backupIfDue, CHECK_EVERY_MS);
  backupIfDue();
}
