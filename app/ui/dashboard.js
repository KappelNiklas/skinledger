import { SOURCES, forgetMarks, toCash, toEntries } from "./lib/ledger.js";
import { buildSeries, converter, isCheap, isFresh, isStale } from "./lib/prices.js";
import { traceCrafts } from "./lib/crafts.js";
import { allItems, buildSkins } from "./lib/portfolio.js";
import { buildPast } from "./lib/stock.js";
import { SourceError, pool } from "./lib/util.js";
import { $, el, num, showTooltip } from "./lib/ui.js";
import { NO_BROWSER, browserReady, browserStatus, clearBrowser, installState, loadPrice, onBrowserStatus, openExtensionPage, savedInBrowser, syncHistory, syncInventory, syncRates, syncSource, taskFor } from "./browser.js";
import { CHECK_EVERY_MS, DEFAULT_DAYS, isDue } from "./auto-sync.js";
import { initBackup } from "./backup.js";
import { copyFolder, initGuide, showFolder } from "./guide.js";
import { store } from "./store.js";
import { initSpending, renderSpending } from "./view-spending.js";
import { initAccentPicker } from "./theme.js";
import { initChristmas, restChristmas } from "./christmas.js";
import { initUpdate } from "./update.js";
import { initAlerts } from "./view-alerts.js";
import { initCrafts, renderCrafts } from "./view-crafts.js";
import { initReview, renderReview } from "./view-review.js";
import { initSkins, openByName, refreshDetail, renderInventory, renderSkins } from "./view-skins.js";

const PRICE_KEY = "float:";
const SCHEMA = 5;
/** Gesetzt, wenn die alten Daten im Browser noch gelöscht werden müssen, siehe `wipe`. */
const CLEAR_KEY = "clearBrowser";
/** CSFloat begrenzt die Abrufe pro Tag, nicht pro Sekunde. Pausen dazwischen würden nichts sparen. */
const PRICES_AT_ONCE = 6;
const RENDER_EVERY_MS = 4000;

const state = {
  ledger: {}, rates: {}, ratesError: null, inventory: null, history: null, priceError: null, blocked: [], outdated: false, task: null, offline: false, guide: false, mode: "spent", entriesView: "list",
  // Verkaufsverläufe in Dollar wie gespeichert, daraus berechnete Preise in Euro für die Anzeige.
  rawPrices: {}, prices: {},
  entries: [], cash: [], skins: [], crafts: [],
  // Inventar samt Lagereinheiten und Angeboten am Markt, siehe allItems. null, solange es fehlt.
  items: null,
  // Frühere Bestände, siehe buildPast. null, solange der Inventarverlauf fehlt.
  past: null,
  // Nach wie vielen Tagen von selbst aktualisiert wird und wann es zuletzt versucht wurde.
  autoSync: DEFAULT_DAYS, triedAt: null,
};
const VIEWS = { ausgaben: renderSpending, inventar: renderInventory, skins: renderSkins, kisten: renderCrafts, rueckblick: renderReview };
const activeView = () => (location.hash.slice(1) in VIEWS ? location.hash.slice(1) : "ausgaben");
let syncing = false;
/** Was beim Verbinden mit dem Browser als Erstes zu klären ist, siehe `greet`. */
let greeting = Promise.resolve();
let pricing = false;
/** Laufende Abrufe je Artikel, damit keiner doppelt lädt. */
const fetching = new Map();
let toEur = null;

/** Hinweise zu dem, was mit der Erweiterung zu tun ist, siehe extension-version.js. */
const TASKS = {
  reload: ["Neue Version der Erweiterung", "Dein Browser benutzt noch die alte. Klicke auf der Erweiterungsseite bei SkinLedger auf den runden Pfeil."],
  load: ["Alte Erweiterung", "Dein Browser benutzt eine alte Kopie aus einem anderen Ordner. Klicke auf der Erweiterungsseite auf „Entpackte Erweiterung laden“ und wähle den Ordner von diesem Programm. Entferne die alte vorher nicht, sonst sind ihre gespeicherten Daten weg."],
  app: ["Altes Programm", "Die Erweiterung in deinem Browser ist neuer als dieses Programm. Installiere die neue Version von SkinLedger, an der Erweiterung musst du nichts ändern."],
};

function renderStatus() {
  const button = (textContent, onClick) => {
    const made = el("button", { type: "button", className: "quiet", textContent });
    made.addEventListener("click", () => onClick(made));
    return made;
  };
  const problem = (name, text) => el("li", { className: "bad" }, el("strong", { textContent: `${name}: ` }), text);
  const problems = SOURCES.filter((s) => state.ledger[s.id]?.error).map((s) => {
    const { error, entries } = state.ledger[s.id];
    return problem(s.name, error + (entries.length ? " Angezeigt wird, was bisher geladen ist." : ""));
  });
  if (state.inventory?.error) problems.push(problem("Inventar", state.inventory.error));
  if (state.history?.error) problems.push(problem("Inventarverlauf", state.history.error));
  if (state.ratesError) problems.push(problem("Wechselkurse", state.ratesError));
  if (state.priceError) problems.push(problem("Preisverläufe", state.priceError));
  if (state.offline) {
    const help = button("Erweiterung einrichten", () => {
      state.guide = true;
      render();
    });
    const item = problem("Browser", `${NO_BROWSER} Öffnet ein Klick auf das SkinLedger-Symbol noch eine Webseite, ist die alte Erweiterung geladen. Lade dann die neue aus dem Ordner, den dir „Erweiterung einrichten“ zeigt.`);
    item.append(help);
    problems.unshift(item);
  }
  if (browserStatus().blocked) {
    problems.unshift(problem("Browser", "Ein anderes Programm belegt die Verbindung zur Erweiterung. Starte den Rechner neu und öffne SkinLedger dann noch einmal."));
  }
  const extensionPage = () => button("Erweiterungsseite öffnen", () => openExtensionPage().catch(console.error));
  const { connected, tooOld } = browserStatus();
  // Neue Berechtigungen gelten erst nach dem Neuladen, vorher führt dieser Hinweis in die Irre.
  if (connected && state.blocked.length && !state.outdated) {
    const item = problem("Kein Zugriff", `Der Browser erlaubt SkinLedger den Zugriff auf ${state.blocked.join(", ")} nicht. Stelle auf der Erweiterungsseite unter „Details“ den Websitezugriff auf „Auf allen Websites“.`);
    item.append(extensionPage());
    problems.unshift(item);
  }
  if (connected && state.task) {
    const item = problem(...TASKS[state.task]);
    // Rot nur, wenn bis dahin nichts geladen wird.
    if (!state.outdated && !tooOld) item.className = "";
    const buttons = el("div", { className: "row" });
    if (state.task !== "app") buttons.append(extensionPage());
    if (state.task === "load") buttons.append(button("Pfad kopieren", copyFolder), button("Ordner zeigen", showFolder));
    item.append(buttons);
    problems.unshift(item);
  }
  $("source-status").replaceChildren(...problems);
  $("source-status").hidden = !problems.length;
}

function render() {
  const hasData = state.entries.length > 0 || Boolean(state.inventory?.items?.length);
  const active = activeView();
  const { connected } = browserStatus();
  const guide = !hasData || state.guide;
  $("setup").hidden = !guide || connected;
  $("empty").hidden = !guide || !connected;
  for (const id of Object.keys(VIEWS)) $(`view-${id}`).hidden = guide || id !== active;
  document.querySelectorAll("nav a").forEach((a) => {
    if (a.hash === `#${active}`) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  if (!syncing) renderStatus();
  showTooltip(null);
  if (!guide) VIEWS[active]();
}

function rebuild() {
  state.entries = toEntries(state.ledger, state.rates);
  state.cash = toCash(state.ledger, state.rates);
  const both = (field) => ({ ...state.ledger.csfloat?.[field], ...state.ledger.market?.[field] });
  state.skins = buildSkins(state.entries, state.inventory?.items, both("icons"), both("colors"), state.history, state.inventory?.floatPrices,
    { allSales: Boolean(state.ledger.market?.syncedAt && !state.ledger.market.error) });
  state.items = allItems(state.inventory?.items, state.skins);
  state.past = buildPast(state.history, state.inventory?.floatPrices, state.skins);
  state.crafts = traceCrafts(state.history, state.skins, state.entries);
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
 * Gekauftes, zuletzt was nie gekauft wurde und nicht mehr da ist. Bei Letzterem zählen nur
 * vergangene Tage, deshalb reicht einmal.
 */
async function loadPrices({ onlyMissing = false } = {}) {
  if (pricing) return;
  const last = (skin) => skin.buys.at(-1)?.time ?? 0;
  const missing = (name) => !state.rawPrices[name];
  const stale = ({ name, owned }) => isStale(state.rawPrices[name], { offer: offerOf(name), owned: owned > 0 });
  // Nie gekaufte Artikel wie Drops können Hunderte sein. Für sie reicht ein Verlauf, sofern sie etwas wert sind.
  const mine = state.skins.filter((skin) => skin.owned || skin.buys.length);
  const skins = [...mine]
    .sort((a, b) => Boolean(b.owned) - Boolean(a.owned) || last(b) - last(a))
    .filter((skin) => (onlyMissing ? missing(skin.name) : stale(skin)))
    .map((s) => s.name);
  const tracked = new Set(mine.map((s) => s.name));
  const past = [...new Set([...state.skins.map((s) => s.name), ...(state.past?.looks.keys() ?? [])])]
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
    $("price-text").textContent = `Preisverläufe werden geladen: ${num(done)} von ${num(queue.length)}. Lass SkinLedger und den Browser so lange offen.`;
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
  if (!browserStatus().connected) {
    $("sync").textContent = "Sucht Browser …";
    $("source-status").replaceChildren(el("li", { className: "busy", textContent: "Wartet auf die Browser-Erweiterung. Das dauert bis zu 40 Sekunden, der Browser muss offen sein." }));
    $("source-status").hidden = false;
  }
  state.offline = !(await browserReady());
  if (!state.offline) await greeting;
  if (state.offline || browserStatus().tooOld) {
    syncing = false;
    $("sync").disabled = false;
    $("sync").textContent = "Aktualisieren";
    renderStatus();
    return;
  }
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
    state.triedAt = Date.now();
    await store.set({ syncing: true, triedAt: state.triedAt });
    const key = await native.readKey();
    Object.assign(state, await installState().catch(() => ({})));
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

/** Ob jetzt von selbst aktualisiert werden soll. Das erste Laden bleibt dem Klick überlassen. */
async function isOld() {
  const key = await native.readKey();
  const { connected, tooOld } = browserStatus();
  const hasData = state.entries.length || state.inventory?.items?.length;
  // Nach dem Aufwachen fehlt oft noch das Netz. Der Versuch würde scheitern und den nächsten verzögern.
  if (syncing || !connected || tooOld || state.outdated || !hasData || !navigator.onLine) return false;
  // Ohne Key kann CSFloat nie aktuell werden und zählt deshalb nicht mit.
  const parts = [...SOURCES.filter(({ id }) => id !== "csfloat" || key).map(({ id }) => state.ledger[id]), state.history, state.inventory];
  return isDue({ now: Date.now(), days: state.autoSync, synced: parts.map((part) => part?.syncedAt), tried: state.triedAt });
}

async function syncIfOld() {
  await greeting;
  if (await isOld()) sync();
}

$("sync").addEventListener("click", sync);
addEventListener("hashchange", () => {
  state.guide = false;
  render();
  document.body.scrollTop = 0;
});
let width = innerWidth;
addEventListener("resize", () => {
  if (innerWidth === width) return;
  width = innerWidth;
  render();
  refreshDetail();
});

$("open-settings").addEventListener("click", async () => {
  $("key").value = await native.readKey();
  $("settings").returnValue = "";
  $("settings").showModal();
});
$("settings-close").addEventListener("click", () => $("settings").close());
$("settings").addEventListener("close", async () => {
  if ($("settings").returnValue !== "save") return;
  await native.writeKey($("key").value.trim());
});
$("auto-sync").addEventListener("change", async () => {
  state.autoSync = Number($("auto-sync").value);
  await store.set({ autoSync: state.autoSync });
  syncIfOld();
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
  await native.writeKey("");
  // Auch im Browser kann noch ein alter Stand liegen. Ist er gerade zu, wird das nachgeholt.
  await store.set({ [CLEAR_KEY]: true });
  location.reload();
});

const hasEntries = (ledger) => Object.values(ledger ?? {}).some((source) => source.entries?.length);

/** Übernimmt, was SkinLedger früher im Browser gespeichert hat. true, wenn es etwas gab. */
async function moveIn() {
  const { data: { csfloatKey, syncing: unfinished, ...data }, look } = await savedInBrowser();
  if (csfloatKey && !(await native.readKey())) await native.writeKey(csfloatKey);
  if (!hasEntries(data.ledger)) return false;
  for (const [key, value] of Object.entries(look)) localStorage.setItem(key, value);
  // Wer schon auf „Aktualisieren“ geklickt hat, bekommt das nach dem Neuladen.
  await store.set({ ...data, ...(syncing || unfinished ? { syncing: true } : {}) });
  return true;
}

/** Läuft bei jeder neuen Verbindung zum Browser. */
async function greet() {
  const saved = await store.all();
  if (saved[CLEAR_KEY]) {
    await clearBrowser();
    await store.remove(CLEAR_KEY);
  } else if (!hasEntries(saved.ledger) && await moveIn()) {
    location.reload();
    return new Promise(() => {}); // Bis zum Neuladen soll nichts mehr passieren.
  }
  Object.assign(state, await installState());
  if (!syncing) renderStatus();
  // Nach dem Öffnen gilt der gespeicherte Stand. Geladen wird nur, was noch fehlt, oder alles, wenn er zu alt ist.
  if (state.outdated) return;
  const incomplete = state.entries.length && (saved.schema !== SCHEMA || !saved.history);
  if (saved.syncing || incomplete || await isOld()) sync();
  else if (!syncing) loadPrices({ onlyMissing: true });
}

/** Versteht die Erweiterung ein anderes Protokoll, kommt auf die Frage nach ihrer Version vielleicht nie eine Antwort. */
async function checkOldBridge() {
  state.task = await taskFor();
  renderStatus();
  Object.assign(state, await installState());
  renderStatus();
}

function watchBrowser() {
  onBrowserStatus(({ connected, tooOld }) => {
    $("browser").className = connected ? "on" : "";
    $("browser-text").textContent = connected ? "Browser verbunden" : "Browser nicht verbunden";
    if (connected) state.offline = state.guide = false;
    else state.task = null;
    render();
    if (connected && !tooOld) greeting = greet().catch(console.error);
    if (tooOld) checkOldBridge().catch(console.error);
  });
}

async function start() {
  initAccentPicker();
  initGuide();
  initBackup({ schema: SCHEMA, keep: CLEAR_KEY, isSyncing: () => syncing });
  initChristmas();
  const saved = await store.all();
  initSpending(state, () => store.set({ mode: state.mode, entriesView: state.entriesView }));
  initSkins(state, refreshPrice);
  initCrafts(state);
  initReview(state);
  Object.assign(state, { ledger: saved.ledger ?? {}, rates: saved.rates ?? {}, inventory: saved.inventory ?? null, history: saved.history ?? null, mode: saved.mode ?? "spent", entriesView: saved.entriesView ?? "list" });
  for (const [key, raw] of Object.entries(saved)) {
    if (key.startsWith(PRICE_KEY)) state.rawPrices[key.slice(PRICE_KEY.length)] = raw;
  }
  // Reste älterer Versionen: Steam-Preise und der selbst geführte Bestand vor dem Inventarverlauf.
  await store.remove(...Object.keys(saved).filter((key) => key.startsWith("price:") || key === "stock"));
  Object.assign(state, { autoSync: saved.autoSync ?? DEFAULT_DAYS, triedAt: saved.triedAt ?? null });
  $("auto-sync").value = state.autoSync;
  initAlerts(state, saved.alerts, { openSkin: openByName, onChange: render, onHidden: restChristmas });
  rebuild();
  watchBrowser();
  setInterval(syncIfOld, CHECK_EVERY_MS);
  initUpdate({ isBusy: () => syncing || pricing });
}

start();
