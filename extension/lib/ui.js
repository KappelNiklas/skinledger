import { locale, t } from "./i18n.js";

export const $ = (id) => document.getElementById(id);

const eurFmt = new Intl.NumberFormat(locale, { style: "currency", currency: "EUR" });
const eurWhole = new Intl.NumberFormat(locale, { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const dayFmt = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });

export const eur = (cents) => eurFmt.format(Math.round(cents) / 100);
/** Für Achsen: ohne Nachkommastellen, wenn alle Teilstriche ganze Euro sind. */
export const eurAxis = (step) => (cents) => (step % 100 ? eurFmt : eurWhole).format(cents / 100);
export const money = (cents, currency) => new Intl.NumberFormat(locale, { style: "currency", currency }).format(cents / 100);
export const num = (n) => n.toLocaleString(locale);
export const formatDay = (date) => dayFmt.format(date);
export const signed = (cents) => (Math.round(cents) > 0 ? "+" : "") + eur(cents);
/** Anteil ohne Vorzeichen, kleine mit einer Nachkommastelle. */
export const shareText = (ratio) => (ratio > 0 && ratio < 0.0005 ? t`unter 0,1 %`
  : t`${(ratio * 100).toLocaleString(locale, { maximumFractionDigits: Math.abs(ratio) < 0.1 ? 1 : 0 })} %`);

export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

export function swatch(color) {
  const i = el("i");
  i.style.background = `var(--${color})`;
  return i;
}

export const tableParts = (head, rows) =>
  [el("thead", {}, el("tr", {}, ...head.map((h) => el("th", { textContent: h })))), el("tbody", {}, ...rows)];

export const textRow = (cells) => el("tr", {}, ...cells.map((textContent) => el("td", { textContent })));

/** Kennzahl für eine `dl`: [Bezeichnung, Wert, kleiner Zusatz]. */
export function tile([label, value, note]) {
  const dd = el("dd", {}, value);
  if (note) dd.append(el("small", {}, note));
  return el("div", {}, el("dt", { textContent: label }), dd);
}

/** Änderung mit Pfeil, damit die Richtung nicht nur an der Farbe hängt. */
export function delta(diff, { chip = false } = {}) {
  const dir = Math.round(diff) > 0 ? "up" : Math.round(diff) < 0 ? "down" : "flat";
  const arrow = { up: "▲", down: "▼", flat: "■" }[dir];
  return el("span", { className: `delta ${dir}${chip ? " chip" : ""}` },
    el("span", { className: "arrow", textContent: arrow, ariaHidden: "true" }),
    signed(diff));
}

/** "AK-47 | Redline (Field-Tested)" -> Waffe, Name und Zustand für getrennte Zeilen. */
export function splitName(name) {
  const parts = name.split(" | ");
  if (parts.length === 1) {
    const kind = [[/Keys?$/, t`Schlüssel`], [/Capsule/, t`Kapsel`], [/Case/, t`Kiste`], [/Package/, t`Paket`]].find(([test]) => test.test(name));
    return { kind: kind?.[1] ?? t`Artikel`, title: name, detail: "" };
  }
  const [kind, title, ...rest] = parts;
  const wear = title.match(/^(.*) \((Factory New|Minimal Wear|Field-Tested|Well-Worn|Battle-Scarred)\)$/);
  return { kind, title: wear ? wear[1] : title, detail: [wear?.[2], ...rest].filter(Boolean).join(", ") };
}

const SYMBOLS = {
  key: "M11 11.5 20 2.5M16 6.5l3 3M12.5 15.5a5 5 0 1 1-10 0 5 5 0 0 1 10 0z",
  pass: "M3 6.5h18v3.6a2 2 0 0 0 0 3.8v3.6H3v-3.6a2 2 0 0 0 0-3.8zM14.5 7v1.5M14.5 11.2v1.6M14.5 15.5V17",
  token: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM12 7.8l1.3 2.7 2.9.4-2.1 2 .5 2.9-2.6-1.4-2.6 1.4.5-2.9-2.1-2 2.9-.4z",
  music: "M9 18V5.5l11-2V16M9 18a2.8 2.8 0 1 1-5.6 0A2.8 2.8 0 0 1 9 18zM20 16a2.8 2.8 0 1 1-5.6 0 2.8 2.8 0 0 1 5.6 0z",
  tag: "M3.5 3.5h8l9 9-8 8-9-9zM8 8h.01",
  box: "M3.5 8.5h17V19h-17zM3.5 8.5 6 4.5h12l2.5 4M10 12.5h4",
  sticker: "M4 4h16v10l-6 6H4zM20 14h-6v6",
  item: "M12 2.8l8 4.6v9.2l-8 4.6-8-4.6V7.4zM4 7.4l8 4.6 8-4.6M12 12v9.2",
};

/** Schlichtes Zeichen für Artikel ohne Bild. */
function symbol(kind) {
  const make = (tag, attributes, ...children) => {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    node.append(...children);
    return node;
  };
  return make("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" }, make("path", { d: SYMBOLS[kind] }));
}

/** Bild mit einem Schein in der Farbe der Seltenheit. `kind` nennt das Symbol, falls es kein Bild gibt. */
export function itemImage(icon, size, color, kind) {
  const box = el("span", { className: "item-image" });
  if (color) box.style.setProperty("--rarity", `#${color}`);
  if (icon) {
    const img = el("img", { alt: "", loading: "lazy", decoding: "async", src: `https://community.akamai.steamstatic.com/economy/image/${icon}/${size}fx${size}f` });
    img.addEventListener("error", () => img.replaceWith(...(kind ? [symbol(kind)] : [])));
    box.append(img);
  } else if (kind) {
    box.append(symbol(kind));
  }
  return box;
}

/** Zeilen: [{ value, label, color? }]. Ohne `title` verschwindet der Tooltip. */
export function showTooltip(title, rows = [], x = 0, y = 0) {
  const tip = $("tooltip");
  tip.hidden = !title;
  if (!title) return;
  // Ein offener Dialog liegt über der Seite, der Tooltip muss dann mit hinein.
  (document.querySelector("dialog[open]") ?? document.body).append(tip);
  tip.replaceChildren(el("p", { textContent: title }), ...rows.map((r) =>
    el("div", {}, ...(r.color ? [swatch(r.color)] : []), el("b", { textContent: r.value }), el("span", { textContent: r.label }))));
  const box = tip.getBoundingClientRect();
  const left = x + 18 + box.width > innerWidth - 8 ? x - box.width - 18 : x + 18;
  tip.style.left = `${Math.max(8, left)}px`;
  tip.style.top = `${Math.max(8, Math.min(y, innerHeight - box.height - 8))}px`;
}

/** Merkt sich die Auswahl einer Knopfgruppe aus Radiofeldern. */
export function radioGroup(name, onChange) {
  const inputs = [...document.querySelectorAll(`input[name=${name}]`)];
  for (const input of inputs) input.addEventListener("change", () => onChange(input.value));
  return (value) => inputs.forEach((input) => (input.checked = input.value === value));
}
