import { t } from "./lib/i18n.js";

/**
 * Was zum Stand des Updates zu sehen ist: `label` für das Symbol, `note` für die Meldung oben.
 * `free` sagt, dass ein Neustart gerade nichts unterbricht. `busy`: es wird geladen, `open`: ein
 * Fenster ist offen, in dem etwas Ungespeichertes stehen kann.
 */
export function describeUpdate({ phase, version, percent, failed }, { busy, open }) {
  if (phase === "loading") return { label: t`Update auf ${version} wird geladen: ${percent} %` };
  if (phase === "available") {
    return failed ? { label: t`Update auf ${version} noch einmal laden`, note: t`Das Update hat nicht geklappt. Prüfe deine Internetverbindung und versuche es noch einmal.` }
      : { label: t`Update auf ${version} laden` };
  }
  if (phase !== "ready" && phase !== "installing") return {};
  const label = t`Update auf ${version} ist geladen`;
  const restart = t`SkinLedger installiert jetzt Version ${version} und startet neu. Das dauert ein paar Sekunden.`;
  if (phase === "installing") return { label, note: restart };
  if (busy) return { label, note: t`${label}. SkinLedger startet damit neu, sobald deine Daten fertig geladen sind.` };
  if (open) return { label, note: t`${label}. SkinLedger startet damit neu, sobald du das offene Fenster schließt.` };
  return { label, note: restart, free: true };
}
