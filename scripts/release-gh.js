/** Die Anmeldung von GitHub CLI. Das Token bleibt im Speicher und wird nirgends ausgegeben. */
import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";

const places = () => ["gh", join(process.env.ProgramFiles ?? "C:/Program Files", "GitHub CLI/gh.exe")];

/**
 * Immer frisch holen: gh erneuert ein abgelaufenes Token dabei von selbst.
 * Dabei nicht abbrechen, sonst kann die Anmeldung verloren gehen. Deshalb gibt es hier weder Zeitlimit noch Signal,
 * und `windowsHide` hält auch Strg+C von gh fern.
 */
export async function ghToken() {
  for (const path of places()) {
    try {
      const { stdout } = await promisify(execFile)(path, ["auth", "token", "--hostname", "github.com"], { windowsHide: true });
      if (stdout.trim()) return stdout.trim();
    } catch (error) {
      if (error.code === "ENOENT") continue;
    }
    // Die Meldung von gh nicht weitergeben, sie gehört nicht ins Protokoll.
    throw new Error("GitHub CLI ist nicht angemeldet. Im Terminal anmelden: gh auth login");
  }
  throw new Error("GitHub CLI (gh) fehlt. Installieren mit: winget install GitHub.cli – danach anmelden: gh auth login");
}
