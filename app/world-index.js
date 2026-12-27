import { t } from "../extension/lib/i18n.js";

/**
 * Nachgebildeter Welt-ETF in Euro für den Vergleich unter „Inventar“. Für echte
 * Kurse eines ETF oder von MSCI fand sich keine Quelle, die den Abruf ohne Vertrag erlaubt. Frei nutzbar sind
 * Aktienkurse je Land: von der Weltbank, für die letzten Monate, die dort noch fehlen, von der OECD. Daraus entsteht ein Depot, das Anfang 2013
 * nach Börsenwert gekauft und seitdem behalten wurde.
 * Die Datei braucht Electron nicht, damit die Tests sie laden können.
 */
const FIRST = "2013-01";
/** Börsenwert Ende 2012 in Billionen US-Dollar (Weltbank, CM.MKT.LCAP.CD, CC BY 4.0) und Währung. */
const COUNTRIES = {
  USA: [18.7, "USD"], JPN: [3.5, "JPY"], GBR: [3.3, "GBP"], CAN: [2.1, "CAD"], FRA: [1.8, "EUR"], DEU: [1.5, "EUR"], AUS: [1.4, "AUD"], CHE: [1.2, "CHF"],
};
const CODES = Object.keys(COUNTRIES);
/** Annahme: So viel bringen Dividenden im Jahr nach Steuern und Kosten im Fonds. Die Kurse enthalten sie nicht. */
export const DIVIDENDS = 0.02;
const TIMEOUT_MS = 60000;
/** Die OECD antwortet ab und zu mit einem Fehler und kurz danach richtig. */
const RETRY_MS = 5000;

const WORLD_BANK = (until) => `https://api.worldbank.org/v2/country/${CODES.join(";")}/indicator/DSTKMKTXD?source=15&format=json&per_page=5000&date=${FIRST.replace("-", "M")}:${until.replace("-", "M")}`;
const OECD = (since) => `https://sdmx.oecd.org/public/rest/data/OECD.SDD.STES,DSD_STES@DF_FINMARK,4.0/${CODES.join("+")}.M.SHARE......?startPeriod=${since}&format=csvfile`;
const ECB = `https://data-api.ecb.europa.eu/service/data/EXR/M.USD+JPY+GBP+CAD+AUD+CHF.EUR.SP00.A?startPeriod=${FIRST}&format=csvdata&detail=dataonly`;

const nextMonth = (month) => {
  const [year, number] = month.split("-").map(Number);
  return number === 12 ? `${year + 1}-01` : `${year}-${String(number + 1).padStart(2, "0")}`;
};
const put = (table, group, month, value) => {
  if (/^\d{4}-\d\d$/.test(month) && value > 0) (table[group] ??= {})[month] = value;
};

/** { Land: { Monat: Kurs in US-Dollar } }. Länder nennt die Weltbank in `countryiso3code` oder nur in `country.id`. */
export function parseWorldBank(body) {
  const table = {};
  for (const row of body?.[1] ?? []) put(table, row.countryiso3code || row.country?.id, String(row.date).replace("M", "-"), row.value);
  return table;
}

/** Tabelle mit Kopfzeile -> { Gruppe: { Monat: Wert } }. Beide Quellen nennen Monat und Wert gleich. */
export function parseTable(csv, group) {
  const [head, ...lines] = csv.replace(/^﻿/, "").trim().split(/\r?\n/).map((line) => line.split(","));
  const [name, month, value] = [group, "TIME_PERIOD", "OBS_VALUE"].map((title) => head.indexOf(title));
  const table = {};
  for (const line of lines) put(table, line[name], line[month], Number(line[value]));
  return table;
}

/**
 * Monatswerte des Depots, 100 am Anfang: { d: Tage seit 1970, c: Wert }. `dollars` sind Kurse in US-Dollar,
 * `local` solche in Landeswährung für die Monate danach, `perEuro` die Einheiten je Euro. Alles sind
 * Monatsdurchschnitte, deshalb stehen sie an der Monatsmitte. Fehlt ein Land, endet der Verlauf davor.
 */
export function buildWorld(dollars, local, perEuro) {
  const total = CODES.reduce((sum, code) => sum + COUNTRIES[code][0], 0);
  const rate = (currency, month) => (currency === "EUR" ? 1 : perEuro[currency]?.[month]);
  /** Kurs eines Landes in Euro. Die OECD setzt an, wo die Weltbank aufhört. */
  const priceIn = (code, month, last) => {
    if (dollars[code]?.[month]) return dollars[code][month] / rate("USD", month);
    const currency = COUNTRIES[code][1];
    const inEuro = (m) => local[code]?.[m] / rate(currency, m);
    return last && (last.price * inEuro(month)) / inEuro(last.month);
  };
  const series = { d: [], c: [] };
  const last = {};
  const start = {};
  for (let month = FIRST, i = 0; ; month = nextMonth(month), i++) {
    let value = 0;
    for (const code of CODES) {
      const price = priceIn(code, month, last[code]);
      start[code] ??= price;
      value += (COUNTRIES[code][0] / total) * (price / start[code]);
      if (dollars[code]?.[month]) last[code] = { month, price };
    }
    if (!(value > 0)) return series;
    series.d.push(Date.parse(`${month}-15`) / 864e5);
    series.c.push(Math.round(100 * value * (1 + DIVIDENDS) ** (i / 12) * 1000) / 1000);
  }
}

/** Lädt den ganzen Verlauf. Die Anfragen sind für alle gleich und verraten nichts über die eigenen Käufe. null heißt: gerade nicht abrufbar. */
export async function loadWorld(fetchFn, { now = new Date(), retryMs = RETRY_MS } = {}) {
  const get = async (url) => {
    const ask = () => fetchFn(url, { credentials: "omit", signal: AbortSignal.timeout(TIMEOUT_MS) });
    let res = await ask();
    if (res.status >= 500) {
      await new Promise((resolve) => setTimeout(resolve, retryMs));
      res = await ask();
    }
    if (!res.ok) throw new Error(t`${new URL(url).hostname} antwortet mit Fehler ${res.status}`);
    return res;
  };
  try {
    const [dollars, perEuro] = await Promise.all([
      get(WORLD_BANK(now.toISOString().slice(0, 7))).then((res) => res.json()).then(parseWorldBank),
      get(ECB).then((res) => res.text()).then((csv) => parseTable(csv, "CURRENCY")),
    ]);
    const known = CODES.map((code) => Object.keys(dollars[code] ?? {}).sort().at(-1) ?? "");
    // Ohne die letzten Monate geht es auch, der Verlauf endet dann früher.
    const local = await get(OECD(known.sort()[0] || FIRST)).then((res) => res.text()).then((csv) => parseTable(csv, "REF_AREA")).catch(() => ({}));
    const series = buildWorld(dollars, local, perEuro);
    return series.d.length > 12 ? series : null;
  } catch (error) {
    console.error(t`Welt-ETF: ${error.message}`);
    return null;
  }
}
