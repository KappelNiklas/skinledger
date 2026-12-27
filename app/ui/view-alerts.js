/** Preisalarme und große Sprünge: Felder im Skin, Übersicht in den Einstellungen und die stündliche Prüfung. */
import { locale, t } from "./lib/i18n.js";
import { goalText, checkAlerts, cleanList, describeHits, findAlert, latestRate, parsePrice, rearmAt, removeAlert, setAlert } from "./alerts.js";
import { JUMPS, LEAST, checkJumps, cleanJumps, describeJumps, noJumps, percent, recentJumps } from "./jumps.js";
import { SALE_FEE } from "./lib/csfloat.js";
import { hasPhase, lacksPhase } from "./lib/phases.js";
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
const saved = { list: [], background: true, told: false, checkedAt: null, offers: {}, rates: {}, jumps: noJumps() };
let state;
let options;
/** Skin, der gerade im Fenster steht. */
let current = null;
let checking = Promise.resolve();
let failed = 0;
let timer = 0;

const save = () => store.set({ alerts: { ...saved } });
const rateNow = () => latestRate(state.rates, saved.rates);
/** Gibt es etwas zu prüfen? Daran hängen auch der Betrieb im Hintergrund und der Start mit Windows. */
const isActive = () => saved.list.length > 0 || saved.jumps.share > 0;
/** Wünsche ohne Zielpreis brauchen nur Preise, solange das Fenster offen ist. Melden müssen sie nichts. */
const wished = () => state.wishes.map((wish) => wish.name);
const owned = () => (state.items ?? []).filter((item) => item.count > 0).map((item) => item.name);
const isOld = (rate, days) => !rate || Date.now() - Date.parse(rate.day) > days * DAY;
const forms = () => document.querySelectorAll("#skin-alerts form");

/** Angebot der letzten Prüfung in US-Cent. Bekannt ist es nur bei Artikeln mit Alarm und auf der Wunschliste. */
export const checkedOffer = (name) => saved.offers[name];

/** Günstigstes Angebot in Euro-Cent aus der letzten Prüfung oder dem letzten Aktualisieren: { price, at }. */
export function offerNow(name) {
  const rate = rateNow();
  const [best] = [[saved.offers[name], saved.checkedAt], [state.inventory?.floatPrices?.[name], state.inventory?.syncedAt]]
    .filter(([usd]) => usd > 0).sort((a, b) => b[1] - a[1]);
  return rate && best ? { price: Math.round(best[0] / rate.value), at: best[1] } : null;
}

export function timeText(at) {
  const date = new Date(at);
  const time = date.toLocaleTimeString(locale, { timeStyle: "short" });
  return date.toDateString() === new Date().toDateString() ? t`heute um ${time} Uhr` : t`am ${formatDay(date)} um ${time} Uhr`;
}

// ---------- Prüfen

function report(hits, just) {
  // Wer den Alarm gerade erst setzt, liest im Fenster, dass er schon erreicht ist.
  const isSeen = just?.shown || ($("skin").open && current === just?.name);
  const news = hits.filter((hit) => !(isSeen && just.name === hit.name && just.side === hit.side));
  if (!news.length) return;
  const note = describeHits(news, eur);
  const doppler = news.some((hit) => lacksPhase(hit.name)) ? `\n${t`Doppler ohne Phase im Namen: Preis der günstigsten Phase.`}` : "";
  native.notify({ ...note, body: note.body + doppler });
}

async function runCheck(fresh, just) {
  clearTimeout(timer);
  if (!isActive() && !state.wishes.length) return;
  // Wer die Sprünge währenddessen einschaltet, ist bei der nächsten Prüfung dabei.
  // Doppler zählen bei Sprüngen nicht mit, siehe jumps.js. Ihre Phasen kosteten nur einen weiteren Abruf.
  const mine = saved.jumps.share ? owned().filter((name) => !hasPhase(name)) : [];
  try {
    const result = await native.offers([...new Set([...saved.list.map((a) => a.name), ...wished(), ...mine])], fresh);
    if (isOld(rateNow(), RATE_DAYS)) saved.rates = (await native.rates()) ?? saved.rates;
    const rate = rateNow();
    if (!result || isOld(rate, RATE_DAYS_MOST)) {
      failed++;
      return;
    }
    failed = 0;
    const prices = Object.fromEntries(Object.entries(result.offers).map(([name, usd]) => [name, Math.round(usd / rate.value)]));
    const { list, hits } = checkAlerts(saved.list, prices);
    const watched = new Set([...list.map((a) => a.name), ...wished()]);
    Object.assign(saved, { list, offers: Object.fromEntries(Object.entries(result.offers).filter(([name]) => watched.has(name))), checkedAt: result.at });
    let jumped = [];
    // Ohne geladenes Inventar bleibt der Stand, wie er war.
    if (saved.jumps.share && mine.length) {
      const checked = checkJumps(saved.jumps, { owned: mine, prices: result.offers, rate: rate.value, now: result.at, alerted: hits.map((hit) => hit.name) });
      saved.jumps = checked.jumps;
      jumped = checked.hits;
    }
    // Erst speichern: Nach einem Absturz soll dieselbe Meldung nicht noch einmal kommen.
    await save();
    report(hits, just);
    if (jumped.length) native.notify(describeJumps(jumped, (usd) => eur(usd / rate.value)));
    options.onPrices();
  } finally {
    // Nach einem Fehlschlag in 1, 2, 4 … Minuten wieder, höchstens nach einer Stunde.
    timer = setTimeout(check, failed ? Math.min(HOUR, MINUTE * 2 ** (failed - 1)) : HOUR);
    refresh();
  }
}

/**
 * Eine Prüfung nach der anderen. `fresh` lädt die Preise auch, wenn sie erst ein paar Minuten alt sind. `just` ist
 * der eben gesetzte Alarm, `shown` darin heißt, dass seine Stelle zu sehen ist.
 */
export function check({ fresh = false, just = null } = {}) {
  checking = checking.then(() => runCheck(fresh, just)).catch(console.error);
  return checking;
}

const reportBackground = () => native.background(saved.background && isActive(), saved.checkedAt);

// ---------- Anzeige

/** Glocke auf der Karte eines Skins, sonst nichts. */
export function alertMark(name) {
  const mine = saved.list.filter((a) => a.name === name);
  if (!mine.length) return [];
  const mark = el("span", { className: "alert-mark", title: t`Preisalarm ${mine.map((alert) => goalText(alert, eur)).join(t` und `)}` });
  mark.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16.500V11a6 6 0 0 1 12 0v5.500l1.500 2h-15zM10 21h4"/></svg>';
  mark.append(el("span", { className: "sr", textContent: t`Preisalarm` }));
  return [mark];
}

function noteText(alert) {
  const above = alert.side === "above";
  if (alert.armed) {
    return above ? t`Du bekommst eine Meldung, sobald der Preis ${eur(alert.target)} oder mehr erreicht.`
      : t`Du bekommst eine Meldung, sobald der Preis ${eur(alert.target)} oder weniger erreicht.`;
  }
  return above ? t`Schon erreicht. Gemeldet wird erst, wenn der Preis auf ${eur(rearmAt(alert))} fällt und danach wieder steigt.`
    : t`Schon erreicht. Gemeldet wird erst, wenn der Preis auf ${eur(rearmAt(alert))} steigt und danach wieder fällt.`;
}

function renderForms() {
  if (current === null) return;
  const offer = offerNow(current);
  const text = offer ? lacksPhase(current) ? t`Günstigstes Angebot aller Phasen: ${eur(offer.price)}` : t`Günstigstes Angebot: ${eur(offer.price)}` : t`Gerade ist kein Angebot bekannt.`;
  $("alert-offer").textContent = text + (offer?.at && Date.now() - offer.at > DAY ? t` (Stand ${formatDay(new Date(offer.at))})` : "");
  for (const form of forms()) {
    const alert = findAlert(saved.list, current, form.dataset.side);
    const note = form.querySelector(".hint");
    form.querySelector("button:not(.quiet)").textContent = alert ? t`Ändern` : t`Setzen`;
    form.querySelector(".quiet").hidden = !alert;
    if (!form.classList.contains("wrong")) note.textContent = alert ? noteText(alert) : "";
  }
}

/** Setzt die Felder auf den gespeicherten Stand. Beim Neuzeichnen bleibt sonst stehen, was gerade getippt wird. */
function fillForm(form) {
  const alert = findAlert(saved.list, current, form.dataset.side);
  const input = form.querySelector("input");
  input.value = alert ? (alert.target / 100).toLocaleString(locale, { minimumFractionDigits: 2 }) : "";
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

function skinLink(name) {
  const link = el("button", { type: "button", className: "link", textContent: name });
  link.addEventListener("click", () => {
    $("settings").close();
    options.openSkin(name);
  });
  return link;
}

function renderJumps() {
  const { share, items } = saved.jumps;
  const rate = rateNow();
  const rows = rate ? recentJumps(saved.jumps, Date.now()) : [];
  $("jump-share").value = share;
  $("jump-list").replaceChildren(...rows.map((jump) => el("li", {}, el("div", {}, skinLink(jump.name),
    el("small", { textContent: `${jump.side === "up" ? t`${percent(jump)} % gestiegen` : t`${percent(jump)} % gefallen`}: ${t`${eur(jump.to / rate.value)} statt ${eur(jump.from / rate.value)}`}, ${timeText(jump.at)}` })))));
  $("jump-list").hidden = !rows.length;
  $("jump-note").hidden = !share;
  $("jump-note").textContent = !owned().length ? t`Dafür fehlt noch dein Inventar. Klicke auf „Aktualisieren“.`
    : rows.length ? t`In den letzten 7 Tagen gemeldet:`
    : Object.keys(items).length ? t`In den letzten 7 Tagen gab es keinen großen Sprung.` : t`Die Preise werden ab jetzt gesammelt. Die erste Meldung kommt frühestens morgen.`;
}

function renderOverview() {
  const { list } = saved;
  $("alert-list").replaceChildren(...[...list].sort((a, b) => a.name.localeCompare(b.name, locale) || b.side.localeCompare(a.side)).map((alert) => {
    const offer = offerNow(alert.name);
    const remove = el("button", { type: "button", className: "quiet", textContent: t`Entfernen`, ariaLabel: t`Preisalarm ${goalText(alert, eur)} für ${alert.name} entfernen` });
    remove.addEventListener("click", () => {
      drop(alert.name, alert.side);
      // Der Knopf ist danach weg, der Fokus soll es nicht sein.
      ($("alert-list").querySelector(".quiet") ?? $("background")).focus();
    });
    const now = offer ? t`, jetzt ${eur(offer.price)}` : t`, gerade kein Angebot bekannt`;
    return el("li", {}, el("div", {}, skinLink(alert.name), el("small", { textContent: `${goalText(alert, eur)}${now}${lacksPhase(alert.name) ? t` (günstigste Phase)` : ""}${alert.armed ? "" : t`, schon erreicht`}` })), remove);
  }));
  $("alert-list").hidden = !list.length;
  $("alert-check").hidden = !isActive();
  const last = saved.checkedAt ? t`Zuletzt geprüft: ${timeText(saved.checkedAt)}.` : t`Noch nicht geprüft.`;
  $("alert-checked").textContent = [
    list.length ? "" : t`Du hast noch keinen Preisalarm. Öffne einen Skin oder setze einen Wunsch auf die Wunschliste, dort legst du einen an.`,
    isActive() ? last : "",
    isActive() && failed ? t`Der letzte Versuch hat nicht geklappt, der nächste kommt von selbst.` : "",
  ].filter(Boolean).join(" ");
  renderJumps();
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

/** Zielpreis der Wunschliste: der Alarm „unter“ oder undefined. */
export const goalOf = (name) => findAlert(saved.list, name, "below");
export const setGoal = (name, target) => put(name, "below", target);
/** Liefert den entfernten Alarm für restoreGoal. */
export function removeGoal(name) {
  const goal = goalOf(name);
  if (goal) drop(name, "below");
  return goal;
}
export function restoreGoal(goal) {
  replaceOne(goal, [...removeAlert(saved.list, goal.name, goal.side), goal]);
}

const put = (name, side, target) => replaceOne({ name, side }, setAlert(saved.list, { name, side, target }, offerNow(name)?.price ?? null));

/** Übernimmt eine Liste, in der sich dieser eine Alarm geändert hat. */
function replaceOne({ name, side }, list) {
  saved.list = list;
  forms().forEach((form) => name === current && form.dataset.side === side && fillForm(form));
  changed();
}

function submit(form) {
  const { side } = form.dataset;
  const target = parsePrice(form.querySelector("input").value);
  mark(form, target === null);
  if (target === null) {
    form.querySelector(".hint").textContent = t`Gib einen Preis ein, zum Beispiel 35,50.`;
    form.querySelector("input").focus();
    return;
  }
  put(current, side, target);
  check({ just: { name: current, side } });
}

/**
 * `openSkin` zeigt einen Artikel, `onChange` zeichnet die Seite neu, `onPrices` folgt auf jede Prüfung mit neuen
 * Preisen, `onHidden` erfährt, ob das Fenster versteckt ist.
 */
export async function initAlerts(shared, stored, hooks) {
  state = shared;
  options = hooks;
  for (const key of Object.keys(saved)) saved[key] = stored?.[key] ?? saved[key];
  saved.list = cleanList(saved.list);
  saved.jumps = cleanJumps(saved.jumps);
  $("alert-hint").textContent = t`Verglichen wird mit dem günstigsten Angebot auf CSFloat. Ein Verkauf bringt etwas weniger, davon gehen ${shareText(SALE_FEE)} Gebühr ab.`;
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
    $("alert-checked").textContent = t`Preise werden geprüft …`;
    await check({ fresh: true });
    $("alert-check").disabled = false;
  });
  $("jump-hint").textContent = t`Für Artikel in deinem Bestand ab ${eur(LEAST)}, verglichen mit dem günstigsten Angebot vor einer Woche. Gemeldet wird, wenn die nächste Prüfung den Sprung bestätigt, je Artikel und Richtung einmal pro Woche. Doppler sind nicht dabei.`;
  $("jump-share").addEventListener("change", () => {
    const share = Number($("jump-share").value);
    // Ein- und Ausschalten beginnt von vorn, sonst käme eine Meldung aus altem Stand.
    saved.jumps = share && saved.jumps.share ? { ...saved.jumps, share } : noJumps(share);
    refresh();
    save().catch(console.error);
    if (share) check();
  });
  $("background").addEventListener("change", () => {
    saved.background = $("background").checked;
    reportBackground();
    save().catch(console.error);
  });

  native.onCheck((fresh) => check({ fresh }));
  native.onOpen((name) => {
    if (name && name !== JUMPS) return options.openSkin(name);
    // Mehrere auf einmal: Die Übersicht nennt alle.
    const place = $(name === JUMPS ? "jumps" : "alerts");
    if ($("settings").open) return place.scrollIntoView();
    $("settings").addEventListener("toggle", () => place.scrollIntoView(), { once: true });
    $("open-settings").click();
  });
  native.onHidden((hidden) => {
    options.onHidden(hidden);
    if (!hidden || saved.told) return;
    saved.told = true;
    save().catch(console.error);
    native.notify({ title: t`SkinLedger läuft weiter`, body: t`Es prüft weiter die Preise. Du findest es unten rechts neben der Uhr.`, open: "" });
  });
  if (await native.hidden()) options.onHidden(true);
  refresh();
  check();
}
