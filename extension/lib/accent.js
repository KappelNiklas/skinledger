import { t } from "./i18n.js";

/**
 * Farben der Oberfläche, jeweils [hell, dunkel]. So stehen sie auch in `base.css` und
 * `dashboard.css`, ein Test vergleicht beide. Jede andere Wahl ist dieselbe Palette in einem
 * anderen Farbton: Helligkeit und damit Lesbarkeit bleiben, wie sie sind.
 */
export const STANDARD = {
  accent: ["#a21caf", "#e66bf7"],
  "on-accent": ["#ffffff", "#1f0526"],
  tint: ["#f8e6fb", "#3b1e45"],
  bg: ["#f4f1f7", "#0f0c14"],
  card: ["#ffffff", "#19151f"],
  raised: ["#f7f4fa", "#221c2a"],
  hover: ["#f0eaf5", "#2a2334"],
  line: ["#e2dbe8", "#2e2737"],
  grid: ["#ece7f0", "#2a2433"],
  axis: ["#bcb1c6", "#574c64"],
  text: ["#1a1320", "#f5f1f9"],
  muted: ["#685d73", "#a89db5"],
  // Nur für andere Farben: Im Standard mischt `.feature` den Verlauf selbst.
  glow: ["#f6e8f7", "#34203b"],
};

/** Grün, Rot und Orange fehlen mit Absicht: Sie sähen aus wie Gewinn und Verlust. */
export const PRESETS = [
  { id: "fuchsia", name: t`Fuchsia`, colors: STANDARD.accent },
  { id: "pink", name: t`Pink`, colors: ["#b5127f", "#ff7ed2"] },
  { id: "violett", name: t`Violett`, colors: ["#6d33d6", "#ab8dff"] },
  { id: "blau", name: t`Blau`, colors: ["#1f4fd1", "#7da4ff"] },
  { id: "azur", name: t`Azur`, colors: ["#0668a8", "#58bdf8"] },
  { id: "tuerkis", name: t`Türkis`, colors: ["#0b6a82", "#3fc8e4"] },
  { id: "gold", name: t`Gold`, colors: ["#8a5a00", "#f2b93b"] },
  { id: "schiefer", name: t`Schiefer`, colors: ["#4a5568", "#b9c4d6"] },
];

export const isHex = (value) => /^#[0-9a-f]{6}$/i.test(value);

const linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const gamma = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const channels = (hex) => [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255));

/** Kontrast nach WCAG, 1 bis 21. */
export function contrast(a, b) {
  const [x, y] = [a, b].map((hex) => channels(hex).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0.05));
  return Math.max(x, y) / Math.min(x, y);
}

/** OKLCH: Bei gleichem `l` wirken alle Farbtöne gleich hell. */
export function toLch(hex) {
  const [r, g, b] = channels(hex);
  const x = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const y = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const z = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const u = 1.9779984951 * x - 2.428592205 * y + 0.4505937099 * z;
  const v = 0.0259040371 * x + 0.7827717662 * y - 0.808675766 * z;
  return { l: 0.2104542553 * x + 0.793617785 * y - 0.0040720468 * z, c: Math.hypot(u, v), h: Math.atan2(v, u) };
}

/** Was der Bildschirm nicht darstellen kann, wird blasser statt anders hell. */
export function toHex({ l, c, h }) {
  const [u, v] = [c * Math.cos(h), c * Math.sin(h)];
  const x = (l + 0.3963377774 * u + 0.2158037573 * v) ** 3;
  const y = (l - 0.1055613458 * u - 0.0638541728 * v) ** 3;
  const z = (l - 0.0894841775 * u - 1.291485548 * v) ** 3;
  const rgb = [
    4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z,
    -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z,
    -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z,
  ];
  if (c > 0.001 && rgb.some((n) => n < -0.0002 || n > 1.0002)) return toHex({ l, c: c * 0.98, h });
  return `#${rgb.map((n) => Math.round(255 * gamma(Math.min(1, Math.max(0, n)))).toString(16).padStart(2, "0")).join("")}`;
}

/**
 * Alle Farben zu einer gewählten, aufgebaut wie `STANDARD`. Ist sie für Text zu hell oder zu
 * dunkel, wird sie nur so weit wie nötig dunkler (heller Modus) oder heller (dunkler Modus).
 */
export function palette(colors) {
  const modes = [0, 1].map((mode) => {
    const wanted = toLch(colors[mode]);
    // Blasse Farben bekommen blasse Flächen, Grau bekommt graue.
    const strength = Math.min(1, wanted.c / 0.18);
    const turned = Object.fromEntries(Object.entries(STANDARD).map(([name, values]) => {
      const { l, c } = toLch(values[mode]);
      return [name, toHex({ l, c: c * strength, h: wanted.h })];
    }));
    const readable = (hex) => ["card", "bg", "tint"].every((name) => contrast(hex, turned[name]) >= 4.5);
    let { l } = wanted;
    while (!readable(toHex({ ...wanted, l }))) l += mode ? 0.004 : -0.004;
    return { ...turned, accent: toHex({ ...wanted, l }) };
  });
  return Object.fromEntries(Object.keys(STANDARD).map((name) => [name, modes.map((values) => values[name])]));
}

/** Weihnachten: grüne Flächen und Links, dazu ein roter Schein. Rot und Gold ergänzt `.christmas` in `base.css`. */
export const CHRISTMAS = { ...palette(["#15713a", "#4fc87e"]), glow: ["#fbe9e8", "#3d1a1e"] };
