/** Formular für Käufe und Verkäufe, die SkinLedger nicht selbst laden kann, siehe manual.js. */
import { locale, t } from "./lib/i18n.js";
import { MANUAL, SOURCES, manualTime } from "./lib/ledger.js";
import { lacksPhase, marketName } from "./lib/phases.js";
import { rateOn } from "./lib/rates.js";
import { searcher } from "./lib/search.js";
import { $, el, eur, formatDay, money } from "./lib/ui.js";
import { collectNames, hasNames, loadNames } from "./item-names.js";
import { FIRST_DAY, bestNames, checkEntry, isoToday, putEntry, sameDeal } from "./manual.js";
import { placesOf } from "./places.js";
import { initSuggest } from "./suggest.js";

const CONFIRM_MS = 4000;
/** So lange kann eine Lieferung bei anderen Seiten dauern. */
const DELIVERY_DAYS = 8;
const NAMES = Object.fromEntries(SOURCES.map((s) => [s.id, s.name]));
const FIELDS = ["name", "count", "amount", "day"];

let state;
let save;
/** Eintrag, der gerade geändert wird, sonst null. */
let current = null;
let own = new Set();
let names = [];
let findName = () => null;
/** Gesetzt, wenn die Hinweise schon zu sehen waren und der nächste Klick trotzdem speichert. */
let warned = false;
let timer = 0;

/** Woher ein Geschäft stammt, bei eigenen Einträgen der eingetragene Ort. */
export const placeOf = (e) => (e.source === MANUAL.id ? e.place || t`Eigener Eintrag` : NAMES[e.source]);

const kindInput = (kind) => document.querySelector(`input[name=entry-kind][value=${kind}]`);
const read = () => ({
  id: current?.id, kind: kindInput("sale").checked ? "sale" : "purchase", name: $("entry-name").value, count: $("entry-count").value,
  amount: $("entry-amount").value, currency: $("entry-currency").value, day: $("entry-day").value, place: $("entry-place").value,
});

const readNames = () => ({ own, names, findName } = collectNames(state));

function showProblems(problems) {
  for (const field of FIELDS) {
    $(`entry-${field}`).ariaInvalid = problems[field] ? "true" : null;
    $(`entry-${field}-note`).textContent = problems[field] ?? "";
  }
}

function showWarnings(warnings) {
  warned = warnings.length > 0;
  $("entry-warnings").replaceChildren(...warnings.map((textContent) => el("li", { textContent })));
  $("entry-save").textContent = warned ? t`Trotzdem speichern` : t`Speichern`;
}

/** Was aus den Angaben folgt: Stückpreis, Euro zum Kurs des Tages und was danach zu tun ist. */
function showSum() {
  const { entry, problems } = checkEntry(read());
  const parts = [];
  if (!problems.amount && !problems.count) {
    const rate = entry.currency === "USD" && !problems.day ? rateOn(new Date(manualTime(entry)), state.rates) : null;
    if (rate) parts.push(t`Das sind ${eur(entry.cents / rate)} zum EZB-Kurs.`);
    if (entry.count > 1) parts.push(t`Pro Stück ${rate ? eur(entry.cents / rate / entry.count) : money(entry.cents / entry.count, entry.currency)}.`);
  }
  if (!problems.day && Date.now() - manualTime(entry) < DELIVERY_DAYS * 864e5) {
    parts.push(entry.kind === "sale" ? t`Klicke danach auf „Aktualisieren“, damit dein Inventar dazu passt.`
      : t`Klicke auf „Aktualisieren“, sobald der Artikel in deinem Inventar liegt. Bis dahin steht er unter „Nicht mehr da“.`);
  }
  $("entry-sum").textContent = parts.join(" ");
  $("entry-hint").textContent = entry.kind === "sale" ? t`Trage ein, was du nach Gebühren bekommen hast.` : t`Trage ein, was du mit allen Gebühren bezahlt hast.`;
}

/** Der Steam-Markt nennt die Phase eines Dopplers nicht, die Person beim Eintragen vielleicht schon. */
const isSameItem = (a, b) => a === b || (marketName(a) === marketName(b) && (lacksPhase(a) || lacksPhase(b)));

function warningsFor(entry) {
  const warnings = [];
  if (!findName(entry.name)) {
    warnings.push(hasNames() ? t`Diesen Artikel findet SkinLedger nicht. Wähle ihn am besten aus den Vorschlägen. Stimmt der Name nicht genau, fehlen Bild und heutiger Preis.`
      : t`SkinLedger kann den Namen gerade nicht prüfen, weil die Preisliste fehlt. Stimmt er nicht genau, fehlen Bild und heutiger Preis.`);
  }
  if (lacksPhase(entry.name)) warnings.push(t`Welche Phase ist es? Wähle den Namen mit Phase, zum Beispiel „Doppler Phase 2“ oder „Doppler Ruby“, sonst gilt der Preis für alle Phasen zusammen.`);
  const same = sameDeal(entry, manualTime(entry), state.entries, isSameItem);
  if (same) warnings.push(same.kind === "sale"
    ? t`Am ${formatDay(same.date)} steht schon ein Verkauf davon für ${money(same.cents, same.currency)} (${placeOf(same)}). Ist es derselbe, brauchst du ihn nicht noch einmal.`
    : t`Am ${formatDay(same.date)} steht schon ein Kauf davon für ${money(same.cents, same.currency)} (${placeOf(same)}). Ist es derselbe, brauchst du ihn nicht noch einmal.`);
  return warnings;
}

/** Eine Meldung verschwindet, sobald das Feld geändert wird. */
function clearNote(input) {
  const note = $(`${input.id}-note`);
  if (note) note.textContent = "";
  input.ariaInvalid = null;
}

function changed() {
  showWarnings([]);
  $("entry-status").hidden = true;
  showSum();
}

function resetDelete() {
  clearTimeout(timer);
  delete $("entry-delete").dataset.armed;
  $("entry-delete").textContent = t`Löschen`;
}

/** Erst wenn alles gespeichert ist, geht das Fenster zu. */
async function store(list) {
  $("entry-save").disabled = $("entry-delete").disabled = true;
  try {
    await save(list);
    $("entry").close();
  } catch (error) {
    console.error(error);
    $("entry-status").textContent = t`Das ließ sich nicht speichern. Versuche es noch einmal.`;
    $("entry-status").hidden = false;
  } finally {
    $("entry-save").disabled = $("entry-delete").disabled = false;
  }
}

function submit() {
  const { entry, problems } = checkEntry(read());
  showProblems(problems);
  const wrong = FIELDS.find((field) => problems[field]);
  if (wrong) return $(`entry-${wrong}`).focus();
  entry.name = findName(entry.name) ?? entry.name;
  $("entry-name").value = entry.name;
  if (!warned) {
    const warnings = warningsFor(entry);
    showWarnings(warnings);
    if (warnings.length) return $("entry-warnings").scrollIntoView({ block: "nearest" });
  }
  // Was aus einer Datei kam, gehört auch geändert noch zu seinem Import, siehe import-plan.js.
  const same = current?.original && ["cents", "currency", "day"].every((field) => current[field] === entry[field]);
  store(putEntry(state.manual, { ...entry, id: entry.id ?? crypto.randomUUID(), ...(current?.import ? { import: current.import } : {}), ...(same ? { original: current.original } : {}) }));
}

function open(entry) {
  readNames();
  loadNames().then((added) => added && readNames());
  kindInput(entry.kind).checked = true;
  $("entry-title").textContent = current ? t`Eintrag ändern` : entry.kind === "sale" ? t`Verkauf eintragen` : t`Kauf oder Verkauf eintragen`;
  $("entry-name").value = entry.name;
  $("entry-count").value = entry.count;
  $("entry-amount").value = entry.cents ? (entry.cents / 100).toLocaleString(locale, { minimumFractionDigits: 2 }) : "";
  $("entry-currency").value = entry.currency;
  Object.assign($("entry-day"), { min: FIRST_DAY, max: isoToday(), value: entry.day });
  $("entry-place").value = entry.place;
  $("entry-delete").hidden = !current;
  resetDelete();
  showProblems({});
  changed();
  $("entry").showModal();
  $(entry.name ? "entry-amount" : "entry-name").focus();
}

/** Leeres Formular, auf Wunsch schon mit dem Artikel. */
export function newEntry(name = "") {
  current = null;
  open({ kind: "purchase", name, count: 1, currency: "EUR", day: isoToday(), place: "" });
}

/** Formular für einen Verkauf, dem nur noch Betrag und Ort fehlen. `time` ist null, wenn der Tag nicht bekannt ist. */
export function newSale(name, time) {
  current = null;
  open({ kind: "sale", name, count: 1, currency: "EUR", day: time === null ? "" : isoToday(new Date(time)), place: "" });
}

export function editEntry(id) {
  current = state.manual.find((e) => e.id === id) ?? null;
  if (current) open(current);
}

/** Knopf mit dem Namen eines eigenen Eintrags, der ihn zum Ändern öffnet. */
export function entryLink(e, text) {
  const button = el("button", { type: "button", className: "link", title: t`Eintrag ändern` }, text, el("small", { textContent: t`Ändern` }));
  button.addEventListener("click", () => editEntry(e.id));
  return button;
}

/** `onSave(list)` speichert alle eigenen Einträge und zeichnet neu. */
export function initEntry(shared, onSave) {
  state = shared;
  save = onSave;
  initSuggest($("entry-name"), $("entry-names"), (text) => {
    const match = searcher(text);
    return match ? bestNames(names, match, text, own) : [];
  }, () => {
    clearNote($("entry-name"));
    changed();
  });
  initSuggest($("entry-place"), $("entry-places"), (text) => {
    const match = searcher(text);
    return placesOf(state.manual).filter((place) => !match || match(place)).slice(0, 6);
  }, changed);
  const form = $("entry-form");
  form.addEventListener("input", (event) => {
    clearNote(event.target);
    changed();
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    submit();
  });
  $("entry-delete").addEventListener("click", () => {
    if ($("entry-delete").dataset.armed) return store(state.manual.filter((e) => e.id !== current.id));
    $("entry-delete").dataset.armed = "1";
    $("entry-delete").textContent = t`Wirklich löschen?`;
    timer = setTimeout(resetDelete, CONFIRM_MS);
  });
  for (const id of ["entry-close", "entry-cancel"]) $(id).addEventListener("click", () => $("entry").close());
  $("entry").addEventListener("close", resetDelete);
  for (const button of document.querySelectorAll("[data-add-entry]")) button.addEventListener("click", () => newEntry());
}
