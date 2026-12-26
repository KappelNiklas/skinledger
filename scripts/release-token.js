/**
 * Das Token zum Veröffentlichen. Es darf schreiben, bleibt auf diesem Rechner und kommt nie ins Programm.
 * Gespeichert wird es außerhalb des Projekts, von Windows für dieses Benutzerkonto verschlüsselt (DPAPI).
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const tokenFile = () => join(process.env.APPDATA, "skinledger-release", "token.txt");

/** Nur diese Art lässt sich auf ein einziges Repo beschränken. */
export const isToken = (text) => /^github_pat_\w{20,}$/.test(text);

/** Das Geheimnis geht über die Eingabe hinein, in der Befehlszeile könnten es andere Programme lesen. */
function powershell(command, input) {
  // Aus PowerShell 7 heraus gestartet fände die ältere PowerShell sonst die falschen Module.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toLowerCase() !== "psmodulepath"));
  const path = join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe");
  return new Promise((done, fail) => {
    const child = spawn(path, ["-NoProfile", "-NonInteractive", "-Command", `$ErrorActionPreference = 'Stop'; ${command}`], { env, windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
    let text = "";
    child.stdout.on("data", (part) => (text += part));
    child.stdin.on("error", () => {});
    child.on("error", fail).on("close", (code) => (code === 0 && text.trim() ? done(text.trim()) : fail(new Error("Windows konnte das Token nicht ver- oder entschlüsseln."))));
    child.stdin.end(input);
  });
}

export async function saveToken(token, file = tokenFile()) {
  const locked = await powershell("[Console]::In.ReadToEnd() | ConvertTo-SecureString -AsPlainText -Force | ConvertFrom-SecureString", token);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, locked);
}

/** null, wenn noch keins gespeichert ist. */
export async function readToken(file = tokenFile()) {
  if (!existsSync(file)) return null;
  return powershell("$s = [Console]::In.ReadToEnd() | ConvertTo-SecureString; [Net.NetworkCredential]::new('', $s).Password", readFileSync(file, "utf8").trim());
}

/** Fragt im Terminal, ohne die Eingabe zu zeigen. */
export function askToken(signal, input = process.stdin, output = process.stdout) {
  return new Promise((done, fail) => {
    let text = "";
    const finish = (settle, value) => {
      input.off("data", read);
      signal.removeEventListener("abort", stop);
      input.setRawMode(false);
      input.pause();
      output.write("\n");
      settle(value);
    };
    const stop = () => finish(fail, signal.reason);
    const read = (part) => {
      for (const key of part) {
        if (key === "\r" || key === "\n") return finish(done, text.trim());
        if (key === "\x03") return finish(fail, new Error("Abgebrochen."));
        if (key === "\b" || key === "\x7f") text = text.slice(0, -1);
        else if (key >= " ") text += key;
      }
    };
    output.write("Token (bleibt unsichtbar, einfügen mit Rechtsklick, dann Enter): ");
    input.setRawMode(true);
    input.setEncoding("utf8");
    input.on("data", read);
    signal.addEventListener("abort", stop);
    input.resume();
  });
}
