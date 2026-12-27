/**
 * Baut eine neue Version und veröffentlicht sie im öffentlichen Repo aus `publish` in package.json.
 *
 *   npm run release                    die Version aus package.json
 *   npm run release -- 1.4.0           vorher diese Version eintragen, committen und pushen
 *   npm run release -- --dry-run       alles prüfen und bauen, nichts committen und nichts hochladen
 *
 * Angemeldet wird mit GitHub CLI (`gh auth login`).
 */
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { compareVersions } from "../app/ui/extension-version.js";
import { ghToken } from "./release-gh.js";
import { GITHUB, connect } from "./release-github.js";
import { runTests } from "./test.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SETUP = "SkinLedger-Setup.exe";
const INFO = "latest.yml";
const FLAGS = ["--dry-run"];
const VERSION_FILES = ["package.json", "package-lock.json"];
const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

const file = (...path) => join(ROOT, ...path);
const readJson = (name) => JSON.parse(readFileSync(file(name), "utf8"));
const sha512 = (content) => createHash("sha512").update(content).digest("base64");
const stop = (text) => { throw new Error(text); };

/** Ohne Signal, damit ein Commit nie halb fertig liegen bleibt. */
const git = async (...args) => (await promisify(execFile)("git", args, { cwd: ROOT, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } })).stdout.trimEnd();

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
  return { wanted: versions[0], dryRun: flags.has("--dry-run") };
}

/** Nur für Tests: ein nachgebauter Server auf diesem Rechner. Er bekommt nie das echte Token, und auch gepusht wird dabei nicht zu GitHub. */
async function testServer() {
  const address = process.env.SKINLEDGER_RELEASE_TEST_SERVER;
  if (!address) return null;
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(address)) stop("SKINLEDGER_RELEASE_TEST_SERVER muss mit http://127.0.0.1: anfangen.");
  if (/github/i.test(await git("remote", "get-url", "--push", "origin"))) stop("Zum Testen eine Kopie des Projekts nehmen, deren „origin“ nicht bei GitHub liegt.");
  console.log(`ACHTUNG: Test gegen ${address}, nichts geht an GitHub.`);
  return { api: address, uploads: address };
}

/** Prüft, ob die Versionen zusammenpassen, und gibt die neue zurück. */
function checkVersion(wanted) {
  const program = readJson("package.json");
  const lock = readJson("package-lock.json");
  if (!VERSION.test(program.version)) stop(`Die Version ${program.version} in package.json besteht nicht aus drei Zahlen.`);
  if (lock.version !== program.version || lock.packages[""].version !== program.version) stop(`Die Versionen passen nicht zusammen: ${program.version} in package.json, ${lock.version} in package-lock.json.`);
  const version = wanted ?? program.version;
  const extension = readJson("extension/manifest.json").version;
  if (compareVersions(extension, version) > 0) stop(`Die Erweiterung (${extension}) ist neuer als das Programm (${version}).`);
  return version;
}

/** Was dagegen spricht, aus diesem Stand zu veröffentlichen. Der Tag soll auf genau den Commit zeigen, aus dem gebaut wird. */
async function findObstacle(github, branch, commit) {
  const changes = await git("status", "--porcelain", "--untracked-files=all");
  if (changes) return `Es gibt Änderungen, die nicht committet sind:\n${changes}`;
  if ((await github.commit(branch)) !== commit) return `Der Commit hier ist nicht der neueste in „${branch}“ auf GitHub. Erst git push oder git pull ausführen.`;
  return null;
}

/** Während Tests und Build darf sich nichts geändert haben, sonst steckt im Installer etwas anderes als im Commit. */
async function checkUnchanged(before, written) {
  const changes = (await git("status", "--porcelain", "--untracked-files=all")).split("\n").filter(Boolean).filter((line) => !written || !VERSION_FILES.includes(line.slice(3)));
  if (changes.length || written?.intact() === false || (await git("rev-parse", "HEAD")) !== before) stop("Während des Builds hat sich das Projekt geändert. Bitte noch einmal starten.");
}

async function pushVersion(branch) {
  await git("push", "origin", `HEAD:refs/heads/${branch}`).catch((error) => stop(`Der Commit ließ sich nicht pushen:\n${error.stderr?.trim() || error.message}`));
}

async function checkRepository(github, repo) {
  const found = await github.repository().catch((error) => {
    if (error.status === 401) stop("GitHub nimmt die Anmeldung nicht an. Neu anmelden: gh auth login");
    if (error.status === 404) stop(`Das angemeldete Konto hat keinen Zugriff auf ${repo}, oder das Repo gibt es nicht.`);
    throw error;
  });
  if (found.private !== false || found.full_name !== repo) stop(`${repo} ist nicht öffentlich, SkinLedger könnte die neue Version nicht laden. Es wird nichts veröffentlicht.`);
  if (!found.permissions?.push) stop(`Das angemeldete Konto darf in ${repo} nicht veröffentlichen. Mit einem anderen anmelden: gh auth login`);
  return found.default_branch;
}

async function checkReleases(github, version) {
  const all = await github.releases();
  const tag = `v${version}`;
  if (all.some((release) => release.draft && release.tag_name === tag)) stop(`Auf GitHub liegt schon ein Entwurf für ${version}. Bitte dort ansehen und löschen.`);
  const done = all.filter((release) => !release.draft);
  if (done.some((release) => release.tag_name === tag)) stop(`Version ${version} ist schon veröffentlicht. Eine höhere angeben, zum Beispiel: npm run release -- ${version.replace(/\d+$/, (last) => Number(last) + 1)}`);
  if (await github.commit(`tags/${tag}`)) stop(`Den Tag ${tag} gibt es auf GitHub schon, ohne Veröffentlichung. Bitte dort ansehen und löschen.`);
  const newest = done.map((release) => release.tag_name.replace(/^v/, "")).filter((name) => VERSION.test(name)).sort(compareVersions).at(-1);
  if (newest && compareVersions(version, newest) < 0) stop(`Version ${version} ist älter als die neueste Veröffentlichung (${newest}).`);
  return newest;
}

/** Trägt die Version ein. `undo` macht das rückgängig, `intact` sagt, ob seitdem niemand sonst diese Dateien geändert hat. */
function writeVersion(version) {
  const changed = VERSION_FILES.map((name) => {
    const before = readFileSync(file(name), "utf8");
    const data = JSON.parse(before);
    data.version = version;
    if (data.packages) data.packages[""].version = version;
    const text = `${JSON.stringify(data, null, 2)}\n`;
    return { name, before, after: before.includes("\r\n") ? text.replaceAll("\n", "\r\n") : text };
  });
  for (const { name, after } of changed) writeFileSync(file(name), after);
  const same = ({ name, after }) => readFileSync(file(name), "utf8") === after;
  return {
    intact: () => changed.every(same),
    // Was inzwischen jemand anders geändert hat, bleibt.
    undo: () => changed.filter(same).forEach(({ name, before }) => writeFileSync(file(name), before)),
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

async function publish(github, repo, version, commit, files) {
  if ((await github.commit(commit)) !== commit) stop(`Der Commit ${commit.slice(0, 7)} ist nicht in ${repo} angekommen.`);
  const draft = await github.createDraft(version, commit).catch((error) => {
    if (error.status === 403 || error.status === 404) stop("Die Anmeldung reicht zum Veröffentlichen nicht aus. Es braucht das Recht „repo“: gh auth refresh --scopes repo");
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
async function control(github, version, commit, files) {
  const latest = await github.latest();
  if (latest.tag_name !== `v${version}`) stop(`Als neueste Version nennt GitHub ${latest.tag_name}.`);
  for (const { name, content } of files) {
    const asset = latest.assets.find((entry) => entry.name === name) ?? stop(`${name} fehlt.`);
    if ((await github.checksum(asset, progressOf(name, content.length))) !== sha512(content)) stop(`${name} hat eine andere Prüfsumme.`);
  }
  if ((await github.commit(`tags/v${version}`)) !== commit) stop(`Der Tag v${version} zeigt nicht auf den Commit ${commit.slice(0, 7)}, aus dem gebaut wurde.`);
}

async function main() {
  // Nur die Anmeldung von gh gilt. Tests und Build sollen auch kein anderes Token sehen.
  for (const name of ["GH_TOKEN", "GITHUB_TOKEN"]) delete process.env[name];
  const { wanted, dryRun } = readArguments();
  const hosts = await testServer();
  const { owner, repo: name } = readJson("package.json").build.publish;
  const repo = `${owner}/${name}`;
  const signIn = async () => connect({ token: hosts ? "test" : await ghToken(), repo, hosts: hosts ?? GITHUB, signal });

  console.log("Vorab prüfen …");
  const version = checkVersion(wanted);
  let github = await signIn();
  const branch = await checkRepository(github, repo);
  let commit = await git("rev-parse", "HEAD");
  const obstacle = await findObstacle(github, branch, commit);
  if (obstacle && !dryRun) stop(obstacle);
  if (obstacle) console.log(`So ließe sich noch nicht veröffentlichen. ${obstacle}`);
  const newest = await checkReleases(github, version);
  console.log(`Version ${version}, bisher ${newest ?? "nichts veröffentlicht"}.`);

  signal.throwIfAborted();
  let written = version === readJson("package.json").version ? null : writeVersion(version);
  let committed = false;
  let files;
  try {
    console.log("Tests …");
    const { passed, lines } = await runTests(signal);
    console.log(lines.map((line) => `  ${line}`).join("\n"));
    if (!passed) stop("Die Tests sind nicht bestanden.");
    console.log("Bauen …");
    files = await build(version);
    signal.throwIfAborted();
    if (dryRun) return console.log("Probelauf fertig: Tests und Build passen, hochgeladen wurde nichts.");
    await checkUnchanged(commit, written);
    if (written) {
      await git("commit", "-m", `Release ${version}`, "--", ...VERSION_FILES).catch((error) => stop(`Die neue Version ließ sich nicht committen:\n${error.stderr?.trim() || error.message}`));
      written = null;
      committed = true;
      commit = await git("rev-parse", "HEAD");
      console.log(`Version ${version} ist committet.`);
    }
  } finally {
    if (written) {
      const intact = written.intact();
      written.undo();
      if (intact) console.log("In package.json und package-lock.json steht wieder die alte Version.");
    }
  }

  try {
    signal.throwIfAborted();
    if (committed) await pushVersion(branch);
    console.log("Hochladen …");
    // Der Build dauert, das Token von vorhin könnte inzwischen ersetzt sein.
    github = await signIn();
    await publish(github, repo, version, commit, files);
  } catch (error) {
    if (committed) stop(`${error.message}\nVersion ${version} ist schon committet. Zum Wiederholen: git push, dann npm run release (ohne Zahl).`);
    throw error;
  }
  console.log(`Version ${version} ist veröffentlicht. Zur Kontrolle laden …`);
  await control(github, version, commit, files).catch((error) => stop(`Version ${version} ist veröffentlicht, aber die Kontrolle ist nicht durchgelaufen: ${error.message}`));
  console.log("Fertig: Die Prüfsummen stimmen, und der Tag zeigt auf den Commit, aus dem gebaut wurde.");
}

try {
  await main();
} catch (error) {
  console.error(`\n${signal.aborted && error.name === "AbortError" ? signal.reason.message : error.message}`);
  process.exitCode = 1;
}
