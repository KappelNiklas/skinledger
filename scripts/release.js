/**
 * Baut eine neue Version und veröffentlicht sie im öffentlichen Repo aus `publish` in package.json.
 *
 *   npm run release                    die Version aus package.json
 *   npm run release -- 1.4.0           vorher diese Version eintragen
 *   npm run release -- --dry-run       alles prüfen und bauen, nichts hochladen
 *   npm run release -- --uncommitted   auch mit Änderungen, die nicht committet sind
 *   npm run release -- --new-token     nur das Token zum Veröffentlichen neu eintragen
 */
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { compareVersions } from "../app/ui/extension-version.js";
import { GITHUB, connect } from "./release-github.js";
import { askToken, isToken, readToken, saveToken } from "./release-token.js";
import { runTests } from "./test.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SETUP = "SkinLedger-Setup.exe";
const INFO = "latest.yml";
const FLAGS = ["--dry-run", "--uncommitted", "--new-token"];
const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

const file = (...path) => join(ROOT, ...path);
const readJson = (name) => JSON.parse(readFileSync(file(name), "utf8"));
const sha512 = (content) => createHash("sha512").update(content).digest("base64");
const stop = (text) => { throw new Error(text); };

const abort = new AbortController();
const { signal } = abort;
for (const name of ["SIGINT", "SIGBREAK", "SIGHUP", "SIGTERM"]) process.on(name, () => abort.abort(new Error("Abgebrochen.")));

function readArguments() {
  const args = process.argv.slice(2);
  const flags = new Set(args.filter((arg) => arg.startsWith("--")));
  const versions = args.filter((arg) => !arg.startsWith("--"));
  // Den Wert nicht wiederholen, es könnte ein Token sein.
  if ([...flags].some((flag) => !FLAGS.includes(flag)) || versions.length > 1) stop(`Unbekannte Angabe. Möglich sind eine Version und ${FLAGS.join(", ")}.`);
  if (versions[0] && !VERSION.test(versions[0])) stop("Die Version muss aus drei Zahlen bestehen, zum Beispiel 1.4.0.");
  // Fehlt das „--“ davor, behält npm die Schalter für sich. Ohne diese Zeilen würde dann wirklich veröffentlicht.
  if (process.env.npm_config_dry_run === "true") flags.add("--dry-run");
  if (process.env.npm_config_uncommitted || process.env.npm_config_new_token) stop("Vor den Schaltern fehlt „--“, zum Beispiel: npm run release -- --uncommitted");
  return { wanted: versions[0], dryRun: flags.has("--dry-run"), uncommitted: flags.has("--uncommitted"), newToken: flags.has("--new-token") };
}

/** Nur für Tests: ein nachgebauter Server auf diesem Rechner. Er bekommt nie das echte Token. */
function testServer() {
  const address = process.env.SKINLEDGER_RELEASE_TEST_SERVER;
  if (!address) return null;
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(address)) stop("SKINLEDGER_RELEASE_TEST_SERVER muss mit http://127.0.0.1: anfangen.");
  console.log(`ACHTUNG: Test gegen ${address}, nichts geht an GitHub.`);
  return { api: address, uploads: address };
}

/** Prüft, was sich ohne Netz prüfen lässt, und gibt die Version zurück. */
async function checkProject({ wanted, uncommitted }) {
  const program = readJson("package.json");
  const lock = readJson("package-lock.json");
  if (!VERSION.test(program.version)) stop(`Die Version ${program.version} in package.json besteht nicht aus drei Zahlen.`);
  if (lock.version !== program.version || lock.packages[""].version !== program.version) stop(`Die Versionen passen nicht zusammen: ${program.version} in package.json, ${lock.version} in package-lock.json.`);
  const version = wanted ?? program.version;
  const extension = readJson("extension/manifest.json").version;
  if (compareVersions(extension, version) > 0) stop(`Die Erweiterung (${extension}) ist neuer als das Programm (${version}).`);
  if (!uncommitted) {
    const { stdout } = await promisify(execFile)("git", ["status", "--porcelain"], { cwd: ROOT, signal }).catch(() => { signal.throwIfAborted(); return stop("Git sagt nicht, ob alles committet ist."); });
    if (stdout) stop(`Es gibt Änderungen, die nicht committet sind:\n${stdout.trimEnd()}\nErst committen oder mit --uncommitted trotzdem veröffentlichen.`);
  }
  return version;
}

/** Gibt das Token zurück und ob es noch gespeichert werden muss. */
async function getToken(repo, renew, given) {
  if (given && !renew) return isToken(given) ? { token: given } : stop("In SKINLEDGER_RELEASE_TOKEN steht kein Fine-grained Token (github_pat_…).");
  const saved = renew ? null : await readToken().catch((error) => stop(`${error.message} Neu eintragen: npm run release -- --new-token`));
  if (saved) return { token: saved };
  if (!process.stdin.isTTY) stop("Es ist kein Token zum Veröffentlichen gespeichert. Im Terminal eintragen: npm run release -- --new-token");
  console.log(`Zum Veröffentlichen braucht es ein GitHub-Token:
  https://github.com/settings/personal-access-tokens/new
  „Only select repositories“: nur ${repo}
  „Repository permissions“: „Contents“ auf „Read and write“`);
  const token = await askToken(signal);
  return isToken(token) ? { token, fresh: true } : stop("Das ist kein Fine-grained Token, es müsste mit github_pat_ anfangen.");
}

async function checkRepository(github, repo) {
  const found = await github.repository().catch((error) => {
    if (error.status === 401) stop("GitHub nimmt das Token nicht an, es ist falsch oder abgelaufen. Neu eintragen: npm run release -- --new-token");
    if (error.status === 404) stop(`Das Token hat keinen Zugriff auf ${repo}, oder das Repo gibt es nicht.`);
    throw error;
  });
  if (found.private !== false || found.full_name !== repo) stop(`${repo} ist nicht öffentlich, SkinLedger könnte die neue Version nicht laden. Es wird nichts veröffentlicht.`);
}

async function checkReleases(github, version) {
  const all = await github.releases();
  const tag = `v${version}`;
  if (all.some((release) => release.draft && release.tag_name === tag)) stop(`Auf GitHub liegt schon ein Entwurf für ${version}. Bitte dort ansehen und löschen.`);
  const done = all.filter((release) => !release.draft);
  if (done.some((release) => release.tag_name === tag)) stop(`Version ${version} ist schon veröffentlicht. Eine höhere angeben, zum Beispiel: npm run release -- ${version.replace(/\d+$/, (last) => Number(last) + 1)}`);
  const newest = done.map((release) => release.tag_name.replace(/^v/, "")).filter((name) => VERSION.test(name)).sort(compareVersions).at(-1);
  if (newest && compareVersions(version, newest) < 0) stop(`Version ${version} ist älter als die neueste Veröffentlichung (${newest}).`);
  return newest;
}

/** Trägt die Version ein und gibt eine Funktion zurück, die das rückgängig macht. */
function writeVersion(version) {
  const changed = ["package.json", "package-lock.json"].map((name) => {
    const before = readFileSync(file(name), "utf8");
    const data = JSON.parse(before);
    data.version = version;
    if (data.packages) data.packages[""].version = version;
    const text = `${JSON.stringify(data, null, 2)}\n`;
    return { name, before, after: before.includes("\r\n") ? text.replaceAll("\n", "\r\n") : text };
  });
  for (const { name, after } of changed) writeFileSync(file(name), after);
  return () => {
    // Was inzwischen jemand anders geändert hat, bleibt.
    for (const { name, before, after } of changed) if (readFileSync(file(name), "utf8") === after) writeFileSync(file(name), before);
  };
}

async function build(version) {
  // Bliebe etwas Altes liegen, könnte es nach einem halben Build wie das Ergebnis aussehen.
  for (const name of [SETUP, INFO]) rmSync(file("dist", name), { force: true });
  const code = await new Promise((done, fail) => {
    const builder = spawn(process.execPath, [file("node_modules/electron-builder/cli.js"), "--win", "--publish", "never"], { cwd: ROOT, stdio: ["ignore", "inherit", "inherit"], signal });
    builder.on("error", fail).on("close", done);
  });
  if (code !== 0) stop("Der Build ist fehlgeschlagen.");
  for (const name of [SETUP, INFO]) if (!existsSync(file("dist", name))) stop(`Nach dem Build fehlt dist/${name}.`);
  const setup = readFileSync(file("dist", SETUP));
  const info = readFileSync(file("dist", INFO));
  const text = info.toString("utf8");
  const values = (key) => [...text.matchAll(new RegExp(`^[ -]*${key}: (.+?)\\r?$`, "gm"))].map((match) => match[1]);
  const sums = values("sha512");
  const right = values("version").join() === version && values("path").join() === SETUP && values("url").join() === SETUP && values("size").every((size) => size === String(setup.length));
  if (!right || !sums.length || sums.some((sum) => sum !== sha512(setup))) stop(`${INFO} passt nicht zum Installer.`);
  return [{ name: SETUP, content: setup }, { name: INFO, content: info }];
}

/** GitHub bricht große Dateien manchmal ab oder findet einen frischen Entwurf noch nicht. */
async function upload(github, draft, { name, content }) {
  for (let attempt = 1; ; attempt++) {
    signal.throwIfAborted();
    try {
      return await github.upload(draft, name, content, progressOf(name, content.length));
    } catch (error) {
      signal.throwIfAborted();
      if (attempt === 3 || error.status === 401 || error.status === 403) throw error;
      console.log(`
${error.message} Neuer Versuch …`);
      await new Promise((done) => setTimeout(done, 5000));
      // Ein halber Upload belegt den Namen.
      for (const asset of (await github.release(draft.id)).assets) if (asset.name === name) await github.removeAsset(asset.id);
    }
  }
}

/** Im Terminal eine Zeile, die sich ändert, sonst alle 10 %. */
function progressOf(label, size) {
  if (size < 1e6) return () => {};
  const tty = process.stdout.isTTY;
  const mb = (bytes) => (bytes / 1e6).toLocaleString("de-DE", { maximumFractionDigits: 1 });
  let last = -1;
  return (share) => {
    const percent = Math.floor(share * 100);
    if (percent === last || (!tty && percent < 100 && Math.floor(percent / 10) === Math.floor(last / 10))) return;
    last = percent;
    process.stdout.write(`${tty ? "\r" : ""}  ${label}: ${String(percent).padStart(3)} % von ${mb(size)} MB${!tty || percent === 100 ? "\n" : ""}`);
  };
}

/** Räumt nach einem Fehler auf. Ergebnis: removed, published (war schon fertig, bleibt unberührt) oder unknown. */
async function discard(github, id) {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((done) => setTimeout(done, 2000));
    try {
      if (!(await github.release(id)).draft) return "published";
      await github.remove(id);
      return "removed";
    } catch (error) {
      if (error.status === 404) return "removed";
    }
  }
  return "unknown";
}

async function publish(github, repo, version, files) {
  const draft = await github.createDraft(version).catch((error) => {
    if (error.status === 403 || error.status === 404) stop("Das Token darf nicht veröffentlichen. Es braucht bei „Contents“ das Recht „Read and write“. Neu eintragen: npm run release -- --new-token");
    if (!error.status) stop(`${error.message} Vielleicht liegt auf GitHub trotzdem schon ein Entwurf für ${version}, dann bitte dort löschen.`);
    throw error;
  });
  try {
    if (draft.draft !== true) stop("GitHub hat keinen Entwurf angelegt.");
    for (const part of files) await upload(github, draft, part);
    const { assets } = await github.release(draft.id);
    const complete = files.every(({ name, content }) => assets.some((asset) => asset.name === name && asset.size === content.length && asset.state === "uploaded"));
    if (!complete || assets.length !== files.length) stop("Die Dateien sind nicht vollständig angekommen.");
    await checkRepository(github, repo);
    signal.throwIfAborted();
    await github.publish(draft.id);
  } catch (error) {
    if (process.stdout.isTTY) console.log();
    const left = await discard(github, draft.id);
    // Die Antwort auf das Veröffentlichen kann verloren gehen, obwohl es geklappt hat.
    if (left !== "published") stop(`${error.message}\n${left === "removed" ? "Der Entwurf ist wieder entfernt, veröffentlicht wurde nichts." : `Der Entwurf für ${version} ließ sich nicht entfernen. Bitte auf GitHub nachsehen und ihn dort löschen.`}`);
  }
}

/** Sieht nach, was SkinLedger beim Suchen und Laden bekommt. */
async function control(github, version, files) {
  const latest = await github.latest();
  if (latest.tag_name !== `v${version}`) stop(`Als neueste Version nennt GitHub ${latest.tag_name}.`);
  for (const { name, content } of files) {
    const asset = latest.assets.find((entry) => entry.name === name) ?? stop(`${name} fehlt.`);
    if ((await github.checksum(asset, progressOf(name, content.length))) !== sha512(content)) stop(`${name} hat eine andere Prüfsumme.`);
  }
}

async function main() {
  const givenToken = process.env.SKINLEDGER_RELEASE_TOKEN;
  // Tests und Build sollen es nicht sehen.
  delete process.env.SKINLEDGER_RELEASE_TOKEN;
  const options = readArguments();
  const hosts = testServer();
  const { owner, repo: name } = readJson("package.json").build.publish;
  const repo = `${owner}/${name}`;

  console.log("Vorab prüfen …");
  const version = options.newToken ? null : await checkProject(options);
  const { token, fresh } = hosts ? { token: "test" } : await getToken(repo, options.newToken, givenToken);
  const github = connect({ token, repo, hosts: hosts ?? GITHUB, signal });
  await checkRepository(github, repo);
  if (fresh) {
    await saveToken(token);
    console.log("Token verschlüsselt gespeichert.");
  }
  if (options.newToken) return;
  const newest = await checkReleases(github, version);
  console.log(`Version ${version}, bisher ${newest ?? "nichts veröffentlicht"}.`);

  const undo = version === readJson("package.json").version ? null : writeVersion(version);
  let published = false;
  try {
    console.log("Tests …");
    const { passed, lines } = await runTests(signal);
    console.log(lines.map((line) => `  ${line}`).join("\n"));
    if (!passed) stop("Die Tests sind nicht bestanden.");
    console.log("Bauen …");
    const files = await build(version);
    signal.throwIfAborted();
    if (options.dryRun) return console.log("Probelauf fertig: Alles passt, hochgeladen wurde nichts. Ob das Token schreiben darf, zeigt erst das Hochladen.");
    console.log("Hochladen …");
    await publish(github, repo, version, files);
    published = true;
    console.log(`Version ${version} ist veröffentlicht. Zur Kontrolle laden …`);
    await control(github, version, files).catch((error) => stop(`Version ${version} ist veröffentlicht, aber die Kontrolle ist nicht durchgelaufen: ${error.message}`));
    console.log("Fertig, die Prüfsummen stimmen.");
  } finally {
    if (undo && !published) {
      undo();
      console.log("In package.json und package-lock.json steht wieder die alte Version.");
    } else if (undo) console.log(`Version ${version} steht jetzt in package.json und package-lock.json, bitte committen.`);
  }
}

try {
  await main();
} catch (error) {
  console.error(`\n${signal.aborted && error.name === "AbortError" ? signal.reason.message : error.message}`);
  process.exitCode = 1;
}
