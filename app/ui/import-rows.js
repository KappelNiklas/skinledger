/**
 * Macht aus Tabellenzeilen Käufe und Verkäufe. `guess` schlägt die Zuordnung vor, `convertTable` rechnet mit ihr:
 * { deals, dropped, open }. Keine Zeile verschwindet: Was kein Geschäft wird, steht mit Grund in `dropped`,
 * `bad` heißt dort, dass etwas daran unklar ist. `open` nennt, was die Person noch zuordnen muss.
 * Zeilen von einer Webseite haben dazu `key`, `rough` und `noDeal`, siehe page-entries.js.
 */
import { t } from "./lib/i18n.js";
import { checkEntry } from "./manual.js";
import { dayFirstOf, headingCurrency, parseWhen, readAmount } from "./lib/import-values.js";
import { CURRENCIES, HEADINGS, NOT_MEANT, currenciesOf, isFinished, kindOf, onlyCurrency, plainHeading } from "./lib/import-words.js";
import { rateOn } from "./lib/rates.js";
import { formatDay } from "./lib/ui.js";
import { fingerprint } from "./lib/util.js";

// ---------- Betrag

/** Dezimalzeichen, wenn schon die Ziffern allein es verraten, sonst null: „12.345“ kann beides heißen. */
function decimalIn(digits) {
  const marks = digits.match(/[.,]/g) ?? [];
  if (!marks.length) return null;
  if (new Set(marks).size === 2) return marks.at(-1);
  if (marks.length > 1) return marks[0] === "." ? "," : ".";
  return digits.length - digits.indexOf(marks[0]) === 4 && !/^0[.,]/.test(digits) ? null : marks[0];
}

/** Was alle Beträge zusammen verraten. Widersprechen sie sich, null. */
export function decimalOf(values) {
  const found = new Set(values.map((v) => readAmount(v)).filter(Boolean).map((a) => decimalIn(a.digits)).filter(Boolean));
  return found.size === 1 ? [...found][0] : null;
}

/** Betrag in Cent ohne Vorzeichen, null, wenn er sich nicht sicher lesen lässt. */
function centsOf(digits, usual) {
  const decimal = decimalIn(digits) ?? usual;
  if (!decimal) return /[.,]/.test(digits) ? null : Number(digits) * 100;
  const [whole, fraction = "", ...more] = digits.split(decimal);
  if (more.length || !/^(\d+|\d{1,3}([.,]\d{3})+)$/.test(whole) || !/^\d*$/.test(fraction)) return null;
  return Math.round(Number(`${whole.replace(/\D/g, "")}.${fraction || 0}e2`));
}

// ---------- Zuordnung

const column = (i) => `col:${i}`;
const indexOf = (choice) => (choice?.startsWith("col:") ? Number(choice.slice(4)) : -1);
const cellsOf = (table, choice) => (indexOf(choice) < 0 ? [] : table.rows.map((r) => r.cells[indexOf(choice)] ?? "").filter(Boolean));

/** Währung zu einer Betragsspalte: aus der Überschrift, aus einer eigenen Spalte oder "" für „steht beim Betrag“. */
export function guessCurrency(table, amount) {
  const named = indexOf(amount) < 0 ? null : headingCurrency(table.columns[indexOf(amount)]);
  return named ?? find(table, "currency", (cell) => currenciesOf(cell)?.length || /^\p{L}{3,5}$/u.test(cell)) ?? "";
}

export const guessOrder = (table, date) => dayFirstOf(cellsOf(table, date));

/** Beste Spalte für ein Feld: Überschrift nach Rang, dazu mindestens ein Inhalt, der wirklich passt. */
function find(table, field, fits, taken = []) {
  for (const test of HEADINGS[field]) {
    const i = table.columns.findIndex((heading, n) => !taken.includes(column(n)) && test.test(plainHeading(heading)) && !NOT_MEANT[field]?.test(plainHeading(heading)) && cellsOf(table, column(n)).some(fits));
    if (i >= 0) return column(i);
  }
  return null;
}

/**
 * Vorschlag: { name, date, dayFirst, amount, each, fee, currency, kind, count, status, place }. Spalten heißen
 * "col:2", `kind` kann auch "purchase", "sale" oder "sign" sein, `currency` auch ein Kürzel. "" heißt offen.
 */
export function guess(table) {
  const date = find(table, "date", (cell) => parseWhen(cell, true) || parseWhen(cell, false)) ?? "";
  const amount = find(table, "amount", (cell) => readAmount(cell), [date]) ?? "";
  const heading = indexOf(amount) < 0 ? "" : plainHeading(table.columns[indexOf(amount)]);
  const signs = new Set(cellsOf(table, amount).map(readAmount).filter(Boolean).map((a) => a.negative));
  const kind = find(table, "kind", (cell) => ["purchase", "sale"].includes(kindOf(cell)), [amount, date])
    ?? (/^(kauf|purchase|buy|paid|you paid|bezahlt)/.test(heading) ? "purchase" : /^(verkauf|sale|sell|sold)/.test(heading) ? "sale" : signs.size === 2 ? "sign" : "");
  return {
    name: find(table, "name", (cell) => /\p{L}/u.test(cell), [kind, date]) ?? "", date, dayFirst: guessOrder(table, date), amount,
    each: /stück|einzel|unit|each|per item|单价/.test(heading), kind, currency: guessCurrency(table, amount),
    fee: /net|erhalten|received/.test(heading) ? "" : find(table, "fee", (cell) => readAmount(cell), [amount]) ?? "",
    count: find(table, "count", (cell) => /^\d+$/.test(cell), [amount]) ?? "",
    status: find(table, "status", (cell) => isFinished(cell) !== null, [kind]) ?? "",
    place: find(table, "place", (cell) => /\p{L}/u.test(cell), [kind, name]) ?? "",
  };
}

/** Rechnet andere Währungen zum EZB-Kurs vom Tag des Geschäfts in Euro um. US-Dollar rechnet ledger.js selbst um. */
export function toEuro(deal, rates) {
  if (deal.currency === "EUR" || deal.currency === "USD") return deal;
  if (!CURRENCIES.includes(deal.currency)) return { reason: t`Für die Währung „${deal.currency}“ gibt es keinen EZB-Kurs` };
  const known = rates[deal.currency];
  if (!known) return { reason: t`EZB-Kurs für ${deal.currency} nicht geladen. Prüfe dein Internet und versuche es noch einmal` };
  const date = new Date(`${deal.day}T12:00`);
  const rate = Number.isNaN(date.getTime()) ? null : rateOn(date, known);
  if (!rate) return { reason: Number.isNaN(date.getTime()) ? t`Für ${deal.currency} gibt es am unbekannten Tag keinen EZB-Kurs` : t`Für ${deal.currency} gibt es am ${formatDay(date)} keinen EZB-Kurs` };
  return { ...deal, cents: Math.round(deal.cents / rate), currency: "EUR", original: { cents: deal.cents, currency: deal.currency } };
}

const LOADED = /^(steam|csfloat)/i;

/** Letzte Prüfung für alle Formate, dieselbe wie im Formular. Liefert wieder { deals, dropped }. */
export function finish({ deals, dropped }, { rates = {}, today } = {}) {
  const [good, bad] = [[], [...dropped]];
  for (const deal of deals) {
    const drop = (reason, isBad = true) => bad.push({ line: deal.line, text: deal.name || t`Ohne Namen`, reason, bad: isBad });
    if (LOADED.test(deal.place)) {
      drop(t`Käufe und Verkäufe bei „${deal.place}“ lädt SkinLedger selbst`, false);
      continue;
    }
    const day = checkEntry({ ...deal, amount: "1" }, today).problems.day;
    if (day) {
      drop(deal.day ? day.replace(/\.$/, "") : t`Datum fehlt`);
      continue;
    }
    const euro = toEuro(deal, rates);
    if (euro.reason) {
      drop(euro.reason);
      continue;
    }
    const { entry, problems } = checkEntry({ ...euro, amount: (euro.cents / 100).toFixed(2) }, today);
    if (problems.name) drop(t`Artikel fehlt`);
    else if (problems.count) drop(t`Anzahl „${deal.count}“ geht nicht`);
    else if (problems.amount) drop(euro.cents > 0 ? t`Betrag ist zu groß` : euro.cents < 0 ? t`Die Gebühr ist höher als der Preis` : t`Betrag ist 0`);
    else good.push({ ...euro, name: entry.name, count: entry.count, cents: entry.cents, place: entry.place });
  }
  return { deals: good, dropped: bad.sort((a, b) => (a.line ?? 0) - (b.line ?? 0)) };
}

/** Was noch fehlt, bevor überhaupt gerechnet werden kann. */
export function openFields(table, map) {
  const needsCurrency = !map.currency && !cellsOf(table, map.amount).every((cell) => onlyCurrency(readAmount(cell)?.currencies ?? ["EUR"]));
  return ["name", "date", "amount", "kind"].filter((field) => !map[field])
    .concat(map.count && map.each === null ? ["each"] : [], map.date && map.dayFirst === null ? ["dayFirst"] : [], map.amount && needsCurrency ? ["currency"] : []);
}

export function convertTable(table, map) {
  const decimal = table.numeric ? "." : decimalOf([...cellsOf(table, map.amount), ...cellsOf(table, map.fee)]);
  const dropped = table.before.map(({ line, cells }) => ({ line, text: cells.filter(Boolean).join(", "), reason: t`Steht über den Spaltennamen`, bad: false }));
  const loose = [];
  for (const { line, cells, key, rough, noDeal } of table.rows) {
    const cell = (field) => cells[indexOf(map[field])] ?? "";
    const text = cell("name") || cells.filter(Boolean).slice(0, 4).join(", ");
    const drop = (reason, bad = true) => dropped.push({ line, text, reason, bad });
    const step = () => {
      if (noDeal) return drop(noDeal, false);
      if (cells.slice(table.columns.length).some(Boolean)) return drop(t`Mehr Spalten als die Kopfzeile, die Werte sind verschoben`);
      if (indexOf(map.kind) >= 0) {
        const kind = kindOf(cell("kind"));
        if (kind === "other" || (kind === null && cell("kind"))) return drop(t`Art „${cell("kind")}“ ist kein Kauf oder Verkauf`, kind === null);
        if (!kind) return drop(t`Art fehlt`);
      }
      if (map.status) {
        const finished = isFinished(cell("status"));
        if (finished === false) return drop(t`Nicht abgeschlossen („${cell("status")}“)`, false);
        if (finished === null) return drop(cell("status") ? t`Status „${cell("status")}“ ist unbekannt` : t`Status fehlt`);
      }
      const when = parseWhen(cell("date"), map.dayFirst);
      if (!when) return drop(cell("date") ? t`Datum „${cell("date")}“ ist unklar` : t`Datum fehlt`);
      const amount = readAmount(cell("amount"));
      const cents = amount && centsOf(amount.digits, decimal);
      if (cents === null) return drop(cell("amount") ? t`Betrag „${cell("amount")}“ ist unklar` : t`Betrag fehlt`);
      const fee = cell("fee") ? readAmount(cell("fee")) : { digits: "0", currencies: [] };
      const feeCents = fee && centsOf(fee.digits, decimal);
      if (feeCents === null) return drop(t`Gebühr „${cell("fee")}“ ist unklar`);

      const chosen = indexOf(map.currency) >= 0 ? cell("currency") : map.currency;
      const named = currenciesOf(chosen);
      if (!named) return drop(t`Währung „${chosen}“ kennt SkinLedger nicht`);
      const currency = named.length ? onlyCurrency(named) : onlyCurrency(amount.currencies);
      if (!currency) return drop(t`Währung fehlt`);
      if ([amount, fee].some((a) => a.currencies.length && !a.currencies.includes(currency))) return drop(t`Beim Betrag steht eine andere Währung`);

      const kind = indexOf(map.kind) >= 0 ? kindOf(cell("kind")) : map.kind === "sign" ? (amount.negative ? "purchase" : "sale") : map.kind;
      const pieces = map.count ? cell("count").replace(/^x\s*|\s*x$|[.,]0+$/gi, "") : "1";
      const total = map.each ? cents * (Number(pieces) || 0) : cents;
      // Ohne die Zeile selbst zu ändern, bleibt sie an diesem Abdruck erkennbar, auch mit anderer Zuordnung.
      loose.push({ line, row: fingerprint([kind, ...(key ?? cells)].join("\u001f")), negative: amount.negative, kind, name: cell("name"), count: pieces, cents: kind === "sale" ? total - feeCents : total + feeCents,
        currency, ...when, place: cell("place"), ...(rough ? { rough } : {}) });
    };
    step();
  }
  // Käufe stehen oft mit Minus da. Was vom üblichen Vorzeichen abweicht, ist eher eine Rückbuchung.
  const minus = { purchase: 0, sale: 0 };
  for (const { kind, negative } of loose) minus[kind] += negative ? 1 : -1;
  const usual = { purchase: minus.purchase >= 0, sale: minus.sale > 0 };
  const deals = [];
  for (const { negative, ...deal } of loose) {
    if (map.kind !== "sign" && negative !== usual[deal.kind]) dropped.push({ line: deal.line, text: deal.name, reason: t`Das Vorzeichen passt nicht zu den anderen, vielleicht eine Rückbuchung`, bad: true });
    else deals.push(deal);
  }
  return { deals, dropped };
}
