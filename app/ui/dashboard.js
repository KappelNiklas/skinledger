import { LANGUAGES, language, t } from "./lib/i18n.js";
import { SOURCES, forgetMarks, manualTime, ratesMissing, singlePieces, toCash, toEntries, withoutLogin } from "./lib/ledger.js";
import { buildSeries, converter, isCheap, isFresh, isStale, today } from "./lib/prices.js";
import { lacksPhase, marketName } from "./lib/phases.js";
import { guessPhases, namePhases } from "./lib/own-phases.js";
import { traceCrafts } from "./lib/crafts.js";
import { allItems, buildSkins } from "./lib/portfolio.js";
import { buildPast } from "./lib/stock.js";
import { SourceError, pool } from "./lib/util.js";
import { $, el, num, showTooltip } from "./lib/ui.js";
import { NO_BROWSER, browserReady, browserStatus, clearBrowser, installState, loadPrice, onBrowserStatus, openExtensionPage, savedInBrowser, syncHistory, syncInventory, syncRates, syncSource, taskFor } from "./browser.js";
import { CHECK_EVERY_MS, DEFAULT_DAYS, isDue, wantedParts } from "./auto-sync.js";
import { initBackup } from "./backup.js";
import { backupIfDue, initAutoBackup } from "./backup-auto.js";
import { copyFolder, initGuide, showFolder } from "./guide.js";
import { store } from "./store.js";
import { initSpending, renderSpending } from "./view-spending.js";
import { initAccentPicker } from "./theme.js";
import { initChristmas, restChristmas } from "./christmas.js";
import { initUpdate } from "./update.js";
import { checkedOffer, initAlerts } from "./view-alerts.js";
import { initCrafts, renderCrafts } from "./view-crafts.js";
import { initEntry } from "./view-entry.js";
import { initImport } from "./view-import.js";
import { initReview, renderReview } from "./view-review.js";
import { initSkins, openByName, refreshDetail, renderInventory, renderSkins, shownSkin } from "./view-skins.js";
import { initWishes, renderWishes, takePrices } from "./view-wishes.js";
import { initWorth } from "./view-worth.js";

const PRICE_KEY = "float:";
const SCHEMA = 5;
/** Gesetzt, wenn die alten Daten im Browser noch gelöscht werden müssen, siehe `wipe`. */
const CLEAR_KEY = "clearBrowser";
const OLD_FOR_LOGIN = t`Die Erweiterung in deinem Browser ist zu alt, um CSFloat ohne Key zu lesen. Was zu tun ist, steht oben unter „Alte Erweiterung“.`;
/** Meldung bis Version 1.4.0. Seitdem geht es auch ohne Key. */
const KEY_MISSING = "Kein API-Key eingetragen.";
/** CSFloat begrenzt die Abrufe pro Tag, nicht pro Sekunde. Pausen dazwischen würden nichts sparen. */
const PRICES_AT_ONCE = 6;
const RENDER_EVERY_MS = 4000;
/** Weiter zurück reichen die Preisverläufe von CSFloat nicht. */
const RATES_SINCE = Date.UTC(2020, 0, 1);

const state = {
  ledger: {}, rates: {}, ratesError: null, inventory: null, history: null, priceError: null, blocked: [], outdated: false, task: null, offline: false, guide: false, mode: "spent", entriesView: "list",
  // Verkaufsverläufe in Dollar wie gespeichert, daraus berechnete Preise in Euro für die Anzeige.
  rawPrices: {}, prices: {},
  entries: [], cash: [], skins: [], crafts: [],
  // Selbst eingetragene Käufe und Verkäufe, siehe manual.js. Kein Teil von `ledger`: Laden ändert sie nie.
  manual: [],
  // Wunschliste, siehe wishes.js. Sie zählt nirgends mit, nur ihre Preise stehen in `prices`.
  wishes: [],
  // Inventar samt Lagereinheiten und Angeboten am Markt, siehe allItems. null, solange es fehlt.
  items: null,
  // Frühere Bestände, siehe buildPast. null, solange der Inventarverlauf fehlt.
  past: null,
  // Bilder aus dem Inventarverlauf, Doppler mit Phase im Namen.
  looks: {},
  // Ob die Erweiterung Preise je Doppler-Phase laden kann. Wird beim Verbinden geklärt.
  phases: true,
  // Ob sie CSFloat ohne Key lesen kann, ebenso.
  floatLogin: true,
  hasHistory: (name) => Boolean(state.rawPrices[historyName(name)]),
  /** Günstigstes Angebot in Euro-Cent oder null, auch für Aufgeklebtes. */
  offerEur: (name) => (toEur && offerOf(name) > 0 ? toEur(offerOf(name), today()) : null),
  // Nach wie vielen Tagen von selbst aktualisiert wird und wann es zuletzt versucht wurde.
  autoSync: DEFAULT_DAYS, triedAt: null,
};
const VIEWS = { ausgaben: renderSpending, inventar: renderInventory, skins: renderSkins, kisten: renderCrafts, rueckblick: renderReview, wunschliste: renderWishes };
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
  reload: [t`Neue Version der Erweiterung`, t`Dein Browser benutzt noch die alte. Klicke auf der Erweiterungsseite bei SkinLedger auf den runden Pfeil.`],
  load: [t`Alte Erweiterung`, t`Dein Browser benutzt eine alte Kopie aus einem anderen Ordner. Klicke auf der Erweiterungsseite auf „Entpackte Erweiterung laden“ und wähle den Ordner von diesem Programm. Entferne die alte vorher nicht, sonst sind ihre gespeicherten Daten weg.`],
  app: [t`Altes Programm`, t`Die Erweiterung in deinem Browser ist neuer als dieses Programm. Installiere die neue Version von SkinLedger, an der Erweiterung musst du nichts ändern.`],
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
    return problem(s.name, error + (entries.length ? t` Angezeigt wird, was bisher geladen ist.` : ""));
  });
  if (state.inventory?.error) problems.push(problem(t`Inventar`, state.inventory.error));
  if (state.history?.error) problems.push(problem(t`Inventarverlauf`, state.history.error));
  if (state.ratesError) problems.push(problem(t`Wechselkurse`, state.ratesError));
  if (state.priceError) problems.push(problem(t`Preisverläufe`, state.priceError));
  if (state.offline) {
    const help = button(t`Erweiterung einrichten`, () => {
      state.guide = true;
      render();
    });
    const item = problem(t`Browser`, `${NO_BROWSER} ${t`Öffnet ein Klick auf das SkinLedger-Symbol noch eine Webseite, ist die alte Erweiterung geladen. Lade dann die neue aus dem Ordner, den dir „Erweiterung einrichten“ zeigt.`}`);
    item.append(help);
    problems.unshift(item);
  }
  if (browserStatus().blocked) {
    problems.unshift(problem(t`Browser`, t`Ein anderes Programm belegt die Verbindung zur Erweiterung. Starte den Rechner neu und öffne SkinLedger dann noch einmal.`));
  }
  const extensionPage = () => button(t`Erweiterungsseite öffnen`, () => openExtensionPage().catch(console.error));
  const { connected, tooOld } = browserStatus();
  // Neue Berechtigungen gelten erst nach dem Neuladen, vorher führt dieser Hinweis in die Irre.
  if (connected && state.blocked.length && !state.outdated) {
    const item = problem(t`Kein Zugriff`, t`Der Browser erlaubt SkinLedger den Zugriff auf ${state.blocked.join(", ")} nicht. Stelle auf der Erweiterungsseite unter „Details“ den Websitezugriff auf „Auf allen Websites“.`);
    item.append(extensionPage());
    problems.unshift(item);
  }
  if (connected && state.task) {
    const item = problem(...TASKS[state.task]);
    // Rot nur, wenn bis dahin nichts geladen wird.
    if (!state.outdated && !tooOld) item.className = "";
    const buttons = el("div", { className: "row" });
    if (state.task !== "app") buttons.append(extensionPage());
    if (state.task === "load") buttons.append(button(t`Pfad kopieren`, copyFolder), button(t`Ordner zeigen`, showFolder));
    item.append(buttons);
    problems.unshift(item);
  }
  $("source-status").replaceChildren(...problems);
  $("source-status").hidden = !problems.length;
}

/** Alles um den Bereich herum: Anleitung, Navigation und Hinweise. Liefert, ob der Bereich zu sehen ist. */
function renderFrame() {
  const hasData = state.entries.length > 0 || Boolean(state.inventory?.items?.length);
  const active = activeView();
  const { connected } = browserStatus();
  // Die Wunschliste geht auch ohne Browser und ohne eigene Daten.
  const guide = state.guide || (!hasData && active !== "wunschliste");
  $("setup").hidden = !guide || connected;
  $("empty").hidden = !guide || !connected;
  for (const id of Object.keys(VIEWS)) $(`view-${id}`).hidden = guide || id !== active;
  document.querySelectorAll("nav a").forEach((a) => {
    if (a.hash === `#${active}`) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  if (!syncing) renderStatus();
  return !guide;
}

function render() {
  showTooltip(null);
  if (renderFrame()) VIEWS[activeView()]();
}

function rebuild() {
  const known = namePhases(toEntries(state.ledger, state.rates, state.manual), state.inventory?.items);
  // In den Listen steht eine Phase nur, wenn sie sicher ist. Bei den Skins kommt dazu, was sich aus dem Bestand ergibt.
  state.entries = known.entries;
  const { entries, items, history } = guessPhases(singlePieces(state.entries), known.items, state.history);
  state.cash = toCash(state.ledger, state.rates);
  const both = (field) => ({ ...state.ledger.csfloat?.[field], ...state.ledger.market?.[field] });
  state.skins = buildSkins(entries, items, both("icons"), both("colors"), history, state.inventory?.floatPrices,
    { allSales: Boolean(state.ledger.market?.syncedAt && !state.ledger.market.error) });
  state.items = allItems(items, state.skins);
  state.looks = history?.looks ?? {};
  state.past = buildPast(history, state.inventory?.floatPrices, state.skins);
  state.crafts = traceCrafts(history, state.skins, state.entries);
  toEur = converter(state.rates);
  state.prices = {};
  for (const name of new Set([...state.skins.map((s) => s.name), ...(state.past?.looks.keys() ?? []), ...state.wishes.map((wish) => wish.name)])) updateSeries(name);
  render();
}

const syncedOffer = (name) => state.inventory?.floatPrices?.[name];
/** Was nie im Bestand war, hat nur das Angebot der letzten Prüfung. */
const offerOf = (name) => syncedOffer(name) ?? checkedOffer(name);

/** Unter diesem Namen wird der Verlauf geladen. Eine ältere Erweiterung kennt nur alle Phasen eines Dopplers zusammen. */
const historyName = (name) => (state.phases ? name : marketName(name));

/** Auch ohne Verlauf ist über das günstigste Angebot schon ein heutiger Preis bekannt. */
function updateSeries(name) {
  const seriesOf = (one) => buildSeries(state.rawPrices[one], offerOf(one), toEur);
  let series = seriesOf(name);
  // Ohne Preis für diese Phase gilt der für alle zusammen, `general` steht für den Hinweis dazu.
  if (!series && marketName(name) !== name) {
    series = seriesOf(marketName(name));
    if (series) series.general = true;
  }
  if (series) state.prices[name] = series;
  else delete state.prices[name];
}

/** `name` kommt aus historyName. */
function fetchPrice(name) {
  if (!fetching.has(name)) {
    const load = async () => {
      const raw = await loadPrice(name, { offer: offerOf(name) });
      state.rawPrices[name] = raw;
      updateSeries(name);
      if (lacksPhase(name)) state.skins.filter((skin) => skin.name !== name && marketName(skin.name) === name).forEach((skin) => updateSeries(skin.name));
      await store.set({ [PRICE_KEY + name]: raw });
    };
    fetching.set(name, load().finally(() => fetching.delete(name)));
  }
  return fetching.get(name);
}

const hasFreshPrice = (name) => Boolean(state.rawPrices[name]) && isFresh(state.rawPrices[name]);

/** Wer einen Skin öffnet, sieht einen aktuellen Verlauf, auch wenn der eigentlich noch reichen würde. */
async function refreshPrice(skin) {
  const name = historyName(skin);
  // Kurse kommen sonst erst mit dem ersten Aktualisieren.
  if (!toEur) {
    const rates = await native.rates(RATES_SINCE);
    if (rates) {
      state.rates = { ...rates, ...state.rates };
      toEur = converter(state.rates);
      await store.set({ rates: state.rates });
    }
  }
  // Berechnet sind nur eigene Artikel. Ein Alarm kann auch zu einem anderen führen.
  if (!state.prices[skin]) {
    updateSeries(skin);
    refreshDetail();
  }
  if (hasFreshPrice(name)) return;
  try {
    await fetchPrice(name);
    updateSeries(skin);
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
  const missing = (name) => !state.hasHistory(name);
  const stale = ({ name, owned }) => isStale(state.rawPrices[historyName(name)], { offer: offerOf(historyName(name)), owned: owned > 0 });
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
  const queue = [...new Set([...skins, ...past].map(historyName))];
  if (!queue.length) return;
  pricing = true;
  state.priceError = null;
  $("price-progress").hidden = false;
  $("price-bar").max = queue.length;
  let done = 0;
  const showProgress = () => {
    $("price-text").textContent = t`Preisverläufe werden geladen: ${num(done)} von ${num(queue.length)}. Lass SkinLedger und den Browser so lange offen.`;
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
    state.priceError = `${known ? error.message : t`Fehler in SkinLedger: ${error.message}`} ${t`Was fehlt, wird beim nächsten Aktualisieren geladen.`}`;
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
    $("sync").textContent = t`Sucht Browser …`;
    $("source-status").replaceChildren(el("li", { className: "busy", textContent: t`Wartet auf die Browser-Erweiterung. Das dauert bis zu 40 Sekunden, der Browser muss offen sein.` }));
    $("source-status").hidden = false;
  }
  state.offline = !(await browserReady());
  if (!state.offline) await greeting;
  if (state.offline || browserStatus().tooOld) {
    syncing = false;
    $("sync").disabled = false;
    $("sync").textContent = t`Aktualisieren`;
    renderStatus();
    backupIfDue();
    return;
  }
  $("sync").textContent = t`Lädt …`;
  document.body.classList.add("stale");
  const names = Object.fromEntries([...SOURCES.map((s) => [s.id, s.name]), ["history", t`Inventarverlauf`], ["inventory", t`Inventar`]]);
  const lines = Object.fromEntries(Object.entries(names).map(([id, name]) => [id, el("li", { className: "busy", textContent: t`${name}: lädt …` })]));
  const done = (id, ok, skipped) => {
    lines[id].className = skipped ? "busy" : ok ? "ok" : "bad";
    lines[id].textContent = `${names[id]}: ${skipped ? t`übersprungen, nicht angemeldet` : ok ? "fertig" : t`nicht vollständig`}`;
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
        lines[id].textContent = `${names[id]}: ${total === null ? t`${num(n)} Einträge geladen …` : t`${num(n)} von ${num(total)} Einträgen geladen …`}`;
      };
      const unable = id === "csfloat" && !key && !state.floatLogin;
      state.ledger[id] = unable ? withoutLogin(state.ledger[id], OLD_FOR_LOGIN) : await syncSource(id, state.ledger[id], { key, onProgress });
      await store.set({ ledger: state.ledger });
      done(id, !state.ledger[id].error, state.ledger[id].note);
    }));
    const started = Date.now();
    state.history = await syncHistory(state.history, {
      onProgress: (n) => (lines.history.textContent = `${t`Inventarverlauf`}: ${t`${num(n)} Einträge geladen …`}`),
      onWait: () => (lines.history.textContent = t`Inventarverlauf: Steam bremst kurz, gleich geht es weiter …`),
      save: (part) => store.set({ history: { ...state.history, ...part } }),
    });
    await store.set({ history: state.history });
    done("history", !state.history.error);
    const traded = [...["market", "csfloat"].flatMap((id) => state.ledger[id]?.entries ?? []), ...state.manual].map((e) => marketName(e.name));
    state.inventory = await syncInventory(state.inventory, [...new Set([...traded, ...Object.keys(state.history.looks)])], { fallbackId: state.ledger.csfloat?.steamId });
    // Frühere Bestände werden vom Inventar aus zurückgerechnet. Das geht nur, wenn beide zusammenpassen.
    const together = state.history.syncedAt >= started && state.inventory.syncedAt >= started;
    if (together && (!state.inventory.protectedMissing || !state.history.stock)) {
      state.history.stock = { at: state.inventory.syncedAt, items: state.inventory.items.map(({ pieces, ...item }) => item) };
    }
    await store.set({ inventory: state.inventory, history: state.history });
    done("inventory", !state.inventory.error);
    try {
      const mine = { entries: state.manual.map((e) => ({ currency: e.currency, time: manualTime(e) })) };
      state.rates = await syncRates({ ...state.ledger, mine }, state.rates);
      state.ratesError = null;
    } catch (error) {
      state.ratesError = error.message;
    }
    await store.set({ rates: state.rates, schema: SCHEMA });
  } finally {
    await store.remove("syncing");
    syncing = false;
    $("sync").disabled = false;
    $("sync").textContent = t`Aktualisieren`;
    document.body.classList.remove("stale");
    rebuild();
    refreshDetail();
  }
  await loadPrices();
  backupIfDue();
}

/** Speichert die eigenen Einträge und zeigt sie gleich an. Scheitert das Speichern, bleibt der alte Stand. */
async function saveManual(list) {
  await store.set({ manual: list });
  state.manual = list;
  rebuild();
  refreshDetail();
  completeManual().catch(console.error);
}

/** Holt für eigene Einträge, was bis zum nächsten Aktualisieren fehlen würde: Angebote und Kurse, beides auch ohne Browser. */
async function completeManual() {
  if (syncing) return;
  const since = ratesMissing(state.manual, state.rates);
  const names = [...new Set(state.manual.flatMap((e) => [e.name, marketName(e.name)]))].filter((name) => !syncedOffer(name));
  const [rates, offers] = await Promise.all([since === null ? null : native.rates(since), names.length ? native.offers(names) : null]);
  if (syncing) return;
  const found = Object.keys(offers?.offers ?? {}).length > 0;
  if (rates) state.rates = { ...state.rates, ...rates };
  if (found) {
    const before = state.inventory ?? { items: null, error: null, protectedMissing: false, syncedAt: null };
    state.inventory = { ...before, floatPrices: { ...before.floatPrices, ...offers.offers } };
    await store.set({ inventory: state.inventory });
  }
  if (rates) await store.set({ rates: state.rates });
  if (rates || found) {
    rebuild();
    refreshDetail();
  }
  if (browserStatus().connected && !browserStatus().tooOld) await loadPrices({ onlyMissing: true });
}

/** Nach jeder Prüfung der Preise und jeder Änderung der Wunschliste. */
function showWishes() {
  state.wishes.forEach((wish) => updateSeries(wish.name));
  if (activeView() === "wunschliste") render();
  refreshDetail();
}

/** Ob jetzt von selbst aktualisiert werden soll. Das erste Laden bleibt dem Klick überlassen. */
async function isOld() {
  const key = await native.readKey();
  const { connected, tooOld } = browserStatus();
  const hasData = hasEntries(state.ledger) || state.inventory?.items?.length;
  // Nach dem Aufwachen fehlt oft noch das Netz. Der Versuch würde scheitern und den nächsten verzögern.
  if (syncing || !connected || tooOld || state.outdated || !hasData || !navigator.onLine) return false;
  return isDue({ now: Date.now(), days: state.autoSync, synced: wantedParts(state, SOURCES, key).map((part) => part?.syncedAt), tried: state.triedAt });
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
  $("key-access").open = Boolean($("key").value);
  $("settings").returnValue = "";
  $("settings").showModal();
});
$("settings-close").addEventListener("click", () => $("settings").close());
$("settings").addEventListener("close", async () => {
  if ($("settings").returnValue !== "save") return;
  await native.writeKey($("key").value.trim());
});
$("language").replaceChildren(...Object.entries(LANGUAGES).map(([value, [textContent]]) => el("option", { value, textContent, lang: value, selected: value === language })));
$("language").addEventListener("change", () => ($("language-save").hidden = $("language").value === language));
$("language-save").addEventListener("click", () => native.setLanguage($("language").value));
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
    $("wipe").textContent = t`Wirklich löschen?`;
    setTimeout(() => {
      delete $("wipe").dataset.armed;
      $("wipe").textContent = t`Gespeicherte Daten und Key löschen`;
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
  const incomplete = hasEntries(saved.ledger) && (saved.schema !== SCHEMA || !saved.history);
  if (saved.syncing || incomplete || await isOld()) sync();
  else if (!syncing) loadPrices({ onlyMissing: true }).then(backupIfDue);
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
    $("browser-text").textContent = connected ? t`Browser verbunden` : t`Browser nicht verbunden`;
    if (connected) state.offline = state.guide = false;
    else state.task = null;
    // Die Zahlen ändern sich dadurch nicht. Gezeichnet wird nur, wenn der Bereich eben noch verdeckt war.
    const covered = $(`view-${activeView()}`).hidden;
    if (renderFrame() && covered) render();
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
  initWorth(state, saved.world);
  initEntry(state, saveManual);
  initImport(state, saveManual);
  Object.assign(state, { ledger: saved.ledger ?? {}, manual: saved.manual ?? [], wishes: saved.wishes ?? [], rates: saved.rates ?? {}, inventory: saved.inventory ?? null, history: saved.history ?? null, mode: saved.mode ?? "spent", entriesView: saved.entriesView ?? "list" });
  if (state.ledger.csfloat?.error === KEY_MISSING) state.ledger.csfloat.error = null;
  for (const [key, raw] of Object.entries(saved)) {
    if (key.startsWith(PRICE_KEY)) state.rawPrices[key.slice(PRICE_KEY.length)] = raw;
  }
  // Reste älterer Versionen: Steam-Preise und der selbst geführte Bestand vor dem Inventarverlauf.
  await store.remove(...Object.keys(saved).filter((key) => key.startsWith("price:") || key === "stock"));
  Object.assign(state, { autoSync: saved.autoSync ?? DEFAULT_DAYS, triedAt: saved.triedAt ?? null });
  $("auto-sync").value = state.autoSync;
  initWishes(state, { openSkin: openByName, onChange: showWishes, getName: shownSkin });
  initAlerts(state, saved.alerts, { openSkin: openByName, onChange: render, onPrices: takePrices, onHidden: restChristmas });
  rebuild();
  watchBrowser();
  setInterval(syncIfOld, CHECK_EVERY_MS);
  const isBusy = () => syncing || pricing;
  initUpdate({ isBusy });
  initAutoBackup({ schema: SCHEMA, isBusy });
}

start();
