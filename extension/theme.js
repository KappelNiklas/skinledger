/**
 * Setzt die gewählte Farbe, bevor die Seite zum ersten Mal zu sehen ist. Beide Seiten laden
 * dieses Modul deshalb im <head> mit blocking="render": Der Browser zeigt erst etwas, wenn es
 * gelaufen ist. `chrome.storage` antwortet dafür zu spät, die Wahl liegt in `localStorage`.
 */
import { PRESETS, STANDARD, isHex, palette } from "./lib/accent.js";
import { $, el, radioGroup } from "./lib/ui.js";

const KEY = "accent";
/** Bleibt auch erhalten, während eine fertige Farbe gewählt ist. */
const OWN_KEY = "accent-own";

function read(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // Speicher gesperrt: dann eben der Standard.
  }
}

function current() {
  const saved = read(KEY);
  if (isHex(saved)) return { id: "own", colors: [saved, saved] };
  return PRESETS.find((preset) => preset.id === saved) ?? PRESETS[0];
}

function apply() {
  const { colors } = current();
  const standard = colors === STANDARD.accent;
  for (const [name, [light, dark]] of Object.entries(palette(colors))) {
    // Im Standard gelten die Werte aus den Stylesheets.
    document.documentElement.style.setProperty(`--${name}`, standard ? "" : `light-dark(${light}, ${dark})`);
  }
}

/** Baut die Farbauswahl in den Einstellungen auf. Jede Wahl gilt sofort. */
export function initAccentPicker() {
  const field = el("input", { type: "color", id: "accent-own", ariaLabel: "Eigene Farbe wählen" });
  const own = el("input", { type: "radio", name: "accent", value: "own", ariaLabel: "Eigene Farbe" });
  $("accent").append(...PRESETS.map(({ id, name, colors: [light, dark] }) => {
    const dot = el("i");
    dot.style.background = `light-dark(${light}, ${dark})`;
    return el("label", { className: "swatch" }, el("input", { type: "radio", name: "accent", value: id }), dot, name);
  }), el("div", { className: "swatch" }, own, field, "Eigene"));

  const choose = (choice) => {
    if (isHex(choice)) localStorage.setItem(OWN_KEY, choice);
    localStorage.setItem(KEY, choice);
    update();
  };
  const select = radioGroup("accent", (id) => choose(id === "own" ? field.value : id));
  function update() {
    apply();
    const { id, colors } = current();
    const saved = read(OWN_KEY);
    select(id);
    // Ohne eigene Farbe beginnt das Farbfeld bei der, die gerade zu sehen ist.
    field.value = isHex(saved) ? saved : colors[matchMedia("(prefers-color-scheme: dark)").matches ? 1 : 0];
    field.classList.toggle("unset", !isHex(saved));
  }
  field.addEventListener("input", () => choose(field.value));
  // Ein Mausklick auf „Eigene“ öffnet gleich das Farbfeld, die Pfeiltasten wählen nur aus.
  own.addEventListener("click", (e) => e.detail && field.showPicker());
  addEventListener("storage", update);
  update();
}

apply();
// Meldet eine Wahl aus einem anderen Tab.
addEventListener("storage", apply);
