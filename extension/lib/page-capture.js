/**
 * Macht aus der offenen Seite einen einfachen Baum aus sichtbarem Text. Was davon Käufe sind, klärt page-rows.js.
 *
 * Diese Funktion läuft in der fremden Seite, eingeschleust von popup.js. Der Browser überträgt nur ihren
 * Quelltext, sie darf deshalb nichts von außen benutzen. Sie liest nur: kein Klick, kein Abruf, keine Eingabefelder,
 * keine Cookies. Das Ergebnis bleibt in der Erweiterung.
 *
 * Knoten: { t: Tag, k: [Knoten oder Text], i: fließt im Text, r: Rolle, s: durchgestrichen, b: Knopf, a: Link,
 * on: ausgewählt, c: Seitenguthaben, d: maschinenlesbares Datum, n: Titel, l: Spaltenname, w: Spaltenbreite }
 */
export function capturePage() {
  const SKIP = new Set(["script", "style", "noscript", "template", "iframe", "object", "embed", "canvas", "video", "audio", "input", "textarea", "select", "head"]);
  const CELLS = new Set(["td", "th", "thead"]);
  const LONGEST = 300;
  const DEEPEST = 200;
  let left = 60000;
  let cut = false;
  // Unsichtbare Trennstriche stehen mitten in Wörtern wie „Kaufpreis“, dann passt keine Überschrift mehr.
  const short = (text) => text.replace(/\p{Cf}/gu, "").replace(/\s+/g, " ").slice(0, LONGEST);

  function read(el, depth) {
    if (left-- <= 0 || depth > DEEPEST) {
      cut = true;
      return null;
    }
    const t = el.localName;
    if (SKIP.has(t)) return null;
    const style = getComputedStyle(el);
    // Eine ausgeblendete Zelle bleibt als leere stehen, sonst verrutschen die Spalten. Ausgeblendete Spaltennamen gelten trotzdem.
    const hidden = style.display === "none";
    if (hidden && t === "td") return { t, k: [] };
    if (hidden && !CELLS.has(t)) return null;
    const node = { t, k: [] };
    const attribute = (name) => el.getAttribute(name) ?? "";
    const names = `${attribute("class")} ${t === "img" ? `${attribute("src")} ${attribute("alt")}` : ""} ${t === "use" ? attribute("href") : ""}`.slice(0, 1000);
    if (/^(inline|contents)$/.test(style.display) && t !== "br") node.i = 1;
    if (attribute("role")) node.r = attribute("role").slice(0, 20);
    if (/^(s|del|strike)$/.test(t) || style.textDecorationLine?.includes("line-through")) node.s = 1;
    if (t === "button" || node.r === "button") node.b = 1;
    if (t === "a") node.a = 1;
    if (attribute("aria-selected") === "true" || !["", "false"].includes(attribute("aria-current")) || /(^|[\s_-])(active|selected|current)(\s|$)/i.test(attribute("class"))) node.on = 1;
    if (/(^|[^a-z])coins?([^a-z]|$)/i.test(names)) node.c = 1;
    if (attribute("datetime")) node.d = short(attribute("datetime"));
    if (attribute("title") || attribute("alt")) node.n = short(attribute("title") || attribute("alt"));
    const label = attribute("data-label") || attribute("data-title") || attribute("data-th");
    if (label) node.l = short(label).slice(0, 60);
    if (el.colSpan > 1) node.w = Math.min(el.colSpan, 50);
    // Von Zeichnungen zählt nur, ob es eine Münze ist.
    if (t === "svg") {
      if ([...el.querySelectorAll("use")].some((use) => /coin/i.test(use.getAttribute("href") ?? use.getAttribute("xlink:href") ?? ""))) node.c = 1;
      return node.c ? node : null;
    }
    for (const child of el.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        const text = short(child.data);
        if (text.trim() && style.visibility === "visible") node.k.push(text);
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const inner = read(child, depth + 1);
        if (inner && (inner.k.length || inner.n || inner.c || inner.d || CELLS.has(inner.t))) node.k.push(inner);
      }
    }
    return node;
  }

  const tree = document.body ? read(document.body, 0) : null;
  return { host: location.hostname, path: `${location.pathname}${location.search}${location.hash}`.slice(0, 500), title: short(document.title), now: Date.now(), tree, cut };
}
