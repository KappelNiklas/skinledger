/** Artikelnamen für Vorschläge: alles, was CSFloat führt, dazu eigene Artikel. Doppler auch mit Phase. */
import { phaseNames } from "./lib/phases.js";
import { nameFinder } from "./manual.js";

/** Alle Namen der Preisliste. null, solange sie fehlt. */
let listed = null;

export const hasNames = () => listed !== null;

/** Die Liste kommt ohne Browser direkt von CSFloat. true, wenn sie seit dem Aufruf dazugekommen ist. */
export async function loadNames() {
  if (listed) return false;
  const list = await native.itemNames().catch(() => null);
  if (!listed && list?.length) listed = list;
  return hasNames();
}

/** { own, names, findName }: eigene Artikel, alle Namen und die Suche nach dem genauen Namen. */
export function collectNames({ looks, skins }) {
  const sellable = Object.entries(looks).filter(([, look]) => look.sellable).map(([name]) => name);
  const own = new Set([...skins.map((skin) => skin.name), ...sellable]);
  // Die Preisliste nennt Doppler nur ohne Phase.
  const names = [...new Set([...own, ...(listed ?? [])].flatMap((name) => [name, ...phaseNames(name)]))];
  return { own, names, findName: nameFinder(names) };
}
