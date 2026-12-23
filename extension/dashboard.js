import { SOURCES, syncInventory, syncRates, syncSource, toCash, toEntries } from "./lib/ledger.js";
import { isStale, loadPrice, smooth } from "./lib/prices.js";
import { buildSkins } from "./lib/portfolio.js";
import { SourceError, sleep } from "./lib/util.js";
import { $, el, num, showTooltip } from "./lib/ui.js";
import { initSpending, renderSpending } from "./view-spending.js";
import { initSkins, refreshDetail, renderInventory, renderSkins } from "./view-skins.js";

const store = chrome.storage.local;
const PRICE_KEY = "price:";
const PRICE_PAUSE_MS = 1500;
const RENDER_EVERY_MS = 4000;

const state = {
  ledger: {}, rates: {}, ratesError: null, inventory: null, priceError: null, mode: "spent",
  // Rohdaten wie gespeichert und dieselben Verläufe geglättet für die Anzeige.
  rawPrices: {}, prices: {},
  entries: [], cash: [], skins: [],
};
const VIEWS = { ausgaben: renderSpending, inventar: renderInventory, skins: renderSkins };
const activeView = () => (location.hash.slice(1) in VIEWS ? location.hash.slice(1) : "ausgaben");
let syncing = false;
let pricing = false;

function renderStatus() {
  const problem = (name, text) => el("li", { className: "bad" }, el("strong", { textContent: `${name}: ` }), text);
  const problems = SOURCES.filter((s) => state.ledger[s.id]?.error).map((s) => {
    const { error, entries } = state.ledger[s.id];
    return problem(s.name, error + (entries.length ? " Angezeigt wird, was bisher geladen ist." : ""));
  });
  if (state.inventory?.error) problems.push(problem("Inventar", state.inventory.error));
  if (state.ratesError) problems.push(problem("Wechselkurse", state.ratesError));
  if (state.priceError) problems.push(problem("Preisverläufe", state.priceError));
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
  const icons = { ...state.ledger.csfloat?.icons, ...state.ledger.market?.icons };
  state.skins = buildSkins(state.entries, state.inventory?.items, icons);
  render();
}

function setPrice(name, raw) {
  state.rawPrices[name] = raw;
  state.prices[name] = smooth(raw);
}

/** Lädt fehlende oder veraltete Preisverläufe nacheinander, das Inventar zuerst. */
async function loadPrices({ onlyMissing = false } = {}) {
  if (pricing) return;
  const last = (skin) => skin.buys.at(-1)?.time ?? 0;
  const queue = [...state.skins]
    .sort((a, b) => Boolean(b.owned) - Boolean(a.owned) || last(b) - last(a))
    .map((s) => s.name)
    .filter((n) => (onlyMissing ? !state.rawPrices[n] : isStale(state.rawPrices[n])));
  if (!queue.length) return;
  pricing = true;
  state.priceError = null;
  $("price-progress").hidden = false;
  $("price-bar").max = queue.length;
  let rendered = Date.now();
  try {
    for (const [i, name] of queue.entries()) {
      $("price-text").textContent = `Preisverläufe werden geladen: ${num(i + 1)} von ${num(queue.length)}. Lass die Seite so lange offen.`;
      $("price-bar").value = i;
      const raw = await loadPrice(name);
      setPrice(name, raw);
      await store.set({ [PRICE_KEY + name]: raw });
      // Nicht nach jedem Preis neu zeichnen, sonst springt die Seite unter der Maus.
      if (Date.now() - rendered > RENDER_EVERY_MS && $("tooltip").hidden && activeView() !== "ausgaben") {
        render();
        refreshDetail();
        rendered = Date.now();
      }
      if (i < queue.length - 1) await sleep(PRICE_PAUSE_MS);
    }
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
  const { csfloatKey: key } = await store.get("csfloatKey");
  $("sync").disabled = true;
  $("sync").textContent = "Lädt …";
  document.body.classList.add("stale");
  const names = Object.fromEntries([...SOURCES.map((s) => [s.id, s.name]), ["inventory", "Inventar"]]);
  const lines = Object.fromEntries(Object.entries(names).map(([id, name]) => [id, el("li", { className: "busy", textContent: `${name}: lädt …` })]));
  const done = (id, ok) => {
    lines[id].className = ok ? "ok" : "bad";
    lines[id].textContent = `${names[id]}: ${ok ? "fertig" : "nicht vollständig"}`;
  };
  $("source-status").replaceChildren(...Object.values(lines));
  $("source-status").hidden = false;
  try {
    await Promise.all(SOURCES.map(async ({ id }) => {
      const onProgress = (n, total) => {
        lines[id].textContent = `${names[id]}: ${num(n)}${total === null ? "" : ` von ${num(total)}`} Einträge geladen …`;
      };
      state.ledger[id] = await syncSource(id, state.ledger[id], { key, onProgress });
      done(id, !state.ledger[id].error);
    }));
    const traded = [...new Set(["market", "csfloat"].flatMap((id) => (state.ledger[id]?.entries ?? []).map((e) => e.name)))];
    state.inventory = await syncInventory(state.inventory, traded, { fallbackId: state.ledger.csfloat?.steamId });
    done("inventory", !state.inventory.error);
    try {
      // Ältere Kurse bleiben gespeichert, falls die EZB einmal nicht erreichbar ist.
      state.rates = { ...state.rates, ...(await syncRates(state.ledger)) };
      state.ratesError = null;
    } catch (error) {
      state.ratesError = error.message;
    }
    await store.set({ ledger: state.ledger, rates: state.rates, inventory: state.inventory });
  } finally {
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

initSpending(state, () => store.set({ mode: state.mode }));
initSkins(state);
const saved = await store.get(null);
Object.assign(state, { ledger: saved.ledger ?? {}, rates: saved.rates ?? {}, inventory: saved.inventory ?? null, mode: saved.mode ?? "spent" });
for (const [key, raw] of Object.entries(saved)) {
  if (key.startsWith(PRICE_KEY)) setPrice(key.slice(PRICE_KEY.length), raw);
}
rebuild();
// Daten älterer Versionen kennen noch kein Inventar. Sonst nur unterbrochenes Laden fortsetzen.
if (state.entries.length && !state.inventory) sync();
else loadPrices({ onlyMissing: true });
