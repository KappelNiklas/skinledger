/**
 * Sprache der Oberfläche. Der deutsche Text ist zugleich der Schlüssel: t`Noch ${n} Tage` sucht „Noch {0} Tage“
 * in texts.js und bleibt deutsch, wenn dort nichts steht.
 *
 * Woher die Sprache kommt: Das Programm legt sie in `skinledgerLanguage` ab (app/language.js), sein Fenster
 * bekommt sie über preload.cjs. Die Erweiterung merkt sich die zuletzt vom Programm genannte.
 */
import { TEXTS } from "./texts.js";

/** Kürzel: [Name in der eigenen Sprache, Schreibweise von Zahlen und Tagen]. */
export const LANGUAGES = { de: ["Deutsch", "de-DE"], en: ["English", "en-GB"], ru: ["Русский", "ru-RU"], pl: ["Polski", "pl-PL"] };
const KEY = "language";
/** Stelle in den Einträgen von texts.js. */
const COLUMNS = { en: 0, ru: 1, pl: 2 };
const FORMS = { one: 0, few: 1, many: 2, other: 2 };

export const isLanguage = (code) => typeof code === "string" && Object.hasOwn(LANGUAGES, code);
/** Die erste Sprache des Systems, die es hier gibt, sonst Englisch. */
export const pickLanguage = (wanted) => wanted.map((tag) => String(tag).slice(0, 2).toLowerCase()).find(isLanguage) ?? "en";

function savedLanguage() {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null; // Im Hintergrunddienst und im Programm gibt es diesen Speicher nicht.
  }
}

export let language = [globalThis.skinledgerLanguage, globalThis.native?.language, savedLanguage()].find(isLanguage)
  ?? pickLanguage(globalThis.navigator?.languages ?? []);
export const locale = LANGUAGES[language][1];

/** Nur für die Erweiterung: Das Programm nennt seine Sprache mit jedem Auftrag. Texte ab jetzt stehen in ihr. */
export function useLanguage(code) {
  if (!isLanguage(code) || code === savedLanguage()) return;
  language = code;
  localStorage.setItem(KEY, code);
}

const fill = (text, values) => text.replace(/\{(\d)\}/g, (_, i) => values[i]);

/** Mehrzahlformen stehen als Liste da: Englisch [eins, viele], sonst [eins, wenige, viele]. Es zählt der erste Wert. */
function formOf(forms, value) {
  const form = FORMS[new Intl.PluralRules(language).select(Number(String(value).replace(/\D/g, "")))];
  return forms[Math.min(form, forms.length - 1)];
}

export function translate(key, values = []) {
  const found = TEXTS[key]?.[COLUMNS[language]];
  return fill(Array.isArray(found) ? formOf(found, values[0]) : found ?? key, values);
}

const keys = new WeakMap();
function keyOf(parts) {
  if (!keys.has(parts)) keys.set(parts, parts.reduce((text, part, i) => `${text}{${i - 1}}${part}`));
  return keys.get(parts);
}

/** Vorsatz für jeden Text, den jemand zu lesen bekommt. */
export const t = (parts, ...values) => translate(keyOf(parts), values);

/** „1 Kauf“ oder „5 Käufe“. Beides sind eigene Texte: „{0} Kauf“ und „{0} Käufe“. */
export const plural = (n, one, many) => translate(`{0} ${n === 1 ? one : many}`, [n.toLocaleString(locale)]);

const ATTRIBUTES = ["placeholder", "aria-label", "title"];

/** Übersetzt, was fest im HTML steht. */
export function translatePage() {
  document.documentElement.lang = language;
  if (language === "de") return;
  const change = (text) => text.replace(/\S[\s\S]*\S|\S/, (inner) => translate(inner.replace(/\s+/g, " "))).replace(/^\s+(?=\.)/, "");
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) if (texts.currentNode.data.trim()) texts.currentNode.data = change(texts.currentNode.data);
  for (const name of ATTRIBUTES) for (const node of document.querySelectorAll(`[${name}]`)) node.setAttribute(name, change(node.getAttribute(name)));
}
