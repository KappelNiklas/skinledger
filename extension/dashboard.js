import { SOURCES, analyze, syncRates, syncSource, toCash, toCsv, toEntries } from "./lib/ledger.js";
import { drawChart } from "./lib/chart.js";

const $ = (id) => document.getElementById(id);
const store = chrome.storage.local;
const eurFmt = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
const eur = (cents) => eurFmt.format(Math.round(cents) / 100);
const eurRound = (cents) => new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: cents % 100 ? 2 : 0, minimumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
const money = (cents, currency) => new Intl.NumberFormat("de-DE", { style: "currency", currency }).format(cents / 100);
const num = (n) => n.toLocaleString("de-DE");
const dayFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium" });
const NAMES = Object.fromEntries(SOURCES.map((s) => [s.id, s.name]));
const KIND = { purchase: "Kauf", sale: "Verkauf", refund: "Erstattung" };
const PAGE = 50;

const state = { ledger: {}, rates: {}, ratesError: null, entries: [], cash: [], period: "all", mode: "spent", shown: PAGE, listed: [] };

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function swatch(id) {
  const i = el("i");
  i.style.background = `var(--${id})`;
  return i;
}

const table = (head, rows) =>
  [el("thead", {}, el("tr", {}, ...head.map((h) => el("th", { textContent: h })))), el("tbody", {}, ...rows)];

function renderStatus() {
  const problems = SOURCES.filter((s) => state.ledger[s.id]?.error).map((s) => {
    const { error, entries } = state.ledger[s.id];
    const kept = entries.length ? " Angezeigt wird, was bisher geladen ist." : "";
    return el("li", { className: "bad" }, el("strong", { textContent: `${s.name}: ` }), error + kept);
  });
  if (state.ratesError) problems.push(el("li", { className: "bad" }, el("strong", { textContent: "Wechselkurse: " }), state.ratesError));
  $("source-status").replaceChildren(...problems);
  $("source-status").hidden = !problems.length;
}

function renderPeriods() {
  const years = [...new Set(state.entries.filter((e) => e.date).map((e) => e.date.getFullYear()))].sort((a, b) => b - a);
  const options = [["all", "Gesamt"], ["12m", "Letzte 12 Monate"], ...years.map((y) => [String(y), String(y)])];
  if (!options.some(([v]) => v === state.period)) state.period = "all";
  $("period").replaceChildren(...options.map(([value, textContent]) => el("option", { value, textContent, selected: value === state.period })));
}

function renderFigures(a) {
  $("total").textContent = eur(a.totalOwn);
  const minus = (id) => (Math.round(a.earned[id]) ? `Käufe ${eur(a.spent[id])} minus Verkäufe ${eur(a.earned[id])}` : `Käufe ${eur(a.spent[id])}`);
  const count = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;
  const moves = [count(a.deposits, "Einzahlung", "Einzahlungen"), ...(a.withdrawals ? [`abzüglich ${count(a.withdrawals, "Auszahlung", "Auszahlungen")}`] : [])].join(" ");
  const known = Boolean(state.ledger.csfloat?.cash);
  const how = { market: minus("market"), shop: minus("shop"), csfloat: known ? `${moves}, ohne Einzahlungsgebühren` : "Einzahlungen noch nicht geladen, fehlen in der Summe" };
  $("origin").replaceChildren(el("tbody", {}, ...SOURCES.map((s) => el("tr", {},
    el("td", { textContent: s.name }),
    el("td", { className: "how", textContent: how[s.id] }),
    el("td", { textContent: s.id === "csfloat" && !known ? "?" : eur(a.own[s.id]) })))));
  const tiles = [
    ["Eigenes Geld pro Monat", eur(a.totalOwn / a.months)],
    [`Alle Käufe zusammen (${num(a.purchases)})`, eur(a.totalSpent)],
  ];
  if (state.mode === "both") tiles.push([`Alle Verkäufe nach Gebühren (${num(a.sales)})`, eur(a.totalEarned)]);
  $("tiles").replaceChildren(...tiles.map(([label, value]) =>
    el("div", {}, el("dt", { textContent: label }), el("dd", { textContent: value }))));
}

function renderSplit(a) {
  const total = SOURCES.reduce((sum, s) => sum + Math.max(0, a.spent[s.id]), 0);
  const share = (s) => (total ? Math.max(0, a.spent[s.id]) / total : 0);
  const percent = (s) => `${Math.round(share(s) * 100)} %`;
  $("split").replaceChildren(...SOURCES.filter((s) => share(s) > 0).map((s) => {
    const part = el("div", { textContent: share(s) >= 0.09 ? percent(s) : "", title: `${s.name}: ${eur(a.spent[s.id])}, ${percent(s)}` });
    part.style.flex = `${share(s)} 1 0`;
    part.style.background = `var(--${s.id})`;
    return part;
  }));
  $("split").hidden = !total;
  $("split").setAttribute("aria-label", SOURCES.map((s) => `${s.name} ${eur(a.spent[s.id])}, ${percent(s)}`).join("; "));
  $("split-legend").replaceChildren(...SOURCES.map((s) =>
    el("li", {}, swatch(s.id), s.name, el("b", { textContent: eur(a.spent[s.id]) }))));
}

function showTooltip(bucket, x, y) {
  const tip = $("tooltip");
  if (!bucket) return void (tip.hidden = true);
  const lines = (values, heading) => {
    const used = SOURCES.filter((s) => Math.round(values[s.id]));
    const total = SOURCES.reduce((sum, s) => sum + values[s.id], 0);
    return [
      el("div", {}, el("b", { textContent: eur(total) }), el("span", { textContent: heading })),
      ...used.map((s) => el("div", {}, swatch(s.id), el("b", { textContent: eur(values[s.id]) }), el("span", { textContent: s.name }))),
    ];
  };
  tip.replaceChildren(el("p", { textContent: bucket.title }), ...lines(bucket.spent, "Käufe"),
    ...(state.mode === "both" ? lines(bucket.earned, "Verkäufe") : []));
  tip.hidden = false;
  const box = tip.getBoundingClientRect();
  const left = x + 18 + box.width > innerWidth - 8 ? x - box.width - 18 : x + 18;
  tip.style.left = `${Math.max(8, left)}px`;
  tip.style.top = `${Math.max(8, Math.min(y, innerHeight - box.height - 8))}px`;
}

function renderChart(a) {
  const both = state.mode === "both";
  const unit = a.yearly ? "Jahr" : "Monat";
  $("chart-title").textContent = both ? `Käufe und Verkäufe pro ${unit}` : `Käufe pro ${unit}`;
  $("chart-legend").replaceChildren(...SOURCES.map((s) => el("li", {}, swatch(s.id), s.name)));
  drawChart($("chart"), {
    buckets: a.buckets, sources: SOURCES, showEarned: both, yearly: a.yearly, format: eur, formatAxis: eurRound,
    onHover: showTooltip, label: `${$("chart-title").textContent}.${both ? " Käufe zeigen nach oben, Verkäufe nach unten." : ""} Mit den Pfeiltasten durchgehen, alle Werte stehen auch in der Tabelle darunter.`,
  });
  const sum = (o) => SOURCES.reduce((t, s) => t + o[s.id], 0);
  const head = [unit, ...SOURCES.map((s) => s.name), "Käufe gesamt", ...(both ? ["Verkäufe"] : [])];
  $("chart-table").replaceChildren(el("table", {}, ...table(head, [...a.buckets].reverse().map((b) =>
    el("tr", {}, ...[b.title, ...SOURCES.map((s) => eur(b.spent[s.id])), eur(sum(b.spent)), ...(both ? [eur(sum(b.earned))] : [])]
      .map((t) => el("td", { textContent: t })))))));
}

function renderList(a) {
  const words = $("search").value.toLowerCase().split(/\s+/).filter(Boolean);
  const source = $("source").value;
  const visible = a.entries.filter((e) =>
    (state.mode === "both" || e.kind !== "sale") && (!source || e.source === source) &&
    words.every((w) => e.name.toLowerCase().includes(w)));
  visible.sort($("sort").value === "amount" ? (x, y) => y.eur - x.eur : (x, y) => y.time - x.time);
  state.listed = visible;
  const spent = visible.reduce((s, e) => s + (e.kind === "purchase" ? e.eur : e.kind === "refund" ? -e.eur : 0), 0);
  const earned = visible.reduce((s, e) => s + (e.kind === "sale" ? e.eur : 0), 0);
  $("list-summary").textContent = visible.length
    ? `${num(visible.length)} ${visible.length === 1 ? "Eintrag" : "Einträge"}, Käufe ${eur(spent)}${state.mode === "both" ? `, Verkäufe ${eur(earned)}` : ""}`
    : "Keine Einträge gefunden.";
  $("csv").disabled = !visible.length;
  $("list").replaceChildren(...(visible.length ? table(["Datum", "Artikel", "Quelle", "Art", "Betrag"], visible.slice(0, state.shown).map((e) => {
    const amount = el("td", { textContent: (e.kind === "purchase" ? "" : "+") + eur(e.eur) });
    if (e.currency !== "EUR") amount.append(el("small", { textContent: money(e.cents, e.currency) }));
    return el("tr", {},
      el("td", { textContent: dayFmt.format(e.date) }),
      el("td", { className: "wrap", textContent: e.name }),
      el("td", { textContent: NAMES[e.source] }),
      el("td", { textContent: KIND[e.kind] }),
      amount);
  })) : []));
  $("more").hidden = visible.length <= state.shown;
}

function renderNotes() {
  const notes = [];
  const unusable = state.entries.filter((e) => e.eur === null).length;
  if (unusable) notes.push(`${num(unusable)} Einträge fehlen in allen Summen, weil Betrag, Datum oder Euro-Kurs unklar ist.`);
  const float = state.ledger.csfloat;
  if (float?.open) notes.push(`${num(float.open)} offene CSFloat-Trades zählen erst, wenn sie abgeschlossen sind.`);
  const lost = state.cash.filter((c) => c.eur === null).length;
  if (lost) notes.push(`${num(lost)} CSFloat-Einzahlungen fehlen, weil Datum oder Euro-Kurs unklar ist.`);
  if (float?.unknownTypes?.length) notes.push(`Unbekannte CSFloat-Buchungen, nicht eingerechnet: ${float.unknownTypes.join(", ")}.`);
  const gross = state.entries.filter((e) => e.gross).length;
  if (gross) notes.push(`Bei ${num(gross)} CSFloat-Verkäufen fehlt die Gebühr, dort zählt der volle Verkaufspreis.`);
  const taxed = state.entries.filter((e) => e.taxed).length;
  if (taxed) notes.push(`Bei ${num(taxed)} Marktkäufen weist Steam eine Steuer gesondert aus. Sie ist mitgezählt.`);
  $("notes").replaceChildren(...notes.map((textContent) => el("li", { textContent })));
}

function render() {
  const hasData = state.entries.length > 0;
  $("empty").hidden = hasData;
  $("content").hidden = !hasData;
  renderStatus();
  if (!hasData) return;
  showTooltip(null);
  renderPeriods();
  document.querySelector(`input[name=mode][value=${state.mode}]`).checked = true;
  const a = analyze(state.entries, state.period, new Date(), state.cash);
  renderFigures(a);
  renderSplit(a);
  renderChart(a);
  renderList(a);
  renderNotes();
}

function rebuild() {
  state.entries = toEntries(state.ledger, state.rates);
  state.cash = toCash(state.ledger, state.rates);
  render();
}

async function sync() {
  const { csfloatKey: key } = await store.get("csfloatKey");
  $("sync").disabled = true;
  $("sync").textContent = "Lädt …";
  $("content").classList.add("stale");
  $("source-status").hidden = false;
  const lines = Object.fromEntries(SOURCES.map((s) => [s.id, el("li", { className: "busy", textContent: `${s.name}: lädt …` })]));
  $("source-status").replaceChildren(...Object.values(lines));
  try {
    await Promise.all(SOURCES.map(async (s) => {
      const onProgress = (n, total) => {
        lines[s.id].textContent = `${s.name}: ${num(n)}${total === null ? "" : ` von ${num(total)}`} Einträge geladen …`;
      };
      state.ledger[s.id] = await syncSource(s.id, state.ledger[s.id], { key, onProgress });
      if (!state.ledger[s.id].error) {
        lines[s.id].className = "ok";
        lines[s.id].textContent = `${s.name}: fertig`;
      }
    }));
    try {
      // Ältere Kurse bleiben gespeichert, falls die EZB einmal nicht erreichbar ist.
      state.rates = { ...state.rates, ...(await syncRates(state.ledger)) };
      state.ratesError = null;
    } catch (error) {
      state.ratesError = error.message;
    }
    await store.set({ ledger: state.ledger, rates: state.rates });
  } finally {
    $("sync").disabled = false;
    $("sync").textContent = "Aktualisieren";
    $("content").classList.remove("stale");
    rebuild();
  }
}

$("sync").addEventListener("click", sync);
$("period").addEventListener("change", (e) => {
  state.period = e.target.value;
  state.shown = PAGE;
  render();
});
document.querySelectorAll("input[name=mode]").forEach((input) => input.addEventListener("change", async () => {
  state.mode = input.value;
  state.shown = PAGE;
  render();
  await store.set({ mode: state.mode });
}));
const relist = () => renderList(analyze(state.entries, state.period, new Date(), state.cash));
for (const id of ["search", "source", "sort"]) {
  $(id).addEventListener("input", () => {
    state.shown = PAGE;
    relist();
  });
}
$("more").addEventListener("click", () => {
  state.shown += PAGE;
  relist();
});
$("csv").addEventListener("click", () => {
  const url = URL.createObjectURL(new Blob([toCsv(state.listed)], { type: "text/csv;charset=utf-8" }));
  el("a", { href: url, download: "skinledger.csv" }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
});

$("open-settings").addEventListener("click", async () => {
  $("key").value = (await store.get("csfloatKey")).csfloatKey ?? "";
  $("settings").returnValue = "";
  $("settings").showModal();
});
$("settings").addEventListener("close", async () => {
  if ($("settings").returnValue !== "save") return;
  const key = $("key").value.trim();
  if (key) await store.set({ csfloatKey: key });
  else await store.remove("csfloatKey");
});
$("wipe").addEventListener("click", async () => {
  // Zweiter Klick bestätigt, damit nichts aus Versehen verschwindet.
  if (!$("wipe").dataset.armed) {
    $("wipe").dataset.armed = "1";
    $("wipe").textContent = "Wirklich löschen?";
    setTimeout(() => {
      delete $("wipe").dataset.armed;
      $("wipe").textContent = "Gespeicherte Daten und Key löschen";
    }, 4000);
    return;
  }
  await store.clear();
  location.reload();
});

$("source").replaceChildren(el("option", { value: "", textContent: "Alle Quellen" }),
  ...SOURCES.map((s) => el("option", { value: s.id, textContent: s.name })));
let width = 0;
new ResizeObserver(([entry]) => {
  if (Math.abs(entry.contentRect.width - width) < 1) return;
  width = entry.contentRect.width;
  if (state.entries.length) renderChart(analyze(state.entries, state.period, new Date(), state.cash));
}).observe($("chart"));

const saved = await store.get(["ledger", "rates", "mode"]);
Object.assign(state, { ledger: saved.ledger ?? {}, rates: saved.rates ?? {}, mode: saved.mode ?? "spent" });
rebuild();
// Daten aus Version 0.2 kennen noch keine Einzahlungen.
if (state.ledger.csfloat?.complete && !state.ledger.csfloat.cash) sync();
