/** Symbol für eine neue Version. Geladen und installiert wird in app/update.js. */
import { t } from "./lib/i18n.js";
import { $, el } from "./lib/ui.js";
import { describeUpdate } from "./update-text.js";

const LOOK_MS = 1000;
/** So lange steht da, dass gleich neu gestartet wird. */
const NOTICE_MS = 3000;

let state = { phase: "none" };
let isBusy;
let freeSince = 0;
let timer = 0;

function render() {
  const { label, note, free } = describeUpdate(state, { busy: isBusy(), open: Boolean(document.querySelector("dialog[open]")) });
  const button = $("update");
  button.hidden = !label;
  button.className = `quiet ${state.phase}`;
  button.title = button.ariaLabel = label ?? "";
  button.ariaDisabled = state.phase === "available" ? null : "true";
  button.style.setProperty("--done", state.percent ?? 100);
  const box = $("update-note");
  // Nur bei Änderungen, sonst liest ein Screenreader jede Sekunde vor und der Fokus geht verloren.
  if (box.dataset.text !== (note ?? "")) {
    box.dataset.text = note ?? "";
    const item = el("li", { className: state.failed ? "bad" : "" }, note ?? "");
    if (state.failed) {
      const again = el("button", { type: "button", className: "quiet", textContent: t`Noch einmal laden` });
      again.addEventListener("click", () => native.downloadUpdate());
      item.append(again);
    }
    box.replaceChildren(...(note ? [item] : []));
    box.hidden = !note;
  }
  return free;
}

/** Wartet mit dem Neustart, bis er nichts mehr unterbricht. */
function watch() {
  clearTimeout(timer);
  const free = render();
  if (state.phase !== "ready") return;
  freeSince = free ? freeSince || Date.now() : 0;
  if (free && Date.now() - freeSince >= NOTICE_MS) native.installUpdate();
  timer = setTimeout(watch, LOOK_MS);
}

/** `isBusy` sagt, ob gerade Daten geladen werden. */
export async function initUpdate(options) {
  ({ isBusy } = options);
  const show = (next) => {
    state = next;
    freeSince = 0;
    watch();
  };
  $("update").addEventListener("click", () => state.phase === "available" && native.downloadUpdate());
  native.onUpdate(show);
  show(await native.updateState());
}
