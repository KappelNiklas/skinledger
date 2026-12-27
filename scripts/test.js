/** Lässt die Tests aus tests/ in einem unsichtbaren Edge laufen: `npm test`. */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { missingTexts } from "./texts.js";

const PAGE = fileURLToPath(new URL("../tests/index.html", import.meta.url));
const LIMIT_MS = 60000;

function findEdge() {
  const { "ProgramFiles(x86)": x86, ProgramFiles, LOCALAPPDATA } = process.env;
  const paths = [x86, ProgramFiles, LOCALAPPDATA].filter(Boolean).map((base) => join(base, "Microsoft/Edge/Application/msedge.exe"));
  const found = paths.find((path) => existsSync(path));
  if (!found) throw new Error("Für die Tests fehlt Microsoft Edge.");
  return found;
}

/** Ergebnis: ob alles bestanden ist, dazu die Zeilen der Fehler und die Zusammenfassung. */
export async function runTests(signal) {
  const profile = mkdtempSync(join(tmpdir(), "skinledger-tests-"));
  try {
    const page = await new Promise((done, fail) => {
      const args = ["--headless=new", `--user-data-dir=${profile}`, "--no-first-run", "--allow-file-access-from-files", "--virtual-time-budget=8000", "--dump-dom", pathToFileURL(PAGE).href];
      const edge = spawn(findEdge(), args, { stdio: ["ignore", "pipe", "ignore"], signal, timeout: LIMIT_MS });
      let text = "";
      edge.stdout.setEncoding("utf8").on("data", (part) => (text += part));
      edge.on("error", fail).on("close", () => done(text));
    });
    const text = /<pre id="out">([^]*?)<\/pre>/.exec(page)?.[1] ?? "";
    const lines = text.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&").split("\n");
    const passed = /^ALLE \d+ BESTANDEN$/.test(lines.at(-1));
    const finished = passed || lines.at(-1).endsWith("FEHLGESCHLAGEN");
    const missing = missingTexts().map((key) => `Ohne Übersetzung in texts.js: ${key}`);
    if (finished && missing.length) return { passed: false, lines: [...lines.filter((line) => !line.startsWith("ok ")), ...missing] };
    return { passed, lines: finished ? lines.filter((line) => !line.startsWith("ok ")) : ["Die Tests sind nicht bis zum Ende gelaufen.", ...lines] };
  } finally {
    // Edge gibt sein Profil manchmal erst kurz nach dem Ende frei.
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {}
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { passed, lines } = await runTests();
  console.log(lines.join("\n"));
  process.exitCode = passed ? 0 : 1;
}
