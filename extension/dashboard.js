import { SOURCES, forgetMarks, syncHistory, syncInventory, syncRates, syncSource, toCash, toEntries } from "./lib/ledger.js";
import { buildSeries, converter, isCheap, isFresh, isStale, loadPrice } from "./lib/prices.js";
import { buildSkins } from "./lib/portfolio.js";
import { buildPast } from "./lib/stock.js";
import { blockedSites, needsReload, openExtensionPage } from "./lib/install.js";
import { SourceError, pool } from "./lib/util.js";
import { $, el, num, showTooltip } from "./lib/ui.js";
import { initSpending, renderSpending } from "./view-spending.js";
import { initAccentPicker } from "./theme.js";
import { initChristmas } from "./christmas.js";
import { initSkins, refreshDetail, renderInventory, renderSkins } from "./view-skins.js";

const store = chrome.storage.local;
const PRICE_KEY = "float:";
/** Daten von vor Version 0.5.0 lassen sich nicht mehr anzeigen und werden beim Öffnen neu geladen. */
const SCHEMA = 5;
/** CSFloat begrenzt die Abrufe pro Tag, nicht pro Sekunde. Pausen dazwischen würden nichts sparen. */
const PRICES_AT_ONCE = 6;
const RENDER_EVERY_MS = 4000;

const state = {
  ledger: {}, rates: {}, ratesError: null, inventory: null, history: null, priceError: null, blocked: [], outdated: false, mode: "spent", entriesView: "list",
  // Verkaufsverläufe in Dollar wie gespeichert, daraus berechnete Preise in Euro für die Anzeige.
  rawPrices: {}, prices: {},
  entries: [], cash: [], skins: [],
  // Frühere Bestände, siehe buildPast. null, solange der Inventarverlauf fehlt.
  past: null,
};
const VIEWS = { ausgaben: renderSpending, inventar: renderInventory, skins: renderSkins };
const activeView = () => (location.hash.slice(1) in VIEWS ? location.hash.slice(1) : "ausgaben");
let syncing = false;
let pricing = false;
/** Laufende Abrufe je Artikel, damit keiner doppelt lädt. */
const fetching = new Map();
let toEur = null;

function renderStatus() {
  const problem = (name, text) => el("li", { className: "bad" }, el("strong", { textContent: `${name}: ` }), text);
  const problems = SOURCES.filter((s) => state.ledger[s.id]?.error).map((s) => {
    const { error, entries } = state.ledger[s.id];
    return problem(s.name, error + (entries.length ? " Angezeigt wird, was bisher geladen ist." : ""));
  });
  if (state.inventory?.error) problems.push(problem("Inventar", state.inventory.error));
  if (state.history?.error) problems.push(problem("Inventarverlauf", state.history.error));
  if (state.ratesError) problems.push(problem("Wechselkurse", state.ratesError));
  if (state.priceError) problems.push(problem("Preisverläufe", state.priceError));
  if (state.outdated || state.blocked.length) {
    const text = state.outdated
      ? "Es gibt eine neue Version. Klicke auf der Erweiterungsseite bei SkinLedger auf den runden Pfeil und öffne SkinLedger dann neu. "
      : `Brave erlaubt SkinLedger den Zugriff auf ${state.blocked.join(", ")} nicht. Stelle auf der Erweiterungsseite unter „Details“ den Websitezugriff auf „Auf allen Websites“. `;
    const open = el("button", { type: "button", className: "quiet", textContent: "Erweiterungsseite öffnen" });
    open.addEventListener("click", openExtensionPage);
    const item = problem(state.outdated ? "Neu laden nötig" : "Kein Zugriff", text);
    item.append(open);
    problems.unshift(item);
  }
  $("source-status").replaceChildren(...problems);
  $("source-status").hidden = !problems.length;
}

function render() {
  const hasData = state.entries.length > 0 || Boolean(state.inventory?.items?.length);
  const active = activeView();
  $("empty").hidden = hasData;
  for (const id of Object.keys(VIEWS)) $(`view-${id}`).hidden = !hasData || id !== active;
  document.querySelectorAll("nav a").forEach((a) => {
    if (a.hash === `#${active}`) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  if (!syncing) renderStatus();
  showTooltip(null);
  if (hasData) VIEWS[active]();
}

function rebuild() {
  state.entries = toEntries(state.ledger, state.rates);
  state.cash = toCash(state.ledger, state.rates);
  const both = (field) => ({ ...state.ledger.csfloat?.[field], ...state.ledger.market?.[field] });
  state.skins = buildSkins(state.entries, state.inventory?.items, both("icons"), both("colors"));
  state.past = buildPast(state.history, state.inventory?.floatPrices);
  toEur = converter(state.rates);
  state.prices = {};
  for (const name of new Set([...state.skins.map((s) => s.name), ...(state.past?.looks.keys() ?? [])])) updateSeries(name);
  render();
}

const offerOf = (name) => state.inventory?.floatPrices?.[name];

/** Auch ohne Verlauf ist über das günstigste Angebot schon ein heutiger Preis bekannt. */
function updateSeries(name) {
  const series = buildSeries(state.rawPrices[name], offerOf(name), toEur);
  if (series) state.prices[name] = series;
  else delete state.prices[name];
}

function fetchPrice(name) {
  if (!fetching.has(name)) {
    const load = async () => {
      const raw = await loadPrice(name, { offer: offerOf(name) });
      state.rawPrices[name] = raw;
      updateSeries(name);
      await store.set({ [PRICE_KEY + name]: raw });
    };
    fetching.set(name, load().finally(() => fetching.delete(name)));
  }
  return fetching.get(name);
}

const hasFreshPrice = (name) => Boolean(state.rawPrices[name]) && isFresh(state.rawPrices[name]);

/** Wer einen Skin öffnet, sieht einen aktuellen Verlauf, auch wenn der eigentlich noch reichen würde. */
async function refreshPrice(name) {
  if (hasFreshPrice(name)) return;
  try {
    await fetchPrice(name);
    refreshDetail();
  } catch (error) {
    // Der gespeicherte Verlauf bleibt stehen.
    if (!(error instanceof SourceError)) console.error(error);
  }
}

/**
 * Lädt fehlende oder veraltete Preisverläufe, mehrere gleichzeitig: das Inventar zuerst, dann früher
 * Gekauftes, zuletzt was nur im Inventarverlauf vorkommt. Bei Letzterem zählen nur vergangene
 * Tage, deshalb reicht einmal.
 */
async function loadPrices({ onlyMissing = false } = {}) {
  if (pricing) return;
  const last = (skin) => skin.buys.at(-1)?.time ?? 0;
  const missing = (name) => !state.rawPrices[name];
  const stale = ({ name, owned }) => isStale(state.rawPrices[name], { offer: offerOf(name), owned: owned > 0 });
  const skins = [...state.skins]
    .sort((a, b) => Boolean(b.owned) - Boolean(a.owned) || last(b) - last(a))
    .filter((skin) => (onlyMissing ? missing(skin.name) : stale(skin)))
    .map((s) => s.name);
  const tracked = new Set(state.skins.map((s) => s.name));
  const past = [...(state.past?.looks.keys() ?? [])]
    .filter((name) => !tracked.has(name) && missing(name) && !isCheap(offerOf(name)))
    .sort((a, b) => (offerOf(b) ?? 0) - (offerOf(a) ?? 0));
  const queue = [...skins, ...past];
  if (!queue.length) return;
  pricing = true;
  state.priceError = null;
  $("price-progress").hidden = false;
  $("price-bar").max = queue.length;
  let done = 0;
  const showProgress = () => {
    $("price-text").textContent = `Preisverläufe werden geladen: ${num(done)} von ${num(queue.length)}. Lass die Seite so lange offen.`;
    $("price-bar").value = done;
  };
  showProgress();
  // Die ersten Preise erscheinen schon nach einer Sekunde.
  let rendered = Date.now() - RENDER_EVERY_MS + 1000;
  try {
    await pool(queue, PRICES_AT_ONCE, async (name) => {
      // Wer einen Skin inzwischen geöffnet hat, hat seinen Verlauf schon geladen.
      if (!hasFreshPrice(name)) await fetchPrice(name);
      done++;
      showProgress();
      // Nicht nach jedem Preis neu zeichnen, sonst springt die Seite unter der Maus.
      if (Date.now() - rendered > RENDER_EVERY_MS && $("tooltip").hidden && activeView() !== "ausgaben") {
        render();
        refreshDetail();
        rendered = Date.now();
      }
    });
  } catch (error) {
    const known = error instanceof SourceError;
    if (!known) console.error(error);
    state.priceError = `${known ? error.message : `Fehler in SkinLedger: ${error.message}`} Was fehlt, wird beim nächsten Aktualisieren geladen.`;
  } finally {
    pricing = false;
    $("price-progress").hidden = true;
    render();
    refreshDetail();
  }
}

async function sync() {
  if (syncing) return;
  syncing = true;
  $("sync").disabled = true;
  $("sync").textContent = "Lädt …";
  document.body.classList.add("stale");
  const names = Object.fromEntries([...SOURCES.map((s) => [s.id, s.name]), ["history", "Inventarverlauf"], ["inventory", "Inventar"]]);
  const lines = Object.fromEntries(Object.entries(names).map(([id, name]) => [id, el("li", { className: "busy", textContent: `${name}: lädt …` })]));
  const done = (id, ok) => {
    lines[id].className = ok ? "ok" : "bad";
    lines[id].textContent = `${names[id]}: ${ok ? "fertig" : "nicht vollständig"}`;
  };
  $("source-status").replaceChildren(...Object.values(lines));
  $("source-status").hidden = false;
  try {
    // Jeder Teil wird gleich gespeichert. Wer die Seite währenddessen neu lädt, macht dort weiter.
    await store.set({ syncing: true });
    const { csfloatKey: key } = await store.get("csfloatKey");
    state.blocked = await blockedSites();
    await Promise.all(SOURCES.map(async ({ id }) => {
      const onProgress = (n, total) => {
        lines[id].textContent = `${names[id]}: ${num(n)}${total === null ? "" : ` von ${num(total)}`} Einträge geladen …`;
      };
      state.ledger[id] = await syncSource(id, state.ledger[id], { key, onProgress });
      await store.set({ ledger: state.ledger });
      done(id, !state.ledger[id].error);
    }));
    const started = Date.now();
    state.history = await syncHistory(state.history, {
      onProgress: (n) => (lines.history.textContent = `Inventarverlauf: ${num(n)} Einträge geladen …`),
      onWait: () => (lines.history.textContent = "Inventarverlauf: Steam bremst kurz, gleich geht es weiter …"),
      save: (part) => store.set({ history: { ...state.history, ...part } }),
    });
    await store.set({ history: state.history });
    done("history", !state.history.error);
    const traded = ["market", "csfloat"].flatMap((id) => (state.ledger[id]?.entries ?? []).map((e) => e.name));
    state.inventory = await syncInventory(state.inventory, [...new Set([...traded, ...Object.keys(state.history.looks)])], { fallbackId: state.ledger.csfloat?.steamId });
    // Frühere Bestände werden vom Inventar aus zurückgerechnet. Das geht nur, wenn beide zusammenpassen.
    const together = state.history.syncedAt >= started && state.inventory.syncedAt >= started;
    if (together && (!state.inventory.protectedMissing || !state.history.stock)) {
      state.history.stock = { at: state.inventory.syncedAt, items: state.inventory.items };
    }
    await store.set({ inventory: state.inventory, history: state.history });
    done("inventory", !state.inventory.error);
    try {
      state.rates = await syncRates(state.ledger, state.rates);
      state.ratesError = null;
    } catch (error) {
      state.ratesError = error.message;
    }
    await store.set({ rates: state.rates, schema: SCHEMA });
  } finally {
    await store.remove("syncing");
    syncing = false;
    $("sync").disabled = false;
    $("sync").textContent = "Aktualisieren";
    document.body.classList.remove("stale");
    rebuild();
    refreshDetail();
  }
  await loadPrices();
}

$("sync").addEventListener("click", sync);
addEventListener("hashchange", () => {
  render();
  scrollTo(0, 0);
});
let width = innerWidth;
addEventListener("resize", () => {
  if (innerWidth === width) return;
  width = innerWidth;
  render();
  refreshDetail();
});

$("open-settings").addEventListener("click", async () => {
  $("key").value = (await store.get("csfloatKey")).csfloatKey ?? "";
  $("settings").returnValue = "";
  $("settings").showModal();
});
$("settings-close").addEventListener("click", () => $("settings").close());
$("settings").addEventListener("close", async () => {
  if ($("settings").returnValue !== "save") return;
  const key = $("key").value.trim();
  if (key) await store.set({ csfloatKey: key });
  else await store.remove("csfloatKey");
});
$("reload-all").addEventListener("click", async () => {
  if (syncing) return;
  $("settings").close();
  state.ledger = forgetMarks(state.ledger);
  await store.set({ ledger: state.ledger });
  sync();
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
  // Die Farbe bleibt: Sie steht in localStorage und verrät nichts über die Konten.
  await store.clear();
  location.reload();
});

async function start() {
  initAccentPicker();
  initChristmas();
  let saved;
  [state.outdated, state.blocked, saved] = await Promise.all([needsReload(), blockedSites(), store.get(null)]);
  initSpending(state, () => store.set({ mode: state.mode, entriesView: state.entriesView }));
  initSkins(state, refreshPrice);
  Object.assign(state, { ledger: saved.ledger ?? {}, rates: saved.rates ?? {}, inventory: saved.inventory ?? null, history: saved.history ?? null, mode: saved.mode ?? "spent", entriesView: saved.entriesView ?? "list" });
  for (const [key, raw] of Object.entries(saved)) {
    if (key.startsWith(PRICE_KEY)) state.rawPrices[key.slice(PRICE_KEY.length)] = raw;
  }
  // Reste älterer Versionen: Steam-Preise und der selbst geführte Bestand vor dem Inventarverlauf.
  await store.remove(Object.keys(saved).filter((key) => key.startsWith("price:") || key === "stock"));
  rebuild();
  // Nach dem Öffnen gilt der gespeicherte Stand. Geladen wird nur, was noch fehlt.
  if (state.outdated) return;
  const incomplete = state.entries.length && (saved.schema !== SCHEMA || !saved.history);
  if (saved.syncing || incomplete) sync();
  else loadPrices({ onlyMissing: true });
}

start();
