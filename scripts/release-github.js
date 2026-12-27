/** Aufrufe bei GitHub für release.js. Das Token geht nur an die beiden Adressen aus `hosts`. */
import { createHash } from "node:crypto";
import * as http from "node:http";
import * as https from "node:https";
import { Readable } from "node:stream";

export const GITHUB = { api: "https://api.github.com", uploads: "https://uploads.github.com" };
const API_MS = 30000;
/** So lange darf beim Hochladen nichts passieren. */
const STALL_MS = 120000;
const CHUNK = 256 * 1024;

export class GitHubError extends Error {
  constructor(status, data) {
    const details = data?.errors?.map((error) => error.message ?? error.code).filter(Boolean).join(", ");
    super(`GitHub antwortet mit ${status}${data?.message ? `: ${data.message}` : ""}${details ? ` (${details})` : ""}`);
    this.status = status;
  }
}

const parse = (text) => {
  try { return JSON.parse(text); } catch { return null; }
};

export function connect({ token, repo, hosts = GITHUB, signal }) {
  const base = `${hosts.api}/repos/${repo}`;
  const headers = { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "skinledger-release", "x-github-api-version": "2022-11-28" };

  /** Weiterleitungen werden nie von selbst befolgt, sonst könnte das Token woanders landen. */
  async function open(url, options) {
    try {
      return await fetch(url, { redirect: "manual", ...options });
    } catch (error) {
      signal.throwIfAborted();
      throw new Error(`GitHub ist nicht zu erreichen (${error.cause?.code ?? error.name}).`);
    }
  }

  /** `finish`: auch nach Strg+C zu Ende bringen, damit klar ist, was bei GitHub steht. */
  async function call(method, path, body, { finish = false } = {}) {
    const limit = AbortSignal.timeout(API_MS);
    const response = await open(base + path, { method, headers, body: body && JSON.stringify(body), signal: finish ? limit : AbortSignal.any([limit, signal]) });
    const data = parse(await response.text());
    if (!response.ok) throw new GitHubError(response.status, data);
    return data;
  }

  /** Alle Veröffentlichungen. Entwürfe zeigt GitHub nur einem Token, das schreiben darf. */
  async function releases() {
    const all = [];
    for (let page = 1; ; page++) {
      const part = await call("GET", `/releases?per_page=100&page=${page}`);
      all.push(...part);
      if (part.length < 100) return all;
    }
  }

  /** Die Nummer des Commits hinter einem Branch, `tags/…` oder einer Nummer. null, wenn es ihn nicht gibt. */
  async function commit(ref) {
    try {
      return (await call("GET", `/commits/${ref}`)).sha;
    } catch (error) {
      if (error.status === 404 || error.status === 422) return null;
      throw error;
    }
  }

  /** Mit node:http statt fetch: Nur so gehen feste Länge und Fortschritt zusammen. */
  function upload(release, name, content, progress) {
    const url = new URL(release.upload_url.replace(/\{.*$/, ""));
    if (url.origin !== hosts.uploads) throw new Error("GitHub nennt eine unerwartete Adresse zum Hochladen.");
    url.searchParams.set("name", name);
    return new Promise((done, fail) => {
      const request = (url.protocol === "https:" ? https : http).request(url, { method: "POST", signal, headers: { ...headers, "content-type": "application/octet-stream", "content-length": content.length } });
      const source = Readable.from((function* () {
        for (let at = 0; at < content.length; at += CHUNK) {
          progress(at / content.length);
          yield content.subarray(at, at + CHUNK);
        }
      })());
      request.setTimeout(STALL_MS, () => request.destroy(new Error("Beim Hochladen geht es nicht mehr weiter.")));
      request.on("error", (error) => fail(signal.aborted ? signal.reason : new Error(`Hochladen von ${name} abgebrochen: ${error.message}`)));
      request.on("response", async (response) => {
        try {
          const data = parse(await response.setEncoding("utf8").toArray().then((parts) => parts.join("")));
          if (response.statusCode !== 201) return fail(new GitHubError(response.statusCode, data));
          progress(1);
          done(data);
        } catch (error) {
          fail(signal.aborted ? signal.reason : error);
        } finally {
          source.destroy();
        }
      });
      source.pipe(request);
    });
  }

  /** Lädt eine Datei und gibt ihre Prüfsumme zurück. Die Datei liegt auf einem anderen Server, der das Token nicht bekommt. */
  async function checksum(asset, progress) {
    let response = await open(`${base}/releases/assets/${asset.id}`, { headers: { ...headers, accept: "application/octet-stream" }, signal });
    if (response.status === 302) response = await open(response.headers.get("location"), { signal });
    if (response.status !== 200) throw new GitHubError(response.status);
    const hash = createHash("sha512");
    let size = 0;
    for await (const part of response.body) {
      hash.update(part);
      progress((size += part.length) / asset.size);
    }
    return hash.digest("base64");
  }

  return {
    repository: () => call("GET", ""),
    releases,
    commit,
    release: (id) => call("GET", `/releases/${id}`, null, { finish: true }),
    latest: () => call("GET", "/releases/latest"),
    createDraft: (version, commit) => call("POST", "/releases", { tag_name: `v${version}`, target_commitish: commit, name: `SkinLedger ${version}`, draft: true }, { finish: true }),
    publish: (id) => call("PATCH", `/releases/${id}`, { draft: false, prerelease: false, make_latest: "true" }, { finish: true }),
    remove: (id) => call("DELETE", `/releases/${id}`, null, { finish: true }),
    removeAsset: (id) => call("DELETE", `/releases/assets/${id}`),
    upload,
    checksum,
  };
}
