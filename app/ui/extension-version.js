/** Vergleicht Versionen wie "1.10.0" Zahl für Zahl. Eine fehlende ist älter als jede andere. */
export function compareVersions(a, b) {
  const [left, right] = [a, b].map((version) => (version ? version.split(".").map(Number) : [-1]));
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference) return Math.sign(difference);
  }
  return 0;
}

/**
 * Was zu tun ist, damit Erweiterung und Programm zusammenpassen:
 *   "reload"  im Ordner liegt schon die neue, der Browser muss sie nur neu laden
 *   "load"    der Browser benutzt einen anderen Ordner mit einer alten Kopie
 *   "app"     die Erweiterung ist neuer als das Programm
 *   null      nichts
 * `shipped` liegt dem Programm bei, `version` läuft im Browser, `folder` liegt dort im Ordner.
 * `outdated` siehe lib/install.js, `bridge` sagt, um wie viel das Protokoll der Erweiterung neuer ist.
 */
export function extensionTask({ shipped, version, folder, outdated = false, bridge = 0 }) {
  const age = compareVersions(version, shipped);
  if (bridge > 0 || age > 0) return "app";
  if (!age && !outdated && !bridge) return null;
  return compareVersions(folder, shipped) < 0 ? "load" : "reload";
}
