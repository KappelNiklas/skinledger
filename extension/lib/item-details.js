/** Was Steams Inventar über ein einzelnes Stück verrät: Float, Muster, Lackierung, Sticker und Anhänger. */

/** Nummern der Angaben unter `asset_properties`. */
const [PATTERN, FLOAT, CERTIFICATE, CATALOG] = [1, 2, 6, 7];

/**
 * Nummer der Lackierung aus dem „Item Certificate“. Das ist dieselbe Nachricht wie im Inspect-Link
 * (CEconItemPreviewDataBlock), jedes Byte mit dem ersten verrechnet, am Ende vier Byte Prüfsumme.
 */
export function certificatePaint(text) {
  if (!/^(?:[0-9a-f]{2}){6,}$/i.test(text)) return null;
  const all = text.match(/../g).map((pair) => parseInt(pair, 16));
  const bytes = all.slice(1, -4).map((byte) => byte ^ all[0]);
  let at = 0;
  const number = () => {
    let value = 0;
    for (let shift = 1; at < bytes.length; shift *= 128) {
      const byte = bytes[at++];
      value += (byte & 127) * shift;
      if (byte < 128) break;
    }
    return value;
  };
  while (at < bytes.length) {
    const tag = number();
    // Die Lackierung ist Feld 4. Davor stehen nur einfache Zahlen.
    if (tag & 7) return null;
    const value = number();
    if (tag >> 3 === 4) return value;
  }
  return null;
}

/** Sticker, Aufnäher und Anhänger als Marktnamen, in der Reihenfolge am Stück. Steam nennt sie nur als Bildtitel im HTML. */
function attachedTo(description) {
  const html = (description.descriptions ?? []).map((part) => part.value ?? "").filter((text) => /title="(?:Sticker|Patch|Charm): /.test(text));
  if (!html.length) return [];
  const page = new DOMParser().parseFromString(html.join(""), "text/html");
  return [...page.querySelectorAll("img[title]")].map((img) => img.title.match(/^(Sticker|Patch|Charm): (.+)$/)).filter(Boolean).map(([, kind, name]) => `${kind} | ${name}`);
}

/** Einzelheiten eines Stücks: { paint, float, pattern, attached }. Was Steam nicht nennt, fehlt. */
export function readPiece(properties = [], description) {
  const find = (id) => properties.find((property) => property.propertyid === id);
  const float = Number(find(FLOAT)?.float_value);
  const attached = attachedTo(description);
  return {
    paint: Number(find(CATALOG)?.int_value) || certificatePaint(find(CERTIFICATE)?.string_value ?? ""),
    ...(float > 0 ? { float, pattern: Number(find(PATTERN)?.int_value) || 0 } : {}),
    ...(attached.length ? { attached } : {}),
  };
}
