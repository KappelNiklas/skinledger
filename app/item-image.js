/**
 * Bild zu einem Artikel, der nie im Inventar war: Es steht im Kopf seiner Seite am Steam-Markt. Ohne
 * Anmeldung, ein Abruf je Wunsch und danach gespeichert. Die Datei braucht Electron nicht, damit die
 * Tests sie laden können.
 */
const PAGE = "https://steamcommunity.com/market/listings/730/";
/** Die ganze Seite hat mehrere MB, das Bild kommt in den ersten 25 KB. */
const MOST_CHARS = 200_000;
const TIMEOUT_MS = 15000;

const imageIn = (text) => text.match(/<meta property="og:image" content="https:\/\/[^"/]+\/economy\/image\/([\w-]+)[/"]/)?.[1] ?? null;

/** Liefert { icon }, null darin heißt: Steam zeigt keins. null heißt: gerade nicht abrufbar. */
export async function loadItemImage(name, fetchFn) {
  if (typeof name !== "string" || !/^[^\p{C}]{1,200}$/u.test(name)) return null;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
  try {
    const res = await fetchFn(PAGE + encodeURIComponent(name), { credentials: "omit", signal: stop.signal });
    if (!res.ok) return res.status === 404 ? { icon: null } : null;
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let text = "";
    let icon = null;
    while (!icon && text.length < MOST_CHARS) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
      icon = imageIn(text);
    }
    return { icon };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    // Bricht den Rest der Seite ab.
    stop.abort();
  }
}
