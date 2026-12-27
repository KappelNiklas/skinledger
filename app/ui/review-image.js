/** Zeichnet den Jahresrückblick als Bild. Artikelbilder fehlen: Fremde Bilder darf eine Leinwand nicht speichern. */
import { language, plural, t } from "./lib/i18n.js";
import { eur, num, signed } from "./lib/ui.js";

const [WIDTH, HEIGHT, EDGE] = [1080, 1350, 72];
// Barlow kennt keine kyrillischen Buchstaben, siehe base.css.
const DISPLAY = language === "ru" ? '"Segoe UI"' : '"Barlow Semi Condensed"';
const TEXT = language === "ru" ? '"Segoe UI"' : '"Barlow"';
/** Polnische Buchstaben liegen in einer eigenen Schriftdatei. Geladen wird nur, was hier vorkommt. */
const SAMPLE = "aąłż";
const COLORS = { back: "#0f0c14", card: "#19151f", line: "#2e2737", text: "#f5f1f9", muted: "#a89db5", up: "#5fdc93", down: "#ff8f88" };

/** Die gewählte Farbe, so wie sie im dunklen Design aussieht. */
function accentColor() {
  const probe = document.body.appendChild(document.createElement("i"));
  probe.style.cssText = "color-scheme: dark; color: var(--accent); display: none";
  const { color } = getComputedStyle(probe);
  probe.remove();
  return color;
}

/** Kürzt, was nicht in die Breite passt. */
function fit(ctx, text, width) {
  if (ctx.measureText(text).width <= width) return text;
  let short = text;
  while (short && ctx.measureText(`${short}…`).width > width) short = short.slice(0, -1);
  return `${short.trimEnd()}…`;
}

export async function drawReview({ year, own, spent, earned, purchases, sales, month, best, worst, opened, tradeups, stock }) {
  // Ohne geladene Schrift nähme die Leinwand still eine andere.
  await Promise.all([`700 40px ${DISPLAY}`, `400 30px ${TEXT}`, `600 30px ${TEXT}`].map((font) => document.fonts.load(font, SAMPLE)));
  const canvas = Object.assign(document.createElement("canvas"), { width: WIDTH, height: HEIGHT });
  const ctx = canvas.getContext("2d");
  const accent = accentColor();
  const write = (text, x, y, font, color, { align = "left", width = WIDTH - 2 * EDGE } = {}) => {
    Object.assign(ctx, { font, fillStyle: color, textAlign: align });
    ctx.fillText(fit(ctx, text, width), x, y);
  };

  ctx.fillStyle = COLORS.back;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 900);
  glow.addColorStop(0, accent);
  glow.addColorStop(1, "transparent");
  ctx.globalAlpha = 0.22;
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.globalAlpha = 1;

  write("SkinLedger", EDGE, 104, `700 34px ${DISPLAY}`, accent);
  write(t`Mein CS-Jahr ${year}`, EDGE, 186, `700 72px ${DISPLAY}`, COLORS.text);
  write(t`Eigenes Geld`, EDGE, 282, `400 32px ${TEXT}`, COLORS.muted);
  write(eur(own), EDGE, 394, `700 116px ${DISPLAY}`, COLORS.text);
  write(t`${num(purchases)} Käufe für ${eur(spent)}` + t`, ${num(sales)} Verkäufe für ${eur(earned)}`, EDGE, 452, `400 30px ${TEXT}`, COLORS.muted);

  const tone = (diff) => (diff > 0 ? COLORS.up : diff < 0 ? COLORS.down : COLORS.muted);
  const rows = [
    month && [t`Teuerster Monat`, month.title, eur(month.spent), COLORS.text],
    stock && [t`Inventar`, t`von ${eur(stock.start)} auf ${eur(stock.end)}`, signed(stock.end - stock.start), tone(stock.end - stock.start)],
    best && [t`Bester Kauf`, best.skin.name, signed(best.diff), COLORS.up],
    worst && [t`Schlechtester Kauf`, worst.skin.name, signed(worst.diff), COLORS.down],
    opened.count && [plural(opened.count + opened.open, "Kiste geöffnet", "Kisten geöffnet"), t`Bester Inhalt: ${opened.best.results[0].name}`, signed(opened.diff), tone(opened.diff)],
    tradeups.count && [plural(tradeups.count + tradeups.open, "Trade-Up", "Trade-Ups"), t`Bestes Ergebnis: ${tradeups.top.results[0].name}`, signed(tradeups.diff), tone(tradeups.diff)],
  ].filter(Boolean);
  const [top, height, gap] = [510, 116, 14];
  rows.forEach(([label, text, value, color], i) => {
    const y = top + i * (height + gap);
    ctx.beginPath();
    ctx.roundRect(EDGE, y, WIDTH - 2 * EDGE, height, 20);
    ctx.fillStyle = COLORS.card;
    ctx.fill();
    ctx.strokeStyle = COLORS.line;
    ctx.lineWidth = 2;
    ctx.stroke();
    write(value, WIDTH - EDGE - 30, y + 74, `700 46px ${DISPLAY}`, color, { align: "right" });
    const room = WIDTH - 2 * EDGE - 90 - ctx.measureText(value).width;
    write(label, EDGE + 30, y + 48, `400 26px ${TEXT}`, COLORS.muted, { width: room });
    write(text, EDGE + 30, y + 88, `600 31px ${TEXT}`, COLORS.text, { width: room });
  });
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error(t`Das Bild ließ sich nicht erstellen.`))), "image/png"));
}
