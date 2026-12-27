import { locale } from "./i18n.js";

const NS = "http://www.w3.org/2000/svg";
const PLOT = 220;
const LEFT = 64;
const TOP = 20;
const BOTTOM = 40;
const GAP = 2;

function svg(tag, attrs, text) {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Runde Schrittweite, sodass etwa `count` Linien entstehen. */
export function niceStep(span, count) {
  const raw = span / count;
  const base = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((f) => f * base).find((s) => s >= raw);
}

/** Säule mit 4px-Rundung nur am freien Ende. `dir` 1 = nach oben, -1 = nach unten. */
function columnPath(x, w, near, far, round, dir) {
  const r = round ? Math.min(4, Math.abs(near - far), w / 2) : 0;
  return `M${x},${near}V${far + dir * r}Q${x},${far} ${x + r},${far}H${x + w - r}Q${x + w},${far} ${x + w},${far + dir * r}V${near}Z`;
}

/**
 * Auswahl per Maus oder Pfeiltasten. `indexAt(x)` übersetzt eine x-Position in einen
 * Index (-1 = keiner), `onSelect(i)` hebt ihn hervor. `onPick(i)` folgt auf Klick oder Enter.
 */
function interactive(root, count, indexAt, onSelect, onPick) {
  let active = -1;
  const select = (i) => {
    if (i === active) return;
    onSelect(i, active);
    active = i;
  };
  root.addEventListener("pointermove", (e) => select(indexAt(e.clientX - root.getBoundingClientRect().left)));
  root.addEventListener("pointerleave", () => select(-1));
  // Nach Tastaturnutzung bliebe der Fokusrahmen sonst auch beim Klicken stehen.
  root.addEventListener("pointerdown", (e) => {
    root.blur();
    select(indexAt(e.clientX - root.getBoundingClientRect().left));
  });
  root.addEventListener("focus", () => root.matches(":focus-visible") && select(count - 1));
  root.addEventListener("blur", () => select(-1));
  if (onPick) {
    const xOf = (e) => e.clientX - root.getBoundingClientRect().left;
    root.addEventListener("click", (e) => indexAt(xOf(e)) >= 0 && onPick(indexAt(xOf(e))));
  }
  root.addEventListener("keydown", (e) => {
    if (onPick && active >= 0 && e.key === "Enter") return onPick(active);
    const next = { ArrowLeft: active - 1, ArrowRight: active + 1, Home: 0, End: count - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    select(Math.min(count - 1, Math.max(0, next)));
  });
}

/**
 * Gestapelte Säulen: Ausgaben nach oben, Verkäufe (falls `showEarned`) nach unten.
 * `onHover(bucket, x, y)` bzw. `onHover(null)` steuert den Tooltip.
 */
export function drawChart(host, { buckets, sources, showEarned, yearly, format, formatAxis, onHover, label }) {
  const width = Math.max(300, host.clientWidth);
  const up = (b) => sources.map((s) => Math.max(0, b.spent[s.id]));
  const down = (b) => (showEarned ? sources.map((s) => Math.max(0, b.earned[s.id])) : []);
  const sum = (list) => list.reduce((a, b) => a + b, 0);
  const maxUp = Math.max(0, ...buckets.map((b) => sum(up(b))));
  const maxDown = Math.max(0, ...buckets.map((b) => sum(down(b))));
  const step = maxUp + maxDown > 0 ? niceStep(maxUp + maxDown, 4) : 1;
  const hi = Math.max(step, Math.ceil(maxUp / step - 1e-9) * step);
  const lo = -Math.ceil(maxDown / step - 1e-9) * step;
  const axis = formatAxis(step);
  const y = (v) => TOP + ((hi - v) / (hi - lo)) * PLOT;
  const band = (width - LEFT) / buckets.length;
  const barW = Math.min(24, Math.max(3, band * 0.62));
  const height = TOP + PLOT + BOTTOM;

  const root = svg("svg", { viewBox: `0 0 ${width} ${height}`, height, tabindex: 0, role: "img", "aria-label": label });
  const bands = buckets.map((_, i) => svg("rect", { class: "band", x: LEFT + i * band, y: TOP, width: band, height: PLOT, fill: "transparent" }));
  root.append(...bands);

  for (let i = 0; i <= Math.round((hi - lo) / step); i++) {
    const v = lo + i * step;
    root.append(
      svg("line", { x1: LEFT, x2: width, y1: y(v), y2: y(v), stroke: "var(--grid)" }),
      svg("text", { x: LEFT - 10, y: y(v) + 4, "text-anchor": "end" }, axis(Math.abs(v) < step / 2 ? 0 : Math.abs(v))));
  }

  const peak = buckets.reduce((best, b, i) => (sum(up(b)) > sum(up(buckets[best])) ? i : best), 0);
  const every = Math.ceil((yearly ? 38 : 32) / band);
  buckets.forEach((bucket, i) => {
    const mid = LEFT + (i + 0.5) * band;
    for (const [values, dir] of [[up(bucket), 1], [down(bucket), -1]]) {
      const last = values.reduce((l, v, k) => (v > 0 ? k : l), -1);
      let total = 0;
      values.forEach((v, k) => {
        if (v <= 0) return;
        const near = y(dir * total) - (total > 0 ? dir * GAP : 0);
        total += v;
        const far = y(dir * total);
        if ((near - far) * dir <= 0) return;
        root.append(svg("path", { d: columnPath(mid - barW / 2, barW, near, far, k === last, dir), fill: `var(--${sources[k].id})` }));
      });
    }
    if (i % every === 0) root.append(svg("text", { x: mid, y: TOP + PLOT + 17, "text-anchor": "middle" }, bucket.label));
    if (!yearly && (i === 0 || bucket.year !== buckets[i - 1].year)) {
      root.append(svg("text", { x: mid, y: TOP + PLOT + 33, "text-anchor": "middle" }, String(bucket.year)));
    }
  });
  // Zuletzt, damit die Nulllinie Ausgaben und Verkäufe sichtbar trennt.
  root.append(svg("line", { x1: LEFT, x2: width, y1: y(0), y2: y(0), stroke: "var(--card)", "stroke-width": showEarned ? 3 : 0 }));
  root.append(svg("line", { x1: LEFT, x2: width, y1: y(0), y2: y(0), stroke: "var(--axis)" }));
  if (maxUp > 0) {
    const mid = Math.min(width - 34, Math.max(LEFT + 34, LEFT + (peak + 0.5) * band));
    root.append(svg("text", { class: "cap", x: mid, y: y(maxUp) - 7, "text-anchor": "middle" }, format(maxUp)));
  }

  interactive(root, buckets.length, (x) => {
    const i = Math.floor((x - LEFT) / band);
    return i >= 0 && i < buckets.length ? i : -1;
  }, (i, before) => {
    bands[before]?.classList.remove("on");
    if (i < 0) return onHover(null);
    bands[i].classList.add("on");
    const box = root.getBoundingClientRect();
    onHover(buckets[i], box.left + LEFT + (i + 0.5) * band, box.top + TOP);
  });
  host.replaceChildren(root);
}

const dayMonth = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" });
const monthYear = new Intl.DateTimeFormat(locale, { month: "short", year: "numeric", timeZone: "UTC" });

function markerShape(kind, x, y) {
  const attrs = { class: "marker", fill: "var(--text)", stroke: "var(--card)", "stroke-width": 2 };
  return kind === "purchase"
    ? svg("circle", { ...attrs, cx: x, cy: y, r: 6 })
    : svg("path", { ...attrs, d: `M${x},${y - 8}L${x + 8},${y}L${x},${y + 8}L${x - 8},${y}Z` });
}

/**
 * Preis- oder Wertverlauf. `points`: [{ day, value }], aufsteigend, Tage seit 1970.
 * `markers`: [{ day, kind, value }] sitzen auf dem tatsächlich gezahlten Betrag.
 * `reference` (ein Betrag) zeichnet eine gestrichelte Vergleichslinie. Die Achse
 * beginnt nicht bei null, weil es um die Veränderung geht. `picked` markiert einen Tag,
 * `onPick(day)` meldet den angeklickten.
 */
export function drawLine(host, { points, markers = [], reference, picked, formatAxis, onHover, onPick, label, height: plot = 240 }) {
  const width = Math.max(280, host.clientWidth);
  const right = 12;
  const first = points[0].day;
  const last = points.at(-1).day;
  const values = points.map((p) => p.value);
  const [low, high] = [Math.min(...values), Math.max(...values)];
  // Ein Kauf weit außerhalb (etwa mit teuren Stickern) soll die Kurve nicht plattdrücken.
  const fits = (v) => v >= low * 0.5 && v <= high * 1.6;
  const visible = markers.filter((m) => m.day >= first && m.day <= last);
  const extra = [...visible.map((m) => m.value), ...(reference === undefined ? [] : [reference])].filter(fits);
  const min = Math.min(low, ...extra);
  const max = Math.max(high, ...extra);
  const step = Math.max(1, niceStep(Math.max(max - min, max * 0.04, 2), 4));
  const lo = Math.max(0, Math.floor(min / step) * step);
  const hi = Math.max(lo + step, Math.ceil(max / step) * step);
  const span = Math.max(1, last - first);
  const x = (day) => LEFT + ((day - first) / span) * (width - LEFT - right);
  const y = (v) => TOP + ((hi - Math.min(hi, Math.max(lo, v))) / (hi - lo)) * plot;
  const height = TOP + plot + 28;
  const axis = formatAxis(step);

  const root = svg("svg", { viewBox: `0 0 ${width} ${height}`, height, tabindex: 0, role: "img", "aria-label": label });
  const fill = `fill-${host.id}`;
  const gradient = svg("linearGradient", { id: fill, x1: 0, y1: 0, x2: 0, y2: 1 });
  gradient.append(
    svg("stop", { offset: 0, "stop-color": "var(--line-series)", "stop-opacity": 0.28 }),
    svg("stop", { offset: 1, "stop-color": "var(--line-series)", "stop-opacity": 0 }));
  root.append(gradient);
  for (let v = lo; v <= hi + step / 2; v += step) {
    root.append(
      svg("line", { x1: LEFT, x2: width, y1: y(v), y2: y(v), stroke: "var(--grid)" }),
      svg("text", { x: LEFT - 10, y: y(v) + 4, "text-anchor": "end" }, axis(v)));
  }
  const ticks = Math.max(2, Math.min(7, Math.floor((width - LEFT) / 110), span + 1));
  const format = span <= 200 ? dayMonth : monthYear;
  for (let i = 0; i < ticks; i++) {
    const day = Math.round(first + (span * i) / (ticks - 1));
    const anchor = i === 0 ? "start" : i === ticks - 1 ? "end" : "middle";
    root.append(svg("text", { x: x(day), y: TOP + plot + 21, "text-anchor": anchor }, format.format(new Date(day * 864e5))));
  }

  const line = points.map((p, i) => `${i ? "L" : "M"}${x(p.day).toFixed(1)},${y(p.value).toFixed(1)}`).join("");
  root.append(
    svg("path", { d: `${line}L${x(last)},${y(lo)}L${x(first)},${y(lo)}Z`, fill: `url(#${fill})` }),
    svg("path", { d: line, fill: "none", stroke: "var(--line-series)", "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }));
  if (reference !== undefined && fits(reference)) {
    const at = y(reference);
    root.append(svg("line", { x1: LEFT, x2: width - right, y1: at, y2: at, stroke: "var(--muted)", "stroke-width": 1.5, "stroke-dasharray": "5 5" }));
  }

  const nearest = (day) => {
    let best = 0;
    points.forEach((p, i) => { if (Math.abs(p.day - day) < Math.abs(points[best].day - day)) best = i; });
    return best;
  };
  const shown = visible.map((m) => ({ ...m, at: nearest(m.day) }));
  const dot = (attrs) => svg("circle", { r: 4.5, fill: "var(--line-series)", stroke: "var(--card)", "stroke-width": 2, ...attrs });
  if (picked >= first && picked < last) {
    const at = x(picked);
    root.append(
      svg("line", { x1: at, x2: at, y1: TOP, y2: TOP + plot, stroke: "var(--muted)", "stroke-dasharray": "3 4" }),
      dot({ cx: at, cy: y(points[nearest(picked)].value), r: 6, fill: "var(--text)" }));
  }
  if (onPick) root.classList.add("pickable");
  root.append(dot({ cx: x(last), cy: y(points.at(-1).value) }));
  for (const m of shown) root.append(markerShape(m.kind, x(points[m.at].day), y(m.value)));

  const hair = svg("line", { y1: TOP, y2: TOP + plot, stroke: "var(--axis)", visibility: "hidden" });
  const cursor = dot({ visibility: "hidden", r: 5 });
  root.append(hair, cursor);
  interactive(root, points.length, (px) => nearest(first + ((px - LEFT) / (width - LEFT - right)) * span), (i) => {
    const visibility = i < 0 ? "hidden" : "visible";
    hair.setAttribute("visibility", visibility);
    cursor.setAttribute("visibility", visibility);
    if (i < 0) return onHover(null);
    const px = x(points[i].day);
    hair.setAttribute("x1", px);
    hair.setAttribute("x2", px);
    cursor.setAttribute("cx", px);
    cursor.setAttribute("cy", y(points[i].value));
    const box = root.getBoundingClientRect();
    onHover(points[i], box.left + px, box.top + TOP, shown.filter((m) => m.at === i));
  }, onPick && ((i) => onPick(points[i].day)));
  host.replaceChildren(root);
}

/** Gestrichelt und mit hohlen Punkten, damit die Linien nicht nur an der Farbe zu unterscheiden sind. */
const FLOWS = [
  { id: "spent", color: "var(--line-series)", fill: "var(--line-series)", dash: "none" },
  { id: "earned", color: "var(--text)", fill: "var(--card)", dash: "7 5" },
];

/**
 * Ausgaben und Einnahmen als zwei Linien, ein Punkt je Monat, siehe `monthlyFlow`. Die Achse
 * beginnt bei null. Monate mit mehr Erstattungen als Käufen liegen auf der Nulllinie.
 */
export function drawFlow(host, { months, format, formatAxis, onHover, label }) {
  const width = Math.max(280, host.clientWidth);
  // Abstand, damit die Punkte am Rand nicht auf der Achsenbeschriftung liegen.
  const [left, right] = [LEFT + 14, 14];
  const max = Math.max(0, ...months.flatMap((m) => [m.spent, m.earned]));
  const step = max > 0 ? Math.max(1, niceStep(max, 4)) : 100;
  const hi = Math.max(step, Math.ceil(max / step - 1e-9) * step);
  const gap = (width - left - right) / Math.max(1, months.length - 1);
  const x = (i) => (months.length > 1 ? left + i * gap : (left + width - right) / 2);
  const y = (v) => TOP + ((hi - Math.max(0, v)) / hi) * PLOT;
  const height = TOP + PLOT + BOTTOM;
  const axis = formatAxis(step);

  const root = svg("svg", { viewBox: `0 0 ${width} ${height}`, height, tabindex: 0, role: "img", "aria-label": label });
  for (let i = 0; i <= Math.round(hi / step); i++) {
    root.append(
      svg("line", { x1: LEFT, x2: width, y1: y(i * step), y2: y(i * step), stroke: i ? "var(--grid)" : "var(--axis)" }),
      svg("text", { x: LEFT - 10, y: y(i * step) + 4, "text-anchor": "end" }, axis(i * step)));
  }

  // Immer dieselben Monate im Jahr beschriften. Wird es zu eng, stehen dort nur noch die Jahre.
  const every = [1, 2, 3, 6].find((n) => n * gap >= 34) ?? 12;
  const years = Math.ceil(38 / (12 * gap));
  const january = months.findIndex((m) => m.month === 0);
  // Auch das angebrochene erste Jahr steht unter einem beschrifteten Monat.
  const first = months.findIndex((m) => m.month % every === 0);
  months.forEach((m, i) => {
    const text = (row, value) => root.append(svg("text", { x: x(i), y: TOP + PLOT + row, "text-anchor": "middle" }, value));
    if (every === 12) {
      if (m.month === 0 && m.year % years === 0) text(20, m.year);
      return;
    }
    if (m.month % every === 0) text(20, m.label);
    if (m.month === 0 || (i === first && (january < 0 || (january - first) * gap >= 34))) text(36, m.year);
  });

  const dot = ({ color, fill }, attrs) => svg("circle", { r: 3.5, fill, stroke: color, "stroke-width": 2, ...attrs });
  for (const flow of FLOWS) {
    const line = months.map((m, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(m[flow.id]).toFixed(1)}`).join("");
    root.append(svg("path", { d: line, fill: "none", stroke: flow.color, "stroke-width": gap < 8 ? 1.5 : 2, "stroke-linejoin": "round", "stroke-dasharray": flow.dash }));
  }
  // Dicht an dicht würden die Punkte die Linien verdecken.
  if (gap >= 14) for (const flow of FLOWS) root.append(...months.map((m, i) => dot(flow, { cx: x(i), cy: y(m[flow.id]) })));
  if (max > 0) {
    const peak = months.findIndex((m) => Math.max(m.spent, m.earned) === max);
    root.append(svg("text", { class: "cap", x: Math.min(width - 34, Math.max(LEFT + 34, x(peak))), y: y(max) - 9, "text-anchor": "middle" }, format(max)));
  }

  const hair = svg("line", { y1: TOP, y2: TOP + PLOT, stroke: "var(--axis)" });
  const cursors = FLOWS.map((flow) => dot(flow, { r: 5 }));
  const cursor = svg("g", { visibility: "hidden" });
  cursor.append(hair, ...cursors);
  root.append(cursor);
  interactive(root, months.length, (px) => Math.min(months.length - 1, Math.max(0, Math.round((px - left) / gap))), (i) => {
    cursor.setAttribute("visibility", i < 0 ? "hidden" : "visible");
    if (i < 0) return onHover(null);
    hair.setAttribute("x1", x(i));
    hair.setAttribute("x2", x(i));
    cursors.forEach((c, k) => {
      c.setAttribute("cx", x(i));
      c.setAttribute("cy", y(months[i][FLOWS[k].id]));
    });
    const box = root.getBoundingClientRect();
    onHover(months[i], box.left + x(i), box.top + TOP);
  });
  host.replaceChildren(root);
}

/** Kleiner Verlauf für die Karten, ohne Achsen. Die Zahlen stehen daneben. */
export function sparkline(values) {
  const [w, h, pad] = [240, 48, 3];
  const root = svg("svg", { class: "spark", viewBox: `0 0 ${w} ${h}`, preserveAspectRatio: "none", "aria-hidden": "true" });
  if (values.length < 2) return root;
  const [min, max] = [Math.min(...values), Math.max(...values)];
  const x = (i) => (i / (values.length - 1)) * w;
  const y = (v) => (max === min ? h / 2 : pad + ((max - v) / (max - min)) * (h - 2 * pad));
  const line = values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  root.append(
    svg("path", { class: "area", d: `${line}L${w},${h}L0,${h}Z` }),
    svg("path", { class: "line", d: line, fill: "none", "vector-effect": "non-scaling-stroke" }));
  return root;
}
