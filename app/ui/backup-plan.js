/** Regeln der automatischen Sicherung: wann, unter welchem Namen und was dabei weg darf. Ohne Speicher und Oberfläche. */
import { locale, t } from "./lib/i18n.js";
import { hasData } from "./backup-file.js";
import { isoToday } from "./manual.js";

const DAY_MS = 864e5;
/** Wählbare Zeiträume in Tagen. 0 heißt aus. */
export const PERIODS = [0, 7, 30];
const KEEP = 8;
const OWN = /^skinledger-automatisch-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.json$/;

/** Mit Uhrzeit, damit auch am selben Tag nie eine Sicherung eine andere überschreibt. */
export const autoName = (now = new Date()) => `skinledger-automatisch-${isoToday(now)}_${now.toTimeString().slice(0, 8).replaceAll(":", "-")}.json`;

/** Eigene Dateien, für die nach dem Schreiben von `written` kein Platz mehr ist. */
export const surplus = (names, written) => names.filter((name) => OWN.test(name) && name !== written).sort().reverse().slice(KEEP - 1);

/** Einträge je Quelle, dazu eigene Einträge und der Inventarverlauf. */
export const countParts = ({ ledger = {}, manual, history }) => ({
  ...Object.fromEntries(Object.entries(ledger).map(([id, source]) => [id, source.entries.length])),
  manual: manual?.length ?? 0, history: history?.events?.length ?? 0,
});
/** Fehlt gegenüber `before` irgendwo mehr als ein Fünftel, können Daten verloren gegangen sein. */
export const hasShrunk = (before, now) => Object.entries(before).some(([part, count]) => (now[part] ?? 0) < count * 0.8);

const dayText = (time) => new Date(time).toLocaleDateString(locale, { dateStyle: "medium" });
// Zeiten in der Zukunft stammen von einer verstellten Uhr und würden sonst lange alles aufhalten.
const age = (time, now) => (time && time <= now ? now - time : Infinity);
export const isBackupDue = ({ folder, days, savedAt }, now = Date.now()) => Boolean(folder && days) && age(savedAt, now) >= days * DAY_MS;
/** `since` ist der Tag, seit dem gesichert werden soll. */
const isOverdue = ({ days, savedAt, since }, now) => Boolean(days) && Math.min(age(savedAt, now), age(since, now)) > 2 * days * DAY_MS;

/** Warum sich der gespeicherte Stand gerade nicht zum Sichern eignet, sonst null. */
export function notReady(saved) {
  if (!hasData(saved)) return "empty";
  const unfinished = Object.values(saved.ledger ?? {}).some((source) => source.entries?.length && source.complete === false);
  return saved.syncing || unfinished || saved.history?.older ? "incomplete" : null;
}

const REASONS = {
  folder: t`Der Ordner ist gerade nicht erreichbar.`,
  write: t`In den Ordner lässt sich gerade nicht schreiben. Vielleicht ist er voll oder schreibgeschützt.`,
  failed: t`Die Sicherung ließ sich nicht erstellen.`,
  incomplete: t`Deine Daten sind noch nicht vollständig geladen.`,
  empty: t`Es gibt noch keine Daten zum Sichern.`,
  busy: t`SkinLedger lädt gerade und sichert danach.`,
};
const ADVICE = {
  folder: t`Schließe das Laufwerk an oder wähle in den Einstellungen einen anderen Ordner.`,
  write: t`Schaffe dort Platz oder wähle in den Einstellungen einen anderen Ordner.`,
  failed: t`Speichere in den Einstellungen eine Sicherung von Hand.`,
  incomplete: t`Öffne den Browser und klicke auf „Aktualisieren“.`,
};

/** Was in den Einstellungen steht (`status`) und nach langer Zeit ohne Sicherung oben im Fenster (`note`). */
export function describeBackup(state, problem, now = Date.now()) {
  const last = state.savedAt ? t`Zuletzt gesichert: ${dayText(state.savedAt)}.` : t`Noch nicht gesichert.`;
  if (!state.days) return { status: state.savedAt ? last : "" };
  if (!problem) return { status: last };
  const status = `${last} ${REASONS[problem]}`;
  if (!ADVICE[problem]) return { status };
  if (!isOverdue(state, now)) return { status: `${status} ${t`SkinLedger versucht es später noch einmal.`}` };
  return { status: `${status} ${ADVICE[problem]}`, bad: true, note: `${t`Die automatische Sicherung klappt seit Längerem nicht.`} ${status} ${ADVICE[problem]}` };
}
