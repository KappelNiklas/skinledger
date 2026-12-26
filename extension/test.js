import { SourceError, countBy, dateRange, describeShape } from "./lib/util.js";
import { loadMarketHistory, normalizeMarketItem } from "./lib/steam-market.js";
import { loadStoreHistory, normalizeStoreRow } from "./lib/steam-store.js";
import { loadTrades, loadTransactions, normalizeTrade } from "./lib/csfloat.js";
import { loadInventoryHistory } from "./lib/steam-history.js";
import { historyReport, historyShape } from "./lib/history-report.js";
import { loadInventory } from "./lib/inventory.js";
import { realEvents } from "./lib/stock.js";
import { manifestOnDisk } from "./lib/install.js";

const $ = (id) => document.getElementById(id);
const dateFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium" });
const num = (n) => n.toLocaleString("de-DE");
const day = (d) => (d ? dateFmt.format(d) : "unbekannt");
const usd = (cents) => (cents / 100).toLocaleString("de-DE", { style: "currency", currency: "USD" });
const KIND = { purchase: "Kauf", sale: "Verkauf", refund: "Erstattung", unknown: "unklar", in: "Zugang", out: "Abgang" };
const STATUS = { done: "", open: " (offen)", dead: " (storniert)" };

let controller = null;

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function createCard(title, sub) {
  const status = el("p", { className: "status busy", textContent: "Wartet …" });
  const body = el("div", { className: "scroll" });
  $("results").append(el("section", {}, el("h2", { textContent: title }), el("p", { className: "sub", textContent: sub }), status, body));
  return {
    setStatus(kind, text) {
      status.className = `status ${kind}`;
      status.textContent = text;
    },
    setProgress(count, total) {
      this.setStatus("busy", total === null ? `Lädt … ${num(count)} Einträge` : `Lädt … ${num(count)} von ${num(total)} Einträgen`);
    },
    show(facts, entries, amount, amountTitle = "Betrag") {
      const list = el("dl");
      for (const [name, value] of facts) list.append(el("dt", { textContent: name }), el("dd", { textContent: value }));
      body.append(list);
      if (!entries.length) return;
      const latest = [...entries].sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0)).slice(0, 10);
      const rows = latest.map((e) =>
        el("tr", {},
          el("td", { textContent: day(e.date) }),
          el("td", { textContent: e.name }),
          el("td", { textContent: KIND[e.kind] + (STATUS[e.status] ?? "") }),
          el("td", { textContent: amount(e) })));
      const head = ["Datum", "Artikel", "Art", amountTitle].map((t) => el("th", { textContent: t }));
      body.append(
        el("details", { open: true },
          el("summary", { textContent: `Neueste ${latest.length} Einträge zum Vergleichen` }),
          el("table", {}, el("thead", {}, el("tr", {}, ...head)), el("tbody", {}, ...rows))));
    },
  };
}

function messageOf(error) {
  if (error.name === "AbortError") return "Abgebrochen.";
  if (error instanceof SourceError) return error.message;
  console.error(error);
  return `Fehler in SkinLedger: ${error.message}`;
}

function finish(card, results) {
  const failed = results.find((r) => r.error);
  const count = results.reduce((n, r) => n + r.items.length, 0);
  const missing = results.some((r) => r.total !== null && r.items.length < r.total);
  if (failed) card.setStatus("warn", `Unvollständig, ${num(count)} Einträge geladen: ${messageOf(failed.error)}`);
  else if (missing) card.setStatus("warn", `Unvollständig: ${num(count)} Einträge geladen, die Quelle nennt mehr.`);
  else card.setStatus("ok", `Fertig: ${num(count)} Einträge geladen.`);
}

const summary = (r) => ({ loaded: r.items.length, total: r.total, error: r.error ? messageOf(r.error) : null });

async function runHistory(card, signal) {
  const shape = historyShape();
  const result = await loadInventoryHistory({
    signal, onProgress: (n) => card.setProgress(n, null), onPage: shape.add,
    onWait: () => card.setStatus("busy", "Steam bremst gerade kurz. Es geht gleich von allein weiter …"),
  });
  // Gegenprobe: Vom heutigen Inventar aus rückwärts gerechnet muss alles aufgehen.
  const { ledger } = await chrome.storage.local.get("ledger");
  const inventory = await loadInventory({ signal, fallbackId: ledger?.csfloat?.steamId }).catch((error) => {
    if (error.name === "AbortError") return null;
    return { items: null, error: messageOf(error) };
  });
  const stock = inventory?.items && {};
  // Doppler stehen je Phase einmal da, der Verlauf kennt nur den Namen.
  for (const { name, count } of inventory?.items ?? []) stock[name] = (stock[name] ?? 0) + count;
  const report = historyReport(result.events, { stock, protectedMissing: inventory?.protectedMissing, ledger });
  const loaded = { items: result.events, total: result.older ? null : result.events.length, error: result.error };
  finish(card, [loaded]);
  const changes = realEvents(result.events).events.flatMap((e) => e.items.map((i) => ({ date: new Date(e.time), name: i.name, kind: i.change > 0 ? "in" : "out", change: i.change })));
  const total = (kind) => changes.filter((c) => c.kind === kind).reduce((n, c) => n + Math.abs(c.change), 0);
  const open = report.check && Object.values(report.check.missing).reduce((a, b) => a + b, 0);
  card.show([
    ["Ereignisse", num(result.events.length)],
    ["Zugänge / Abgänge", `${num(total("in"))} / ${num(total("out"))} Artikel`],
    ["Ältestes Ereignis", day(dateRange(changes).oldest)],
    ["Gegenprobe mit dem Inventar", open === null ? "nicht möglich" : open ? `${num(open)} Artikel passen nicht` : "geht auf"],
  ], changes, (c) => num(Math.abs(c.change)), "Anzahl");
  return { ...summary(loaded), ...report, inventoryError: inventory?.error ?? null, shape: shape.report() };
}

async function runMarket(card, signal) {
  const result = await loadMarketHistory({ signal, onProgress: (n, t) => card.setProgress(n, t) });
  const all = result.items.map(normalizeMarketItem);
  const cs = all.filter((e) => e.isCs);
  const kinds = countBy(cs, (e) => e.kind);
  const range = dateRange(cs);
  finish(card, [result]);
  card.show([
    ["Alle Spiele", num(all.length)],
    ["Davon CS", num(cs.length)],
    ["Käufe / Verkäufe", `${num(kinds.purchase ?? 0)} / ${num(kinds.sale ?? 0)}`],
    ...(kinds.unknown ? [["Art noch unklar", num(kinds.unknown)]] : []),
    ["Ältester CS-Eintrag", day(range.oldest)],
  ], cs, (e) => (e.cents === null ? "noch unklar" : `${(e.cents / 100).toFixed(2).replace(".", ",")}`));
  return { ...summary(result), cs: cs.length, kinds, withDate: cs.filter((e) => e.date).length, withAmount: cs.filter((e) => e.cents !== null).length, shape: describeShape(result.items) };
}

async function runStore(card, signal) {
  const result = await loadStoreHistory({ signal, onProgress: (n, t) => card.setProgress(n, t) });
  const all = result.items.map(normalizeStoreRow);
  const cs = all.filter((e) => e.isCs);
  const range = dateRange(cs);
  finish(card, [result]);
  card.show([
    ["Alle Einträge", num(all.length)],
    ["Davon CS", num(cs.length)],
    ["Marktgeschäfte, hier nicht gezählt", num(all.filter((e) => e.isMarket).length)],
    ["Ältester CS-Eintrag", day(range.oldest)],
  ], cs, (e) => e.amountText || "unbekannt");
  return { ...summary(result), cs: cs.length, market: all.filter((e) => e.isMarket).length, withDate: all.filter((e) => e.date).length, withAmount: all.filter((e) => e.cents !== null).length };
}

async function runFloat(card, signal, key) {
  const options = { key, signal, onProgress: (n, t) => card.setProgress(n, t) };
  const bought = await loadTrades("buyer", options);
  const sold = await loadTrades("seller", options);
  // Kontobewegungen sind nur ein Zusatz. Scheitern sie, bleiben die Trades gültig.
  const moves = await loadTransactions(options).catch((error) => {
    if (error.name === "AbortError") throw error;
    return { items: [], total: null, error };
  });
  const entries = [
    ...bought.items.map((t) => normalizeTrade(t, "buyer")),
    ...sold.items.map((t) => normalizeTrade(t, "seller")),
  ];
  const done = (kind) => entries.filter((e) => e.kind === kind && e.status === "done");
  const describe = (list) => `${num(list.length)} (${usd(list.reduce((sum, e) => sum + (e.cents ?? 0), 0))})`;
  const range = dateRange(entries);
  finish(card, [bought, sold, moves]);
  card.show([
    ["Abgeschlossene Käufe", describe(done("purchase"))],
    ["Abgeschlossene Verkäufe", describe(done("sale"))],
    ["Offen / storniert", `${num(entries.filter((e) => e.status === "open").length)} / ${num(entries.filter((e) => e.status === "dead").length)}`],
    ["Kontobewegungen", num(moves.items.length)],
    ["Ältester Eintrag", day(range.oldest)],
  ], entries, (e) => (e.cents === null ? "unbekannt" : usd(e.cents)));
  return {
    buyer: { ...summary(bought), states: countBy(bought.items, (t) => t.state) },
    seller: { ...summary(sold), states: countBy(sold.items, (t) => t.state) },
    transactions: { ...summary(moves), shape: describeShape(moves.items) },
    tradeShape: describeShape([...bought.items, ...sold.items]),
  };
}

async function run(event) {
  event.preventDefault();
  const wanted = new Set([...document.querySelectorAll("input[name=source]:checked")].map((input) => input.value));
  if (!wanted.size) return;
  const key = $("key").value.trim();
  if (wanted.has("csfloat")) {
    if (key) await chrome.storage.local.set({ csfloatKey: key });
    else await chrome.storage.local.remove("csfloatKey");
  }

  controller = new AbortController();
  const { signal } = controller;
  $("start").disabled = true;
  $("stop").hidden = false;
  $("diagnosis").hidden = true;
  $("results").replaceChildren();

  const jobs = [
    ["inventarVerlauf", "Steam-Inventarverlauf", "Was wann in dein Inventar kam und wieder ging", runHistory],
    ["steamMarkt", "Steam-Markt", "Skins, Cases und andere Artikel vom Community-Markt", runMarket],
    ["steamShop", "Steam-Kaufverlauf", "Keys, Pässe und Prime", runStore],
    ["csfloat", "CSFloat", "Käufe und Verkäufe, Beträge in US-Dollar", (card, s) => runFloat(card, s, key)],
  ].filter(([id]) => wanted.has(id)).map(([id, title, sub, job]) => [id, createCard(title, sub), job]);

  const report = { version: (await manifestOnDisk()).version };
  await Promise.all(jobs.map(async ([name, card, job]) => {
    card.setStatus("busy", "Lädt …");
    try {
      report[name] = await job(card, signal);
    } catch (error) {
      card.setStatus("bad", messageOf(error));
      report[name] = { error: messageOf(error) };
    }
  }));

  $("diagnosis-text").textContent = JSON.stringify(report, null, 1);
  $("diagnosis").hidden = false;
  $("start").disabled = false;
  $("stop").hidden = true;
}

const toggleKey = () => ($("key-box").hidden = !document.querySelector("input[value=csfloat]").checked);
$("sources").addEventListener("change", toggleKey);
$("setup").addEventListener("submit", run);
$("stop").addEventListener("click", () => controller?.abort());
$("forget").addEventListener("click", async () => {
  await chrome.storage.local.remove("csfloatKey");
  $("key").value = "";
});
$("copy").addEventListener("click", async () => {
  await navigator.clipboard.writeText($("diagnosis-text").textContent);
  $("copy").textContent = "Kopiert";
  setTimeout(() => ($("copy").textContent = "Diagnose kopieren"), 2000);
});

toggleKey();
$("key").value = (await chrome.storage.local.get("csfloatKey")).csfloatKey ?? "";
