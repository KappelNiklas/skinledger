import { t } from "./lib/i18n.js";
import { backgroundTask } from "./lib/background-task.js";
import { openExtensionPage } from "./lib/install.js";
import { capturePage } from "./lib/page-capture.js";
import { readPage } from "./lib/page-rows.js";
import { isLoaded, siteOf } from "./lib/sites.js";
import { $ } from "./lib/ui.js";

const tellReader = (message) => chrome.runtime.sendMessage({ to: "reader", ...message }).catch(() => false);
const online = async (extra) => (await backgroundTask("connect")) && tellReader(extra);

function show(connected) {
  $("state").className = `status ${connected ? "ok" : "warn"}`;
  $("state").textContent = connected ? t`Mit dem Programm verbunden` : t`Das Programm läuft nicht`;
}

$("open").addEventListener("click", async () => {
  // Läuft es noch nicht, startet Windows es über seine eigene Adresse.
  if (!(await online({ show: true }))) await chrome.tabs.create({ url: "skinledger://open" });
  close();
});

// ---------- Diese Seite übernehmen

const ELSE = t` Im Programm geht es sonst unter „Ausgaben“ mit „Datei einlesen“ oder „Eintragen“.`;
/** Warum eine Seite nichts hergibt, siehe readPage. */
const PROBLEMS = {
  nothing: t`Hier sind keine Käufe oder Verkäufe zu erkennen. Öffne deine Kauf- oder Verkaufshistorie und warte, bis sie geladen ist.${ELSE}`,
  offers: t`Das sieht nach Angeboten oder deinem Inventar aus, nicht nach abgeschlossenen Käufen. Öffne deine Kauf- oder Verkaufshistorie.${ELSE}`,
  undated: t`Hier stehen Artikel und Preise, aber keine Kauftage. Das ist wohl ein Inventar oder eine Angebotsliste. Öffne deine Kauf- oder Verkaufshistorie.${ELSE}`,
  public: t`Das sind wohl Verkäufe von allen, nicht deine. Öffne deine eigene Kauf- oder Verkaufshistorie.`,
  unknown: t`Ob das deine eigenen Käufe sind, ist nicht zu erkennen. Öffne deine Kauf- oder Verkaufshistorie.${ELSE}`,
  unpriced: t`Hier stehen Artikel und Tage, aber keine Beträge.${ELSE}`,
  coins: t`Hier stehen nur Beträge in Guthaben der Seite oder in Kryptowährung. Was das in Euro war, kann SkinLedger nicht wissen. Trage diese Käufe im Programm mit „Eintragen“ selbst ein.`,
  swaps: t`Hier stehen nur Tauschgeschäfte. Dabei ist kein Geld geflossen, SkinLedger rät keine Beträge. Hast du etwas dazugezahlt, trage es im Programm mit „Eintragen“ ein.`,
  // Antworten des Programms.
  open: t`Im Programm wartet noch eine Vorschau. Übernimm sie dort oder schließe das Fenster, dann klicke hier noch einmal.`,
  invalid: t`Das Programm hat die Einträge dieser Seite abgelehnt, weil etwas darin nicht passt. Gespeichert wurde nichts.${ELSE}`,
  silent: t`Das Programm hat nicht geantwortet. Vielleicht ist es älter als diese Erweiterung und kennt diesen Weg noch nicht. Aktualisiere es und versuche es dann noch einmal.`,
  offline: t`Die Verbindung zum Programm ist abgebrochen. Öffne es und versuche es noch einmal.`,
};

function say(text, tone = "warn") {
  Object.assign($("take-status"), { className: `status ${tone}`, textContent: text, hidden: false });
  // Mit Hinweis zu den Regeln ist das Fenster höher, als der Browser es zeigt.
  $("take-status").scrollIntoView({ block: "end" });
}

async function take(tab) {
  $("take").disabled = true;
  say(t`Seite wird gelesen …`, "busy");
  const page = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: capturePage }).then(([{ result }]) => result, () => null);
  if (!page?.tree) return say(t`Diese Seite lässt sich nicht lesen.${ELSE}`);
  const { problem, ...found } = readPage(page);
  if (problem) return say(PROBLEMS[problem]);
  const answer = (await online({ page: { host: page.host, ...found } })) || { problem: "offline" };
  if (answer.problem) return say(PROBLEMS[answer.problem] ?? PROBLEMS.invalid);
  if (answer.problem === undefined) return say(PROBLEMS.silent);
  // Dort steht alles Weitere, auch wie es mit der nächsten Seite geht.
  await online({ show: true });
  close();
}

async function initTake(connected) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  // Die Adresse nennt der Browser nur für den Tab, in dem das Symbol angeklickt wurde.
  const url = /^https?:/.test(tab?.url ?? "") ? new URL(tab.url) : null;
  $("take-box").hidden = false;
  if (!chrome.scripting) {
    $("take-hint").textContent = t`Dafür muss der Browser die neue Erweiterung noch laden: Klicke auf der Erweiterungsseite bei SkinLedger auf den runden Pfeil.`;
    $("take").textContent = t`Erweiterungsseite öffnen`;
    $("take").hidden = false;
    $("take").addEventListener("click", openExtensionPage);
    return;
  }
  if (!url) return void ($("take-hint").textContent = t`Öffne deine Kauf- oder Verkaufshistorie auf einer Handelsseite und klicke dort noch einmal auf dieses Symbol.`);
  if (isLoaded(url.hostname)) return void ($("take-hint").textContent = t`Steam und CSFloat lädt SkinLedger selbst, hier musst du nichts übernehmen.`);
  const site = siteOf(url.hostname);
  $("take-hint").textContent = t`Liest auf ${site.name}, was gerade geladen ist, und zeigt es im Programm zum Prüfen. Gespeichert wird erst, wenn du dort bestätigst.`;
  $("take-rule").hidden = !site.forbids;
  $("take-rule").textContent = t`${site.name} verbietet in den Regeln, Daten automatisch auszulesen. Ob das auch für diesen einen Klick auf deine eigenen Käufe gilt, ist nicht geklärt.${site.file ? t` Dort gibt es auch eine Datei zum Herunterladen, die du im Programm einlesen kannst.` : ""}`;
  $("take").hidden = false;
  $("take").disabled = !connected;
  if (!connected) $("take-hint").textContent = t`Öffne zuerst das Programm, dann kannst du die Käufe von dieser Seite übernehmen.`;
  $("take").addEventListener("click", () => take(tab).catch((error) => {
    console.error(error);
    say(t`Beim Lesen ist etwas schiefgegangen.${ELSE}`, "bad");
  }).finally(() => ($("take").disabled = false)));
}

const connected = Boolean(await online());
show(connected);
await initTake(connected);
