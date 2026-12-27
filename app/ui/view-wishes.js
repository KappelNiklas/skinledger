/** Wunschliste: Skins, die noch fehlen, mit heutigem Preis und Zielpreis. Gerechnet wird in wishes.js, gemeldet in view-alerts.js. */
import { t } from "./lib/i18n.js";
import { cardName, showCards, showText } from "./lib/cards.js";
import { sparkline } from "./lib/chart.js";
import { symbolOf } from "./lib/item-look.js";
import { hasPhase, lacksPhase, marketName } from "./lib/phases.js";
import { priceAt, today } from "./lib/prices.js";
import { sampleDays } from "./lib/portfolio.js";
import { PRICE, resultText } from "./lib/result.js";
import { searcher } from "./lib/search.js";
import { $, el, eur, formatDay, itemImage, num, signed } from "./lib/ui.js";
import { parsePrice } from "./alerts.js";
import { collectNames, hasNames, loadNames } from "./item-names.js";
import { bestNames } from "./manual.js";
import { store } from "./store.js";
import { initSuggest } from "./suggest.js";
import { check, goalOf, offerNow, removeGoal, restoreGoal, setGoal, timeText } from "./view-alerts.js";
import { changeSince, findWish, fulfilled, keepWish, makeWish, removeWish, withStart } from "./wishes.js";

const UNDO_MS = 12000;
/** So viele Tage zeigt die kleine Linie auf der Karte, sobald der Verlauf einmal geladen ist. */
const LINE_DAYS = 365;

let state;
let options;
let known = { names: [], findName: () => null };
/** Artikel, für den gerade der erste Preis geladen wird. */
let waiting = null;
/** Zuletzt entfernt: { wish, place, goal }. */
let removed = null;
let timer = 0;
let looking = false;

export const wishOf = (name) => findWish(state.wishes, name);
/** Ein Wunsch ohne Phase ist mit jeder Phase erfüllt, umgekehrt zählt ein Doppler unbekannter Phase nicht. */
const mine = (name) => state.skins.filter((skin) => skin.name === name || marketName(skin.name) === name);
const ownedOf = (name) => mine(name).reduce((sum, skin) => sum + skin.owned, 0);

/** Zeigt den neuen Stand gleich an. Scheitert das Speichern, steht das im Protokoll und die Liste gilt bis zum Schließen. */
function change(list) {
  state.wishes = list;
  options.onChange();
  return store.set({ wishes: list }).catch(console.error);
}

// ---------- Hinzufügen und Entfernen

const readNames = () => (known = collectNames(state));

function say(field, text = "", wrong = false) {
  $(`wish-${field}`).ariaInvalid = wrong ? "true" : null;
  $(`wish-${field}-note`).textContent = text;
  $(`wish-${field}-note`).classList.toggle("bad", wrong);
}

/** Bild und Farbe, falls der Artikel schon einmal da war. */
function knownLook(name) {
  const look = state.looks[name] ?? state.skins.find((skin) => skin.name === name);
  return look?.icon ? { icon: look.icon, color: look.color ?? null } : {};
}

function add(name) {
  forget();
  change([...state.wishes, { ...makeWish(name, mine(name)), ...knownLook(name) }]);
  findImages().catch(console.error);
}

/** Lädt den Preis zum neuen Wunsch. Die Liste ist meist schon da, dann geht es sofort. */
async function price(name, just) {
  waiting = name;
  renderWishes();
  try {
    await check({ just });
  } finally {
    if (waiting === name) waiting = null;
    renderWishes();
  }
}

async function submit() {
  say("name");
  say("goal");
  if (await loadNames()) readNames();
  const typed = $("wish-name").value.trim();
  const name = known.findName(typed);
  const wrong = !typed ? t`Gib einen Artikel an.`
    : name ? "" : hasNames() ? t`Diesen Artikel gibt es bei CSFloat nicht. Wähle ihn aus den Vorschlägen.` : t`Die Liste der Artikel ist gerade nicht erreichbar. Versuche es später noch einmal.`;
  if (wrong) {
    say("name", wrong, true);
    return $("wish-name").focus();
  }
  const goal = $("wish-goal").value.trim() ? parsePrice($("wish-goal").value) : undefined;
  if (goal === null) {
    say("goal", t`Gib einen Preis ein, zum Beispiel 35,50.`, true);
    return $("wish-goal").focus();
  }
  const isNew = !wishOf(name);
  if (isNew) add(name);
  if (goal) setGoal(name, goal);
  const owned = ownedOf(name);
  say("name", !isNew ? t`Steht schon auf der Liste.${goal ? t` Der Zielpreis ist geändert.` : ""}` : t`Hinzugefügt.${owned ? t` Davon hast du schon ${num(owned)}.` : ""}`);
  $("wish-name").value = $("wish-goal").value = "";
  $("wish-name").focus();
  if (isNew || goal) price(name, goal ? { name, side: "below", shown: true } : null);
}

/** Der Zielpreis geht mit, ein Alarm „über“ bleibt. Beides lässt sich kurz zurückholen. */
function remove(name) {
  const place = state.wishes.findIndex((wish) => wish.name === name);
  if (place < 0) return;
  const wish = state.wishes[place];
  removed = { wish, place, goal: removeGoal(name) };
  say("name");
  change(removeWish(state.wishes, name));
  $("wish-undo-text").textContent = t`${name} steht nicht mehr auf der Wunschliste.`;
  $("wish-undo").hidden = false;
  clearTimeout(timer);
  timer = setTimeout(forget, UNDO_MS);
}

function forget() {
  clearTimeout(timer);
  removed = null;
  $("wish-undo").hidden = true;
}

function undo() {
  const { wish, place, goal } = removed;
  forget();
  if (!wishOf(wish.name)) change(state.wishes.toSpliced(place, 0, wish));
  if (goal) restoreGoal(goal);
}

/** Sucht fehlende Bilder nacheinander. Antwortet Steam nicht, geht es beim nächsten Start weiter. */
async function findImages() {
  if (looking) return;
  looking = true;
  try {
    // Steam zeigt für alle Phasen dasselbe Bild, bei einem Ruby wäre es das falsche.
    const next = () => state.wishes.find((wish) => wish.icon === undefined && !hasPhase(wish.name));
    for (let wish = next(); wish; wish = next()) {
      const found = await native.itemImage(wish.name);
      if (!found) return;
      if (wishOf(wish.name)) await change(state.wishes.map((one) => (one.name === wish.name ? { ...one, icon: found.icon } : one)));
    }
  } finally {
    looking = false;
  }
}

// ---------- Anzeige

function gainLine(wish, now, got) {
  if (got) {
    return el("span", { className: "gain flat", textContent: got.buy ? t`Gekauft am ${formatDay(got.buy.date)} für ${eur(got.buy.eur)}` : t`Liegt jetzt in deinem Bestand` });
  }
  const moved = changeSince(wish, now);
  if (!moved) return el("span", { className: "gain flat", textContent: now === null ? t`Noch kein Vergleich möglich` : t`Preis unverändert` });
  // Wer kaufen will, freut sich über einen fallenden Preis.
  const tone = moved.diff < 0 ? "up" : moved.diff > 0 ? "down" : "flat";
  return el("span", { className: `gain ${tone}` }, el("span", { textContent: resultText(moved.diff, moved.ratio, PRICE) }), ...(moved.diff ? [el("span", { textContent: signed(moved.diff) })] : []));
}

const pair = (label, value) => el("span", {}, el("small", { textContent: label }), " ", el("b", { textContent: value }));

function wishCard(wish, got) {
  const { name } = wish;
  const now = offerNow(name)?.price ?? null;
  const goal = goalOf(name)?.target ?? null;
  const series = state.prices[name];
  const line = series?.d.length > 1 ? sampleDays(today() - LINE_DAYS, today(), 60).map((day) => priceAt(series, day)) : [];
  const look = { icon: wish.icon, color: wish.color, ...knownLook(name) };
  const badge = got ? ["owned", t`Hast du jetzt`] : goal !== null && now !== null && now <= goal ? ["owned", t`Ziel erreicht`] : null;
  const card = el("button", { type: "button", className: "card" },
    itemImage(look.icon, 256, look.color, symbolOf(name)),
    ...(badge ? [el("span", { className: `badge ${badge[0]}`, textContent: badge[1] })] : []),
    cardName(name),
    ...(line.length ? [sparkline(line)] : []),
    el("span", { className: "pairs" }, pair(t`Beim Hinzufügen`, wish.start === null ? "–" : eur(wish.start)),
      pair(lacksPhase(name) ? t`Günstigste Phase` : t`Heute ab`, now !== null ? eur(now) : waiting === name ? t`lädt …` : t`kein Angebot`)),
    el("span", { className: "wish-goal" }, el("small", { textContent: t`Zielpreis` }), " ", el("b", { textContent: goal === null ? "–" : eur(goal) })),
    gainLine(wish, now, got));
  card.addEventListener("click", () => options.openSkin(name));
  const button = (textContent, className, onClick, ariaLabel) => {
    const made = el("button", { type: "button", className, textContent, ariaLabel });
    made.addEventListener("click", () => {
      onClick();
      // Der Knopf ist danach weg, der Fokus soll es nicht sein.
      ($("wish-undo").hidden ? $("wish-name") : $("wish-undo-button")).focus({ preventScroll: true });
    });
    return made;
  };
  return el("li", {}, card, ...(got ? [el("div", { className: "row" },
    button(t`Von der Liste nehmen`, "", () => remove(name), t`${name} von der Wunschliste nehmen`),
    button(t`Behalten`, "quiet", () => change(state.wishes.map((one) => (one.name === name ? keepWish(one, mine(name)) : one))), t`${name} auf der Wunschliste behalten`))]
    : [button("✕", "quiet wish-remove", () => remove(name), t`${name} von der Wunschliste nehmen`)]));
}

export function renderWishes() {
  if ($("view-wunschliste").hidden) return;
  const rows = state.wishes.map((wish) => ({ wish, got: fulfilled(wish, mine(wish.name)) }))
    .sort((a, b) => Boolean(b.got) - Boolean(a.got) || b.wish.at - a.wish.at);
  $("wish-empty").hidden = rows.length > 0;
  showCards($("wish-list"), rows.map(({ wish, got }) => wishCard(wish, got)));
  const times = rows.map(({ wish }) => offerNow(wish.name)?.at).filter(Boolean);
  showText($("wish-summary"), times.length ? t`„Heute ab“ ist das günstigste Angebot auf CSFloat, Stand ${timeText(Math.min(...times))}. Ein Klick auf eine Karte zeigt den Preisverlauf.` : "");
}

/** Knopf im Fenster eines Skins. Was schon da ist, muss niemand mehr wünschen. */
export function showWish(name) {
  const isWished = Boolean(wishOf(name));
  $("skin-wish").hidden = !isWished && ownedOf(name) > 0;
  $("skin-wish").textContent = isWished ? t`Von der Wunschliste nehmen` : t`Auf die Wunschliste`;
}

/** Nach jeder Prüfung der Preise: Neue Wünsche bekommen ihren ersten Preis. */
export function takePrices() {
  const list = withStart(state.wishes, (name) => offerNow(name)?.price ?? null);
  if (list !== state.wishes) change(list);
  else renderWishes();
}

/** `openSkin` zeigt einen Artikel, `onChange` zeichnet neu. `getName` nennt den Skin, der im Fenster steht. */
export function initWishes(shared, hooks) {
  state = shared;
  options = hooks;
  initSuggest($("wish-name"), $("wish-names"), (text) => {
    const match = searcher(text);
    return match ? bestNames(known.names, match, text) : [];
  }, (name) => say("name", lacksPhase(name) ? t`Ohne Phase im Namen gilt der Preis der günstigsten Phase.` : ""));
  $("wish-name").addEventListener("focus", async () => {
    readNames();
    if (await loadNames()) readNames();
  });
  for (const field of ["name", "goal"]) $(`wish-${field}`).addEventListener("input", () => say(field));
  $("wish-form").addEventListener("submit", (event) => {
    event.preventDefault();
    submit().catch(console.error);
  });
  $("wish-undo-button").addEventListener("click", undo);
  $("skin-wish").addEventListener("click", () => {
    const name = options.getName();
    if (removed?.wish.name === name) return undo();
    if (wishOf(name)) return remove(name);
    add(name);
    price(name);
  });
  findImages().catch(console.error);
}
