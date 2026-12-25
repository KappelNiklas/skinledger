/**
 * Was zum Stand des Updates zu sehen ist: `label` für das Symbol, `note` für die Meldung oben.
 * `free` sagt, dass ein Neustart gerade nichts unterbricht. `busy`: es wird geladen, `open`: ein
 * Fenster ist offen, in dem etwas Ungespeichertes stehen kann.
 */
export function describeUpdate({ phase, version, percent, failed }, { busy, open }) {
  if (phase === "loading") return { label: `Update auf ${version} wird geladen: ${percent} %` };
  if (phase === "available") {
    return failed ? { label: `Update auf ${version} noch einmal laden`, note: "Das Update hat nicht geklappt. Prüfe deine Internetverbindung und versuche es noch einmal." }
      : { label: `Update auf ${version} laden` };
  }
  if (phase !== "ready" && phase !== "installing") return {};
  const label = `Update auf ${version} ist geladen`;
  const restart = `SkinLedger installiert jetzt Version ${version} und startet neu. Das dauert ein paar Sekunden.`;
  if (phase === "installing") return { label, note: restart };
  if (busy) return { label, note: `${label}. SkinLedger startet damit neu, sobald deine Daten fertig geladen sind.` };
  if (open) return { label, note: `${label}. SkinLedger startet damit neu, sobald du das offene Fenster schließt.` };
  return { label, note: restart, free: true };
}
