/**
 * Setzt die gewählte Farbe, bevor die Seite zum ersten Mal zu sehen ist. Alle Seiten laden
 * dieses Modul deshalb im <head> mit blocking="render": Der Browser zeigt erst etwas, wenn es
 * gelaufen ist. Andere Speicher antworten dafür zu spät, die Wahl liegt in `localStorage`.
 * Programm und Erweiterung haben jeweils ihren eigenen.
 */
import { t } from "./lib/i18n.js";
import { CHRISTMAS, PRESETS, STANDARD, isHex, palette } from "./lib/accent.js";
import { $, el, radioGroup } from "./lib/ui.js";

const KEY = "accent";
/** Bleibt auch erhalten, während eine fertige Farbe gewählt ist. */
const OWN_KEY = "accent-own";
const CHRISTMAS_KEY = "christmas";

export function read(key) {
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

export const isChristmas = () => read(CHRISTMAS_KEY) === "on";

export function setChristmas(on) {
  localStorage.setItem(CHRISTMAS_KEY, on ? "on" : "off");
  apply();
}

function apply() {
  const christmas = isChristmas();
  // Rote Knöpfe und die goldene Linie stehen in den Stylesheets.
  document.documentElement.classList.toggle("christmas", christmas);
  const { colors } = current();
  const standard = !christmas && colors === STANDARD.accent;
  for (const [name, [light, dark]] of Object.entries(christmas ? CHRISTMAS : palette(colors))) {
    // Im Standard gelten die Werte aus den Stylesheets.
    document.documentElement.style.setProperty(`--${name}`, standard ? "" : `light-dark(${light}, ${dark})`);
  }
}

/** Baut die Farbauswahl in den Einstellungen auf. Jede Wahl gilt sofort. */
export function initAccentPicker() {
  const field = el("input", { type: "color", id: "accent-own", ariaLabel: t`Eigene Farbe wählen` });
  const own = el("input", { type: "radio", name: "accent", value: "own", ariaLabel: t`Eigene Farbe` });
  $("accent").append(...PRESETS.map(({ id, name, colors: [light, dark] }) => {
    const dot = el("i");
    dot.style.background = `light-dark(${light}, ${dark})`;
    return el("label", { className: "swatch" }, el("input", { type: "radio", name: "accent", value: id }), dot, name);
  }), el("div", { className: "swatch" }, own, field, t`Eigene`));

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
