/** Kurse anderer Währungen für den Datei-Import, von derselben Stelle der EZB wie der für US-Dollar (rates.js). */
import { t } from "../extension/lib/i18n.js";
import { dayKey, parseRates } from "../extension/lib/rates.js";
import { SourceError, request } from "../extension/lib/util.js";

const BEFORE_MS = 10 * 864e5;

/** { Tag: Einheiten je Euro } ab einem Tag. Nennt die EZB für diese Zeit nichts, ist das Ergebnis leer. */
export async function ecbRates(currency, since, { fetchFn, signal } = {}) {
  const url = `https://data-api.ecb.europa.eu/service/data/EXR/D.${currency}.EUR.SP00.A?startPeriod=${dayKey(new Date(since - BEFORE_MS))}&format=csvdata&detail=dataonly`;
  const res = await request(url, { credentials: "omit", signal }, fetchFn);
  if (res.status === 404) return {};
  if (!res.ok) throw new SourceError(t`Die EZB antwortet mit Fehler ${res.status}.`);
  const text = await res.text();
  return text.trim() ? parseRates(text) : {};
}
