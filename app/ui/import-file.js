/**
 * Liest eine Datei von einem anderen Marktplatz als Tabelle: { columns, rows: [{ line, cells }], numeric }.
 * CSV mit jedem üblichen Trennzeichen oder JSON. Was die Spalten bedeuten, klärt import-rows.js.
 */
import { t } from "./lib/i18n.js";
import { headingScore } from "./lib/import-words.js";

/** Fehler mit einer Meldung, die direkt in der Oberfläche stehen darf. */
export class ImportError extends Error {}

const MOST_BYTES = 10_000_000;
/** So viele Zeilen reichen, um Trennzeichen und Überschrift zu finden. */
const LOOK_AT = 30;

/** Bytes -> Text. Excel speichert CSV oft nicht als UTF-8. */
export function decode(buffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes.length > MOST_BYTES) throw new ImportError(t`Diese Datei ist größer als 10 MB. Teile sie auf.`);
  const starts = (text) => [...text].every((c, i) => bytes[i] === c.charCodeAt(0));
  if (starts("PK") || (bytes[0] === 0xd0 && bytes[1] === 0xcf)) throw new ImportError(t`Das ist eine Excel-Datei. Öffne sie und speichere sie als CSV.`);
  if (starts("%PDF")) throw new ImportError(t`PDF-Dateien kann SkinLedger nicht lesen, nur CSV und JSON.`);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** { records: [{ line, cells }], open }. `open` ist die Zeile eines Anführungszeichens, das nie zugeht. */
export function parseCsv(text, separator) {
  const records = [];
  let [cells, cell, line, start, quotedAt, at] = [[], "", 1, 1, 0, 0];
  const endCell = () => {
    cells.push(cell.trim());
    cell = "";
  };
  const endRow = () => {
    endCell();
    if (cells.some(Boolean)) records.push({ line: start, cells });
    cells = [];
  };
  while (at < text.length) {
    const c = text[at++];
    if (c === "\n") line++;
    if (quotedAt) {
      if (c !== '"') cell += c;
      else if (text[at] === '"') cell += text[at++];
      else quotedAt = 0;
    } else if (c === '"' && !cell.trim()) {
      quotedAt = line;
      cell = "";
    } else if (c === separator) endCell();
    else if (c === "\n") {
      endRow();
      start = line;
    } else if (c !== "\r") cell += c;
  }
  endRow();
  return { records, open: quotedAt };
}

const hasDate = (cells) => cells.some((cell) => /^\d{4}-\d\d-\d\d|^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|^\d{10}(\d{3})?$/.test(cell));

function csvTable(text) {
  const named = text.match(/^sep=(.)\r?\n/i);
  // Die Zeile bleibt als leere stehen, damit die Zeilennummern zur Datei passen.
  const body = named ? text.slice(named[0].length - 1) : text;
  const read = (separator) => {
    const parsed = parseCsv(body, separator);
    const head = parsed.records.slice(0, LOOK_AT);
    const width = Math.max(0, ...head.map((r) => r.cells.length));
    const same = head.filter((r) => r.cells.length === width).length;
    return { ...parsed, width, score: width < 2 ? 0 : Math.max(...head.map((r) => headingScore(r.cells))) * 100 + (same / head.length) * width };
  };
  const { records, open, width } = (named ? [named[1]] : [";", ",", "\t"]).map(read).sort((a, b) => b.score - a.score)[0];
  if (open) throw new ImportError(t`In Zeile ${open} beginnt ein Anführungszeichen, das nie endet. Die Datei ist beschädigt oder unvollständig.`);
  if (width < 2) throw new ImportError(t`In dieser Datei steht keine Tabelle, die SkinLedger erkennt.`);
  // Vor den Spaltennamen stehen manchmal noch ein Titel oder ein Zeitraum.
  const scores = records.slice(0, LOOK_AT).map((r) => headingScore(r.cells));
  const best = Math.max(...scores);
  let at = best >= 2 ? scores.indexOf(best) : records.findIndex((r) => r.cells.length === width);
  if (best < 2 && hasDate(records[at].cells)) at = -1;
  // Die meisten Zeilen geben die Breite vor. Eine einzelne breitere ist verrutscht und fällt später auf.
  const widths = records.slice(at + 1, at + 1 + LOOK_AT).map((r) => r.cells.length).sort((a, b) => a - b);
  const length = Math.max(widths[Math.floor(widths.length / 2)] ?? 0, at < 0 ? 0 : records[at].cells.length);
  const columns = Array.from({ length }, (_, i) => (at < 0 ? "" : records[at].cells[i]) || t`Spalte ${i + 1}`);
  return { columns, rows: records.slice(at + 1), before: records.slice(0, Math.max(0, at)), numeric: false };
}

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

/** Verschachteltes wird zu Spalten wie „price.amount“. */
function flatten(object, prefix = "", into = {}) {
  for (const [key, value] of Object.entries(object)) {
    if (isObject(value)) flatten(value, `${prefix}${key}.`, into);
    else into[prefix + key] = Array.isArray(value) ? JSON.stringify(value) : String(value ?? "");
  }
  return into;
}

/** Die längste Liste von Objekten, egal wie tief sie steckt. */
function longestList(value, depth = 0) {
  if (depth > 5 || typeof value !== "object" || value === null) return [];
  const own = Array.isArray(value) ? value.filter(isObject) : [];
  return Object.values(value).map((v) => longestList(v, depth + 1)).reduce((a, b) => (b.length > a.length ? b : a), own);
}

export function jsonTable(data) {
  const items = longestList(data).map((item) => flatten(item));
  if (!items.length) throw new ImportError(t`In dieser JSON-Datei steht keine Liste mit Käufen oder Verkäufen.`);
  const columns = [...new Set(items.flatMap(Object.keys))];
  return { columns, rows: items.map((item, i) => ({ line: i + 1, cells: columns.map((c) => item[c] ?? "") })), before: [], numeric: true };
}

/** Text der Datei -> { json } oder { table }. */
export function readFile(text) {
  const plain = text.replace(/^﻿/, "");
  if (!plain.trim()) throw new ImportError(t`Diese Datei ist leer.`);
  if (/^\s*[[{]/.test(plain)) {
    try {
      return { json: JSON.parse(plain) };
    } catch {
      throw new ImportError(t`Diese JSON-Datei ist beschädigt oder unvollständig.`);
    }
  }
  if (/^\s*<(!doctype|html|\?xml)/i.test(plain)) throw new ImportError(t`Das ist eine Webseite, keine Tabelle. SkinLedger liest CSV und JSON.`);
  const table = csvTable(plain);
  if (!table.rows.length) throw new ImportError(t`In dieser Datei stehen nur Spaltennamen, keine Käufe oder Verkäufe.`);
  return { table };
}
