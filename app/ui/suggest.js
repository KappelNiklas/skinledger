/** Vorschläge unter einem Textfeld. Die Liste des Browsers fände „ak47 redline“ nicht. */
import { el } from "./lib/ui.js";

const EDGE = 12;
const LEAST = 150;

/** `find(text)` liefert die Vorschläge, `onPick(text)` folgt auf eine Auswahl. `list` ist eine leere `ul` mit id. */
export function initSuggest(input, list, find, onPick = () => {}) {
  let active = -1;
  Object.assign(input, { role: "combobox", autocomplete: "off", spellcheck: false, ariaAutoComplete: "list", ariaExpanded: "false" });
  input.setAttribute("aria-controls", list.id);
  list.role = "listbox";
  list.hidden = true;

  const close = () => {
    list.hidden = true;
    active = -1;
    input.ariaExpanded = "false";
    input.removeAttribute("aria-activedescendant");
  };
  const pick = (text) => {
    input.value = text;
    close();
    onPick(text);
  };
  const select = (i) => {
    list.children[active]?.removeAttribute("aria-selected");
    active = i;
    list.children[i].ariaSelected = "true";
    list.children[i].scrollIntoView({ block: "nearest" });
    input.setAttribute("aria-activedescendant", list.children[i].id);
  };
  /** Frei über dem Fenster, sonst schnitte der Dialog die Liste ab. */
  const place = () => {
    const box = input.getBoundingClientRect();
    const below = innerHeight - box.bottom - EDGE;
    const up = below < LEAST && box.top > below;
    Object.assign(list.style, {
      left: `${box.left}px`, width: `${box.width}px`, maxHeight: `${(up ? box.top : below) - EDGE}px`,
      top: up ? "auto" : `${box.bottom + 4}px`, bottom: up ? `${innerHeight - box.top + 4}px` : "auto",
    });
  };
  const show = () => {
    const found = find(input.value.trim());
    close();
    if (!found.length || (found.length === 1 && found[0] === input.value)) return;
    list.replaceChildren(...found.map((text, i) => {
      const option = el("li", { id: `${list.id}-${i}`, role: "option", textContent: text });
      option.addEventListener("click", () => pick(text));
      return option;
    }));
    list.hidden = false;
    list.scrollTop = 0;
    input.ariaExpanded = "true";
    place();
  };

  input.addEventListener("input", show);
  input.addEventListener("click", () => list.hidden && show());
  input.addEventListener("blur", close);
  // Ein Klick in die Liste soll dem Feld nicht den Fokus nehmen.
  list.addEventListener("pointerdown", (event) => event.preventDefault());
  input.addEventListener("keydown", (event) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step) {
      event.preventDefault();
      if (list.hidden) show();
      const count = list.children.length;
      if (!list.hidden) select(active < 0 ? (step > 0 ? 0 : count - 1) : (active + step + count) % count);
    } else if (list.hidden) return;
    else if (event.key === "Enter" && active >= 0) {
      event.preventDefault();
      pick(list.children[active].textContent);
    } else if (event.key === "Escape") {
      // Schließt nur die Vorschläge, nicht das ganze Formular.
      event.preventDefault();
      close();
    }
  });
  addEventListener("resize", close);
  input.closest("dialog")?.addEventListener("scroll", close);
}
