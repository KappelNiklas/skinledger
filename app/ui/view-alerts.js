/** Preisalarme: Felder im Skin, Übersicht in den Einstellungen und die stündliche Prüfung. */
import { SIDES, checkAlerts, cleanList, describeHits, findAlert, latestRate, parsePrice, rearmAt, removeAlert, setAlert } from "./alerts.js";
import { SALE_FEE } from "./lib/csfloat.js";
import { $, el, eur, formatDay, shareText } from "./lib/ui.js";
import { store } from "./store.js";

const MINUTE = 60000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Über Ostern liegen fast sechs Tage zwischen zwei Kursen der EZB. */
const RATE_DAYS = 6;
/** Scheitert der Abruf neuer Kurse, tut es so lange auch der alte. */
const RATE_DAYS_MOST = 30;

/** So gespeichert. Angebote in US-Cent und Kurse sind die der letzten Prüfung. */
const saved = { list: [], background: true, told: false, checkedAt: null, offers: {}, rates: {} };
let state;
let options;
/** Skin, der gerade im Fenster steht. */
let current = null;
let checking = Promise.resolve();
let failed = 0;
let timer = 0;

const save = () => store.set({ alerts: { ...saved } });
const rateNow = () => latestRate(state.rates, saved.rates);
const isOld = (rate, days) => !rate || Date.now() - Date.parse(rate.day) > days * DAY;
const forms = () => document.querySelectorAll("#skin-alerts form");

/** Günstigstes Angebot in Euro-Cent aus der letzten Prüfung oder dem letzten Aktualisieren: { price, at }. */
function offerNow(name) {
  const rate = rateNow();
  const [best] = [[saved.offers[name], saved.checkedAt], [state.inventory?.floatPrices?.[name], state.inventory?.syncedAt]]
    .filter(([usd]) => usd > 0).sort((a, b) => b[1] - a[1]);
  return rate && best ? { price: Math.round(best[0] / rate.value), at: best[1] } : null;
}

function timeText(at) {
  const date = new Date(at);
  const day = date.toDateString() === new Date().toDateString() ? "heute" : `am ${formatDay(date)}`;
  return `${day} um ${date.toLocaleTimeString("de-DE", { timeStyle: "short" })} Uhr`;
}

// ---------- Prüfen

function report(hits, just) {
  // Wer den Alarm gerade erst setzt, liest im Fenster, dass er schon erreicht ist.
  const news = hits.filter((hit) => !(just && $("skin").open && current === hit.name && just.name === hit.name && just.side === hit.side));
  if (news.length) native.notify(describeHits(news, eur));
}

async function runCheck(fresh, just) {
  clearTimeout(timer);
  if (!saved.list.length) return;
  try {
    const result = await native.offers([...new Set(saved.list.map((a) => a.name))], fresh);
    if (isOld(rateNow(), RATE_DAYS)) saved.rates = (await native.rates()) ?? saved.rates;
    const rate = rateNow();
    if (!result || isOld(rate, RATE_DAYS_MOST)) {
      failed++;
      return;
    }
    failed = 0;
    const prices = Object.fromEntries(Object.entries(result.offers).map(([name, usd]) => [name, Math.round(usd / rate.value)]));
    const { list, hits } = checkAlerts(saved.list, prices);
    Object.assign(saved, { list, offers: result.offers, checkedAt: result.at });
    // Erst speichern: Nach einem Absturz soll dieselbe Meldung nicht noch einmal kommen.
    await save();
    report(hits, just);
  } finally {
    // Nach einem Fehlschlag in 1, 2, 4 … Minuten wieder, höchstens nach einer Stunde.
    timer = setTimeout(check, failed ? Math.min(HOUR, MINUTE * 2 ** (failed - 1)) : HOUR);
    refresh();
  }
}

/** Eine Prüfung nach der anderen. `fresh` lädt die Preise auch, wenn sie erst ein paar Minuten alt sind. */
function check({ fresh = false, just = null } = {}) {
  checking = checking.then(() => runCheck(fresh, just)).catch(console.error);
  return checking;
}

const reportBackground = () => native.background(saved.background && saved.list.length > 0, saved.checkedAt);

// ---------- Anzeige

/** Glocke auf der Karte eines Skins, sonst nichts. */
export function alertMark(name) {
  const mine = saved.list.filter((a) => a.name === name);
  if (!mine.length) return [];
  const mark = el("span", { className: "alert-mark", title: `Preisalarm ${mine.map(goalText).join(" und ")}` });
  mark.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16.500V11a6 6 0 0 1 12 0v5.500l1.500 2h-15zM10 21h4"/></svg>';
  mark.append(el("span", { className: "sr", textContent: "Preisalarm" }));
  return [mark];
}

const goalText = ({ side, target }) => `${SIDES[side]} ${eur(target)}`;

function noteText(alert) {
  if (alert.armed) return `Du bekommst eine Meldung, sobald der Preis ${eur(alert.target)} oder ${alert.side === "above" ? "mehr" : "weniger"} erreicht.`;
  const [back, again] = alert.side === "above" ? ["fällt", "steigt"] : ["steigt", "fällt"];
  return `Schon erreicht. Gemeldet wird erst, wenn der Preis auf ${eur(rearmAt(alert))} ${back} und danach wieder ${again}.`;
}

function renderForms() {
  if (current === null) return;
  const offer = offerNow(current);
  const text = offer ? `Günstigstes Angebot: ${eur(offer.price)}` : "Gerade ist kein Angebot bekannt.";
  $("alert-offer").textContent = text + (offer?.at && Date.now() - offer.at > DAY ? ` (Stand ${formatDay(new Date(offer.at))})` : "");
  for (const form of forms()) {
    const alert = findAlert(saved.list, current, form.dataset.side);
    const note = form.querySelector(".hint");
    form.querySelector("button:not(.quiet)").textContent = alert ? "Ändern" : "Setzen";
    form.querySelector(".quiet").hidden = !alert;
    if (!form.classList.contains("wrong")) note.textContent = alert ? noteText(alert) : "";
  }
}

/** Setzt die Felder auf den gespeicherten Stand. Beim Neuzeichnen bleibt sonst stehen, was gerade getippt wird. */
function fillForm(form) {
  const alert = findAlert(saved.list, current, form.dataset.side);
  const input = form.querySelector("input");
  input.value = alert ? (alert.target / 100).toLocaleString("de-DE", { minimumFractionDigits: 2 }) : "";
  mark(form, false);
}

function mark(form, wrong) {
  form.classList.toggle("wrong", wrong);
  form.querySelector("input").ariaInvalid = wrong ? "true" : null;
}

/** Alarmfelder für den geöffneten Skin. */
export function showAlerts(name) {
  if (name !== current) {
    current = name;
    forms().forEach(fillForm);
  }
  renderForms();
}

function renderOverview() {
  const { list } = saved;
  $("alert-list").replaceChildren(...[...list].sort((a, b) => a.name.localeCompare(b.name, "de") || b.side.localeCompare(a.side)).map((alert) => {
    const offer = offerNow(alert.name);
    const open = el("button", { type: "button", className: "link", textContent: alert.name });
    open.addEventListener("click", () => {
      $("settings").close();
      options.openSkin(alert.name);
    });
    const remove = el("button", { type: "button", className: "quiet", textContent: "Entfernen", ariaLabel: `Preisalarm ${goalText(alert)} für ${alert.name} entfernen` });
    remove.addEventListener("click", () => {
      drop(alert.name, alert.side);
      // Der Knopf ist danach weg, der Fokus soll es nicht sein.
      ($("alert-list").querySelector(".quiet") ?? $("background")).focus();
    });
    const now = offer ? `, jetzt ${eur(offer.price)}` : ", gerade kein Angebot bekannt";
    return el("li", {}, el("div", {}, open, el("small", { textContent: `${goalText(alert)}${now}${alert.armed ? "" : ", schon erreicht"}` })), remove);
  }));
  $("alert-list").hidden = $("alert-check").hidden = !list.length;
  const last = saved.checkedAt ? `Zuletzt geprüft: ${timeText(saved.checkedAt)}.` : "Noch nicht geprüft.";
  $("alert-checked").textContent = !list.length ? "Du hast noch keinen Preisalarm. Öffne einen Skin, dort legst du einen an."
    : failed ? `${last} Der letzte Versuch hat nicht geklappt, der nächste kommt von selbst.` : last;
  $("background").checked = saved.background;
}

function refresh() {
  renderForms();
  renderOverview();
  reportBackground();
}

// ---------- Ändern

function changed() {
  refresh();
  options.onChange();
  return save().catch(console.error);
}

function drop(name, side) {
  saved.list = removeAlert(saved.list, name, side);
  // Im anderen Feld kann gerade etwas getippt sein.
  forms().forEach((form) => form.dataset.side === side && fillForm(form));
  changed();
}

function submit(form) {
  const { side } = form.dataset;
  const target = parsePrice(form.querySelector("input").value);
  mark(form, target === null);
  if (target === null) {
    form.querySelector(".hint").textContent = "Gib einen Preis ein, zum Beispiel 35,50.";
    form.querySelector("input").focus();
    return;
  }
  saved.list = setAlert(saved.list, { name: current, side, target }, offerNow(current)?.price ?? null);
  fillForm(form);
  changed();
  check({ just: { name: current, side } });
}

/** `openSkin` zeigt einen Artikel, `onChange` zeichnet die Seite neu, `onHidden` erfährt, ob das Fenster versteckt ist. */
export async function initAlerts(shared, stored, hooks) {
  state = shared;
  options = hooks;
  for (const key of Object.keys(saved)) saved[key] = stored?.[key] ?? saved[key];
  saved.list = cleanList(saved.list);
  $("alert-hint").textContent = `Verglichen wird mit dem günstigsten Angebot auf CSFloat. Ein Verkauf bringt etwas weniger, davon gehen ${shareText(SALE_FEE)} Gebühr ab.`;
  for (const form of forms()) {
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      submit(form);
    });
    form.querySelector(".quiet").addEventListener("click", () => {
      drop(current, form.dataset.side);
      form.querySelector("input").focus();
    });
  }
  $("skin").addEventListener("close", () => (current = null));
  $("open-settings").addEventListener("click", renderOverview);
  $("alert-check").addEventListener("click", async () => {
    $("alert-check").disabled = true;
    $("alert-checked").textContent = "Preise werden geprüft …";
    await check({ fresh: true });
    $("alert-check").disabled = false;
  });
  $("background").addEventListener("change", () => {
    saved.background = $("background").checked;
    reportBackground();
    save().catch(console.error);
  });

  native.onCheck((fresh) => check({ fresh }));
  native.onOpen((name) => {
    if (name) return options.openSkin(name);
    // Mehrere auf einmal: Die Übersicht nennt alle.
    if ($("settings").open) return $("alerts").scrollIntoView();
    $("settings").addEventListener("toggle", () => $("alerts").scrollIntoView(), { once: true });
    $("open-settings").click();
  });
  native.onHidden((hidden) => {
    options.onHidden(hidden);
    if (!hidden || saved.told) return;
    saved.told = true;
    save().catch(console.error);
    native.notify({ title: "SkinLedger läuft weiter", body: "Es prüft deine Preisalarme. Du findest es unten rechts neben der Uhr.", open: "" });
  });
  if (await native.hidden()) options.onHidden(true);
  refresh();
  check();
}
