/** Findet Texte der Oberfläche ohne Übersetzung in extension/lib/texts.js. Läuft bei `npm test` mit. */
import { readFileSync, readdirSync } from "node:fs";
import { TEXTS } from "../extension/lib/texts.js";

const ROOT = new URL("../", import.meta.url);
const PAGES = ["app/ui/dashboard.html", "extension/popup.html"];
const FOLDERS = ["app/", "app/ui/", "extension/", "extension/lib/"];
/** Heißen überall gleich. */
const SAME = /^(AK-47 .*|Skinport|SkinLedger|CSFloat|[a-z.]+\.com|, Float \{0\}|…|Name)$/;
const read = (file) => readFileSync(new URL(file, ROOT), "utf8").replaceAll("\r\n", "\n");

/** Liest ab dem Zeichen nach dem öffnenden ` und liefert den Schlüssel. Texte in ${…} findet die Suche selbst. */
function keyAt(code, start) {
  let key = "", count = 0;
  for (let i = start; code[i] !== "`"; i++) {
    if (code[i] === "\\") key += code[++i] === "n" ? "\n" : code[i];
    else if (code.startsWith("${", i)) {
      key += `{${count++}}`;
      i = endOfValue(code, i + 2);
    } else key += code[i];
  }
  return key;
}

function endOfValue(code, i) {
  for (let depth = 1; ; i++) {
    if (code[i] === "`") i = endOfText(code, i + 1);
    else if (code[i] === "{") depth++;
    else if (code[i] === "}" && !--depth) return i;
  }
}

function endOfText(code, i) {
  for (; code[i] !== "`"; i++) {
    if (code[i] === "\\") i++;
    else if (code.startsWith("${", i)) i = endOfValue(code, i + 2);
  }
  return i;
}

export function usedTexts() {
  const keys = new Set();
  for (const page of PAGES) {
    const html = read(page).replace(/<head>[^]*?<\/head>|<!--[^]*?-->|<svg[^]*?<\/svg>/g, "");
    const texts = [...html.matchAll(/ (?:placeholder|aria-label|title)="([^"]*)"/g)].map((m) => m[1]).concat(html.split(/<[^>]*>/));
    for (const text of texts) if (/\p{L}/u.test(text)) keys.add(text.replaceAll("&amp;", "&").trim().replace(/\s+/g, " "));
  }
  for (const folder of FOLDERS) {
    for (const file of readdirSync(new URL(folder, ROOT)).filter((name) => name.endsWith(".js") && !["i18n.js", "texts.js"].includes(name))) {
      const code = read(folder + file);
      for (const { index } of code.matchAll(/(?<![\w$.`])t`/g)) keys.add(keyAt(code, index + 2));
      for (const [, one, many] of code.matchAll(/\bplural\([^"`]*"([^"]+)", "([^"]+)"\)/g)) keys.add(`{0} ${one}`).add(`{0} ${many}`);
    }
  }
  return keys;
}

export const missingTexts = () => [...usedTexts()].filter((key) => !SAME.test(key) && !Object.hasOwn(TEXTS, key));
