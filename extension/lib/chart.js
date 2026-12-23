const NS = "http://www.w3.org/2000/svg";
const PLOT = 220;
const LEFT = 62;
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
      svg("text", { x: LEFT - 10, y: y(v) + 4, "text-anchor": "end" }, formatAxis(Math.abs(v) < step / 2 ? 0 : Math.abs(v))));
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

  let active = -1;
  const select = (i) => {
    if (i === active) return;
    bands[active]?.classList.remove("on");
    active = i;
    if (i < 0) return onHover(null);
    bands[i].classList.add("on");
    const box = root.getBoundingClientRect();
    onHover(buckets[i], box.left + LEFT + (i + 0.5) * band, box.top + TOP);
  };
  root.addEventListener("pointermove", (e) => {
    const i = Math.floor((e.clientX - root.getBoundingClientRect().left - LEFT) / band);
    select(i >= 0 && i < buckets.length ? i : -1);
  });
  root.addEventListener("pointerleave", () => select(-1));
  root.addEventListener("focus", () => root.matches(":focus-visible") && select(buckets.length - 1));
  root.addEventListener("blur", () => select(-1));
  root.addEventListener("keydown", (e) => {
    const next = { ArrowLeft: active - 1, ArrowRight: active + 1, Home: 0, End: buckets.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    select(Math.min(buckets.length - 1, Math.max(0, next)));
  });
  host.replaceChildren(root);
}
