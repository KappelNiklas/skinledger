export const $ = (id) => document.getElementById(id);

const eurFmt = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
const eurWhole = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const dayFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium" });

export const eur = (cents) => eurFmt.format(Math.round(cents) / 100);
/** Für Achsen: ohne Nachkommastellen, wenn alle Teilstriche ganze Euro sind. */
export const eurAxis = (step) => (cents) => (step % 100 ? eurFmt : eurWhole).format(cents / 100);
export const money = (cents, currency) => new Intl.NumberFormat("de-DE", { style: "currency", currency }).format(cents / 100);
export const num = (n) => n.toLocaleString("de-DE");
export const formatDay = (date) => dayFmt.format(date);
export const signed = (cents) => (Math.round(cents) > 0 ? "+" : "") + eur(cents);
export const percent = (ratio) =>
  `${ratio > 0 ? "+" : ""}${(ratio * 100).toLocaleString("de-DE", { maximumFractionDigits: Math.abs(ratio) < 0.1 ? 1 : 0 })} %`;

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

/** Änderung mit Pfeil, damit die Richtung nicht nur an der Farbe hängt. Ohne `ratio` nur der Betrag. */
export function delta(diff, ratio, { chip = false } = {}) {
  const dir = Math.round(diff) > 0 ? "up" : Math.round(diff) < 0 ? "down" : "flat";
  const arrow = { up: "▲", down: "▼", flat: "■" }[dir];
  return el("span", { className: `delta ${dir}${chip ? " chip" : ""}` },
    el("span", { className: "arrow", textContent: arrow, ariaHidden: "true" }),
    ratio === null ? signed(diff) : `${signed(diff)} (${percent(ratio)})`);
}

/** "AK-47 | Redline (Field-Tested)" -> Waffe, Name und Zustand für getrennte Zeilen. */
export function splitName(name) {
  const parts = name.split(" | ");
  if (parts.length === 1) {
    const kind = [[/Capsule/, "Kapsel"], [/Case/, "Kiste"], [/Package/, "Paket"], [/Key$/, "Schlüssel"]].find(([test]) => test.test(name));
    return { kind: kind?.[1] ?? "Artikel", title: name, detail: "" };
  }
  const [kind, title, ...rest] = parts;
  const wear = title.match(/^(.*) \((Factory New|Minimal Wear|Field-Tested|Well-Worn|Battle-Scarred)\)$/);
  return { kind, title: wear ? wear[1] : title, detail: [wear?.[2], ...rest].filter(Boolean).join(", ") };
}

/** Bild mit einem Schein in der Farbe der Seltenheit. */
export function itemImage(icon, size, color) {
  const box = el("span", { className: "item-image" });
  if (color) box.style.setProperty("--rarity", `#${color}`);
  if (icon) {
    const img = el("img", { alt: "", loading: "lazy", decoding: "async", src: `https://community.akamai.steamstatic.com/economy/image/${icon}/${size}fx${size}f` });
    img.addEventListener("error", () => img.remove());
    box.append(img);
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
