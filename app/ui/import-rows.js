/**
 * Macht aus Tabellenzeilen Käufe und Verkäufe. `guess` schlägt die Zuordnung vor, `convertTable` rechnet mit ihr:
 * { deals, dropped, open }. Keine Zeile verschwindet: Was kein Geschäft wird, steht mit Grund in `dropped`,
 * `bad` heißt dort, dass etwas daran unklar ist. `open` nennt, was die Person noch zuordnen muss.
 */
import { CURRENCIES, HEADINGS, NOT_MEANT, currenciesOf, isFinished, kindOf, onlyCurrency, plainHeading } from "./import-words.js";
import { checkEntry, isoToday } from "./manual.js";
import { rateOn } from "./lib/rates.js";
import { formatDay } from "./lib/ui.js";
import { fingerprint } from "./lib/util.js";

const pad = (n) => String(n).padStart(2, "0");
export const localDay = (time) => isoToday(new Date(time));

// ---------- Datum

const MONTHS = { jan: 1, feb: 2, mar: 3, "mär": 3, mrz: 3, apr: 4, may: 5, mai: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, okt: 10, nov: 11, dec: 12, dez: 12 };
const CLOCK = /(\d{1,2}):(\d\d)(?::(\d\d)(?:[.,]\d+)?)?\s*([ap]\.?m\.?)?\s*(z\b|utc|gmt)?\s*([+-]\d\d:?\d\d)?/i;
const SLASHED = /^(\d{1,2})([./-])(\d{1,2})\2(\d{4}|\d\d)(?!\d)/;

/** true: Tag zuerst, false: Monat zuerst, null: „03/04/2025“ lässt beides zu. Ohne solche Daten undefined. */
export function dayFirstOf(values) {
  const pairs = values.map((v) => v.match(SLASHED)).filter((m) => m && m[2] !== ".");
  if (!pairs.length) return undefined;
  const [first, second] = [pairs.some((m) => m[1] > 12), pairs.some((m) => m[3] > 12)];
  return first === second ? null : first;
}

/** { day, time } mit `time` in Millisekunden, falls eine Uhrzeit dabei ist, sonst null. */
export function parseWhen(text, dayFirst) {
  const t = text.trim();
  if (/^\d{10}(\d{3})?$/.test(t)) {
    const time = Number(t.padEnd(13, "0"));
    return { day: localDay(time), time };
  }
  let [match, year, month, day] = [];
  if ((match = t.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?/))) [, year, month, day] = match.map(Number);
  else if ((match = t.match(SLASHED))) {
    const tag = match[2] === "." || dayFirst;
    [year, month, day] = [Number(match[4]) + (match[4].length === 2 ? 2000 : 0), Number(match[tag ? 3 : 1]), Number(match[tag ? 1 : 3])];
  } else if ((match = t.match(/(\d{1,2})(?:\.|st|nd|rd|th)?[\s-]+(\p{L}{3,})\.?,?[\s-]+(\d{4})/u))) [day, month, year] = [Number(match[1]), MONTHS[match[2].slice(0, 3).toLowerCase()], Number(match[3])];
  else if ((match = t.match(/(\p{L}{3,})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/u))) [day, month, year] = [Number(match[2]), MONTHS[match[1].slice(0, 3).toLowerCase()], Number(match[3])];
  else return null;
  const date = new Date(year, month - 1, day);
  if (!month || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  const clock = t.slice(match.index + match[0].length).match(CLOCK);
  if (!clock) return { day: `${year}-${pad(month)}-${pad(day)}`, time: null };
  const half = clock[4]?.[0].toLowerCase();
  const hour = half ? (clock[1] % 12) + (half === "p" ? 12 : 0) : Number(clock[1]);
  if (hour > 23 || clock[2] > 59) return null;
  if (!clock[5] && !clock[6]) return { day: `${year}-${pad(month)}-${pad(day)}`, time: new Date(year, month - 1, day, hour, clock[2], clock[3] ?? 0).getTime() };
  // Mit Zeitzone kann der Tag hier schon ein anderer sein.
  const [sign, hours, minutes] = clock[6] ? [clock[6][0] === "-" ? -1 : 1, Number(clock[6].slice(1, 3)), Number(clock[6].slice(-2))] : [1, 0, 0];
  const time = Date.UTC(year, month - 1, day, hour, clock[2], clock[3] ?? 0) - sign * (hours * 60 + minutes) * 60000;
  return { day: localDay(time), time };
}

// ---------- Betrag

/** "−1.234,50 €" -> { digits, negative, currencies }. null, wenn etwas dabei steht, das kein Betrag ist. */
function readAmount(text) {
  const plain = text.replace(/[\s'’]/g, "").replace(/[−–]/g, "-");
  const numbers = plain.match(/\d[\d.,]*/g);
  if (numbers?.length !== 1) return null;
  const rest = plain.replace(numbers[0], "");
  const label = rest.replace(/[-+()]/g, "").replace(/^\.|\.$/g, "");
  // „$5.00 USD“ nennt die Währung zweimal.
  const parts = (label.match(/\p{L}+|[^\p{L}]/gu) ?? []).map(currenciesOf);
  const currencies = currenciesOf(label) ?? (parts.every(Boolean) ? parts.reduce((a, b) => a.filter((c) => b.includes(c))) : null);
  return currencies && { digits: numbers[0].replace(/[.,]$/, ""), negative: /-|^\(.*\)$/.test(rest), currencies };
}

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

/** Währung, die schon in der Überschrift steht, etwa „Betrag (EUR)“ oder „Price $“. */
const headingCurrency = (heading) => onlyCurrency((heading.match(/\b[A-Z]{3}\b|[€$£¥元]/g) ?? []).map(currenciesOf).find((list) => list?.length) ?? []);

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
  if (!CURRENCIES.includes(deal.currency)) return { reason: `Für die Währung „${deal.currency}“ gibt es keinen EZB-Kurs` };
  const known = rates[deal.currency];
  if (!known) return { reason: `EZB-Kurs für ${deal.currency} nicht geladen. Prüfe dein Internet und wähle die Datei noch einmal` };
  const date = new Date(`${deal.day}T12:00`);
  const rate = Number.isNaN(date.getTime()) ? null : rateOn(date, known);
  if (!rate) return { reason: `Für ${deal.currency} gibt es am ${Number.isNaN(date.getTime()) ? "unbekannten Tag" : formatDay(date)} keinen EZB-Kurs` };
  return { ...deal, cents: Math.round(deal.cents / rate), currency: "EUR", original: { cents: deal.cents, currency: deal.currency } };
}

const LOADED = /^(steam|csfloat)/i;

/** Letzte Prüfung für alle Formate, dieselbe wie im Formular. Liefert wieder { deals, dropped }. */
export function finish({ deals, dropped }, { rates = {}, today } = {}) {
  const [good, bad] = [[], [...dropped]];
  for (const deal of deals) {
    const drop = (reason, isBad = true) => bad.push({ line: deal.line, text: deal.name || "Ohne Namen", reason, bad: isBad });
    if (LOADED.test(deal.place)) {
      drop(`Käufe und Verkäufe bei „${deal.place}“ lädt SkinLedger selbst`, false);
      continue;
    }
    const day = checkEntry({ ...deal, amount: "1" }, today).problems.day;
    if (day) {
      drop(deal.day ? day.replace(/\.$/, "") : "Datum fehlt");
      continue;
    }
    const euro = toEuro(deal, rates);
    if (euro.reason) {
      drop(euro.reason);
      continue;
    }
    const { entry, problems } = checkEntry({ ...euro, amount: (euro.cents / 100).toFixed(2) }, today);
    if (problems.name) drop("Artikel fehlt");
    else if (problems.count) drop(`Anzahl „${deal.count}“ geht nicht`);
    else if (problems.amount) drop(euro.cents > 0 ? "Betrag ist zu groß" : euro.cents < 0 ? "Die Gebühr ist höher als der Preis" : "Betrag ist 0");
    else good.push({ ...euro, name: entry.name, count: entry.count, cents: entry.cents, place: entry.place });
  }
  return { deals: good, dropped: bad.sort((a, b) => (a.line ?? 0) - (b.line ?? 0)) };
}

/** Was noch fehlt, bevor überhaupt gerechnet werden kann. */
export function openFields(table, map) {
  const needsCurrency = !map.currency && !cellsOf(table, map.amount).every((cell) => onlyCurrency(readAmount(cell)?.currencies ?? ["EUR"]));
  return ["name", "date", "amount", "kind"].filter((field) => !map[field])
    .concat(map.date && map.dayFirst === null ? ["dayFirst"] : [], map.amount && needsCurrency ? ["currency"] : []);
}

export function convertTable(table, map) {
  const decimal = table.numeric ? "." : decimalOf([...cellsOf(table, map.amount), ...cellsOf(table, map.fee)]);
  const dropped = table.before.map(({ line, cells }) => ({ line, text: cells.filter(Boolean).join(", "), reason: "Steht über den Spaltennamen", bad: false }));
  const loose = [];
  for (const { line, cells } of table.rows) {
    const cell = (field) => cells[indexOf(map[field])] ?? "";
    const text = cell("name") || cells.filter(Boolean).slice(0, 4).join(", ");
    const drop = (reason, bad = true) => dropped.push({ line, text, reason, bad });
    const step = () => {
      if (cells.slice(table.columns.length).some(Boolean)) return drop("Mehr Spalten als die Kopfzeile, die Werte sind verschoben");
      if (indexOf(map.kind) >= 0) {
        const kind = kindOf(cell("kind"));
        if (kind === "other" || (kind === null && cell("kind"))) return drop(`Art „${cell("kind")}“ ist kein Kauf oder Verkauf`, kind === null);
        if (!kind) return drop("Art fehlt");
      }
      if (map.status) {
        const finished = isFinished(cell("status"));
        if (finished === false) return drop(`Nicht abgeschlossen („${cell("status")}“)`, false);
        if (finished === null) return drop(cell("status") ? `Status „${cell("status")}“ ist unbekannt` : "Status fehlt");
      }
      const when = parseWhen(cell("date"), map.dayFirst);
      if (!when) return drop(cell("date") ? `Datum „${cell("date")}“ ist unklar` : "Datum fehlt");
      const amount = readAmount(cell("amount"));
      const cents = amount && centsOf(amount.digits, decimal);
      if (cents === null) return drop(cell("amount") ? `Betrag „${cell("amount")}“ ist unklar` : "Betrag fehlt");
      const fee = cell("fee") ? readAmount(cell("fee")) : { digits: "0", currencies: [] };
      const feeCents = fee && centsOf(fee.digits, decimal);
      if (feeCents === null) return drop(`Gebühr „${cell("fee")}“ ist unklar`);

      const chosen = indexOf(map.currency) >= 0 ? cell("currency") : map.currency;
      const named = currenciesOf(chosen);
      if (!named) return drop(`Währung „${chosen}“ kennt SkinLedger nicht`);
      const currency = named.length ? onlyCurrency(named) : onlyCurrency(amount.currencies);
      if (!currency) return drop("Währung fehlt");
      if ([amount, fee].some((a) => a.currencies.length && !a.currencies.includes(currency))) return drop("Beim Betrag steht eine andere Währung");

      const kind = indexOf(map.kind) >= 0 ? kindOf(cell("kind")) : map.kind === "sign" ? (amount.negative ? "purchase" : "sale") : map.kind;
      const pieces = map.count ? cell("count").replace(/^x\s*|\s*x$|[.,]0+$/gi, "") : "1";
      const total = map.each ? cents * (Number(pieces) || 0) : cents;
      // Ohne die Zeile selbst zu ändern, bleibt sie an diesem Abdruck erkennbar, auch mit anderer Zuordnung.
      loose.push({ line, row: fingerprint([kind, ...cells].join("\u001f")), negative: amount.negative, kind, name: cell("name"), count: pieces, cents: kind === "sale" ? total - feeCents : total + feeCents,
        currency, ...when, place: cell("place") });
    };
    step();
  }
  // Käufe stehen oft mit Minus da. Was vom üblichen Vorzeichen abweicht, ist eher eine Rückbuchung.
  const minus = { purchase: 0, sale: 0 };
  for (const { kind, negative } of loose) minus[kind] += negative ? 1 : -1;
  const usual = { purchase: minus.purchase >= 0, sale: minus.sale > 0 };
  const deals = [];
  for (const { negative, ...deal } of loose) {
    if (map.kind !== "sign" && negative !== usual[deal.kind]) dropped.push({ line: deal.line, text: deal.name, reason: "Das Vorzeichen passt nicht zu den anderen, vielleicht eine Rückbuchung", bad: true });
    else deals.push(deal);
  }
  return { deals, dropped };
}
