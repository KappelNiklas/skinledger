import { t } from "./i18n.js";
import { SourceError, request } from "./util.js";

const ECB = "https://data-api.ecb.europa.eu/service/data/EXR/D.USD.EUR.SP00.A";

export function dayKey(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const addDays = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

export function parseRates(csv) {
  const [head, ...lines] = csv.trim().split(/\r?\n/).map((line) => line.split(","));
  const day = head.indexOf("TIME_PERIOD");
  const value = head.indexOf("OBS_VALUE");
  const rates = {};
  for (const line of lines) {
    const rate = Number(line[value]);
    if (/^\d{4}-\d\d-\d\d$/.test(line[day]) && rate > 0) rates[line[day]] = rate;
  }
  return rates;
}

/** Amtliche EZB-Referenzkurse: US-Dollar je Euro, ein Wert pro Bankarbeitstag. */
export async function loadRates(since, { signal, fetchFn } = {}) {
  const url = `${ECB}?startPeriod=${dayKey(addDays(since, -10))}&format=csvdata&detail=dataonly`;
  const res = await request(url, { credentials: "omit", signal }, fetchFn);
  if (!res.ok) throw new SourceError(t`Die EZB antwortet mit Fehler ${res.status}.`);
  const rates = parseRates(await res.text());
  if (!Object.keys(rates).length) throw new SourceError(t`Die EZB hat keine Kurse geliefert.`);
  return rates;
}

/** Kurs des Tages; an Wochenenden und Feiertagen der letzte davor. */
export function rateOn(date, rates) {
  for (let back = 0; back <= 10; back++) {
    const rate = rates[dayKey(addDays(date, -back))];
    if (rate) return rate;
  }
  return null;
}
