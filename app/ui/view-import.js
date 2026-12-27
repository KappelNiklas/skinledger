/** Fenster „Datei einlesen“: Käufe und Verkäufe von anderen Marktplätzen als eigene Einträge übernehmen, aus einer Datei oder von einer Webseite, die die Erweiterung gelesen hat. */
import { plural, t } from "./lib/i18n.js";
import { $, el, formatDay, money, num, tableParts, textRow } from "./lib/ui.js";
import { searcher } from "./lib/search.js";
import { siteOf } from "./lib/sites.js";
import { onPage } from "./browser.js";
import { formatOf } from "./import-formats.js";
import { ImportError, decode, jsonTable, readFile } from "./import-file.js";
import { convertTable, finish, guess, guessCurrency, guessOrder, openFields } from "./import-rows.js";
import { importsOf, planImport, removeImport, toManual } from "./import-plan.js";
import { CURRENCIES } from "./lib/import-words.js";
import { collectNames, hasNames, loadNames } from "./item-names.js";
import { placesOf } from "./places.js";
import { readEntries } from "./page-entries.js";
import { initSuggest } from "./suggest.js";

const CONFIRM_MS = 4000;
const SAMPLES = 5;
const CHOICES = ["import-similar", "import-unknown", "import-rough"];
/** Mehr Zeilen am Stück liest niemand, die Zahl daneben stimmt trotzdem. */
const MOST_LISTED = 500;

const FIELDS = [
  ["name", t`Artikel`], ["date", t`Datum`], ["dayFirst", t`Reihenfolge im Datum`, [["true", t`Tag zuerst (31/12)`], ["false", t`Monat zuerst (12/31)`]]],
  ["amount", t`Betrag`], ["currency", t`Währung`], ["kind", t`Kauf oder Verkauf`, [["purchase", t`Alles sind Käufe`], ["sale", t`Alles sind Verkäufe`], ["sign", t`Minus ist Kauf, Plus ist Verkauf`]]],
  ["count", t`Anzahl`], ["each", t`Betrag gilt für`, [["false", t`alle Stück zusammen`], ["true", t`ein Stück`]]],
  ["fee", t`Gebühr`], ["status", t`Status`], ["place", t`Marktplatz je Zeile`],
];
/** Ohne diese Spalten geht es auch. */
const OPTIONAL = { count: t`Immer 1`, fee: t`Schon eingerechnet`, status: t`Alles ist abgeschlossen`, place: t`Überall derselbe` };
const FIXED = ["dayFirst", "each"];
const NAMES = Object.fromEntries(FIELDS);
const NEXT_PAGE = t`Für weitere Einträge blättere dort um oder scrolle weiter nach unten, dann klicke noch einmal auf „Diese Seite übernehmen“. Was schon übernommen ist, zählt nicht doppelt.`;

let state;
let save;
/** { file, format, data } oder { file, table, map }, solange eine Datei offen ist. Von einer Webseite kommt dazu `page`. */
let source = null;
/** Schon geladene EZB-Kurse je Währung: { since, days }. */
const rates = {};
let find = () => null;
let complete = false;
/** Was die Vorschau gerade zeigt und „Übernehmen“ speichert. */
let chosen = [];
/** Zählt jede Vorschau mit, damit eine langsame ältere die neuere nicht überschreibt. */
let turn = 0;

const say = (text = "", tone = "") => Object.assign($("import-status"), { className: `status ${tone}`, textContent: text, hidden: !text });
const dayOf = (d) => {
  const day = formatDay(new Date(`${d.day}T12:00`));
  return d.rough ? t`etwa ${day}` : day;
};
const amountOf = (d) => (d.original ? `${money(d.original.cents, d.original.currency)} = ${money(d.cents, "EUR")}` : money(d.cents, d.currency));

// ---------- Zuordnung

function optionsFor([field, , fixed = []]) {
  const { table } = source;
  const columns = FIXED.includes(field) ? [] : table.columns.map((name, i) => {
    const sample = table.rows.find((r) => r.cells[i])?.cells[i] ?? t`leer`;
    return [`col:${i}`, `${name} (${sample.length > 24 ? `${sample.slice(0, 23)}…` : sample})`];
  });
  const own = field === "currency" ? CURRENCIES.map((code) => [code, code]) : fixed;
  return [["", OPTIONAL[field] ?? (field === "currency" ? t`Steht beim Betrag` : t`Bitte wählen`)], ...columns, ...own];
}

function renderFields() {
  $("import-fields").replaceChildren(...FIELDS.map((entry) => {
    const [field, label] = entry;
    const select = el("select", { id: `map-${field}` }, ...optionsFor(entry).map(([value, textContent]) => el("option", { value, textContent })));
    select.value = String(source.map[field] ?? "");
    select.addEventListener("change", () => {
      const value = FIXED.includes(field) ? (select.value ? select.value === "true" : null) : select.value;
      const change = { [field]: value };
      if (field === "date") change.dayFirst = guessOrder(source.table, value);
      if (field === "amount") change.currency = guessCurrency(source.table, value);
      Object.assign(source.map, change);
      for (const key of Object.keys(change)) $(`map-${key}`).value = String(source.map[key] ?? "");
      preview();
    });
    return el("div", { className: "field", id: `map-${field}-box` }, el("label", { htmlFor: select.id, textContent: label }), select);
  }));
}

// ---------- Vorschau

/** Lädt fehlende Kurse für andere Währungen als Euro und US-Dollar. Das dauert ein paar Sekunden. */
async function loadRates(deals) {
  const since = {};
  for (const { currency, day } of deals) if (day && CURRENCIES.includes(currency) && currency !== "EUR" && currency !== "USD") since[currency] = Math.min(since[currency] ?? Infinity, Date.parse(day));
  const wanted = Object.entries(since).filter(([code, from]) => !(rates[code]?.since <= from));
  if (wanted.length) $("import-open").textContent = t`Wechselkurse werden geladen …`;
  await Promise.all(wanted.map(async ([code, from]) => {
    const days = await native.ecbRates(code, from).catch(() => null);
    if (days) rates[code] = { since: from, days };
  }));
}

function pageNotes({ missed, others, cut }) {
  return [
    cut ? t`Die Seite war zu lang, das Ende fehlt.` : `${t`Dabei ist nur, was auf der Seite gerade geladen war.`} ${NEXT_PAGE}`,
    ...(missed ? [plural(missed, "Zeile ohne erkennbaren Artikel fehlt.", "Zeilen ohne erkennbaren Artikel fehlen.")] : []),
    ...(others ? [t`Auf der Seite ist noch eine anders aufgebaute Liste. Sie ist nicht dabei, Einträge darin: ${num(others)}.`] : []),
  ];
}

/** Liste zum Aufklappen, nach Grund zusammengefasst. */
function details(title, rows) {
  const reasons = Map.groupBy(rows, (r) => r.reason ?? "");
  const lists = [...reasons].map(([reason, list]) => el("div", {},
    ...(reason ? [el("p", { textContent: `${reason} (${num(list.length)})` })] : []),
    el("ul", {}, ...list.slice(0, MOST_LISTED).map((r) => el("li", { textContent: `${r.line ? `${source.table?.numeric === false ? t`Zeile` : t`Nr.`} ${num(r.line)}: ` : ""}${r.text ?? `${dayOf(r)}, ${r.name}, ${amountOf(r)}`}` })),
      ...(list.length > MOST_LISTED ? [el("li", { textContent: t`und ${num(list.length - MOST_LISTED)} weitere` })] : []))));
  return el("details", {}, el("summary", { textContent: title }), el("div", { className: "import-rows" }, ...lists));
}

function showPlan({ fresh, present, undone }, dropped) {
  const similar = fresh.filter((d) => d.similar);
  const unknown = fresh.filter((d) => d.unknown && !d.similar);
  const takeSimilar = $("import-similar").checked;
  const takeUnknown = $("import-unknown").checked;
  const rough = fresh.filter((d) => d.rough);
  const takeRough = $("import-rough").checked;
  chosen = fresh.filter((d) => (d.similar ? takeSimilar : !d.unknown || takeUnknown) && (!d.rough || takeRough));
  const [bad, skipped] = [dropped.filter((d) => d.bad), dropped.filter((d) => !d.bad)];
  const [sales, purchases] = [chosen.filter((d) => d.kind === "sale").length, chosen.filter((d) => d.kind === "purchase").length];
  const left = fresh.length - chosen.length;
  const tiles = [[t`Neue Käufe`, purchases], [t`Neue Verkäufe`, sales], [t`Schon vorhanden`, present.length], [t`Übersprungen`, skipped.length + left], [t`Fehlerhaft`, bad.length]];
  $("import-counts").replaceChildren(...tiles.map(([label, n]) => el("div", { className: label === t`Fehlerhaft` && n ? "bad" : "" }, el("dt", { textContent: label }), el("dd", { textContent: num(n) }))));

  $("import-similar-box").hidden = !similar.length;
  $("import-similar-text").textContent = similar.length === 1 ? t`Auch 1 Geschäft übernehmen, zu dem es schon einen gleichen Eintrag gibt (Artikel, Betrag und Tag)`
    : t`Auch ${num(similar.length)} Geschäfte übernehmen, zu denen es schon einen gleichen Eintrag gibt (Artikel, Betrag und Tag)`;
  $("import-unknown-box").hidden = !unknown.length;
  $("import-unknown-text").textContent = unknown.length === 1 ? t`Auch 1 Artikel übernehmen, den SkinLedger nicht kennt, etwa aus anderen Spielen. Bild und heutiger Preis fehlen dann.`
    : t`Auch ${num(unknown.length)} Artikel übernehmen, die SkinLedger nicht kennt, etwa aus anderen Spielen. Bild und heutiger Preis fehlen dann.`;

  $("import-rough-box").hidden = !rough.length;
  $("import-rough-text").textContent = rough.length === 1 ? t`Auch 1 Eintrag mit ungefährem Tag übernehmen. Auf der Seite steht er nicht genau, etwa „vor 2 Tagen“ oder ohne Jahr. Prüfe unten den geschätzten Tag.`
    : t`Auch ${num(rough.length)} Einträge mit ungefährem Tag übernehmen. Auf der Seite steht er nicht genau, etwa „vor 2 Tagen“ oder ohne Jahr. Prüfe unten die geschätzten Tage.`;

  const notes = source.page ? pageNotes(source.page) : [];
  if (undone.length) notes.push(undone.length === 1 ? t`Schon übernommen, inzwischen aber erstattet: ${undone[0].name}. Lösche diesen Eintrag unter „Einträge“ selbst.`
    : t`Schon übernommen, inzwischen aber erstattet: ${undone.map((e) => e.name).join(", ")}. Lösche diese Einträge unter „Einträge“ selbst.`);
  if (!complete) notes.push(t`Die Artikelnamen lassen sich gerade nicht prüfen, weil die Preisliste fehlt.`);
  $("import-notes").replaceChildren(...notes.map((textContent) => el("li", { textContent })));

  $("import-sample-box").hidden = !chosen.length;
  $("import-sample").replaceChildren(...tableParts([t`Datum`, t`Artikel`, t`Art`, t`Betrag`], chosen.slice(0, SAMPLES).map((d) =>
    textRow([dayOf(d), d.count > 1 ? `${num(d.count)}× ${d.name}` : d.name, d.kind === "sale" ? t`Verkauf` : t`Kauf`, amountOf(d)]))));
  const total = fresh.length + present.length + dropped.length;
  $("import-more").textContent = `${plural(total, "Zeile gelesen", "Zeilen gelesen")}${chosen.length > SAMPLES ? t`, oben stehen die ersten ${SAMPLES} neuen` : ""}.`;
  $("import-details").replaceChildren(...[
    [t`Fehlerhaft (${num(bad.length)})`, bad], [t`Übersprungen (${num(skipped.length)})`, skipped], [t`Gleicher Eintrag vorhanden (${num(similar.length)})`, similar],
    [t`Unbekannte Artikel (${num(unknown.length)})`, unknown], [t`Ungefährer Tag (${num(rough.length)})`, rough], [t`Schon vorhanden (${num(present.length)})`, present],
  ].filter(([, rows]) => rows.length).map(([title, rows]) => details(title, rows)));
  $("import-save").textContent = chosen.length ? plural(chosen.length, "Eintrag übernehmen", "Einträge übernehmen") : t`Nichts zu übernehmen`;
}

async function preview() {
  const mine = ++turn;
  const place = $("import-place").value.trim();
  const { table, map } = source;
  $("import-save").disabled = true;
  if (table) {
    $("map-dayFirst-box").hidden = map.dayFirst === undefined;
    $("map-each-box").hidden = !map.count;
  }
  const missing = [...(place ? [] : [t`Marktplatz`]), ...(table ? openFields(table, map).map((field) => NAMES[field]) : [])];
  $("import-open").textContent = missing.length ? t`Wähle noch: ${missing.join(", ")}.` : "";
  $("import-preview").hidden = missing.length > 0;
  $("import-save").hidden = missing.length > 0;
  if (missing.length) return;
  const read = table ? convertTable(table, map) : source.format.read(source.data);
  const deals = read.deals.map((d) => ({ ...d, place: d.place || place }));
  $("import-preview").classList.add("waiting");
  await loadRates(deals);
  if (mine !== turn) return;
  const result = finish({ deals, dropped: read.dropped }, { rates: Object.fromEntries(Object.entries(rates).map(([code, { days }]) => [code, days])) });
  const plan = planImport(result, state.manual, { find, complete });
  $("import-preview").classList.remove("waiting");
  $("import-open").textContent = "";
  showPlan(plan, result.dropped);
  $("import-save").disabled = !chosen.length;
}

// ---------- Ablauf

function reset() {
  turn++;
  source = null;
  chosen = [];
  $("import-form").hidden = true;
  $("import-choose").textContent = t`Datei wählen`;
  $("import-file-name").textContent = "";
}

/** „buff163-2025.csv“ nennt den Marktplatz oft schon. */
const placeIn = (file) => placesOf([]).find((place) => file.toLowerCase().replace(/[^a-z0-9]/g, "").includes(place.toLowerCase().replace(/[^a-z]/g, ""))) ?? "";

async function prepareNames() {
  await loadNames();
  complete = hasNames();
  find = collectNames(state).findName;
}

/** Zeigt die Zuordnung zu `source`. */
function showSource(place, name, hint) {
  $("import-file-name").textContent = name;
  $("import-place").value = place;
  $("import-format").textContent = hint;
  $("import-fields").hidden = Boolean(source.format);
  for (const id of CHOICES) $(id).checked = false;
  if (source.table) renderFields();
  $("import-form").hidden = false;
}

async function open(file) {
  reset();
  say(t`Datei wird gelesen …`, "busy");
  try {
    const { json, table } = readFile(decode(await file.arrayBuffer()));
    await prepareNames();
    const format = json === undefined ? null : formatOf(json);
    const read = format ? null : table ?? jsonTable(json);
    source = { file: file.name, ...(format ? { format, data: json } : { table: read, map: guess(read) }) };
  } catch (error) {
    if (!(error instanceof ImportError)) console.error(error);
    return say(error instanceof ImportError ? error.message : t`Diese Datei lässt sich nicht lesen.`, "bad");
  }
  say();
  $("import-choose").textContent = t`Andere Datei`;
  showSource(source.format?.place ?? placeIn(file.name), file.name, source.format ? t`Erkannt: ${source.format.label}.` : t`Prüfe, ob die Spalten stimmen. In Klammern steht der erste Wert.`);
  await preview();
}

/**
 * Öffnet die Vorschau mit den Einträgen einer Webseite. Gespeichert wird auch hier erst nach der Bestätigung. Liefert, was nicht
 * ging: "invalid" bei allem, was nicht genau passt, "open", solange noch eine andere Vorschau wartet, sonst null.
 */
function openPage(sent) {
  const read = readEntries(sent);
  if (!read) return "invalid";
  if ($("import").open && source) return "open";
  reset();
  say(t`Artikelnamen werden geladen …`, "busy");
  renderPast();
  const { host, table, map, missed, others, cut } = read;
  const mine = { file: host, table, map, page: { missed, others, cut } };
  source = mine;
  if (!$("import").open) $("import").showModal();
  $("import").scrollTop = 0;
  prepareNames().then(() => {
    if (source !== mine) return; // Inzwischen neu geöffnet oder eine Datei gewählt.
    say();
    showSource(siteOf(host).name, t`Seite ${host}`, t`Von der Webseite gelesen. Prüfe, ob alles stimmt. In Klammern steht der erste Wert.`);
    return preview();
  }).catch(console.error);
  return null;
}

async function submit() {
  if (!chosen.length || $("import-save").disabled) return;
  $("import-save").disabled = true;
  const added = toManual(chosen, { id: crypto.randomUUID(), at: Date.now(), file: source.file.slice(0, 200) });
  try {
    await save([...state.manual, ...added]);
  } catch (error) {
    console.error(error);
    $("import-save").disabled = false;
    return say(t`Das ließ sich nicht speichern. Versuche es noch einmal.`, "bad");
  }
  const fromPage = Boolean(source.page);
  reset();
  renderPast();
  say(plural(added.length, "Eintrag ist übernommen. Er zählt jetzt unter „Ausgaben“ mit.", "Einträge sind übernommen. Sie zählen jetzt unter „Ausgaben“ mit.") + (fromPage ? ` ${NEXT_PAGE}` : ""), "ok");
  $("import").scrollTop = 0;
}

function renderPast() {
  const imports = importsOf(state.manual);
  $("import-past").hidden = !imports.length;
  $("import-list").replaceChildren(...imports.map(({ id, at, file, places, purchases, sales }) => {
    const button = el("button", { type: "button", className: "quiet danger", textContent: t`Entfernen`, ariaLabel: t`Import ${file} entfernen` });
    let timer = 0;
    button.addEventListener("click", async () => {
      clearTimeout(timer);
      if (!button.dataset.armed) {
        button.dataset.armed = "1";
        button.textContent = plural(purchases + sales, "Eintrag löschen?", "Einträge löschen?");
        timer = setTimeout(() => {
          delete button.dataset.armed;
          button.textContent = t`Entfernen`;
        }, CONFIRM_MS);
        return;
      }
      button.disabled = true;
      try {
        await save(removeImport(state.manual, id));
      } catch (error) {
        console.error(error);
        button.disabled = false;
        return say(t`Das ließ sich nicht löschen. Versuche es noch einmal.`, "bad");
      }
      renderPast();
      say(t`Der Import ist entfernt.`, "ok");
      $("import-choose").focus();
      // Eine offene Datei vergleicht sich neu mit dem, was jetzt noch da ist.
      if (source && !$("import-form").hidden) preview();
    });
    return el("li", {}, el("div", {}, el("b", { textContent: places.join(", ") }),
      el("small", { textContent: `${formatDay(new Date(at))}, ${[purchases && plural(purchases, "Kauf", "Käufe"), sales && plural(sales, "Verkauf", "Verkäufe")].filter(Boolean).join(t` und `)}` }), el("small", { textContent: file })), button);
  }));
}

/** `onSave(list)` speichert alle eigenen Einträge und zeichnet neu. */
export function initImport(shared, onSave) {
  state = shared;
  save = onSave;
  initSuggest($("import-place"), $("import-places"), (text) => {
    const match = searcher(text);
    return placesOf(state.manual).filter((place) => !match || match(place)).slice(0, 6);
  }, preview);
  $("import-place").addEventListener("change", () => source && preview());
  $("import-place").addEventListener("input", () => source && preview());
  for (const id of CHOICES) $(id).addEventListener("change", preview);
  $("import-choose").addEventListener("click", () => $("import-file").click());
  $("import-file").addEventListener("change", ({ target }) => {
    const [file] = target.files;
    if (file) open(file).finally(() => (target.value = "")); // Dieselbe Datei soll sich noch einmal wählen lassen.
  });
  $("import-form").addEventListener("submit", (event) => {
    event.preventDefault();
    submit();
  });
  onPage(openPage);
  $("import-close").addEventListener("click", () => $("import").close());
  for (const button of document.querySelectorAll("[data-import]")) {
    button.addEventListener("click", () => {
      reset();
      say();
      renderPast();
      $("import").showModal();
    });
  }
}
