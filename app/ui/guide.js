import { t } from "./lib/i18n.js";
import { $ } from "./lib/ui.js";

/** Kopiert `text` und sagt das kurz auf dem Knopf. */
async function copy(button, text) {
  await navigator.clipboard.writeText(text);
  if (button.dataset.label) return;
  button.dataset.label = button.textContent;
  button.textContent = t`Kopiert`;
  setTimeout(() => {
    button.textContent = button.dataset.label;
    delete button.dataset.label;
  }, 2000);
}

export const copyFolder = (button) => copy(button, $("extension-folder").textContent);
export const showFolder = () => native.showExtension();

/** Anleitung, wie die Erweiterung in den Browser kommt. */
export async function initGuide() {
  for (const button of document.querySelectorAll("[data-copy]")) button.addEventListener("click", () => copy(button, button.dataset.copy));
  $("show-folder").addEventListener("click", showFolder);
  $("copy-folder").addEventListener("click", () => copyFolder($("copy-folder")));
  $("extension-folder").textContent = await native.extensionFolder();
}
