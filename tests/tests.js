// Läuft im Browser gegen erfundene Daten, ohne Netz und ohne Konto. Start: siehe docs/technik.md.
import { deepFind, describeShape, fingerprint, knownFrom, parseMoney, parseSteamDate, pool, request, toDate } from "../extension/lib/util.js";
import { TEXTS } from "../extension/lib/texts.js";
import { splitName } from "../extension/lib/ui.js";
import { PRICE, resultText } from "../extension/lib/result.js";
import { searcher } from "../extension/lib/search.js";
import { loadMarketHistory, normalizeMarketItem } from "../extension/lib/steam-market.js";
import { loadStoreHistory, normalizeStoreRow } from "../extension/lib/steam-store.js";
import { applySaleProceeds, cashMovements, loadPhaseList, loadSalesHistory, loadTrades, normalizeTrade, saleProceeds, unknownTypes } from "../extension/lib/csfloat.js";
import { loadInventory } from "../extension/lib/inventory.js";
import { certificatePaint } from "../extension/lib/item-details.js";
import { guessPhases, namePhases } from "../extension/lib/own-phases.js";
import { hasPhase, lacksPhase, marketName, paintOf, phaseNames, withPhase } from "../extension/lib/phases.js";
import { buildSeries, compact, converter, isStale, loadPrice, priceAt, smooth, today } from "../extension/lib/prices.js";
import { byBox, sumCrafts, traceCrafts, valueCrafts } from "../extension/lib/crafts.js";
import { reviewYear, reviewYears } from "../extension/lib/review.js";
import { allItems, buildSkins, changeOf, gainOf, gainToday, inventorySeries, isPriceUnsure, sampleDays, totals } from "../extension/lib/portfolio.js";
import { loadRates, parseRates, rateOn } from "../extension/lib/rates.js";
import { SOURCES, analyze, forgetMarks, manualTime, monthlyFlow, ratesMissing, singlePieces, syncHistory, syncInventory, syncRates, syncSource, toCash, toCsv, toEntries, withoutLogin } from "../extension/lib/ledger.js";
import { fateBadge, fateText, fatesOf, goneTime, itemMoves, maybeSold, originText } from "../extension/lib/fate.js";
import { buildPast, eachStock, endOfDay, realEvents } from "../extension/lib/stock.js";
import { loadInventoryHistory, parseClock, readVariable } from "../extension/lib/steam-history.js";
import { historyReport, historyShape } from "../extension/lib/history-report.js";
import { maskText } from "../extension/lib/event-text.js";
import { lookFinder, shopItem, symbolOf } from "../extension/lib/item-look.js";
import { BackupError, FORMAT, backupName, countEntries, hasData, packBackup, parseBackup } from "../app/ui/backup-file.js";
import { autoName, countParts, describeBackup, hasShrunk, isBackupDue, notReady, surplus } from "../app/ui/backup-plan.js";
import { CHRISTMAS, PRESETS, STANDARD, contrast, isHex, palette, toHex, toLch } from "../extension/lib/accent.js";
import { checkAlerts, cleanList, describeHits, latestRate, parsePrice, rearmAt, removeAlert, setAlert } from "../app/ui/alerts.js";
import { JUMPS, checkJumps, cleanJumps, describeJumps, noJumps, recentJumps } from "../app/ui/jumps.js";
import { floatNet, saleVerdict, steamLimits, steamNet } from "../app/ui/sale.js";
import { readPrice, steamPrices } from "../app/steam-price.js";
import { loadItemImage } from "../app/item-image.js";
import { changeSince, findWish, fulfilled, keepWish, makeWish, removeWish, withStart } from "../app/ui/wishes.js";
import { buildWorld, loadWorld, parseTable, parseWorldBank } from "../app/world-index.js";
import { balances, floatMoves, investedLike, isWorldDue, keepWorld, monthEnds, ownFlows, verdict } from "../app/ui/worth.js";
import { DEFAULT_DAYS, isDue, wantedParts } from "../app/ui/auto-sync.js";
import { decode, jsonTable, parseCsv, readFile } from "../app/ui/import-file.js";
import { formatOf, splitCents } from "../app/ui/import-formats.js";
import { convertTable, decimalOf, finish, guess, openFields } from "../app/ui/import-rows.js";
import { dayFirstOf, parseWhen } from "../extension/lib/import-values.js";
import { importsOf, planImport, removeImport, toManual } from "../app/ui/import-plan.js";
import { readEntries } from "../app/ui/page-entries.js";
import { capturePage } from "../extension/lib/page-capture.js";
import { readItem, writeItem } from "../extension/lib/page-item.js";
import { readPage } from "../extension/lib/page-rows.js";
import { findWhen } from "../extension/lib/page-when.js";
import { SITES, isLoaded, siteOf } from "../extension/lib/sites.js";
import * as pages from "./pages.js";
import { ecbRates } from "../app/ecb-rates.js";
import { bestNames, checkEntry, isoToday, nameFinder, putEntry, sameDeal } from "../app/ui/manual.js";
import { placesOf } from "../app/ui/places.js";
import { compareVersions, extensionTask } from "../app/ui/extension-version.js";
import { describeUpdate } from "../app/ui/update-text.js";
import manifest from "../extension/manifest.json" with { type: "json" };
import program from "../package.json" with { type: "json" };
import lock from "../package-lock.json" with { type: "json" };

/** Kopien, denn der Bestand bei eachStock gilt nur während des Aufrufs. */
const stockOn = (days, counts, events) => eachStock(days, counts, events, (stock, day) => ({ day, stock: new Map(stock) }));

const lines = [];
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    lines.push(`ok    ${name}`);
  } catch (e) {
    failed++;
    lines.push(`FAIL  ${name}: ${e.message}`);
  }
}
function eq(actual, expected) {
  const [a, b] = [JSON.stringify(actual), JSON.stringify(expected)];
  if (a !== b) throw new Error(`${a} statt ${b}`);
}
const json = (data, status = 200) => new Response(JSON.stringify(data), { status });
const ymd = (d) => d && [d.getFullYear(), d.getMonth() + 1, d.getDate()];

await test("Beträge", () => {
  const cases = { "49,99€": 4999, "€0.11": 11, "1.234,56€": 123456, "$1,234.56 USD": 123456, "49,--€": 4900, "2,5€": 250, "1.234€": 123400, "": null, "Gratis": null };
  for (const [text, cents] of Object.entries(cases)) eq([text, parseMoney(text)], [text, cents]);
});
await test("Steam-Datum deutsch und englisch", () => {
  for (const t of ["5. Dez. 2023", "Dec 5, 2023", "5 Dec, 2023"]) eq(ymd(parseSteamDate(t)), [2023, 12, 5]);
  eq(ymd(parseSteamDate("20. März 2021")), [2021, 3, 20]);
  eq(parseSteamDate("gestern"), null);
});
await test("Zeitstempel", () => {
  eq(toDate(1700000000).getTime(), toDate(1700000000000).getTime());
  eq([toDate(0), toDate(undefined), toDate("quatsch")], [null, null, null]);
});
await test("deepFind bevorzugt die erste Bezeichnung", () => eq(deepFind({ b: 1, x: { a: 2 } }, ["a", "b"]), 2));

await test("Diagnose verrät keine Namen, Beträge oder IDs", () => {
  const shape = JSON.stringify(describeShape([{ id: "76561190000000001", appid: 730, price: 4242, contract: { "987654321": { market_hash_name: "AK-47 | Redline" } }, state: "verified" }]));
  for (const secret of ["7656119", "4242", "987654321", "Redline"]) if (shape.includes(secret)) throw new Error(`enthält ${secret}`);
  if (!shape.includes("verified: 1") || !shape.includes("730: 1")) throw new Error("Codes fehlen");
});

const marketRows = Array.from({ length: 250 }, (_, i) => ({ n: i, description: { appid: i % 2 ? 730 : 440, market_hash_name: `Item ${i}` } }));
await test("Markt lädt alle Seiten, nur lesend", async () => {
  const calls = [];
  const fetchFn = async (url, init) => {
    calls.push(init.method ?? "GET");
    const [start, count] = JSON.parse(new URL(url).searchParams.get("qp"));
    return json({ data: { eResult: 1, rgItems: marketRows.slice(start, start + count), cTotal: 250 } });
  };
  const r = await loadMarketHistory({ fetchFn, pauseMs: 0 });
  eq([r.items.length, r.total, r.error, calls], [250, 250, null, ["GET", "GET", "GET"]]);
  eq(r.items.map(normalizeMarketItem).filter((e) => e.isCs).length, 125);
});
await test("Markt behält Einträge, wenn Steam mittendrin bremst", async () => {
  let n = 0;
  const fetchFn = async () => (n++ ? json({}, 429) : json({ data: { eResult: 1, rgItems: marketRows.slice(0, 100), cTotal: 250 } }));
  const r = await loadMarketHistory({ fetchFn, pauseMs: 0 });
  eq([r.items.length, r.total, /bremst/.test(r.error.message)], [100, 250, true]);
});
await test("Markt ohne Anmeldung", async () => {
  const error = await loadMarketHistory({ fetchFn: async () => json({ data: { eResult: 21 } }, 401) }).catch((e) => e);
  eq(/Nicht bei Steam angemeldet/.test(error.message), true);
});
await test("Markt rät keine Beträge", () => {
  const e = normalizeMarketItem({ description: { appid: 730, market_hash_name: "X" }, price: 500 });
  eq([e.kind, e.cents, e.date], ["unknown", null, null]);
});

const row = (date, items, type, total) => `<tr class="wallet_table_row"><td class="wht_date">${date}</td><td class="wht_items">${items}</td><td class="wht_type">${type}</td><td class="wht_total">${total}</td></tr>`;
const storePage = `<table class="wallet_history_table"><tbody>
  ${row("5. Dez. 2023", "<div>Counter-Strike 2</div><div>Key</div>", "Kauf im Spiel", "2,35€")}
  ${row("4. Dez. 2023", "Steam-Communitymarkt", "3 Markttransaktionen", "9,00€")}
  ${row("3. Dez. 2023", "50,00€ Guthaben", "Kauf", "50,00€")}</tbody></table>
  <script>var g_sessionID = "abc"; var g_historyCursor = {"wallet_txnid":"1","timestamp_newest":2};<\/script>`;
await test("Kaufverlauf lädt ältere Seiten und zählt Marktkäufe nicht doppelt", async () => {
  let posted;
  const fetchFn = async (url, init) => {
    if (!init.method) return new Response(storePage);
    posted = init.body.toString();
    return json({ html: row("1 Jan, 2016", "CS:GO Prime Status Upgrade", "Purchase", "€13.25"), cursor: null });
  };
  const r = await loadStoreHistory({ fetchFn, pauseMs: 0 });
  eq([r.items.length, r.error], [4, null]);
  eq(posted, "sessionid=abc&cursor%5Bwallet_txnid%5D=1&cursor%5Btimestamp_newest%5D=2");
  const cs = r.items.map(normalizeStoreRow).filter((e) => e.isCs);
  eq(cs.map((e) => [e.cents, ymd(e.date)]), [[235, [2023, 12, 5]], [1325, [2016, 1, 1]]]);
});
await test("Kaufverlauf meldet unvollständiges Nachladen", async () => {
  const fetchFn = async (url, init) => (init.method ? new Response("", { status: 403 }) : new Response(storePage));
  const r = await loadStoreHistory({ fetchFn, pauseMs: 0 });
  eq([r.items.length, /403/.test(r.error.message)], [3, true]);
});
await test("Kaufverlauf erkennt umgebaute Seite", async () => {
  const error = await loadStoreHistory({ fetchFn: async () => new Response("<html>neu</html>") }).catch((e) => e);
  eq(/umgebaut/.test(error.message), true);
});

await test("CSFloat lädt weiter, auch wenn die Seitengröße gekürzt wird", async () => {
  const trades = Array.from({ length: 45 }, (_, id) => ({ id, state: "verified" }));
  const fetchFn = async (url, init) => {
    eq([init.headers.Authorization, init.credentials], ["k", "omit"]);
    const page = Number(new URL(url).searchParams.get("page"));
    return json({ trades: trades.slice(page * 20, page * 20 + 20) });
  };
  eq((await loadTrades("buyer", { key: "k", fetchFn, pauseMs: 0 })).items.length, 45);
});
await test("Alle Quellen funktionieren mit dem normalen fetch", async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => json({ trades: [{ id: 1 }], count: 1 });
    eq((await loadTrades("buyer", { key: "k", pauseMs: 0 })).items.length, 1);
    globalThis.fetch = async () => json({ data: { eResult: 1, rgItems: [], cTotal: 0 } });
    eq((await loadMarketHistory({ pauseMs: 0 })).total, 0);
    globalThis.fetch = async () => new Response(`<table class="wallet_history_table"></table>`);
    eq((await loadStoreHistory({ pauseMs: 0 })).items.length, 0);
    globalThis.fetch = async () => { throw new TypeError("Failed to fetch"); };
    const error = await loadTrades("buyer", { key: "k" }).catch((e) => e);
    eq(/Keine Verbindung/.test(error.message), true);
  } finally {
    globalThis.fetch = original;
  }
});
await test("CSFloat ohne Trades", async () => {
  eq((await loadTrades("buyer", { key: "k", fetchFn: async () => json({ trades: null, count: 0 }), pauseMs: 0 })).items, []);
});
await test("CSFloat trennt stornierte Trades", () => {
  const t = (state) => normalizeTrade({ state, created_at: "2025-01-02T10:00:00Z", contract: { price: 1234, item: { market_hash_name: "X" } } }, "buyer");
  eq([t("verified").status, t("cancelled").status, t("pending").status, t("verified").cents], ["done", "dead", "open", 1234]);
});

await test("Markt im echten Format: Kauf mit Gebühr, Verkauf netto, Euro", () => {
  const base = { listing: { listingid: "1", asset: { appid: 730, currency: false } }, description: { appid: 730, currency: false, market_hash_name: "X" }, time_event: 1700000000, time_listing: 1600000000 };
  const buy = normalizeMarketItem({ ...base, event_type: 4, purchase: { paid_amount: "100", paid_fee: "15", currencyid: "2003", added_tax: "0" } });
  const sell = normalizeMarketItem({ ...base, event_type: 3, purchase: { received_amount: "87", received_currencyid: "2003" } });
  eq([buy.kind, buy.cents, buy.currency, buy.taxed, buy.date.getTime()], ["purchase", 115, "EUR", false, 1700000000000]);
  eq([sell.kind, sell.cents, sell.currency], ["sale", 87, "EUR"]);
});
await test("CSFloat-Verkäufe zählen nach Gebühren", () => {
  const sales = ["a", "b"].map((id) => normalizeTrade({ state: "verified", created_at: "2025-01-02T10:00:00Z", contract_id: id, contract: { price: 1000 } }, "seller"));
  const tx = [{ type: "contract_sold", balance_offset: 0, details: { contract_id: "a" } }, { type: "trade_verified", balance_offset: 980, details: { contract_id: "a" } }];
  eq(applySaleProceeds(sales, saleProceeds(tx)).map((s) => [s.cents, s.feeCents ?? null, !!s.gross]), [[980, 20, false], [980, 20, true]]);
});
const ecb = "KEY,FREQ,TIME_PERIOD,OBS_VALUE\nX,D,2025-01-03,1.03\nX,D,2025-01-06,1.04\n";
await test("EZB-Kurse, am Wochenende der letzte Bankarbeitstag", async () => {
  const rates = parseRates(ecb);
  eq([rateOn(new Date(2025, 0, 5), rates), rateOn(new Date(2025, 0, 6), rates), rateOn(new Date(2024, 0, 1), rates)], [1.03, 1.04, null]);
  let url;
  await loadRates(new Date(2025, 0, 5), { fetchFn: async (u) => ((url = u), new Response(ecb)) });
  eq(/startPeriod=2024-12-26&/.test(url), true);
});
const entry = (y, m, d, kind, cents, currency = "EUR", name = "X") => ({ name, time: new Date(y, m - 1, d, 12).getTime(), kind, cents, currency });
const ledger = {
  market: { entries: [entry(2025, 1, 6, "purchase", 1000), entry(2025, 2, 1, "sale", 400)] },
  shop: { entries: [entry(2025, 1, 7, "purchase", 500), entry(2025, 1, 8, "refund", 500), entry(2025, 1, 9, "purchase", 700, null)] },
  csfloat: { entries: [entry(2025, 1, 6, "purchase", 1040, "USD")] },
};
await test("Auswertung: Umrechnung, Erstattung, Unbekanntes bleibt draußen", () => {
  const entries = toEntries(ledger, parseRates(ecb));
  const a = analyze(entries, "all", new Date(2025, 2, 15));
  eq([a.spent, a.totalSpent, a.totalEarned, a.purchases, a.sales, a.months], [{ market: 1000, shop: 0, csfloat: 1000, manual: 0 }, 2000, 400, 3, 1, 3]);
  eq(a.buckets.map((b) => b.title), ["Januar 2025", "Februar 2025", "März 2025"]);
  eq(entries.filter((e) => e.eur === null).length, 1);
  eq(analyze(entries, "2024", new Date(2025, 2, 15)).totalSpent, 0);
  eq(analyze(entries, "12m", new Date(2025, 2, 15)).buckets.length, 12);
});
await test("Eigenes Geld: Käufe aus Verkaufserlösen zählen nicht nochmal", () => {
  // 104 $ einzahlen, dafür kaufen, für 104 $ verkaufen, davon wieder kaufen.
  const at = "2025-01-06T12:00:00Z";
  const tx = [
    { type: "deposit", balance_offset: 10400, created_at: at }, { type: "contract_purchased", balance_offset: -10400, created_at: at },
    { type: "trade_verified", balance_offset: 10400, created_at: at }, { type: "contract_purchased", balance_offset: -10400, created_at: at },
    { type: "raffle", balance_offset: 5, created_at: at },
  ];
  const l = {
    market: { entries: [entry(2025, 1, 6, "purchase", 3000), entry(2025, 1, 7, "sale", 1000)] },
    shop: { entries: [entry(2025, 1, 6, "purchase", 500)] },
    csfloat: { cash: cashMovements(tx), entries: [entry(2025, 1, 6, "purchase", 10400, "USD"), entry(2025, 1, 6, "sale", 10400, "USD"), entry(2025, 1, 6, "purchase", 10400, "USD")] },
  };
  const rates = parseRates(ecb);
  const a = analyze(toEntries(l, rates), "all", new Date(2025, 0, 20), toCash(l, rates));
  eq([a.own, a.totalOwn, a.totalSpent, a.deposits, a.withdrawals], [{ market: 2000, shop: 500, csfloat: 10000, manual: 0 }, 12500, 23500, 1, 0]);
  eq(unknownTypes(tx), ["raffle"]);
  const out = cashMovements([...tx, { type: "withdrawal", balance_offset: -5200, created_at: at }]);
  eq(analyze([], "all", new Date(2025, 0, 20), toCash({ csfloat: { cash: out } }, rates)).own.csfloat, 5000);
});
await test("Lange Zeiträume werden nach Jahren zusammengefasst", () => {
  const entries = toEntries({ market: { entries: [entry(2020, 6, 1, "purchase", 100), entry(2025, 6, 1, "purchase", 200)] } }, {});
  const a = analyze(entries, "all", new Date(2025, 6, 1));
  eq([a.yearly, a.buckets.map((b) => b.label), a.totalSpent], [true, ["2020", "2021", "2022", "2023", "2024", "2025"], 300]);
});
await test("Ausgaben und Einnahmen je Monat: Erstattung, leere Monate, Zeitraum", () => {
  const entries = toEntries(ledger, parseRates(ecb));
  const now = new Date(2025, 2, 15);
  const values = (period) => monthlyFlow(entries, period, now).map((m) => [m.title, m.spent, m.earned]);
  eq(values("all"), [["Januar 2025", 2000, 0], ["Februar 2025", 0, 400], ["März 2025", 0, 0]]);
  eq(values("2025"), values("all"));
  eq([values("12m").length, values("12m")[0][0]], [12, "April 2024"]);
  eq([values("2024").length, values("2024").every(([, spent, earned]) => !spent && !earned)], [12, true]);
  eq(monthlyFlow([], "all", now), [{ year: 2025, month: 2, label: "Mär", title: "März 2025", spent: 0, earned: 0 }]);
});
await test("Ausgaben und Einnahmen bleiben auch über viele Jahre Monate", () => {
  const entries = toEntries({ market: { entries: [entry(2019, 12, 31, "purchase", 100), entry(2020, 1, 1, "sale", 40), entry(2025, 6, 1, "purchase", 200)] } }, {});
  const now = new Date(2025, 6, 1);
  const months = monthlyFlow(entries, "all", now);
  eq([months.length, months[0].spent, months[1].earned, months.at(-2).spent, months.at(-1).title], [68, 100, 40, 200, "Juli 2025"]);
  // Dieselben Summen wie die Auswertung darüber, die hier schon Jahre zeigt.
  const a = analyze(entries, "all", now);
  const sum = (id) => months.reduce((total, m) => total + m[id], 0);
  eq([a.yearly, sum("spent"), sum("earned")], [true, a.totalSpent, a.totalEarned]);
  // Einzahlungen verlängern den Zeitraum in beiden Diagrammen gleich.
  eq(monthlyFlow(entries, "all", now, [{ date: new Date(2019, 0, 5), eur: 1 }]).length, 79);
});
await test("Fehlgeschlagener Abgleich behält den alten Stand", async () => {
  const old = { entries: [entry(2025, 1, 1, "purchase", 100)], complete: true, syncedAt: 5, error: null };
  const fail = { fetchFn: async () => json({}, 429), pauseMs: 0 };
  const kept = await syncSource("market", old, fail);
  eq([kept.entries.length, kept.syncedAt, kept.complete, /bremst/.test(kept.error)], [1, 5, true, true]);
  const none = await syncSource("market", undefined, fail);
  eq([none.entries, none.syncedAt, none.complete], [[], null, false]);
});
await test("CSV: deutsches Format, keine Formeln", () => {
  const entries = toEntries({ market: { entries: [entry(2025, 1, 6, "purchase", 1234, "EUR", '=A1;"x"')] } }, {});
  eq(toCsv(entries).split("\r\n")[1], `06.01.2025;Steam-Markt;Kauf;"'=A1;""x""";12,34;12,34;EUR;;;`);
});
await test("Kaufverlauf trennt Spiel und Artikel in der Anzeige", async () => {
  const r = await loadStoreHistory({ fetchFn: async () => new Response(storePage.replace(/var g_historyCursor.*?;/, "")), pauseMs: 0 });
  const e = normalizeStoreRow(r.items[0]);
  eq([e.name, e.currency, e.isCs], ["Counter-Strike 2 · Key", "EUR", true]);
});
const DAY = 864e5;
const sale = (day, avg_price, count = 1) => ({ day: new Date(day * DAY).toISOString(), avg_price, count });
await test("Preisverlauf: neu täglich, alt wöchentlich, Unsinn raus", () => {
  const now = 20000 * DAY;
  eq(compact([sale(20000, 500), sale(19999, 200), sale(19998, 0), { day: "quatsch", avg_price: 1 }], now), { d: [19999, 20000], c: [200, 500] });
  eq(compact(Array.from({ length: 70 }, (_, i) => sale(7000 + i, 100)), now).d.length, 10);
});
await test("Ausreißer prägen den Verlauf nicht", () => {
  eq(smooth([10, 10, 900, 10, 12, 11, 10, 10, 1, 10]).every((v) => v >= 10 && v <= 11), true);
  eq([smooth([10, 20]), smooth([7]), smooth([])], [[15, 15], [7], []]);
});
await test("Heutiger Preis: üblicher Verkaufspreis, höchstens das günstigste Angebot", () => {
  const usd = (v) => v;
  const raw = (c, from = 91) => ({ d: c.map((_, i) => from + i), c });
  const steady = raw([100, 102, 98, 100, 101, 99, 100, 100, 100, 100]);
  eq(buildSeries(steady, 95, usd, 100).c.at(-1), 95);
  eq(buildSeries(steady, 300, usd, 100).c.at(-1), 100);
  eq(buildSeries(steady, undefined, usd, 100).c.at(-1), 100);
  // Letzter Verkauf lange her: das Angebot zählt. Ein Kurssturz verändert die Vergangenheit nicht.
  eq(buildSeries(steady, 300, usd, 200).c.at(-1), 300);
  const crash = buildSeries(steady, 50, usd, 100);
  eq([crash.c[0], crash.c.at(-1), crash.scaled], [100, 50, false]);
  // Oft mit teuren Stickern verkauft: stark schwankend und weit über dem Angebot.
  const crafts = buildSeries(raw([50, 110, 40, 60, 100, 50, 55, 60, 50, 60]), 20, usd, 100);
  eq([crafts.scaled, crafts.c.at(-1), crafts.c[0] < 30], [true, 20, true]);
  eq(buildSeries(undefined, 20, usd, 100), { d: [100], c: [20], scaled: false });
  eq([buildSeries({ d: [], c: [] }, undefined, usd, 100), buildSeries(steady, 95, null, 100)], [null, null]);
});
await test("Dollar werden zum Kurs des Tages umgerechnet, sonst zum nächstliegenden", () => {
  const day = (iso) => Date.parse(iso) / DAY;
  const toEur = converter({ "2024-01-02": 2, "2024-06-03": 4 });
  eq([toEur(100, day("2024-01-03")), toEur(100, day("2024-06-03")), toEur(100, day("2019-01-01")), toEur(100, day("2025-01-01"))], [50, 25, 50, 25]);
  eq(converter({}), null);
});
await test("Mehrere Abrufe gleichzeitig", async () => {
  let [running, most] = [0, 0];
  const begun = [];
  const job = (bad) => async (n) => {
    begun.push(n);
    most = Math.max(most, ++running);
    await new Promise((resolve) => setTimeout(resolve, n === bad ? 1 : 20));
    running--;
    if (n === bad) throw new Error("kaputt");
  };
  await pool([1, 2, 3, 4, 5, 6, 7], 3, job());
  eq([begun, most, running], [[1, 2, 3, 4, 5, 6, 7], 3, 0]);
  begun.length = 0;
  const error = await pool([1, 2, 3, 4, 5, 6, 7], 3, job(2)).catch((e) => e);
  eq([error.message, begun, running], ["kaputt", [1, 2, 3], 0]);
  await pool([], 3, job());
});
await test("Preis an einem Tag", () => {
  const s = { d: [10, 20, 30], c: [1, 2, 3] };
  eq([5, 10, 19, 20, 99].map((d) => priceAt(s, d)), [1, 1, 1.9, 2, 3]);
  eq([priceAt(undefined, 1), priceAt({ d: [], c: [] }, 1)], [null, null]);
});
await test("Preisabruf bei CSFloat ohne Key", async () => {
  const load = (res) => loadPrice("★ M9 | X", { now: 20000 * DAY, fetchFn: async (url, init) => {
    eq([url.endsWith("/history/%E2%98%85%20M9%20%7C%20X/graph"), init.credentials, init.headers], [true, "omit", undefined]);
    return res;
  } });
  eq(await load(json([])), { at: 20000 * DAY, offer: null, d: [], c: [] });
  eq((await load(json([sale(19990, 150)]))).c, [150]);
  eq(/bremst/.test((await load(json({}, 429)).catch((e) => e)).message), true);
});
await test("Preisverläufe werden nur neu geladen, wenn sich etwas getan hat", () => {
  const stale = (days, offer, now, owned = true) => isStale({ at: 0, offer, d: [1] }, { offer: now, owned }, days * DAY);
  eq([isStale(undefined), stale(0.5, 100, 900), stale(3, 1000, 1040), stale(3, 1000, 1060), stale(3, 1000, 940), stale(8, 1000, 1000)], [true, false, false, true, true, true]);
  // Bei Centartikeln ist jeder Cent ein großer Sprung, bei verkauften Artikeln eilt es nicht.
  eq([stale(3, 3, 5), stale(3, 1000, 1100, false), stale(3, 1000, 1200, false), stale(8, 1000, 1000, false), stale(31, 1000, 1000, false)], [false, false, true, false, true]);
  // Verläufe älterer Versionen kennen das Angebot noch nicht.
  eq([stale(3, undefined, 1000), stale(8, undefined, 1000)], [false, true]);
});
await test("Bekannte Einträge wiederfinden", () => {
  const at = (prints, head, need) => knownFrom([...prints], { head: [...head], need });
  eq([at("xyabcdefghijkl", "abcdefghijkl"), at("abcdefghijkl", "abcdefghijkl"), at("abc", "abcdefghijkl"), at("xabc", "abc"), at("abc", "")], [2, 0, -1, 1, -1]);
  // Gleich aussehende Einträge: Der neue wird nicht übersehen.
  eq([at("aaaabcdefghij", "aaabcdefghij"), at("xabcdefghijklm", "abXdefghijklm")], [1, -1]);
  // Ein offener Trade weiter hinten muss mit verglichen werden.
  eq([at("abcdefghijkl", "abcdefghijklmnop", 12), at("abcdefghijkl", "abcdefghijklmnop", 13)], [0, -1]);
  eq(fingerprint("a") !== fingerprint("b") && fingerprint("a") === fingerprint("a"), true);
});

const plain = ({ entries, icons, cash, open, complete, error }) => ({ entries, icons: icons && Object.entries(icons).sort(), cash, open, complete, error });
await test("Markt: beim nächsten Mal wird nur Neues geladen", async () => {
  const make = (i) => ({ listing: { listingid: String(i) }, event_type: 4, time_event: 1700000000 + i, purchase: { paid_amount: "100", paid_fee: "15", currencyid: "2003" }, description: { appid: 730, market_hash_name: `Item ${i}`, icon_url: `i${i}` } });
  let rows = Array.from({ length: 250 }, (_, i) => make(250 - i));
  let calls = 0;
  const options = { pauseMs: 0, fetchFn: async (url) => {
    calls++;
    const [start, count] = JSON.parse(new URL(url).searchParams.get("qp"));
    return json({ data: { eResult: 1, rgItems: rows.slice(start, start + count), cTotal: rows.length } });
  } };
  const sync = async (previous, now) => { calls = 0; return syncSource("market", JSON.parse(JSON.stringify(previous ?? null)), options, now); };
  const first = await sync(null, 1000);
  eq([calls, first.entries.length, first.fullAt], [3, 250, 1000]);
  eq([(await sync(first, 2000)).entries.length, calls], [250, 1]);
  rows = [make(252), make(251), ...rows];
  const second = await sync(first, 3000);
  eq([calls, second.entries.length, second.entries[0].name, second.syncedAt, second.fullAt], [1, 252, "Item 252", 3000, 1000]);
  eq(plain(second), plain(await sync(null, 3000)));
  eq([(await sync(second, 4000)).entries.length, calls], [252, 1]);
  // Fehlt weiter hinten etwas, stimmt die Gesamtzahl nicht mehr: alles neu.
  rows.splice(200, 1);
  eq([(await sync(second, 4000)).entries.length, calls], [251, 3]);
  eq([(await sync(first, 1000 + 31 * DAY)).fullAt, calls], [1000 + 31 * DAY, 3]);
  await sync(forgetMarks({ market: second }).market, 5000);
  eq(calls, 3);
  await sync({ ...second, format: 0 }, 5000);
  eq(calls, 3);
  // Der Stand von 1.2.0 reicht, solange kein Doppler gehandelt wurde. Sonst fehlen dessen Bilder.
  const last = await sync(null, 5000);
  await sync({ ...last, format: 1 }, 5000);
  eq(calls, 1);
  await sync({ ...last, format: 1, entries: [{ name: "★ Karambit | Doppler (Factory New)" }] }, 5000);
  eq(calls, 3);
});
await test("Kaufverlauf: beim nächsten Mal wird nur Neues geladen", async () => {
  const make = (i) => row(`${1 + (i % 28)}. März ${2000 + i}`, "<div>Counter-Strike 2</div><div>Key</div>", "Kauf im Spiel", `${i},35€`);
  let rows = Array.from({ length: 60 }, (_, i) => make(80 - i));
  let calls = 0;
  const page = (start) => ({ html: rows.slice(start, start + 20).join(""), cursor: start + 20 < rows.length ? { n: start + 20 } : null });
  const options = { pauseMs: 0, fetchFn: async (url, init) => {
    calls++;
    if (init.method) return json(page(Number(init.body.get("cursor[n]"))));
    const { html, cursor } = page(0);
    return new Response(`<table class="wallet_history_table"><tbody>${html}</tbody></table><script>var g_sessionID = "abc"; var g_historyCursor = ${JSON.stringify(cursor)};<\/script>`);
  } };
  const sync = async (previous) => { calls = 0; return syncSource("shop", JSON.parse(JSON.stringify(previous ?? null)), options, 1000); };
  const first = await sync();
  eq([calls, first.entries.length], [3, 60]);
  rows = [make(81), ...rows];
  const second = await sync(first);
  eq([calls, second.entries.length], [1, 61]);
  eq(plain(second), plain(await sync()));
  // Zu viel Neues für die erste Seite: weiterladen, bis Bekanntes kommt.
  rows = [...Array.from({ length: 15 }, (_, i) => make(99 - i)), ...rows];
  eq([(await sync(second)).entries.length, calls], [76, 2]);
  // Andere Sprache: Nichts passt mehr zusammen, also alles neu.
  rows = rows.map((r) => r.replace("Kauf im Spiel", "In-Game Purchase"));
  eq([(await sync(second)).entries.length, calls], [76, 4]);
});
await test("CSFloat: nur Neues, offene Trades und Gutschriften werden nachgetragen", async () => {
  const at = (i) => new Date(1.7e12 + i * 36e5).toISOString();
  const deal = (i, state = "verified") => ({ id: `t${i}`, contract_id: `c${i}`, state, created_at: at(i), buyer_id: "me", contract: { price: 1000 + i, item: { market_hash_name: `Item ${i}`, icon_url: `i${i}`, rarity: 5 } } });
  const paid = (i) => ({ id: `v${i}`, type: "trade_verified", balance_offset: 900 + i, created_at: at(i), details: { contract_id: `c${i}` } });
  const down = (from, count, fn) => Array.from({ length: count }, (_, i) => fn(from - i));
  let [buyer, seller, tx] = [down(130, 130, (i) => deal(i)), down(1120, 120, (i) => deal(i)), [...down(1120, 120, paid), { id: "d", type: "deposit", balance_offset: 5000, created_at: at(0) }]];
  let calls = [];
  const options = { key: "k", pauseMs: 0, fetchFn: async (url) => {
    const u = new URL(url);
    const list = u.pathname.endsWith("transactions") ? tx : u.searchParams.get("role") === "buyer" ? buyer : seller;
    calls.push(list === tx ? "tx" : list === buyer ? "b" : "s");
    const page = Number(u.searchParams.get("page")) * 50;
    return json({ [list === tx ? "transactions" : "trades"]: list.slice(page, page + 50), count: list.length });
  } };
  const sync = async (previous) => { calls = []; return syncSource("csfloat", JSON.parse(JSON.stringify(previous ?? null)), options, 1000); };
  const same = async (state) => { const seen = calls.join(""); eq(plain(state), plain(await sync())); return seen; };
  let state = await sync();
  eq([state.error, state.entries.length, await same(state)], [null, 250, "bbbtxtxtxsss"]);
  state = await sync(state);
  eq(await same(state), "btxs");
  // Ein Verkauf beginnt und zählt noch nicht.
  seller = [deal(1121, "pending"), ...seller];
  state = await sync(state);
  eq([state.open, state.entries.length, await same(state)], [1, 250, "btxs"]);
  // Er wird fertig: Diese Liste wird ganz geladen, der Erlös kommt aus der neuen Buchung.
  seller = [deal(1122), deal(1121), ...seller.slice(1)];
  tx = [paid(1121), ...tx];
  state = await sync(state);
  eq([state.open, state.entries.length, await same(state)], [0, 252, "btxsss"]);
  eq(state.entries.find((e) => e.name === "Item 1122").gross, true);
  // Kommt die Buchung erst später, wird der Betrag nachgetragen.
  tx = [paid(1122), ...tx];
  state = await sync(state);
  eq([state.entries.find((e) => e.name === "Item 1122").cents, await same(state)], [2022, "btxs"]);
  // Ein offener Trade, der hinter 60 neueren liegt, darf nicht aus dem Blick geraten.
  buyer = [...down(300, 60, (i) => deal(i)), deal(131, "pending"), ...buyer];
  state = await sync(state);
  buyer = buyer.map((t) => (t.id === "t131" ? deal(131) : t));
  state = await sync(state);
  eq([state.open, state.entries.some((e) => e.name === "Item 131")], [0, true]);
  await same(state);
});
/** Nachgebautes CSFloat: `site.login` ist das im Browser angemeldete Konto, `keys` ordnet Keys Konten zu. */
function fakeFloat(accounts, keys = {}) {
  const site = { login: null, status: null, seen: [], onCall: null };
  const options = { pauseMs: 0, fetchFn: async (url, init) => {
    const u = new URL(url);
    site.seen.push([init.method ?? "GET", u.pathname, init.credentials, init.headers?.Authorization ?? null]);
    site.onCall?.(u);
    const id = init.credentials === "include" ? site.login : keys[init.headers?.Authorization];
    if (site.status) return json({}, site.status);
    if (!id) return json({ code: 27, message: "authorization not set" }, 401);
    const { buyer = [], seller = [], tx = [] } = accounts[id];
    const isTx = u.pathname.endsWith("transactions");
    const list = isTx ? tx : u.searchParams.get("role") === "buyer" ? buyer : seller;
    const page = Number(u.searchParams.get("page")) * 50;
    return json({ [isTx ? "transactions" : "trades"]: list.slice(page, page + 50), count: list.length });
  } };
  return { site, sync: async (previous, key = "", now = 1000) => (site.seen = [], syncSource("csfloat", previous && JSON.parse(JSON.stringify(previous)), { ...options, key }, now)) };
}
const floatTrades = (who, field, count) => Array.from({ length: count }, (_, i) => ({ id: `${who}-${field}-${i}`, contract_id: `${who}${i}`, state: "verified", created_at: new Date(1.7e12 - i * 36e5).toISOString(), [field]: who, contract: { price: 1000, item: { market_hash_name: `${who} ${i}`, icon_url: `i${who}`, rarity: 5 } } }));
const FLOATS = {
  anna: { buyer: floatTrades("anna", "buyer_id", 60), seller: floatTrades("anna", "seller_id", 3), tx: [{ id: "a", type: "deposit", balance_offset: 500, created_at: "2025-01-01" }] },
  ben: { buyer: floatTrades("ben", "buyer_id", 2), seller: floatTrades("ben", "seller_id", 1) }, neu: {},
};
const whose = (state) => [...new Set(state.entries.map((e) => e.name.split(" ")[0]))].join();
await test("CSFloat ohne Key: Anmeldung im Browser, mit Key nur der Key", async () => {
  const { site, sync } = fakeFloat(FLOATS, { k: "ben" });
  site.login = "anna";
  const state = await sync();
  eq([state.error, state.complete, state.entries.length, state.steamId, state.cash.length], [null, true, 63, "anna", 1]);
  // Nur lesen, nur die beiden Adressen, keine zusätzlichen Kopfzeilen.
  eq([...new Set(site.seen.map(String))], ["GET,/api/v1/me/trades,include,", "GET,/api/v1/me/transactions,include,"]);
  eq([whose(await sync(null, "k")), [...new Set(site.seen.map((call) => call.slice(2).join()))]], ["ben", ["omit,k"]]);
  // Beim zweiten Mal reicht je eine Seite.
  const again = await sync(state);
  eq([again.entries.length, site.seen.length, again.steamId], [63, 3, "anna"]);
});
await test("CSFloat: nicht angemeldet ist nur ein Fehler, wenn schon etwas da ist", async () => {
  const { site, sync } = fakeFloat(FLOATS);
  const none = await sync();
  eq([none.error, none.entries, none.syncedAt, none.complete, /nicht bei CSFloat angemeldet/.test(none.note)], [null, [], null, false, true]);
  site.status = 403;
  eq((await sync(none)).error, null);
  site.status = null;
  // Angemeldet, aber nie gehandelt: vollständig geladen, kein Hinweis. Danach abgemeldet stört das auch nicht.
  site.login = "neu";
  const empty = await sync(none);
  eq([empty.error, empty.note, empty.complete, empty.syncedAt, empty.steamId], [null, undefined, true, 1000, null]);
  site.login = null;
  eq((await sync(empty)).error, null);
  site.login = "anna";
  const state = await sync(none);
  site.login = null;
  const out = await sync(state);
  eq([/nicht bei CSFloat angemeldet/.test(out.error), out.entries.length, out.syncedAt, out.note], [true, 63, 1000, undefined]);
  // Andere Störungen bleiben Fehler, ein abgelehnter Key auch.
  site.status = 500;
  eq((await sync(none)).error, "CSFloat antwortet mit Fehler 500.");
  site.status = null;
  const refused = await sync(none, "falsch");
  eq([/lehnt den API-Key ab/.test(refused.error), refused.note], [true, undefined]);
});
await test("CSFloat: zwei Konten werden nie vermischt", async () => {
  const { site, sync } = fakeFloat(FLOATS, { a: "anna", b: "ben" });
  const anna = await sync(null, "a");
  // Vom Key zur Anmeldung mit demselben Konto: Es geht einfach weiter.
  site.login = "anna";
  eq([(await sync(anna)).entries.length, site.seen.length], [63, 3]);
  // Ein anderes Konto im Browser, auch ein leeres oder nach über 30 Tagen: Der alte Stand bleibt.
  for (const [login, now] of [["ben", 1000], ["neu", 1000], ["ben", 40 * 864e5]]) {
    site.login = login;
    const kept = await sync(anna, "", now);
    eq([login, /anderes Konto/.test(kept.error), whose(kept), kept.entries.length, kept.steamId, kept.syncedAt], [login, true, "anna", 63, "anna", 1000]);
  }
  // Erst „Käufe und Verkäufe neu laden“ wechselt, dann ganz.
  site.login = "ben";
  const { csfloat } = forgetMarks({ csfloat: anna });
  const ben = await sync(csfloat);
  eq([ben.error, whose(ben), ben.entries.length, ben.steamId, ben.cash, Object.keys(ben.icons).length], [null, "ben", 3, "ben", [], 2]);
  site.login = "neu";
  const empty = await sync(csfloat);
  eq([empty.error, empty.entries, empty.steamId], [null, [], null]);
  // Ein anderer Key ist eine bewusste Entscheidung und gilt wie bisher sofort.
  const byKey = await sync(anna, "b");
  eq([byKey.error, whose(byKey), byKey.steamId], [null, "ben", "ben"]);
  // Wechselt das Konto mitten im Laden, zählt nichts davon.
  site.login = "anna";
  site.onCall = (u) => { if (u.searchParams.get("role") === "seller") site.login = "ben"; };
  const torn = await sync();
  eq([/Während des Ladens/.test(torn.error), torn.entries], [true, []]);
});
await test("CSFloat: alte Erweiterung ohne Key, und was für das automatische Aktualisieren zählt", async () => {
  const old = { entries: [entry(2025, 1, 1, "purchase", 100)], syncedAt: 5, complete: true, error: null };
  eq([withoutLogin(old, "zu alt").error, withoutLogin(old, "zu alt").entries.length], ["zu alt", 1]);
  eq([withoutLogin(undefined, "zu alt").error, withoutLogin(undefined, "zu alt").note], [null, "zu alt"]);
  const parts = (csfloat, key) => wantedParts({ ledger: { market: 1, shop: 2, csfloat }, history: 3, inventory: 4 }, SOURCES, key).length;
  // Noch nie versucht, ohne Anmeldung, ohne Anmeldung aber mit neuem Key, geladen.
  eq([parts(undefined, ""), parts({ note: "x" }, ""), parts({ note: "x" }, "k"), parts(old, "")], [5, 4, 5, 5]);
});
await test("Wechselkurse werden nur ergänzt", async () => {
  const urls = [];
  const options = { fetchFn: async (url) => (urls.push(url.match(/startPeriod=([\d-]+)/)[1]), new Response("TIME_PERIOD,OBS_VALUE\n2025-01-07,1.05\n")) };
  const known = { "2019-12-23": 1.1, "2025-01-06": 1.04 };
  eq(await syncRates({}, known, options), { ...known, "2025-01-07": 1.05 });
  await syncRates({}, {}, options);
  await syncRates({ csfloat: { entries: [{ currency: "USD", time: Date.UTC(2018, 5, 15, 12) }] } }, known, options);
  eq(urls, ["2024-12-27", "2019-12-22", "2018-06-05"]);
});

await test("Verbindungsfehler nennen den Grund", async () => {
  const failing = (second) => async (url, init) => {
    if (init.redirect !== "manual") throw new TypeError("Failed to fetch");
    if (!second) throw new TypeError("Failed to fetch");
    return second;
  };
  const message = async (second) => (await request("https://steamcommunity.com/x", {}, failing(second)).catch((e) => e)).message;
  eq(/Keine Verbindung zu steamcommunity\.com/.test(await message(null)), true);
  eq(/Anmeldung bei steamcommunity\.com ist abgelaufen/.test(await message({ type: "opaqueredirect" })), true);
  eq((await request("https://a.b/", {}, failing(new Response("ok")))).status, 200);
});

const invPage = (assets, more) => ({ success: 1, assets: assets.map(([assetid, classid]) => ({ assetid, classid, instanceid: "0", amount: "1" })), ...(more ? { more_items: 1, last_assetid: more } : {}),
  descriptions: [{ classid: "a", instanceid: "0", market_hash_name: "Case", icon_url: "i", marketable: 1, tags: [{ category: "Rarity", color: "eb4b4b" }] }, { classid: "m", instanceid: "0", market_hash_name: "Medaille", icon_url: "i", marketable: 0 }] });
const withUrl = (res, url) => Object.defineProperty(res, "url", { value: url });
const steam = (over = {}) => async (url, init) => {
  const u = new URL(url);
  if (u.pathname === "/my/") {
    if (over.redirected) throw new TypeError("Failed to fetch");
    return withUrl(new Response("<x/>"), over.login ? "https://steamcommunity.com/login/home/" : "https://steamcommunity.com/profiles/76561190000000001/?xml=1");
  }
  if (u.host === "csfloat.com") return json([{ market_hash_name: "Case", min_price: 50 }, { market_hash_name: "Alt", min_price: 9 }, { market_hash_name: "Egal", min_price: 1 }]);
  if (over.redirected && init.credentials === "include") throw new TypeError("Failed to fetch");
  if (u.pathname.endsWith("/16")) return over.noProtected ? json(null, 403) : json(invPage([["9", "a"]]));
  return u.searchParams.get("start_assetid") ? json(invPage([["3", "a"], ["4", "m"]])) : json(invPage([["1", "a"], ["2", "a"]], "2"));
};
await test("Inventar: alle Seiten, geschützte Artikel, Medaillen raus", async () => {
  const inv = await syncInventory(null, ["Alt"], { fetchFn: steam(), pauseMs: 0 }, 7);
  eq(inv, { items: [{ name: "Case", icon: "i", color: "eb4b4b", count: 4 }], floatPrices: { Alt: 9, Case: 50 }, error: null, protectedMissing: false, syncedAt: 7 });
  eq((await syncInventory(null, [], { fetchFn: steam({ noProtected: true }), pauseMs: 0 })).protectedMissing, true);
});
await test("Inventar: ohne Anmeldung hilft die SteamID von CSFloat, sonst bleibt der alte Stand", async () => {
  eq((await syncInventory(null, [], { fetchFn: steam({ login: true }), pauseMs: 0, fallbackId: "1" })).items.length, 1);
  const redirected = await syncInventory(null, [], { fetchFn: steam({ redirected: true }), pauseMs: 0, fallbackId: "1" });
  eq([redirected.items[0].count, redirected.error], [4, null]);
  const kept = await syncInventory({ items: [{ name: "Case", count: 2 }], syncedAt: 3 }, [], { fetchFn: steam({ login: true }), pauseMs: 0 });
  eq([kept.items[0].count, kept.syncedAt, /Nicht bei Steam angemeldet/.test(kept.error)], [2, 3, true]);
});

const trade = (day, kind, eur, name = "X", source = "market") => ({ name, kind, eur, source, time: day * DAY, date: new Date(day * DAY) });
const lotsOf = (skin) => skin.lots.map((l) => [l.status, l.count, l.paid, l.soldFor]);
await test("Skins: Bestand, Verkauftes und Verschwundenes sind getrennte Posten", () => {
  const skins = buildSkins([
    trade(1, "purchase", 100), trade(2, "purchase", 200), trade(3, "purchase", 300), trade(4, "sale", 150),
    trade(1, "purchase", 5, "Geöffnet"), trade(1, "purchase", 5, "Weg"), trade(2, "sale", 9, "Weg"),
    trade(1, "sale", 9, "Drop"), trade(1, "purchase", 235, "Key", "shop"),
    trade(1, "sale", 9, "Früh"), trade(2, "purchase", 5, "Früh"),
  ], [{ name: "X", icon: "i", count: 1 }, { name: "Geschenk", icon: "g", count: 2 }], { Weg: "w" }, { Weg: "ffffff" });
  const by = Object.fromEntries(skins.map((s) => [s.name, s]));
  eq(Object.keys(by).sort(), ["Drop", "Früh", "Geschenk", "Geöffnet", "Weg", "X"]);
  eq([lotsOf(by.Drop), by.X.lots[2].fates], [[["sold", 1, null, 9]], [{ kind: "unclear", count: 1, sure: false }]]);
  eq(lotsOf(by.X), [["owned", 1, 300, null], ["sold", 1, 100, 150], ["gone", 1, 200, null]]);
  eq([lotsOf(by.Geschenk), lotsOf(by.Weg), by.Weg.icon, by.Weg.color], [[["owned", 2, null, null]], [["sold", 1, 5, 9]], "w", "ffffff"]);
  eq(lotsOf(by["Früh"]), [["sold", 1, null, 9], ["gone", 1, 5, null]]);
  eq(buildSkins([trade(1, "purchase", 5)], null)[0].lots[0].status, "unknown");
});
const happened = (day, about, ...items) => ({ time: day * DAY, about, items: items.map(([name, change]) => ({ name, change, context: "2" })) });
/** Ereignisse stehen hier in zeitlicher Folge, bei Steam stehen die neuesten vorn. */
const historyOf = (...events) => ({ events: events.reverse(), looks: Object.fromEntries(events.flatMap((e) => e.items.map((i) => [i.name, { icon: "h", color: "eb4b4b", sellable: i.name !== "Medaille" }]))) });
const [AK, CROWN, BOX] = ["AK-47 | Case Hardened (Field-Tested)", "Sticker | Crown (Foil)", "Fracture Case"];
await test("Verbleib: Texte und Zusammensetzung verraten, was aus einem Artikel wurde", () => {
  const lost = (...event) => [...itemMoves(historyOf(happened(1, ...event))).lost.values()].flat().map((p) => [p.name, p.kind, p.sure, p.other]);
  const times = (n, row) => Array(n).fill(row);
  eq(lost("Crafted", ["M4A4 | X (Factory New)", 1], [AK, -10]), times(10, [AK, "tradeup", true, "M4A4 | X (Factory New)"]));
  eq(lost("•", ["★ Karambit | Y", 1], [AK, -5]), times(5, [AK, "tradeup", false, "★ Karambit | Y"]));
  eq(lost("Unlocked a container", [BOX, -1], [`${BOX} Key`, -1], [AK, 1]), [[BOX, "opened", true, AK], [`${BOX} Key`, "opened", true, AK]]);
  eq(lost("Sticker applied", [AK, -1], [CROWN, -1], [AK, 1]), [[CROWN, "applied", true, null]]);
  eq([lost("Sticker applied", [AK, -1]), lost("Sticker removed", [AK, -1], [AK, 1])], [[], []]);
  eq(lost("Removed or •", [AK, -1], ["Charm | A", -1], [AK, 1]), [["Charm | A", "applied", false, null]]);
  eq([lost("You traded with •", [AK, -1], [CROWN, 1]), lost("You traded with •", [AK, -1])], [[[AK, "swapped", true, null]], [[AK, "given", true, null]]]);
  eq([lost("Moved to Storage Unit", [AK, -1])[0][1], lost("You deleted", [AK, -1])[0][1], lost("•", [AK, -1])[0].slice(1, 3)], ["storage", "deleted", ["unclear", false]]);
});
await test("Herkunft: Drops, Kisteninhalte und Ertauschtes, ohne Rückgaben und doppelte Einträge", () => {
  const { got, lost } = itemMoves(historyOf(
    happened(1, "Earned a new rank and got a drop", [BOX, 1]), happened(2, "Unlocked a container", [BOX, -1], [`${BOX} Key`, -1], [AK, 1]),
    happened(3, "You listed an item on the Community Market", [AK, -1]), happened(4, "You canceled a listing on the Community Market The item was returned to you", [AK, 1]),
    happened(5, "You traded with •", [CROWN, 2]), happened(12, "Traded", [CROWN, 2]),
    happened(13, "Moved to Storage Unit", [CROWN, -1]), happened(14, "•", [CROWN, 1]),
    happened(15, "You traded with •", ["Zurück", 1]), happened(16, "Trade was rolled back", ["Zurück", -1]),
  ));
  eq([...got].map(([name, list]) => [name, list.map((p) => [p.kind, p.other])]), [[BOX, [["drop", null]]], [AK, [["opened", BOX]]], [CROWN, [["trade", null], ["trade", null]]], ["Zurück", []]]);
  eq([...lost].map(([name, list]) => [name, list.map((p) => p.kind)]).filter(([, list]) => list.length), [[BOX, ["opened"]], [`${BOX} Key`, ["opened"]]]);
  eq(itemMoves(null).got.size, 0);
});
await test("Skins: Drops und Kisteninhalte sind eigene Posten und ändern nichts am Ergebnis", () => {
  const history = historyOf(
    happened(1, "Got an item drop", [BOX, 1]), happened(2, "You purchased an item on the Community Market", [BOX, 1]), happened(3, "You purchased an item on the Community Market", [BOX, 1]),
    happened(4, "You traded with •", [AK, 1]), happened(5, "Unlocked a container", [BOX, -1], [AK, 1]), happened(6, "Got an item drop", ["Medaille", 1]),
    happened(7, "You traded with •", [AK, -1]), happened(8, "Crafted", [AK, -1], ["M4A4 | X", 1]), happened(9, "You listed an item on the Community Market", ["M4A4 | X", -1]),
  );
  const bought = [trade(2, "purchase", 100, BOX), trade(3, "purchase", 120, BOX), trade(4, "purchase", 900, AK, "csfloat"), trade(7, "sale", 800, AK, "csfloat"), trade(9, "sale", 50, "M4A4 | X")];
  const skins = buildSkins(bought, [{ name: BOX, count: 1 }], {}, {}, history);
  const by = Object.fromEntries(skins.map((s) => [s.name, s]));
  eq(Object.keys(by).sort(), [AK, BOX, "M4A4 | X"]);
  eq(by[BOX].lots.map((l) => [l.status, l.count, l.free, l.paid, l.fates.map((f) => f.kind)]), [["owned", 1, false, 120, []], ["gone", 1, false, 100, ["opened"]], ["gone", 1, true, null, ["unclear"]]]);
  eq(by[AK].lots.map((l) => [l.status, l.count, l.free, l.paid, originText(l.got), l.fates]), [["sold", 1, false, 900, null, []], ["gone", 1, true, null, "Kisteninhalt", [{ kind: "tradeup", count: 1, sure: true }]]]);
  eq(by["M4A4 | X"].lots.map((l) => [l.status, l.free, l.soldFor, originText(l.got)]), [["sold", true, 50, "Trade-Up"]]);
  const money = (list) => totals(list, {}, 5);
  eq(money(skins), money(buildSkins(bought, [{ name: BOX, count: 1 }])));
});
await test("Skins: Eingelagertes und Angebotenes gehört noch dazu", () => {
  const bought = [1, 2, 3, 4].map((day) => trade(day, "purchase", day * 100, AK));
  const history = historyOf(
    ...[1, 2, 3, 4].map((day) => happened(day, "You purchased an item on the Community Market", [AK, 1])), happened(1, "Got an item drop", [BOX, 2]),
    happened(5, "Moved to Storage Unit", [AK, -1]), happened(6, "Moved to Storage Unit", [AK, -1]), happened(7, "•", [AK, 1]),
    happened(8, "You listed an item on the Community Market", [AK, -1]), happened(9, "Moved to Storage Unit", [BOX, -2], [CROWN, -1]),
    happened(10, "You deleted", [AK, -1]),
  );
  const items = [{ name: AK, count: 1 }];
  const skins = buildSkins(bought, items, {}, {}, history);
  const by = Object.fromEntries(skins.map((s) => [s.name, s]));
  eq(by[AK].lots.map((l) => [l.status, l.count, l.paid, l.places, l.fates.map((f) => f.kind)]), [["owned", 1, 400, null, []], ["stored", 2, 250, { storage: 1, listed: 1 }, []], ["gone", 1, 100, null, ["deleted"]]]);
  // Der Sticker lag schon vor Beginn des Verlaufs im Inventar.
  eq([by[BOX], by[CROWN]].map((s) => [s.owned, s.stored, s.lots.length]), [[2, 2, 1], [1, 1, 1]]);
  eq(allItems(items, skins).map((i) => [i.name, i.count, i.stored]).sort(), [[AK, 3, 2], [BOX, 2, 2], [CROWN, 1, 1]].sort());
  eq([allItems(null, []), totals(skins, { [AK]: { d: [0], c: [500] } }, 9).openCost], [null, 900]);
  // Fehlen Marktverkäufe, kann Angebotenes längst verkauft sein.
  eq(buildSkins(bought, items, {}, {}, history, {}, { allSales: false }).find((s) => s.name === AK).stored, 1);
  // Früher: Eingelagertes zählt auch an den Tagen dazwischen.
  const past = buildPast({ ...history, stock: { at: 11 * DAY, items } }, {}, skins);
  const counts = (day) => Object.fromEntries(stockOn([day], past.counts, past.events)[0].stock);
  eq([counts(5)[AK], counts(6)[AK], counts(8)[AK], counts(10)[AK], counts(10)[BOX], counts(10)[CROWN], past.unclear], [4, 4, 4, 3, 2, 1, 0]);
});
await test("Kisten und Trade-Ups: Einsatz und Ergebnis", () => {
  const [KEY, KNIFE, RED] = [`${BOX} Key`, "★ Karambit | Y (Field-Tested)", "M4A4 | X (Factory New)"];
  const history = historyOf(
    happened(1, "Got an item drop", [BOX, 1]), happened(2, "You purchased an item on the Community Market", [BOX, 1]),
    happened(3, "Unlocked a container", [BOX, -1], [KEY, -1], [AK, 1]), happened(4, "Unlocked a container", [BOX, -1], [KEY, -1], [KNIFE, 1]),
    happened(5, "Unlocked a container for rental", [BOX, -1], [RED, 1]), happened(6, "You traded with •", [AK, 9]),
    happened(7, "Crafted", [AK, -10], [RED, 1]), happened(8, "You listed an item on the Community Market", [KNIFE, -1]),
  );
  const bought = [trade(2, "purchase", 90, BOX), { ...trade(2, "purchase", 470, `Counter-Strike 2 · 2 ${KEY}s`, "shop") }, trade(6, "purchase", 50, AK, "csfloat"), trade(8, "sale", 9000, KNIFE)];
  const skins = buildSkins(bought, [{ name: RED, count: 1 }], {}, {}, history);
  const crafts = valueCrafts(traceCrafts(history, skins, bought), (name) => ({ [AK]: 40, [RED]: 700 })[name] ?? null, 9);
  eq(crafts.map((c) => [c.kind, c.box, c.cost, c.value, c.diff, c.guessed, c.free]), [
    ["tradeup", null, 410, 700, 290, true, false], ["opened", BOX, 235, 9000, 8765, false, true], ["opened", BOX, 325, 40, -285, false, false],
  ]);
  const opened = crafts.filter((c) => c.kind === "opened");
  const sum = sumCrafts(opened);
  eq([sum.count, sum.open, sum.cost, sum.value, sum.diff, sum.won, sum.best.results[0].name], [2, 0, 560, 9040, 8480, 1, KNIFE]);
  eq(byBox(opened).map((b) => [b.box, b.count, b.diff]), [[BOX, 2, 8480]]);
  // Ohne Preis zählt nichts mit, ohne Schlüsselkauf ist der Preis geschätzt.
  const bare = valueCrafts(traceCrafts(history, skins, []), () => null, 9);
  eq(bare.map((c) => [c.cost, c.value, c.diff, c.guessed]), [[null, null, null, true], [235, 9000, 8765, true], [325, null, null, true]]);
  eq([sumCrafts(bare).open, sumCrafts([]).best, traceCrafts(null, [], [])], [2, null, []]);
});
await test("Rückblick: bester und schlechtester Kauf, Monat und Jahre", () => {
  const at = (year, month, day) => { const date = new Date(year, month, day); return { date, time: date.getTime() }; };
  const row = (when, kind, eur, name) => ({ name, kind, eur, source: "market", ...when });
  const entries = [row(at(2024, 5, 1), "purchase", 100, "A"), row(at(2025, 0, 5), "purchase", 1000, "B"), row(at(2025, 2, 5), "purchase", 300, "C"), row(at(2025, 2, 6), "purchase", 800, "D"), row(at(2026, 0, 2), "sale", 1500, "B")];
  const skins = buildSkins(entries, [{ name: "A", count: 1 }, { name: "C", count: 1 }]);
  const review = reviewYear({ entries, cash: [], skins, crafts: [], priceNow: (name) => ({ A: 9999, C: 120 })[name] ?? null, year: 2025, now: new Date(2026, 5, 1) });
  eq([review.spent, review.earned, review.purchases, review.month.title, review.month.spent], [2100, 0, 3, "März 2025", 1100]);
  eq([review.best, review.worst].map((d) => [d.skin.name, d.diff, d.sold]), [["B", 500, true], ["C", -180, false]]);
  eq([review.opened.count, review.tradeups.top, reviewYears(entries, [], [{ time: at(2023, 1, 1).time }])], [0, null, [2026, 2025, 2024, 2023]]);
});

// ---------- Eigene Einträge

const mine = (day, kind, cents, name = AK, more = {}) => ({ id: `${kind} ${day}`, kind, name, count: 1, cents, currency: "EUR", day, place: "Skinport", ...more });
const isoOf = (day) => new Date(day * DAY).toISOString().slice(0, 10);
/** Skins aus geladenen Geschäften `loaded` und eigenen Einträgen `own`. */
const withOwn = (loaded, own, items, history) => buildSkins([...loaded, ...singlePieces(toEntries({}, {}, own))], items, {}, {}, history);
await test("Eigene Einträge: zählen in allen Summen als eigene Quelle", () => {
  const own = [mine("2025-01-05", "purchase", 5150, AK, { count: 5, currency: "USD" }), mine("2025-02-01", "sale", 1500), mine("2025-02-02", "purchase", 700, "X", { place: "=Bank" })];
  const rates = parseRates(ecb);
  const entries = toEntries(ledger, rates, own);
  const a = analyze(entries, "all", new Date(2025, 2, 15));
  // Sonntag: Es gilt der Kurs vom Freitag, 1,03 $ je Euro.
  eq([a.spent.manual, a.earned.manual, a.own.manual, a.totalSpent, a.totalEarned, a.purchases, a.sales], [5700, 1500, 4200, 7700, 1900, 5, 2]);
  eq(a.totalOwn, a.own.market + a.own.shop + 4200);
  eq(a.buckets.map((b) => [b.spent.manual, b.earned.manual]), [[5000, 0], [700, 1500], [0, 0]]);
  eq(monthlyFlow(entries, "all", new Date(2025, 2, 15)).map((m) => [m.spent, m.earned]), [[7000, 0], [700, 1900], [0, 0]]);
  const rows = toCsv(entries.filter((e) => e.source === "manual")).split("\r\n");
  eq([rows[1], rows[3]], [`05.01.2025;Eigene Einträge;Kauf;${AK};50,00;51,50;USD;;5;Skinport`, "02.02.2025;Eigene Einträge;Kauf;X;7,00;7,00;EUR;;1;'=Bank"]);
  eq(rows.map((r) => r.split(";").length), [10, 10, 10, 10]);
});
await test("Eigene Einträge: Laden kennt sie nicht und ändert sie nicht", async () => {
  eq([SOURCES.map((s) => s.id), Object.keys(forgetMarks(ledger))], [["market", "shop", "csfloat"], ["market", "shop", "csfloat"]]);
  const own = [mine("2025-01-05", "purchase", 100)];
  const before = JSON.stringify(own);
  toEntries({}, {}, own);
  eq([JSON.stringify(own), toEntries({}, {}).length], [before, 0]);
});
await test("Eigene Einträge: der Zeitpunkt liegt in Ortszeit und UTC am selben Tag", () => {
  for (const day of ["2025-01-31", "2025-03-30", "2025-10-26", "2024-02-29"]) {
    const [buy, sell] = ["purchase", "sale"].map((kind) => manualTime({ day, kind }));
    for (const time of [buy, sell]) eq([isoToday(new Date(time)), new Date(time).toISOString().slice(0, 10)], [day, day]);
    eq(buy < sell, true);
  }
});
await test("Eigene Einträge: fehlende Kurse ohne Lücke nachladen", () => {
  const usd = (day) => mine(day, "purchase", 100, AK, { currency: "USD" });
  const rates = { "2024-12-20": 1, "2025-01-06": 1 };
  eq([ratesMissing([mine("2020-01-01", "purchase", 100), usd("2025-01-10")], rates), ratesMissing([], {})], [null, null]);
  eq(isoToday(new Date(ratesMissing([usd("2025-03-01")], rates))), "2025-01-06");
  eq([isoToday(new Date(ratesMissing([usd("2019-03-01"), usd("2025-03-01")], rates))), isoToday(new Date(ratesMissing([usd("2025-03-01")], {})))], ["2019-03-01", "2025-03-01"]);
});
await test("Eigene Einträge: ein Kauf ersetzt den Trade im Verlauf, statt doppelt zu zählen", () => {
  const history = () => historyOf(happened(20000, "You traded with •", [AK, 1]), happened(20008, "Traded", [AK, 1]), happened(20100, "You traded with •", [AK, 1]));
  const items = [{ name: AK, count: 2 }];
  const lots = (own, loaded = []) => withOwn(loaded, own, items, history())[0].lots.map((l) => [l.status, l.count, l.paid, l.buys.length, l.got.length]);
  eq(lots([]), [["owned", 2, null, 0, 2]]);
  // Bezahlt wurde zwei Tage vor der Lieferung, der andere Trade bleibt ertauscht.
  eq(lots([mine(isoOf(20098), "purchase", 900)]), [["owned", 2, 900, 1, 1]]);
  eq(withOwn([], [mine(isoOf(20098), "purchase", 900)], items, history())[0].got.map((p) => p.time / DAY), [20000]);
  // Beide auf einmal eingetragen, auch mit ungenauem Datum.
  eq(lots([mine(isoOf(20050), "purchase", 1000, AK, { count: 2 })]), [["owned", 2, 500, 2, 0]]);
  // Der Kauf bei CSFloat und der eigene nehmen jeder ihren Trade.
  eq(lots([mine(isoOf(20000), "purchase", 300)], [trade(20099, "purchase", 700, AK, "csfloat")]), [["owned", 2, 500, 2, 0]]);
  // Drops und Kisteninhalte waren kein Kauf und bleiben stehen.
  const drop = withOwn([], [mine(isoOf(20000), "purchase", 300)], [{ name: AK, count: 2 }], historyOf(happened(20000, "Unlocked a container", [BOX, -1], [AK, 1]), happened(20001, "You traded with •", [AK, 1])));
  eq(drop.find((s) => s.name === AK).lots.map((l) => [l.status, l.count, l.buys.length, originText(l.got)]), [["owned", 2, 1, "Kisteninhalt"]]);
});
await test("Eigene Einträge: ein Verkauf erklärt den Abgang", () => {
  const history = () => historyOf(happened(20000, "You traded with •", [AK, 1]), happened(20050, "You traded with •", [AK, -1]), happened(20060, "Unlocked a container", [BOX, -1], [CROWN, 1]), happened(20070, "You traded with •", [CROWN, -1]));
  const by = (own) => Object.fromEntries(withOwn([], own, [], history()).map((s) => [s.name, s]));
  eq(by([])[AK].lots.map((l) => [l.status, l.fates[0].kind]), [["gone", "given"]]);
  // Nur für solche Stücke steht „Verkauf eintragen“ auf der Karte, mit dem Tag des Abgangs. Die geöffnete Kiste gehört nicht dazu.
  eq([by([])[AK].lots.map(maybeSold), goneTime(by([])[AK].lost) / DAY, by([])[BOX]?.lots.map(maybeSold) ?? []], [[true], 20050, []]);
  eq([maybeSold({ status: "gone", fates: [{ kind: "tradeup" }] }), maybeSold({ status: "sold", fates: [] }), goneTime([{ kind: "opened", time: 1 }])], [false, false, null]);
  const sold = by([mine(isoOf(19999), "purchase", 1000), mine(isoOf(20052), "sale", 1300), mine(isoOf(20070), "sale", 80, CROWN)]);
  eq([lotsOf(sold[AK]), sold[AK].lost, sold[AK].got], [[["sold", 1, 1000, 1300]], [], []]);
  // Nie gekauft, aber verkauft: Der Erlös steht neben dem Kisteninhalt.
  eq(sold[CROWN].lots.map((l) => [l.status, l.free, l.soldFor, originText(l.got)]), [["sold", true, 80, "Kisteninhalt"]]);
  const sum = totals(Object.values(sold), {}, 5);
  eq([sum.sold, sum.realized, sum.fee], [1, 300, 0]);
  // Kauf und Verkauf am selben Tag gehören zusammen.
  eq(lotsOf(withOwn([], [mine("2025-01-05", "sale", 120), mine("2025-01-05", "purchase", 100)], [], null)[0]), [["sold", 1, 100, 120]]);
});
await test("Eigene Einträge: Kisten-Bilanz und Rückblick rechnen mit ihnen", () => {
  const history = historyOf(happened(20000, "You traded with •", [BOX, 2]), happened(20010, "Unlocked a container", [BOX, -1], [`${BOX} Key`, -1], [AK, 1]), happened(20020, "You traded with •", [AK, -1]));
  const own = [mine(isoOf(20000), "purchase", 180, BOX, { count: 2 }), mine(isoOf(20020), "sale", 5000)];
  const skins = withOwn([], own, [{ name: BOX, count: 1 }], history);
  const entries = toEntries({}, {}, own);
  const [craft] = valueCrafts(traceCrafts(history, skins, entries), () => 70, 20100);
  eq([craft.cost, craft.value, craft.free], [90 + 235, 5000, false]);
  const year = new Date(20000 * DAY).getFullYear();
  const review = reviewYear({ entries, cash: [], skins, crafts: [craft], priceNow: () => 70, year, now: new Date(20100 * DAY) });
  eq([review.own, review.spent, review.earned, review.worst.diff, review.opened.diff], [-4820, 180, 5000, -20, 5000 - 325]);
});
await test("Eigene Einträge: Formular prüfen", () => {
  const good = { kind: "sale", name: "  AK-47 |  Redline ", count: " 3 ", amount: "1.234,50 €", currency: "USD", day: "2025-01-06", place: " Skinport " };
  const check = (change) => checkEntry({ ...good, ...change }, "2026-12-26");
  eq(check({ id: "a" }), { entry: { id: "a", kind: "sale", name: "AK-47 | Redline", count: 3, cents: 123450, currency: "USD", day: "2025-01-06", place: "Skinport" }, problems: {} });
  const wrong = [{ name: "  " }, { count: "" }, { count: "0" }, { count: "1,5" }, { count: "-1" }, { count: "10001" }, { amount: "" }, { amount: "0" }, { amount: "-5" }, { amount: "abc" }, { day: "" }, { day: "2026-12-27" }, { day: "2005-01-06" }];
  for (const change of wrong) eq([change, Object.keys(check(change).problems)], [change, Object.keys(change)]);
  eq(Object.keys(checkEntry({}, "2026-12-26").problems), ["name", "count", "amount", "day"]);
  eq([check({ day: "2026-12-26" }).problems, check({ place: undefined }).entry.place, isoToday(new Date(2026, 0, 5, 23, 59))], [{}, "", "2026-01-05"]);
});
await test("Eigene Einträge: Namen finden und vorschlagen", () => {
  const names = ["★ Karambit | Doppler (Factory New)", "AK-47 | Redline (Field-Tested)", "StatTrak™ AK-47 | Redline (Field-Tested)", "AK-47 | Redline (Minimal Wear)", "Sticker | Foo (Holo)", "Sticker | Foo | Holo"];
  const find = nameFinder(names);
  eq(["ak-47 redline (field-tested)", "karambit | doppler (factory new)", names[4], "sticker foo holo", "AK-47 | Redlin", ""].map(find), [names[1], names[0], names[4], null, null, null]);
  const best = (query, own) => bestNames(names, searcher(query), query, own, 3);
  eq([best("ak47 redline"), best("redline ft", new Set([names[2]]))], [[names[1], names[3], names[2]], [names[2], names[1]]]);
  eq(placesOf([mine("2025-01-05", "sale", 1, AK, { place: "Freund" }), mine("2025-01-06", "sale", 1, AK, { place: "" }), mine("2025-01-07", "sale", 1, AK, { place: "SkinBaron" })]).slice(0, 4), ["SkinBaron", "Freund", "Skinport", "BUFF163"]);
});
await test("Eigene Einträge: doppelt Eingetragenes erkennen, ändern an derselben Stelle", () => {
  const loaded = toEntries({ csfloat: { entries: [entry(2025, 1, 6, "purchase", 1000, "USD", AK)] } }, {}, [mine("2025-02-01", "purchase", 3000, AK, { count: 3 })]);
  const same = (e) => sameDeal(e, manualTime(e), loaded)?.source ?? null;
  const usd = (day, cents, more) => mine(day, "purchase", cents, AK, { id: undefined, currency: "USD", ...more });
  eq([same(usd("2025-01-07", 1010)), same(usd("2025-01-07", 1100)), same(usd("2025-01-09", 1000)), same(usd("2025-01-06", 1000, { kind: "sale" }))], ["csfloat", null, null, null]);
  eq([same(mine("2025-02-01", "purchase", 1000, AK, { id: "neu" })), same(mine("2025-02-01", "purchase", 1000))], ["manual", null]);
  const list = [mine("2025-01-01", "sale", 1), mine("2025-01-02", "sale", 2)];
  eq([putEntry(list, { ...list[0], cents: 9 }).map((e) => e.cents), putEntry(list, mine("2025-01-03", "sale", 3)).map((e) => e.cents)], [[9, 2], [1, 2, 3]]);
});
// ---------- Datei-Import

const csv = (...lines) => readFile(lines.join("\r\n")).table;
const TODAY = "2026-12-27";
/** Liest wie das Fenster: raten, umwandeln, prüfen. `change` ändert die Zuordnung von Hand. */
const readTable = (table, change = {}, { place = "Skinport", rates } = {}) => {
  const read = convertTable(table, { ...guess(table), ...change });
  return finish({ ...read, deals: read.deals.map((d) => ({ ...d, place: d.place || place })) }, { rates, today: TODAY });
};
const short = (d) => [d.day, d.kind, d.name, d.count, d.cents, d.currency];
const reasons = (read) => read.dropped.map((d) => [d.line, d.reason, d.bad]);
const anyName = { find: (name) => name, complete: true };
let newIds = 0;
const imported = (deals, id = "a", at = 1.7e12) => toManual(deals, { id, at, file: "x.csv" }, () => `n${newIds++}`);

await test("Datei-Import: CSV mit Anführungszeichen, Umbrüchen und Zeilennummern", () => {
  eq(parseCsv('a;"b;""c""\nd";e\r\n\r\nf;27" g;h', ";"), { records: [{ line: 1, cells: ["a", 'b;"c"\nd', "e"] }, { line: 4, cells: ["f", '27" g', "h"] }], open: 0 });
  eq(parseCsv('a;b\nc;"d\ne;f', ";").open, 2);
  const fails = (text) => { try { readFile(text); return "gelesen"; } catch (e) { return e.message.split(/[.,]/)[0]; } };
  eq(["", "Datum;Betrag;Artikel", "{kaputt", "<html>", 'Datum;Artikel\n01.02.2025;"offen'].map(fails), ["Diese Datei ist leer", "In dieser Datei stehen nur Spaltennamen", "Diese JSON-Datei ist beschädigt oder unvollständig", "Das ist eine Webseite", "In Zeile 2 beginnt ein Anführungszeichen"]);
  eq([decode(new Uint8Array([0x4b, 0xe4, 0x75, 0x66, 0x65])), decode(new Uint8Array([0xff, 0xfe, 0x41, 0])), decode(new TextEncoder().encode("Käufe"))], ["Käufe", "A", "Käufe"]);
  const table = csv("sep=;", "Meine Käufe 2025;;", "Datum;Artikel;Betrag", "06.01.2025;X;1,00");
  eq([table.columns, table.rows, table.before.map((r) => r.line)], [["Datum", "Artikel", "Betrag"], [{ line: 4, cells: ["06.01.2025", "X", "1,00"] }], [2]]);
  // Ohne Spaltennamen geht keine Zeile verloren.
  eq([csv("06.01.2025;X;1,00", "07.01.2025;Y;2,00")].map((t) => [t.columns, t.rows.length]), [[["Spalte 1", "Spalte 2", "Spalte 3"], 2]]);
});
await test("Datei-Import: deutsche Tabelle, jede Zeile bekommt einen Grund", () => {
  const read = readTable(csv("Kaufdatum;Artikelname;Typ;Menge;Gesamtbetrag;Gebühr;Status",
    `06.01.2025 14:30;${AK};Kauf;2;1.234,50 €;;Abgeschlossen`, `07.01.2025;${AK};Verkauf;1;50,00 €;2,50 €;abgeschlossen`,
    "08.01.2025;X;Einzahlung;1;20,00 €;;Abgeschlossen", "09.01.2025;X;Kauf;1;5,00 €;;Storniert", "31.02.2025;X;Kauf;1;5,00 €;;Abgeschlossen",
    "09.01.2025;X;Kauf;1;abc;;Abgeschlossen", "09.01.2025;X;Kauf;1,5;5,00 €;;Abgeschlossen", "09.01.2025;X;Kauf;1;0,00 €;;Abgeschlossen", "09.01.2028;X;Kauf;1;5,00 €;;Abgeschlossen",
    "09.01.2025;;Kauf;1;5,00 €;;Abgeschlossen", "09.01.2025;X;Kauf;1;5,00 $;;Abgeschlossen;mehr", "09.01.2025;X;Kauf;1;5,00 €;;Komisch", "09.01.2025;X;Tausch;1;5,00 €;;Abgeschlossen"));
  eq(read.deals.map(short), [["2025-01-06", "purchase", AK, 2, 123450, "EUR"], ["2025-01-07", "sale", AK, 1, 4750, "EUR"]]);
  eq(reasons(read), [[4, "Art „Einzahlung“ ist kein Kauf oder Verkauf", false], [5, "Nicht abgeschlossen („Storniert“)", false], [6, "Datum „31.02.2025“ ist unklar", true], [7, "Betrag „abc“ ist unklar", true],
    [8, "Anzahl „1,5“ geht nicht", true], [9, "Betrag ist 0", true], [10, "Dieser Tag liegt in der Zukunft", true], [11, "Artikel fehlt", true], [12, "Mehr Spalten als die Kopfzeile, die Werte sind verschoben", true],
    [13, "Status „Komisch“ ist unbekannt", true], [14, "Art „Tausch“ ist kein Kauf oder Verkauf", true]]);
});
await test("Datei-Import: englische Tabelle, Währung und Reihenfolge im Datum", () => {
  const table = csv("Date,Item Name,Type,Quantity,Unit Price (USD)", '12/31/2025,"AK, X",Purchase,3,"1,200.50"', "01/02/2025,Y,Sold,1,0.99");
  eq(guess(table), { name: "col:1", date: "col:0", dayFirst: false, amount: "col:4", each: true, kind: "col:2", currency: "USD", fee: "", count: "col:3", status: "", place: "" });
  eq(readTable(table).deals.map(short), [["2025-12-31", "purchase", "AK, X", 3, 360150, "USD"], ["2025-01-02", "sale", "Y", 1, 99, "USD"]]);
  // Nichts raten, was offen ist: Reihenfolge, Währung und ob es Käufe sind.
  const vague = csv("Date,Item,Price", "03/04/2025,X,1.50");
  eq([openFields(vague, guess(vague)), openFields(vague, { ...guess(vague), dayFirst: true, currency: "EUR", kind: "sale" })], [["kind", "dayFirst", "currency"], []]);
  eq(readTable(vague, { dayFirst: true, currency: "EUR", kind: "sale" }).deals.map(short), [["2025-04-03", "sale", "X", 1, 150, "EUR"]]);
  eq([["13/01/2025"], ["01/13/2025"], ["01/02/2025"], ["13/01/2025", "01/13/2025"], ["2025-01-02", "01.02.2025"]].map(dayFirstOf), [true, false, null, null, undefined]);
});
await test("Datei-Import: Daten und Beträge in vielen Schreibweisen", () => {
  const day = (text, first) => parseWhen(text, first)?.day ?? null;
  eq(["2025-01-06", "2025/1/6", "6.1.25", "6. Januar 2025", "6 Jan 2025", "Jan 6, 2025", "Mon, 06 Jan 2025 10:00", "2025年1月6日", String(new Date(2025, 0, 6, 12).getTime()), String(new Date(2025, 0, 6, 12).getTime() / 1000)].map((t) => day(t)), Array(10).fill("2025-01-06"));
  eq([day("06/01/2025", true), day("01-06-2025", false), day("2025-13-01"), day("gestern"), day("45663")], ["2025-01-06", "2025-01-06", null, null, null]);
  eq([parseWhen("2025-01-06T10:00:00+02:00").time, parseWhen("2025-01-06 08:00 UTC").time, parseWhen("01/06/2025 8:05 PM", false).time], [Date.UTC(2025, 0, 6, 8), Date.UTC(2025, 0, 6, 8), new Date(2025, 0, 6, 20, 5).getTime()]);
  const cents = (values, change) => readTable(csv("Datum;Artikel;Betrag", ...values.map((v) => `06.01.2025;X;${v}`)), { kind: "purchase", currency: "EUR", ...change });
  eq(cents(["1.234,50 €", "1 234,5", "EUR 7", "1'234,56", "0,345", "−3,00 €"]).deals.map((d) => d.cents), [123450, 123450, 700, 123456, 35]);
  eq(cents(["12.345", "1,00"]).deals.map((d) => d.cents), [1234500, 100]);
  // Allein kann „12.345“ beides heißen, dann lieber keinen Betrag.
  eq([reasons(cents(["12.345"])), reasons(cents(["5 $"])), reasons(cents(["1.23.4", "2 bis 3"]))], [[[2, "Betrag „12.345“ ist unklar", true]], [[2, "Beim Betrag steht eine andere Währung", true]], [[2, "Betrag „1.23.4“ ist unklar", true], [3, "Betrag „2 bis 3“ ist unklar", true]]]);
  eq([decimalOf(["1,50", "2.50"]), decimalOf(["12.345", "1.5"]), decimalOf(["1,234.5"])], [null, ".", "."]);
});
await test("Datei-Import: Minus für Käufe, einzelne Rückbuchungen fallen auf", () => {
  const signs = csv("Date;Item;Amount", "2025-01-06;X;-5.00 EUR", "2025-01-07;X;6.00 EUR");
  eq([guess(signs).kind, readTable(signs).deals.map((d) => [d.kind, d.cents])], ["sign", [["purchase", 500], ["sale", 600]]]);
  const typed = readTable(csv("Date;Item;Type;Amount", "2025-01-06;X;buy;-5.00 EUR", "2025-01-07;X;buy;5.00 EUR", "2025-01-07;X;sell;6.00 EUR"));
  eq([typed.deals.map((d) => [d.kind, d.cents]), typed.dropped.map((d) => d.line)], [[["purchase", 500], ["sale", 600]], [3]]);
});
await test("Datei-Import: andere Währungen nur mit EZB-Kurs vom Tag", async () => {
  const table = csv("Date;Item;Price", "2025-01-06;X;¥71.90", "2025-01-05;Y;¥71.90", "2024-06-01;Z;¥71.90");
  const map = { kind: "purchase", currency: "CNY" };
  eq([guess(table).currency, openFields(table, { ...guess(table), kind: "purchase" })], ["", ["currency"]]);
  const rates = { CNY: { "2025-01-03": 7.0, "2025-01-06": 7.19 } };
  const read = readTable(table, map, { rates });
  eq(read.deals.map((d) => [d.cents, d.currency, d.original]), [[1000, "EUR", { cents: 7190, currency: "CNY" }], [1027, "EUR", { cents: 7190, currency: "CNY" }]]);
  eq([read.dropped[0].line, /^Für CNY gibt es am .*2024 keinen EZB-Kurs$/.test(read.dropped[0].reason)], [4, true]);
  eq([reasons(readTable(table, map))[0][1].slice(0, 32), reasons(readTable(csv("Date;Item;Price;Currency", "2025-01-06;X;5;BTC"), { kind: "sale" }))], ["EZB-Kurs für CNY nicht geladen. ", [[2, "Währung „BTC“ kennt SkinLedger nicht", true]]]);
  const asked = [];
  const answer = (text, status = 200) => async (url) => (asked.push(url), new Response(text, { status }));
  eq([await ecbRates("CNY", Date.UTC(2025, 0, 16), { fetchFn: answer("KEY,TIME_PERIOD,OBS_VALUE\nK,2025-01-06,7.19") }), await ecbRates("RUB", 0, { fetchFn: answer("") }), await ecbRates("XXX", 0, { fetchFn: answer("", 404) })], [{ "2025-01-06": 7.19 }, {}, {}]);
  eq(/D\.CNY\.EUR\.SP00\.A\?startPeriod=2025-01-0[56]&/.test(asked[0]), true);
});
await test("Datei-Import: dieselbe Datei legt nichts doppelt an, zwei gleiche Käufe zählen beide", () => {
  const lines = ["Datum;Artikel;Betrag", `06.01.2025;${BOX};0,50 €`, `06.01.2025;${BOX};0,50 €`, `07.01.2025;${AK};9,00 €`];
  const read = (rows, options) => readTable(csv(...rows), { kind: "purchase" }, options);
  const plan = (result, manual) => { const p = planImport(result, manual, anyName); return [p.fresh.filter((d) => !d.similar).length, p.fresh.filter((d) => d.similar).length, p.present.length]; };
  eq(plan(read(lines), []), [3, 0, 0]);
  const manual = imported(planImport(read(lines), [], anyName).fresh);
  eq([plan(read(lines), manual), plan(read([...lines, `06.01.2025;${BOX};0,50 €`]), manual), plan(read(lines), manual.slice(1))], [[0, 0, 3], [1, 0, 3], [1, 0, 2]]);
  // Mit anderem Ort, anderer Währung oder nach dem Ändern eines Eintrags kommt nichts still doppelt dazu.
  eq(plan(read(lines, { place: "Waxpeer" }), manual), [0, 3, 0]);
  eq(plan(readTable(csv(...lines.map((l) => l.replace(" €", ""))), { kind: "purchase", currency: "EUR" }), manual), [0, 3, 0]);
  eq(plan(read(lines), manual.map((e) => ({ ...e, name: "Y", cents: 1 }))), [0, 0, 3]);
  // Selbst Eingetragenes: am selben Tag und Ort dasselbe, einen Tag daneben nur vielleicht. Jeder Eintrag zählt einmal.
  const own = (day) => mine(day, "purchase", 50, BOX);
  eq([plan(read(lines), [own("2025-01-06")]), plan(read(lines), [own("2025-01-05")]), plan(read(lines), [own("2025-01-03")])], [[2, 0, 1], [2, 1, 0], [3, 0, 0]]);
});
await test("Datei-Import: gleicher Tag und Preis, aber andere Uhrzeit ist ein anderer Kauf", () => {
  const read = (time, head = "Date;Item;Price") => readTable(csv(head, `2025-01-06 ${time};${BOX};0.50 EUR`), { kind: "purchase" });
  const manual = imported(read("10:00").deals);
  const kinds = (result) => { const p = planImport(result, manual, anyName); return [p.fresh.map((d) => d.similar), p.present.length]; };
  eq([kinds(read("15:00")), kinds(read("10:00")), kinds(read("10:00", "Date;Item;Total price"))], [[[false], 0], [[], 1], [[], 1]]);
  eq(kinds(readTable(csv("Date;Item;Price;Order", `2025-01-06;${BOX};0.50 EUR;77`), { kind: "purchase" })), [[true], 0]);
});
await test("Datei-Import: unbekannte Artikel, Importe auflisten und ganz entfernen", () => {
  const read = readTable(csv("Datum;Artikel;Betrag;Art", "06.01.2025;ak-47 case hardened (field-tested);9,00 €;Kauf", "06.01.2025;Hut;1,00 €;Verkauf"));
  const plan = planImport(read, [], { find: nameFinder([AK]), complete: true });
  eq(plan.fresh.map((d) => [d.name, d.unknown]), [[AK, false], ["Hut", true]]);
  eq(planImport(read, [], { find: () => null, complete: false }).fresh.map((d) => d.unknown), [false, false]);
  const own = mine("2025-01-01", "sale", 5);
  const manual = [own, ...imported(plan.fresh, "a", 1), ...imported(plan.fresh.slice(1), "b", 2)];
  eq(importsOf(manual).map((i) => [i.id, i.places, i.purchases, i.sales]), [["b", ["Skinport"], 0, 1], ["a", ["Skinport"], 1, 1]]);
  eq([removeImport(manual, "a").map((e) => e.import?.id), removeImport(removeImport(manual, "a"), "b")], [[undefined, "b"], [own]]);
  eq(reasons(readTable(csv("Datum;Artikel;Betrag;Art", "06.01.2025;X;9,00 €;Kauf"), {}, { place: "Steam-Markt" })), [[2, "Käufe und Verkäufe bei „Steam-Markt“ lädt SkinLedger selbst", false]]);
});
await test("Datei-Import: Skinport-Transaktionen mit Gebühr, Erstattung und mehreren Artikeln", () => {
  const t = (id, type, amount, items, more = {}) => ({ id, type, sub_type: null, status: "complete", amount, fee: null, currency: "EUR", items: items && items.map(([sale_id, market_hash_name, price]) => ({ sale_id, market_hash_name, amount: price, currency: "EUR", finish: null })), created_at: "2025-01-06T12:00:00.000Z", updated_at: "2025-01-06T12:00:00.000Z", ...more });
  const data = { pagination: { page: 1 }, data: [t(1, "credit", 1.57, [[11, AK, 1.57]], { fee: 0.09 }), t(2, "withdraw", 1333.7, null), t(3, "purchase", 90.01, [[12, AK, 60], [13, BOX, 30.01]]),
    t(4, "purchase", 5, [[14, BOX, 5]]), t(5, "refund", 5, [[14, BOX, 5]]), t(6, "purchase", 5, [[15, BOX, 5]], { status: "pending" }), t(7, "refund", 5, [[99, BOX, 5]])] };
  const format = formatOf(data);
  const read = format.read(data);
  eq([format.place, formatOf([data, data]).place, formatOf([{ a: 1 }]), formatOf({ data: [] })], ["Skinport", "Skinport", null, null]);
  eq(read.deals.map((d) => [d.kind, d.name, d.cents]), [["sale", AK, 148], ["purchase", AK, 6000], ["purchase", BOX, 3001]]);
  eq(reasons(read), [[2, "Art „withdraw“ ist kein Kauf oder Verkauf", false], [4, "Wurde erstattet", false], [5, "Erstattung", false], [6, "Nicht abgeschlossen („pending“)", false], [7, "Erstattung zu einem Geschäft, das nicht in dieser Datei steht", true]]);
  // Beim ersten Mal war Kauf 14 noch nicht erstattet.
  const before = { data: data.data.filter((x) => x.id !== 5) };
  const manual = imported(finish({ ...read, deals: format.read(before).deals.map((d) => ({ ...d, place: "Skinport" })) }, { today: TODAY }).deals);
  const plan = planImport({ deals: read.deals.map((d) => ({ ...d, place: "Skinport" })), dropped: read.dropped }, manual, anyName);
  eq([manual.length, plan.fresh.length, plan.present.length, plan.undone.map((e) => e.import.row)], [4, 0, 3, ["skinport purchase 14"]]);
  eq([splitCents(100, [1, 1, 1]), splitCents(1, [5, 5])], [[33, 34, 33], [1, 0]]);
});
await test("Datei-Import: Waxpeer und DMarket aus ihren Schnittstellen", () => {
  const w = (id, action, status, more = {}) => ({ id, action, status, price: 47000, give_amount: 46000, name: AK, phase: null, game: "csgo", date: "2025-01-06T12:00:00.000Z", ...more });
  const wax = { success: true, data: { trades: [w(1, "buy", 5), w(2, "sell", 5), w(3, "buy", 6), w(4, "buy", 4), w(5, "buy", 5, { game: "rust" }), w(6, "buy", 5, { name: "★ Karambit | Gamma Doppler (Factory New)", phase: "Phase 3" })], transactions: [{ type: "BTC" }] } };
  const read = formatOf(wax).read(wax);
  eq(read.deals.map((d) => [d.kind, d.name, d.cents, d.currency, d.day]), [["purchase", AK, 4700, "USD", "2025-01-06"], ["sale", AK, 4600, "USD", "2025-01-06"], ["purchase", "★ Karambit | Gamma Doppler Phase 3 (Factory New)", 4700, "USD", "2025-01-06"]]);
  eq(read.dropped.map((d) => d.reason), ["Abgebrochen oder erstattet", "Noch nicht abgeschlossen", "Anderes Spiel („rust“)", "Ein- oder Auszahlung"]);
  const usd = (Amount) => ({ Currency: "USD", Amount });
  const d = (more) => ({ OfferID: "o", TargetID: "t", AssetID: "a", Price: usd(5), Amount: "1", Title: AK, Status: "successful", ...more });
  const dm = [{ Trades: [d({ OfferClosedAt: "1736164800", Fee: { Amount: usd(0.1) } }), d({ OfferClosedAt: "1736164800", Fee: {} })] }, { Trades: [d({ ClosedAt: "1736164800" }), d({ ClosedAt: "1736164800", Status: "reverted" }), d({ ClosedAt: "1736164800", Amount: "2" })] }];
  const sold = formatOf(dm).read(dm);
  eq([sold.deals.map((x) => [x.kind, x.cents, x.day]), sold.dropped.map((x) => [x.line, x.bad])], [[["sale", 490, "2025-01-06"], ["purchase", 500, "2025-01-06"]], [[2, true], [4, false], [5, true]]]);
});
// ---------- Diese Seite übernehmen

const PAGE_NOW = new Date(2026, 11, 27, 15).getTime();
/** Legt eine nachgebaute Seite kurz in diese hier und liest sie wie im Browser. */
function readSample({ path, title, html }, host = "skins.example") {
  const box = document.createElement("div");
  box.innerHTML = html;
  document.body.append(box);
  const page = capturePage();
  box.remove();
  return { ...readPage({ ...page, host, path, title, now: PAGE_NOW }) };
}
const brief = (read) => read.problem ?? read.entries.map((e) => [e.name, e.date, e.amounts.join(" / "), e.kind, e.status]);
const REDLINE = "AK-47 | Redline (Field-Tested)";
const ASIIMOV = "AWP | Asiimov (Field-Tested)";
/** Der ganze Weg bis zu den Geschäften, wie ihn die Vorschau geht. */
function pageDeals(read, change = {}, host = "skins.example") {
  const { table, map } = readEntries({ host, ...read });
  return finish(convertTable(table, { ...map, ...change }), { today: TODAY });
}

await test("Seite übernehmen: Tabelle, Karten, verschachtelte div, Raster und Bestellungen", () => {
  eq(brief(readSample(pages.table)), [[REDLINE, "2026-12-24 18:30:00", "$12.50", "Kauf", "Abgeschlossen"], ["StatTrak™ M4A1-S | Hyper Beast (Minimal Wear)", "2026-12-20 09:05:00", "$1,034.99", "Kauf", "Abgeschlossen"],
    ["Kilowatt Case", "2026-12-19 23:00:00", "$0.80", "Kauf", "Abgebrochen"], ["AWP | Asiimov (Battle-Scarred)", "2026-12-18 23:00:00", "$70.00", "Kauf", "Offen"]]);
  eq(brief(readSample(pages.cards)), [[REDLINE, "2026-12-24 14:05:00", "12,50 €", "Kauf", "Abgeschlossen"], ["★ StatTrak™ Karambit | Doppler Phase 2 (Factory New)", "2026-12-24 09:12:00", "1.234,00 €", "Verkauf", "Abgeschlossen"],
    ["Desert Eagle | Printstream (Minimal Wear)", "2026-12-26", "49,99 €", "Kauf", "Abgeschlossen"]]);
  eq(brief(readSample(pages.nested)), [["Glock-18 | Fade (Factory New)", "12/24/2026 18:30", "£ 1,250.00", "Kauf", ""], ["USP-S | Kill Confirmed (Well-Worn)", "12/03/2026 08:15", "£ 45.10", "Verkauf", ""],
    ["Souvenir AWP | Dragon Lore (Field-Tested)", "12/02/2026 08:15", "£ 9.99", "Erstattung oder Zahlung", ""]]);
  eq(brief(readSample(pages.grid, "buff.163.com")), [["M4A4 | Neo-Noir (Field-Tested)", "2026-12-24 18:30:11", "¥ 71.90 CNY", "Kauf", "Abgeschlossen"], ["Sticker | Crown (Foil)", "2026-11-02 08:00:00", "¥ 3888 CNY", "Kauf", "Abgebrochen"]]);
  const orders = readSample(pages.orders);
  eq(orders.entries.map((e) => [e.name, e.date.slice(0, 10), e.amounts[0], e.count, e.status]), [[REDLINE, "2026-12-24", "12,50 €", "", "Abgeschlossen"], ["Kilowatt Case", "2026-12-24", "1,60 €", "2", "Abgeschlossen"], [ASIIMOV, "2026-12-01", "99,00 €", "", "Abgebrochen"]]);
});
await test("Seite übernehmen: Handelspartner, E-Mail und Kontostand verlassen den Browser nicht", () => {
  const sent = JSON.stringify([pages.table, pages.cards].map((page) => readSample(page)));
  eq(["john", "example", "Karambit King", "Muster", "Erika", "1,204", "1,135", "88.00", "0.25", "15,00"].filter((text) => sent.includes(text)), []);
});
await test("Seite übernehmen: Inventar, Angebote, Verkäufe anderer, Guthaben und Tausch gehen nicht als Käufe durch", () => {
  const { inventory, offers, feed, coins, swaps } = pages;
  eq([inventory, offers, feed, coins, swaps].map((page) => readSample(page).problem), ["offers", "offers", "public", "coins", "swaps"]);
  // Auch unter einer Adresse, die nach Historie klingt.
  const history = { path: "/account/history", title: "History" };
  eq([readSample({ ...inventory, ...history, html: inventory.html.replace("<h1>Inventory", "<h1>History") }).problem, readSample({ ...feed, ...history }).problem], ["undated", "public"]);
  eq(readSample({ path: "/blog", title: "News", html: `<h1>Best skins</h1><p>The ${REDLINE} costs $12.50 on 24 Dec 2026.</p>` }).problem, "unknown");
});
await test("Seite übernehmen: mehrere Beträge, Sätze, ein Preis für mehrere Artikel und Abschnitte", () => {
  const row = (cells) => `<tr>${cells.map((cell) => `<td>${cell}</td>`).join("")}</tr>`;
  const sales = readSample({ path: "/sales", title: "", html: `<h1>My sales</h1><table><tr><th>Item</th><th>Sold on</th><th>Price</th><th>Fee</th><th>You receive</th></tr>${row([REDLINE, "2026-12-01", "$10.00", "$0.50", "$9.50"])}</table>` });
  eq([sales.labels, sales.entries[0].amounts, sales.entries[0].fee, sales.entries[0].kind], [["Price", "You receive"], ["$10.00", "$9.50"], "$0.50", "Verkauf"]);
  // Welcher Betrag gilt, entscheidet die Person.
  const { table, map } = readEntries({ host: "a.example", ...sales });
  eq([openFields(table, map), table.columns], [["amount"], ["Artikel", "Datum", "Price", "You receive", "Gebühr", "Art"]]);
  eq(brief(readSample({ path: "/activity", title: "", html: `<h1>Transaction history</h1><ul><li>You bought ${REDLINE} from john123 for $12.50 on Dec 1, 2026</li><li>You sold ${ASIIMOV} to max for $70 on Dec 2, 2026</li></ul>` })), [[REDLINE, "2026-12-01", "$12.50", "Kauf", ""], [ASIIMOV, "2026-12-02", "$70", "Verkauf", ""]]);
  const bundle = readSample({ path: "/orders", title: "", html: `<h1>Purchase history</h1>${["01", "02"].map((day) => `<div><div>2026-12-${day}</div><ul><li>${REDLINE}</li><li>${ASIIMOV}</li></ul><div>Total: €50.00</div></div>`).join("")}` });
  eq([bundle.entries[0].name, pageDeals(bundle).deals.length, pageDeals(bundle).dropped[0].reason], [`${REDLINE}, ${ASIIMOV}`, 0, "Ein Preis für mehrere Artikel. Trage sie einzeln ein"]);
  const list = (name) => `<ul>${[1, 2].map((day) => `<li><div>${name}</div><div>12,50 €</div><div>0${day}.12.2026</div></li>`).join("")}</ul>`;
  eq(readSample({ path: "/profile", title: "", html: `<h2>Käufe</h2>${list(REDLINE)}<h2>Verkäufe</h2>${list(ASIIMOV)}<h2>Recently sold</h2>${list("Kilowatt Case")}` }).entries.map((e) => [e.name, e.kind]), [[REDLINE, "Kauf"], [REDLINE, "Kauf"], [ASIIMOV, "Verkauf"], [ASIIMOV, "Verkauf"]]);
});
await test("Seite übernehmen: Tage ohne Jahr und wie „vor 2 Tagen“ nur, wenn sie eindeutig sind", () => {
  const when = (text) => { const found = findWhen(text, PAGE_NOW); return found && [found.text, found.rough, found.yearless]; };
  const cases = { "vor 3 Stunden": ["2026-12-27", 0, false], "vor 15 Stunden": ["2026-12-27", 1, false], "gestern 14:05": ["2026-12-26 14:05:00", 0, false], "vor 2 Tagen": ["2026-12-25", 1, false], "2 weeks ago": ["2026-12-13", 7, false], "1 day 3 hours ago": ["2026-12-26", 0, false],
    "12 Dec, 14:05": ["2026-12-12 14:05:00", 0, true], "30.12.": ["2025-12-30", 0, true], "Dec 24th, 2026 6:30 PM": ["2026-12-24 18:30:00", 0, false], "03/04/2026 14:05": ["03/04/2026 14:05", 0, false], "14:05, 12.12.2026": ["2026-12-12 14:05:00", 0, false], "in 2 days": null, "12.50": null, "31.02.2026": null };
  eq(Object.keys(cases).map(when), Object.values(cases));
  const list = (days) => readSample({ path: "/history", title: "", html: `<h1>Purchase history</h1>${days.map((day) => `<div><div>${REDLINE}</div><div>$5.00</div><div>${day}</div></div>`).join("")}` }).entries.map((e) => [e.date, e.rough]);
  // Nennen ältere Zeilen ihr Jahr, meint eine ohne das laufende.
  eq([list(["12 Dec", "3 Nov"]), list(["12 Dec", "3 Nov 2025"])], [[["2026-12-12", 1], ["2026-11-03", 1]], [["2026-12-12", 0], ["2025-11-03", 0]]]);
});
await test("Seite übernehmen: weiter gescrollt kommt nur das Neue dazu, auch nach einem ungefähren Tag", () => {
  const plan = (result, manual) => planImport(result, manual, anyName);
  const first = plan(pageDeals(readSample(pages.endless())), []);
  eq(first.fresh.map((d) => [d.name, d.rough ?? 0]), [[REDLINE, 0], ["Revolution Case", 0], ["Revolution Case", 0], ["AWP | Asiimov (Battle-Scarred)", 1]]);
  const manual = imported(first.fresh);
  eq(manual.map((e) => e.import.rough), [undefined, undefined, undefined, 1]);
  const later = plan(pageDeals(readSample(pages.endless(true))), manual);
  eq([later.fresh.map((d) => d.name), later.present.length], [["MP9 | Hot Rod (Factory New)", "P250 | See Ya Later (Minimal Wear)"], 4]);
  // Steht der Tag später genau da und liegt einen daneben, ist es wahrscheinlich derselbe Kauf.
  const exact = { ...first.fresh[3], day: "2026-12-24", rough: undefined, row: "neu" };
  eq(plan({ deals: [exact], dropped: [] }, manual).fresh.map((d) => d.similar), [true]);
});
await test("Seite übernehmen: Stückzahl ohne Preisangabe fragt nach, Status und Art grenzen aus", () => {
  const { table, map } = readEntries({ host: "a.example", ...readSample(pages.orders) });
  eq(openFields(table, map), ["kind", "each"]);
  eq(pageDeals(readSample(pages.orders), { kind: "purchase", each: false }).deals.map((d) => [d.name, d.count, d.cents, d.currency]), [[REDLINE, 1, 1250, "EUR"], ["Kilowatt Case", 2, 160, "EUR"]]);
  eq(pageDeals(readSample(pages.table)).dropped.map((d) => [d.reason, d.bad]), [["Nicht abgeschlossen („Abgebrochen“)", false], ["Nicht abgeschlossen („Offen“)", false]]);
});
await test("Seite übernehmen: das Programm nimmt nur genau die vereinbarten Felder", () => {
  const good = { host: "skins.example", ...readSample(pages.table) };
  const entry = good.entries[0];
  const changed = (change) => readEntries({ ...good, entries: [{ ...entry, ...change }] });
  eq([Boolean(readEntries(good)), Boolean(changed({}))], [true, true]);
  const broken = [null, "x", [], { ...good, more: 1 }, { ...good, host: "a b" }, { ...good, host: "<b>" }, { ...good, entries: [] }, { ...good, entries: Array(2001).fill(entry) }, { ...good, labels: ["", ""] }, { ...good, labels: ["<b>"] }, { ...good, missed: -1 }, { ...good, cut: 1 }];
  eq(broken.map(readEntries), broken.map(() => null));
  const wrong = [{ name: "" }, { name: "x".repeat(151) }, { name: "a\u202eb" }, { name: "max@example.com" }, { name: 5 }, { date: "gestern" }, { date: "=1+1" }, { rough: -1 }, { rough: true }, { amounts: ["abc"] }, { amounts: ["1"].concat("2") }, { amounts: "12" }, { fee: "<1>" }, { kind: "purchase" }, { status: "Käufer Max" }, { count: "1e9" }, { seller: "Max" }];
  eq(wrong.map((change) => changed(change)), wrong.map(() => null));
  // Fremdes HTML ist nur Text und macht die übrigen Zeilen nicht ungültig.
  const hostile = readSample({ path: "/purchases", title: "", html: `<h1>My purchases</h1><table><tr><th>Item</th><th>Price</th><th>Date</th></tr>${["&lt;img src=x onerror=alert(1)&gt;", "A\u202egnp | X (Factory New)", "x".repeat(5000), REDLINE].map((name) => `<tr><td>${name}</td><td>€5.00</td><td>2026-12-01</td></tr>`).join("")}</table>` });
  eq([hostile.entries.map((e) => e.name), hostile.missed, Boolean(readEntries({ host: "a.example", ...hostile }))], [["img src=x onerror=alert(1)", "Agnp | X (Factory New)", REDLINE], 1, true]);
  // Auch Spaltennamen einer fremden Seite dürfen nicht alles ungültig machen. Unsichtbare Trennstriche stören das Erkennen nicht.
  const odd = readSample({ path: "/purchases", title: "", html: `<h1>My purchases</h1><table><tr><th>Item</th><th>Kauf&shy;preis</th><th>Preis &lt;@&gt;</th><th>Da&shy;tum</th></tr><tr><td>${REDLINE}</td><td>&lrm;€5.00</td><td>€5.50</td><td>2026-12-01</td></tr></table>` });
  eq([odd.labels, odd.entries[0].amounts, Boolean(readEntries({ host: "a.example", ...odd }))], [["Kaufpreis", "Preis"], ["€5.00", "€5.50"], true]);
});
await test("Seite übernehmen: Artikelnamen aus Kürzeln, Phasen und getrennten Angaben", () => {
  const name = (text) => { const item = readItem(text); return item && writeItem(item); };
  const cases = { "ak47 redline FT": "AK-47 | redline (Field-Tested)", "★ StatTrak™ Karambit | Doppler (Factory New) - Phase 2": "★ StatTrak™ Karambit | Doppler Phase 2 (Factory New)", "Butterfly Knife | Doppler Rubin (Fabrikneu)": "★ Butterfly Knife | Doppler Ruby (Factory New)", "M4A1-S | Printstream (Minimale Gebrauchsspuren)": "M4A1-S | Printstream (Minimal Wear)",
    "Paris 2023 Mirage Souvenir Package": "Paris 2023 Mirage Souvenir Package", "Sticker | Crown (Foil)": "Sticker | Crown (Foil)", "Max Mustermann": null, "max@example.com AK-47": null, "Completed": null };
  eq(Object.keys(cases).map(name), Object.values(cases));
  eq([readItem("Nova King").firm, nameFinder([REDLINE])(name("ak47 redline FT"))], [false, REDLINE]);
});
await test("Seite übernehmen: Handelsseiten erkennen", () => {
  eq([siteOf("www.skinport.com").name, siteOf("de.skinbaron.de").name, siteOf("notskinport.com").name, siteOf("www.neu.example").name, siteOf("buff.163.com").currency], ["Skinport", "SkinBaron", "notskinport.com", "neu.example", "CNY"]);
  eq([isLoaded("steamcommunity.com"), isLoaded("store.steampowered.com"), isLoaded("csfloat.com"), isLoaded("skinport.com")], [true, true, true, false]);
  eq(SITES.filter((site) => siteOf(site.host) !== site), []);
});
await test("Datei-Import: beliebiges JSON wird zur Tabelle", () => {
  const table = jsonTable({ ok: true, result: { list: [{ item: { name: "X" }, price: 12.345, date: 1736164800, type: "buy" }, { item: { name: "Y" }, price: 3, date: 1736164800, type: "sell", extra: [1] }] } });
  eq([table.columns, readTable(table, { currency: "EUR" }).deals.map(short)], [["item.name", "price", "date", "type", "extra"], [["2025-01-06", "purchase", "X", 1, 1235, "EUR"], ["2025-01-06", "sale", "Y", 1, 300, "EUR"]]]);
});
await test("Datei-Import: Einträge zählen wie eigene und kommen aus der Sicherung zurück", () => {
  const deals = readTable(csv("Date;Item;Price", `2025-01-06 10:00;${AK};¥71.90`), { kind: "purchase", currency: "CNY" }, { rates: { CNY: { "2025-01-06": 7.19 } } }).deals;
  const own = imported(deals);
  const [e] = toEntries({}, {}, own);
  eq([e.eur, e.place, e.source, isoToday(e.date)], [1000, "Skinport", "manual", "2025-01-06"]);
  const file = (manual) => JSON.stringify({ app: "SkinLedger", type: "backup", format: 1, schema: 5, savedAt: new Date(1.7e12).toISOString(), look: {}, data: { manual } });
  eq(parseBackup(file(own), 5).data.manual, own);
  for (const change of [{ original: { cents: 1, currency: "yuan" } }, { original: { cents: 0, currency: "CNY" } }, { import: { id: 1 } }]) {
    eq((() => { try { parseBackup(file([{ ...own[0], ...change }]), 5); return "geladen"; } catch (error) { return error instanceof BackupError; } })(), true);
  }
});
await test("Verbleib: endgültige Gründe zuerst, bei mehreren möglichen nur vermutlich", () => {
  const piece = (time, kind) => ({ time: time * DAY, kind, sure: true });
  eq(fatesOf([piece(2, "storage"), piece(9, "tradeup")], [1]), [[{ kind: "tradeup", count: 1, sure: false }]]);
  eq(fatesOf([piece(2, "storage"), ...Array(3).fill(piece(9, "tradeup"))], [5]), [[{ kind: "tradeup", count: 3, sure: true }, { kind: "storage", count: 1, sure: true }, { kind: "unclear", count: 1, sure: false }]]);
  eq(fatesOf([piece(1, "opened"), piece(9, "opened")], [1, 1], 8 * DAY), [[{ kind: "opened", count: 1, sure: true }], [{ kind: "unclear", count: 1, sure: false }]]);
  eq([fateText([{ kind: "tradeup", count: 4, sure: true }], AK), fateText([{ kind: "opened", count: 2, sure: true }, { kind: "swapped", count: 1, sure: false }], BOX)], ["Im Trade-Up verwendet", "2× geöffnet, 1× vermutlich weggetauscht"]);
  eq([fateText([{ kind: "opened", count: 1, sure: true }], `${BOX} Key`), fateText([], AK), fateBadge([{ kind: "listed", count: 1 }], AK), fateBadge([], AK)], ["Zum Öffnen verbraucht", "Verbleib unklar", "Am Markt", "Nicht mehr da"]);
});
await test("Gewinn: Verkauftes zählt mit dem Erlös, Bestand mit dem heutigen Preis", () => {
  const [skin] = buildSkins([trade(1, "purchase", 100), trade(2, "purchase", 200), trade(3, "sale", 150)], [{ name: "X", count: 3 }]);
  const [owned, sold] = skin.lots;
  eq([gainOf(owned, 260), gainOf(sold, 260), gainOf(owned, null)], [{ diff: 60, ratio: 260 / 200 - 1 }, { diff: 50, ratio: 0.5 }, null]);
  eq([gainOf({ status: "gone", paid: 1 }, 5), gainOf({ status: "owned", paid: null }, 5)], [null, null]);
  // Drei im Bestand, aber nur ein Kauf bekannt: Nur der zählt.
  eq(totals([skin], { X: { d: [5], c: [260] } }, 5), { realized: 50, realizedCost: 100, sold: 1, open: 60, openCost: 200, held: 1, fee: 0, feeBase: 0 });
  // 2 % Gebühr auf 1000 US-Cent, in Euro umgerechnet.
  const [paid] = buildSkins([trade(1, "purchase", 700), { ...trade(2, "sale", 490), cents: 980, feeCents: 20 }], []);
  const { fee, feeBase, realized } = totals([paid], {}, 5);
  eq([fee, feeBase, realized], [10, 500, -210]);
  eq([resultText(-210, -0.3), resultText(5, 0.05), resultText(0.2, 0.002), resultText(-1, -0.0001, PRICE)], ["30 % Verlust", "5 % Gewinn", "Weder Gewinn noch Verlust", "unter 0,1 % günstiger"]);
});
await test("Preisänderung und Inventarwert im Verlauf", () => {
  eq(changeOf({ d: [10, 20, 30], c: [100, 200, 300] }, 10, 30), { before: 200, current: 300, diff: 100, ratio: 0.5 });
  eq(changeOf(undefined, 10, 30), null);
  const prices = { A: { d: [1, 5], c: [10, 20] }, B: { d: [3], c: [100] } };
  eq(inventorySeries([{ name: "A", count: 2 }, { name: "B", count: 1 }, { name: "C", count: 9 }], prices, [1, 5]), [{ day: 1, value: 120 }, { day: 5, value: 140 }]);
  const days = sampleDays(0, 1000, 100);
  eq([days.at(-1), days.length <= 101, sampleDays(5, 7)], [1000, true, [5, 6, 7]]);
});
await test("Artikelnamen in Waffe, Name und Zustand zerlegen", () => {
  eq(splitName("AK-47 | Redline (Field-Tested)"), { kind: "AK-47", title: "Redline", detail: "Field-Tested" });
  eq(splitName("Sticker | Natus Vincere (Holo) | Austin 2025"), { kind: "Sticker", title: "Natus Vincere (Holo)", detail: "Austin 2025" });
  eq(splitName("★ Karambit"), { kind: "Artikel", title: "★ Karambit", detail: "" });
  eq(splitName("Glove Case").kind, "Kiste");
});

await test("Bestand zurückrechnen: jeder Tag stimmt, auch mit Steams doppelten Trade-Einträgen", () => {
  // Zufälliges, aber immer gleiches Konto. `truth` ist der echte Bestand am Ende jedes Tages.
  let seed = 7;
  const random = (n) => ((seed = (seed * 48271) % 2147483647) % n);
  const names = ["A", "B", "C", "Kiste", "Sticker"];
  const start = 20000;
  const stock = {};
  const [log, truth, due] = [[], [], []];
  const at = (day, hour) => endOfDay(day) - (24 - hour) * 36e5;
  const add = (time, about, changes, counted = true) => {
    log.unshift({ time, about, items: changes.map(([name, change]) => ({ name, change, context: "2" })) });
    if (counted) for (const [name, change] of changes) stock[name] = (stock[name] ?? 0) + change;
  };
  for (let day = start; day < start + 300; day++) {
    // Nach dem Handelsschutz trägt Steam den Artikel nochmal ein, ohne dass etwas dazukommt.
    while (due[0]?.day === day) add(at(day, 1), "Traded", [[due.shift().name, 1]], false);
    for (let i = 0; i < 3; i++) {
      const name = names[random(5)];
      const time = at(day, 3 + i * 4);
      const kind = random(6);
      if (kind === 0) add(time, "Earned a new rank and got a drop", [[name, 1]]);
      if (kind === 1) {
        add(time, "You traded with •", [[name, 1]]);
        due.push({ day: day + 8, name });
      }
      if (kind === 2 && stock[name]) add(time, "Traded", [[name, -1]]);
      if (kind === 3 && stock[name]) add(time, "You listed an item on the Community Market", [[name, -1]]);
      if (kind === 4 && stock.Kiste) add(time, "Unlocked a container", [["Kiste", -1], ["A", 1]]);
      if (kind === 5 && stock.B && stock.Sticker) add(time, "Sticker applied", [["B", -1], ["Sticker", -1], ["B", 1]]);
    }
    truth.push(Object.entries(stock).filter(([, n]) => n).sort());
  }
  const { events, released } = realEvents(log);
  const items = Object.entries(stock).filter(([, n]) => n).map(([name, count]) => ({ name, count }));
  const days = truth.map((_, i) => start + i);
  const found = stockOn(days, Object.fromEntries(items.map((i) => [i.name, i.count])), events).map((s) => [...s.stock].sort());
  eq([released > 30, log.length > 300], [true, true]);
  const wrong = days.findIndex((_, i) => JSON.stringify(found[i]) !== JSON.stringify(truth[i]));
  if (wrong >= 0) throw new Error(`Tag ${wrong}: ${JSON.stringify(found[wrong])} statt ${JSON.stringify(truth[wrong])}`);

  const looks = Object.fromEntries(names.map((n) => [n, { icon: n, color: null, sellable: n !== "Sticker" }]));
  const past = buildPast({ events: log, looks, older: null, stock: { at: endOfDay(start + 299), items: items.filter((i) => i.name !== "Sticker") } });
  eq([past.first, past.unclear, past.complete, [...past.looks.keys()].sort()], [start, 0, true, ["A", "B", "C", "Kiste"]]);
});
await test("Bestand: Lücken im Verlauf und Artikel, die am selben Tag wieder gingen", () => {
  const event = (day, about, ...items) => ({ time: day * DAY + 12 * 36e5, about, items: items.map(([name, change]) => ({ name, change })) });
  // "Weg" kam dazu, ohne dass Steam zeigt, wann es ging. "Kurz" kam und ging an Tag 12.
  const log = [event(12, "Used", ["Kurz", -1]), event(12, "Crafted", ["Kurz", 1], ["X", -10]), event(11, "Crafted", ["Weg", 1]), event(10, "Purchased from the store", ["X", 10], [null, 1])];
  const history = { events: log, looks: { X: { sellable: true }, Weg: { sellable: true }, Kurz: { sellable: true } }, older: { time: 1 }, stock: { at: 20 * DAY, items: [{ name: "Neu", count: 1, icon: "n" }] } };
  const past = buildPast(history, {});
  eq([past.first, past.unclear, past.complete], [10, 1, false]);
  eq(stockOn([9, 10, 11, 12, 13], past.counts, past.events).map((s) => [...s.stock].map(([n, c]) => n + c).sort().join()), ["Neu1", "Neu1,X10", "Neu1,X10", "Neu1", "Neu1"]);
  // Ereignisse nach dem Stand des Inventars dürfen nicht abgezogen werden.
  eq(buildPast({ ...history, stock: { ...history.stock, at: 11.9 * DAY } }, {}).events.length, 2);
  eq([buildPast(null), buildPast({ events: log, looks: {} }), buildPast({ events: [], looks: {}, stock: history.stock })], [null, null, null]);
});
const historyRow = (date, clock, about, groups) => `<div class="tradehistoryrow"><div class="tradehistory_date">${date}<div class="tradehistory_timestamp">${clock}</div></div><div class="tradehistory_content"><div class="tradehistory_event_description">${about}</div>
  ${groups.map(([sign, ids]) => `<div class="tradehistory_items tradehistory_items_withimages"><div class="tradehistory_items_plusminus">${sign}</div><div class="tradehistory_items_group">${ids.map((id) => `<a class="history_item economy_item_hoverable" id="h${id}" data-appid="730" data-classid="${id}" data-instanceid="0" data-contextid="2" data-amount="1"><span class="history_item_name">x</span></a>`).join("")}</div></div>`).join("")}</div></div>`;
const historyTexts = { "730": Object.fromEntries([["1", "Fracture Case"], ["2", "AK-47 | Redline (Field-Tested)"], ["3", "Fracture Case Key"]].map(([id, name]) => [`${id}_0`, { market_hash_name: name, icon_url: `i${id}`, marketable: id === "3" ? 0 : 1, tags: [{ category: "Rarity", color: "d32ce6" }] }])) };
/** Steam mit `rows` Zeilen, je `size` pro Seite. `over` stellt Störungen nach. */
const historySteam = (rows, over = {}) => {
  const calls = [];
  const size = over.size ?? 50;
  const next = (to) => (to < rows.length ? { time: rows.length - to, time_frac: 0, s: "9" } : null);
  const fetchFn = async (url) => {
    const u = new URL(url);
    calls.push(u.searchParams.has("ajax") ? "+" : u.pathname.startsWith("/my") ? "my" : "id");
    if (over.login) return withUrl(new Response(""), "https://steamcommunity.com/login/home/?goto=x");
    if (u.searchParams.has("ajax")) {
      eq([u.pathname, u.searchParams.get("app[]"), u.searchParams.get("sessionid")], ["/id/geheim/inventoryhistory/", "730", "abc"]);
      if (over.blocked-- > 0) return json(null, 429);
      const from = Math.max(0, rows.length - Number(u.searchParams.get("cursor[time]")));
      return json({ success: true, num: size, cursor: next(from + size), descriptions: historyTexts, apps: [{ appid: 730, name: "Counter-Strike 2" }], html: rows.slice(from, from + size).join("") });
    }
    return withUrl(new Response(`<div id="inventory_history_table">${rows.slice(0, size).join("")}</div><script>var g_sessionID = "abc"; var g_rgDescriptions = [];
      g_historyCursor = ${JSON.stringify(next(size))}; g_rgDescriptions = ${JSON.stringify(over.nameless ? {} : { ...historyTexts, x: '"};{' })}; var g_strProfileURL = "https://steamcommunity.com/id/geheim";<\/script>`),
    `https://steamcommunity.com/id/geheim/inventoryhistory/${over.noFilter && u.pathname.startsWith("/my") ? "" : u.search}`);
  };
  return { fetchFn, calls, pauseMs: 0, blockedMs: 0 };
};
const opened = historyRow("7 Jan, 2024", "2:46pm", "Unlocked a container", [["-", [1, 3]], ["+", [2]]]);
const traded = historyRow("5 Jan, 2024", "12:05am", 'You traded with <a href="x">Geheimer Freund</a>.', [["+", [1]], ["+", [3]]]);
await test("Steam-Inventarverlauf lesen", async () => {
  const steamPage = historySteam([opened, traded], { size: 1 });
  const shape = historyShape();
  const r = await loadInventoryHistory({ ...steamPage, onPage: shape.add });
  eq([r.error, r.older, r.fresh, steamPage.calls], [null, null, true, ["my", "+"]]);
  const brief = r.events.map((e) => [new Date(e.time).toString().slice(4, 21), e.about, e.items.map((i) => [i.name, i.change, i.context])]);
  eq(brief, [["Jan 07 2024 14:46", "Unlocked a container", [["Fracture Case", -1, "2"], ["Fracture Case Key", -1, "2"], ["AK-47 | Redline (Field-Tested)", 1, "2"]]],
    ["Jan 05 2024 00:05", "You traded with •", [["Fracture Case", 1, "2"], ["Fracture Case Key", 1, "2"]]]]);
  eq([r.looks["Fracture Case"], r.looks["Fracture Case Key"].sellable], [{ icon: "i1", color: "d32ce6", sellable: true }, false]);

  const time = r.events[0].time - 6e5;
  const report = JSON.stringify([historyReport(r.events, { stock: { "AK-47 | Redline (Field-Tested)": 1, "Gamma Case": 2 }, protectedMissing: false, ledger: { market: { entries: [{ name: "AK-47 | Redline (Field-Tested)", kind: "purchase", time }] } } }), shape.report()]);
  for (const secret of ["Redline", "Fracture", "Gamma", "eheim", "Freund", "abc"]) if (report.includes(secret)) throw new Error(`enthält ${secret}`);
  for (const part of ['"You traded with •"', '"Unlocked a container":{"n":1,"items":{"-2":2,"+2":1}}', '"leftAtStart":{"Behälter":2}', '"Unlocked a container +2 Tag 0":1', '"g_rgDescriptions"', '"data-classid"', '"oldest":"2024-01"']) if (!report.includes(part)) throw new Error(`${part} fehlt in ${report}`);
});
await test("Steam-Inventarverlauf: beim nächsten Mal nur Neues, nach einem Abbruch weiter", async () => {
  const make = (i) => historyRow(`${1 + (i % 28)} Mar, ${2000 + (i % 25)}`, `${1 + (i % 12)}:${10 + (i % 50)}pm`, i % 3 ? "Mission reward" : "Used", [[i % 3 ? "+" : "-", [1 + (i % 3)]]]);
  let rows = Array.from({ length: 230 }, (_, i) => make(230 - i));
  const load = async (known, over) => {
    const page = historySteam(rows, over);
    const saved = [];
    const r = await loadInventoryHistory({ ...page, known, save: async (part) => saved.push(JSON.parse(JSON.stringify(part))) });
    return { ...r, calls: page.calls.length, saved };
  };
  const full = await load();
  eq([full.events.length, full.calls, full.saved.map((s) => s.events.length)], [230, 5, [50, 100, 150, 200]]);
  eq((await load(full)).calls, 1);
  rows = [make(232), make(231), ...rows];
  const more = await load(full);
  const again = await load();
  eq([more.calls, more.events.length, JSON.stringify(more.events) === JSON.stringify(again.events)], [1, 232, true]);
  // Nach F5 geht es dort weiter, wo der letzte gespeicherte Stand aufhört, auch wenn Neues dazukam.
  const resumed = await load(full.saved[1]);
  eq([resumed.calls, resumed.events.length, resumed.older, JSON.stringify(resumed.events) === JSON.stringify(again.events)], [4, 232, null, true]);
  // Reißt es ab, bevor Neues an Bekanntes anschließt, bleibt der alte Stand.
  rows = [...Array.from({ length: 70 }, (_, i) => make(400 - i)), ...rows];
  const gap = { ...(await syncHistory({ ...more, syncedAt: 5, stock: "s" }, historySteam(rows, { blocked: 9 }), 9)) };
  eq([gap.events.length, gap.syncedAt, gap.stock, /bremst/.test(gap.error)], [232, 5, "s", true]);
  const joined = await syncHistory({ ...more, syncedAt: 5, stock: "s" }, historySteam(rows), 9);
  eq([joined.events.length, joined.syncedAt, joined.stock, joined.error, joined.older], [302, 9, "s", null, null]);
  const first = await syncHistory(null, historySteam(rows, { login: true }), 9);
  eq([first.events, first.syncedAt, /Nicht bei Steam angemeldet/.test(first.error)], [[], null, true]);
});
await test("Steam-Inventarverlauf: Umleitung, Bremse und fehlende Namen", async () => {
  const noFilter = historySteam([opened, traded], { noFilter: true });
  eq([(await loadInventoryHistory(noFilter)).events.length, noFilter.calls], [2, ["my", "id"]]);
  let waits = 0;
  const slow = await loadInventoryHistory({ ...historySteam([opened, traded], { size: 1, blocked: 2 }), onWait: () => waits++ });
  eq([slow.error, slow.events.length, waits], [null, 2, 2]);
  const cut = await loadInventoryHistory(historySteam([opened, traded], { size: 1, blocked: 9 }));
  eq([cut.events.length, cut.fresh, cut.older.time, /bremst/.test(cut.error.message)], [1, true, 1, true]);
  // Liefert die erste Seite keine Namen, kommen dieselben Einträge über das Nachladen.
  const nameless = await loadInventoryHistory(historySteam([opened, traded], { size: 1, nameless: true }));
  eq([nameless.events.length, nameless.events.every((e) => e.items.every((i) => i.name))], [2, true]);
  eq([parseClock("2:46pm"), parseClock("12:05am"), parseClock("12:30 PM"), parseClock("14:46"), parseClock("")], [[14, 46], [0, 5], [12, 30], [14, 46], null]);
  eq([readVariable("g_a = null; g_b = 1", "g_a"), readVariable("x", "g_a"), readVariable('g_a=[]; g_a={"b":"\\"}"};', "g_a")], [null, null, { b: '"}' }]);
  eq(maskText(null), "(ohne Text)");
});

await test("Suche: Reihenfolge, Schreibweise und Sonderzeichen sind egal", () => {
  const names = ["AK-47 | Redline (Field-Tested)", "StatTrak™ AK-47 | Redline (Battle-Scarred)", "StatTrak™ MP9 | Starlight Protector (Field-Tested)",
    "M4A1-S | Black Lotus (Factory New)", "M4A4 | 龍王 (Dragon King) (Well-Worn)", "★ Butterfly Knife | Fade (Factory New)", "Sticker | Chantico's Fire (Holo)", "Sticker | Fnatic | Köln 2016"];
  const find = (query) => names.flatMap((name, i) => (searcher(query)(name) ? [i] : []));
  for (const query of ["ak47 redline", "ak-47 redline", "REDLINE ak 47", "ak-47 | redline", "(redline) – ak47", "ak47redline", "ak"]) eq([query, find(query)], [query, [0, 1]]);
  for (const query of ["stattrak ak", "ak stattrak™", "StatTrak™ AK-47", "ak bs"]) eq([query, find(query)], [query, [1]]);
  eq([find("m4a1s"), find("m4a1-s"), find("m4"), find("lotus black")], [[3], [3], [3, 4], [3]]);
  eq([find("★ butterfly"), find("chanticos fire"), find("chantico's"), find("koln"), find("KÖLN"), find("龍王"), find("line")], [[5], [6], [6], [7], [7], [4], [0, 1]]);
  // Der Zustand zählt nur als ganzes Wort: „ft“ steckt sonst nirgends drin, „fn“ meint nicht Fnatic.
  eq([find("fn"), find("ft"), find("ww"), find("bs"), find("mw"), find("redline ft"), find("fnatic"), find("field-tested")], [[3, 5], [0, 2], [4], [1], [], [0], [7], [0, 2]]);
  eq([find("ak lotus"), find("constructor"), find("7ak")], [[], [], []]);
  eq([searcher(""), searcher("  "), searcher("★ | - ()™")], [null, null, null]);
});
await test("Bilder der Einträge: Vorspann und Anzahl abtrennen", () => {
  const cut = (title) => Object.values(shopItem(title));
  eq(cut("Counter-Strike 2 · 2 Dreams & Nightmares Case Key"), ["Dreams & Nightmares Case Key", 2]);
  eq(cut("Counter-Strike 2 · 700 Singapore 2026 Tokens"), ["Singapore 2026 Tokens", 700]);
  eq(cut("Counter-Strike 2 · 1,200 Tokens"), ["Tokens", 1200]);
  eq(cut("Counter-Strike: Global Offensive · Kilowatt Case Key"), ["Kilowatt Case Key", 1]);
  eq(cut("Counter-Strike 2 · 5 Year Veteran Coin"), ["5 Year Veteran Coin", 1]);
  eq(cut("Counter-Strike 2 · 2021 Mirage Collection"), ["2021 Mirage Collection", 1]);
  eq(cut("Counter-Strike 2 · 2 Fever Case Key · Name Tag"), ["2 Fever Case Key · Name Tag", 1]);
  eq(cut("Counter-Strike 2"), ["Counter-Strike 2", 1]);
  eq(splitName("Fever Case Key").kind, "Schlüssel");
});
await test("Bilder der Einträge: exakt, sonst verwandt, sonst keins", () => {
  const names = ["Kilowatt Case", "Kilowatt Case Key", "Dreams & Nightmares Case", "Huntsman Weapon Case", "Singapore 2026 Viewer Pass", "Armory Pass", "Name Tag",
    "Music Kit | Vicetone & Cozi Zuehlsdorff, Nevada", "AK-47 | Redline (Field-Tested)", "Sticker | ZywOo | Copenhagen 2024"];
  const find = lookFinder([[{ name: "Fever Case", icon: null }], names.map((name) => ({ name, icon: name, color: "abc" })), [{ name: "Armory Pass", icon: "später" }]]);
  const icon = (title) => find(shopItem(title).name)?.icon ?? null;
  eq(find("Armory Pass"), { icon: "Armory Pass", color: "abc" });
  eq(icon("Counter-Strike 2 · Kilowatt Case Key"), "Kilowatt Case Key");
  eq(icon("Counter-Strike 2 · 2 Dreams & Nightmares Case Key"), "Dreams & Nightmares Case");
  eq(icon("Counter-Strike 2 · 3 Huntsman Case Keys"), "Huntsman Weapon Case");
  eq(icon("Counter-Strike 2 · Singapore 2026 Viewer Pass + 900 Tokens"), "Singapore 2026 Viewer Pass");
  eq(icon("Counter-Strike 2 · 2 Armory Passes"), "Armory Pass");
  eq(icon("Counter-Strike 2 · 2 Kilowatt Case Key · Name Tag"), "Kilowatt Case Key");
  eq(icon("Counter-Strike 2 · StatTrak™ Music Kit | Vicetone & Cozi Zuehlsdorff, Nevada"), names[7]);
  eq(icon("StatTrak™ AK-47 | Redline (Minimal Wear)"), names[8]);
  for (const none of ["Counter-Strike 2 · 700 Singapore 2026 Tokens", "Counter-Strike 2 · Key", "Fever Case Key", "Sticker | ZywOo (Holo) | Copenhagen 2024", "Counter-Strike 2"]) eq([none, icon(none)], [none, null]);
});
await test("Bilder der Einträge: Symbol passend zur Art", () => {
  const all = { "Fever Case Key": "key", "2 Fever Case Keys": "key", "Singapore 2026 Viewer Pass + 900 Tokens": "pass", "Singapore 2026 Tokens": "token", "Name Tag": "tag", "Storage Unit": "box",
    "Austin 2025 Legends Sticker Capsule": "box", "StatTrak™ Music Kit | Darude, Moments": "music", "Sticker | Crown (Foil)": "sticker", "AK-47 | Case Hardened (Field-Tested)": "item", "Counter-Strike 2": "item" };
  for (const [name, kind] of Object.entries(all)) eq([name, symbolOf(name)], [name, kind]);
});
// Gewinn und Verlust aus base.css, [hell, dunkel]. Sie ändern sich mit der Farbe nicht.
const [GAIN, LOSS] = [["#0f6f38", "#5fdc93"], ["#b8231b", "#ff8f88"]];
/** Wie `color-mix(in srgb, …)` mit `share` Anteil von `a`. */
const mixHex = (a, b, share) =>
  `#${[1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * share + parseInt(b.slice(i, i + 2), 16) * (1 - share)).toString(16).padStart(2, "0")).join("")}`;
const distance = (a, b) => {
  const [x, y] = [a, b].map(toLch).map(({ l, c, h }) => [l, c * Math.cos(h), c * Math.sin(h)]);
  return Math.hypot(...x.map((v, i) => v - y[i]));
};
await test("Farbe: Umrechnung und Kontrast", () => {
  const some = ["#000000", "#ffffff", "#ff0000", "#00ff00", "#0000ff", "#ffff00", "#a21caf", "#e66bf7", "#808080", "#010203"];
  eq(some.map((hex) => toHex(toLch(hex))), some);
  eq([contrast("#000000", "#ffffff"), contrast("#ffffff", "#ffffff"), contrast("#767676", "#ffffff").toFixed(2)], [21, 1, "4.54"]);
  eq(["#A21CAF", "#fff", "fuchsia", null, "#12345g"].map(isHex), [true, false, false, false, false]);
});
await test("Farbe: Standard entspricht den Stylesheets", async () => {
  const sheets = await Promise.all(["extension/base", "app/ui/dashboard"].map((name) => import(`../${name}.css`, { with: { type: "css" } })));
  const root = (name) => sheets.flatMap((s) => [...s.default.cssRules]).filter((r) => r.selectorText === ":root")
    .map((r) => r.style.getPropertyValue(`--${name}`).trim()).find(Boolean);
  const { glow, ...inSheets } = STANDARD;
  for (const [name, [light, dark]] of Object.entries({ ...inSheets, ok: GAIN, bad: LOSS })) eq([name, root(name)], [name, `light-dark(${light}, ${dark})`]);
});
await test("Farbe: jede Wahl bleibt in Hell und Dunkel lesbar", () => {
  const steps = ["00", "33", "66", "99", "cc", "ff"];
  const grid = steps.flatMap((r) => steps.flatMap((g) => steps.map((b) => `#${r}${g}${b}`)));
  const picks = [...grid, "#010101", "#fefefe", "#ffff01", "#808080", "#0a0014", "#f5f1f9"].map((hex) => [hex, hex]);
  const problems = [];
  for (const colors of [...PRESETS.map((p) => p.colors), ...picks]) {
    const all = palette(colors);
    for (const mode of [0, 1]) {
      const c = Object.fromEntries(Object.entries(all).map(([name, values]) => [name, values[mode]]));
      const check = (what, front, back, min) => {
        if (!(contrast(front, back) >= min)) problems.push(`${colors[mode]} ${mode ? "dunkel" : "hell"} ${what} ${contrast(front, back).toFixed(2)}`);
      };
      for (const back of ["card", "bg", "tint"]) check(`Link auf ${back}`, c.accent, c[back], 4.5);
      check("Knopf", c["on-accent"], c.accent, 4.5);
      check("Knopf unter der Maus", c["on-accent"], mixHex(c.accent, c.text, 0.88), 4.5);
      for (const back of ["raised", "hover"]) check(`Rahmen auf ${back}`, c.accent, c[back], 3);
      check("Linie auf dem Verlauf", c.accent, c.glow, 3);
      check("Nebentext auf dem Verlauf", c.muted, c.glow, 4.5);
      // Auf schmalen Seiten steht das Ergebnis dort, wo der Verlauf noch gut 70 % seiner Kraft hat.
      const spot = mixHex(c.glow, c.card, 0.71);
      for (const sign of [GAIN, LOSS]) check("Ergebnis auf dem Verlauf", sign[mode], mixHex(sign[mode], spot, 0.13), 4.5);
      for (const back of ["card", "bg", "raised", "hover"]) check(`Nebentext auf ${back}`, c.muted, c[back], 4.5);
      for (const back of ["card", "bg", "tint"]) check(`Text auf ${back}`, c.text, c[back], 12);
      for (const sign of [GAIN, LOSS]) {
        check("Ergebnis auf der Karte", sign[mode], c.card, 4.5);
        check("Ergebnis im Kasten", sign[mode], mixHex(sign[mode], c.card, 0.11), 4.5);
      }
    }
  }
  eq(problems.slice(0, 8), []);
});
await test("Farbe: Weihnachten bleibt lesbar", () => {
  for (const mode of [0, 1]) {
    const c = Object.fromEntries(Object.entries(CHRISTMAS).map(([name, values]) => [name, values[mode]]));
    const spot = mixHex(c.glow, c.card, 0.71);
    const pairs = [...["card", "bg", "tint"].map((b) => [c.accent, c[b]]), ...["card", "bg", "glow"].map((b) => [c.muted, c[b]]), ["#ffffff", "#c3212f"],
      ...[GAIN, LOSS].flatMap((s) => [[s[mode], c.card], [s[mode], mixHex(s[mode], spot, 0.13)], [s[mode], mixHex(s[mode], c.card, 0.11)]])];
    eq(pairs.filter(([a, b]) => contrast(a, b) < 4.5).map((p) => [mode, ...p]), []);
    eq(contrast(["#8a5a00", "#f2b93b"][mode], c.glow) >= 3, true);
  }
});
await test("Farbe: nur so viel ändern wie nötig", () => {
  // Fertige Farben sind schon lesbar und bleiben genau so.
  for (const { id, colors } of PRESETS) eq([id, palette(colors).accent], [id, colors]);
  eq(["#000000", "#ffffff", "#ffff00"].map((hex) => palette([hex, hex]).accent.map((shown) => shown === hex)), [[true, false], [false, true], [false, true]]);
  // Der Farbton bleibt erkennbar, Grau bleibt grau.
  const turn = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  for (const hex of ["#ffff00", "#0000ff", "#00ff00", "#123456"]) {
    for (const shown of palette([hex, hex]).accent) eq([hex, turn(toLch(shown).h, toLch(hex).h) < 0.05], [hex, true]);
  }
  eq(Object.values(palette(["#777777", "#777777"])).flat().filter((hex) => toLch(hex).c > 0.002), []);
});
await test("Farbe: fertige Farben unterscheiden sich von Gewinn, Verlust und voneinander", () => {
  eq([new Set(PRESETS.map((p) => p.id)).size, PRESETS[0].id, PRESETS[0].colors === STANDARD.accent], [PRESETS.length, "fuchsia", true]);
  const close = [];
  for (const mode of [0, 1]) {
    const fixed = [["Gewinn", GAIN[mode]], ["Verlust", LOSS[mode]]];
    PRESETS.forEach(({ name, colors }, i) => {
      for (const [other, hex] of fixed) if (distance(colors[mode], hex) < 0.12) close.push(`${name} und ${other}`);
      for (const next of PRESETS.slice(i + 1)) if (distance(colors[mode], next.colors[mode]) < 0.05) close.push(`${name} und ${next.name}`);
    });
  }
  eq(close, []);
});
await test("Automatisch aktualisieren: erst wenn der älteste Teil zu alt ist", () => {
  const HOUR = 36e5, now = Date.UTC(2026, 11, 25);
  const due = (days, hours, tried = null) => isDue({ now, days, synced: hours.map((h) => h === null ? null : now - h * HOUR), tried: tried === null ? null : now - tried * HOUR });
  eq(DEFAULT_DAYS, 1);
  eq([due(1, [23, 1]), due(1, [24, 1]), due(3, [71]), due(3, [72]), due(7, [100]), due(30, [721])], [false, true, false, true, false, true]);
  // Aus bleibt aus, nie Geladenes ist immer zu alt.
  eq([due(0, [9999]), due(0, [null]), due(30, [1, null])], [false, false, true]);
});
await test("Automatisch aktualisieren: nach einem Versuch zwölf Stunden Pause", () => {
  const HOUR = 36e5, now = Date.UTC(2026, 11, 25);
  const due = (tried, synced = null) => isDue({ now, days: 1, synced: [now, synced], tried: now - tried * HOUR });
  eq([due(0), due(11.9), due(12), due(50)], [false, false, true, true]);
  // Ging die Uhr einmal vor, darf das nicht für immer aufhalten.
  eq([due(-1000), due(50, now + 1000 * HOUR)], [true, true]);
});

// ---------- Sicherung

const SAVED = {
  ledger: {
    market: { entries: [{ name: "AK-47 | Redline (Field-Tested)", time: 1.7e12, kind: "purchase", cents: 1234, currency: "EUR" }, { name: "?", time: null, kind: "unknown", cents: null, currency: null }], marks: {}, complete: true, error: null },
    csfloat: { entries: [], syncedAt: null, complete: false, error: "Kein API-Key eingetragen." },
  },
  rates: { "2026-12-24": 1.05 }, inventory: { items: null, floatPrices: {}, error: "Fehler", protectedMissing: false, syncedAt: null },
  history: { events: [{ time: 1.7e12, about: "•", items: [{ name: null, change: -1, context: null }] }], looks: {}, older: null },
  schema: 5, mode: "both", entriesView: "tiles", alerts: { list: [], background: true, checkedAt: null, offers: { A: 12 }, rates: {}, jumps: { share: 10, at: 1.7e12, items: { A: { days: [[20000, 100, 120, 3]], wait: null, up: { at: 1.7e12, from: 100, to: 130 } } } } }, "float:AK-47 | Redline (Field-Tested)": { at: 1.7e12, offer: null, d: [20000], c: [12.5] }, spaeter: { neu: true },
};
const LOOK = { accent: "#123456", christmas: "on", "christmas-volume": "35" };
const refusal = (text) => {
  try {
    parseBackup(text, 5);
    return "angenommen";
  } catch (error) {
    if (!(error instanceof BackupError)) throw error;
    return ["neueren", "beschädigt oder keine", "keine Sicherung", "beschädigt"].find((word) => error.message.includes(word));
  }
};
const altered = (change) => {
  const file = JSON.parse(packBackup(SAVED, LOOK, 5));
  change(file);
  return refusal(JSON.stringify(file));
};
await test("Sicherung: kommt genau so zurück, ohne Key und Merker", () => {
  const now = new Date(2026, 11, 5, 12);
  const text = packBackup({ ...SAVED, syncing: true, clearBrowser: true, csfloatKey: "geheim" }, LOOK, 5, now);
  eq(parseBackup(text, 5), { savedAt: now, entries: 2, look: LOOK, data: SAVED });
  eq([/geheim|syncing"|clearBrowser/.test(text), backupName(now)], [false, "skinledger-sicherung-2026-12-05.json"]);
  // Merker in einer veränderten Datei gelten auch nicht. Ältere Daten sind erlaubt.
  eq(altered((f) => Object.assign(f.data, { syncing: true, schema: 4 })), "angenommen");
  // Vor den Preissprüngen gab es das Feld nicht.
  eq(altered((f) => delete f.data.alerts.jumps), "angenommen");
  eq([countEntries(SAVED), hasData(SAVED), hasData({}), hasData({ ledger: { market: { entries: [] } }, mode: "both" })], [2, true, false, false]);
});
await test("Sicherung: eigene Einträge sind dabei, ältere Sicherungen ohne sie gehen weiter", () => {
  const own = [mine("2025-01-05", "purchase", 5150, AK, { count: 5, currency: "USD" }), mine("2025-02-01", "sale", 1500, AK, { place: "" })];
  const back = parseBackup(packBackup({ ...SAVED, manual: own }, LOOK, 5), 5);
  eq([back.data.manual, back.entries, hasData({ manual: own }), hasData({ manual: [] })], [own, 4, true, false]);
  const broken = [{ count: 0 }, { count: 1.5 }, { cents: "5" }, { cents: -5 }, { currency: "GBP" }, { kind: "refund" }, { day: "gestern" }, { day: null }, { id: 5 }, { place: null }];
  eq(broken.map((change) => altered((f) => (f.data.manual = [{ ...own[0], ...change }]))), broken.map(() => "beschädigt"));
});
await test("Sicherung: fremde und neuere Dateien werden erkannt", () => {
  eq(["", "Hallo", packBackup(SAVED, LOOK, 5).slice(0, -20)].map(refusal), Array(3).fill("beschädigt oder keine"));
  eq(["null", "[]", "{}", '"SkinLedger"', '{"app":"SkinLedger"}'].map(refusal), Array(5).fill("keine Sicherung"));
  eq([(f) => (f.format = FORMAT + 1), (f) => (f.schema = 6), (f) => (f.data.schema = 6), (f) => Object.assign(f, { format: 9, data: null })].map(altered), Array(4).fill("neueren"));
});
await test("Sicherung: beschädigter Aufbau wird abgelehnt", () => {
  const changes = [
    (f) => delete f.data, (f) => (f.data = []), (f) => delete f.look, (f) => (f.look.accent = 1), (f) => (f.look["christmas-volume"] = "laut"),
    (f) => delete f.savedAt, (f) => (f.savedAt = "gestern"), (f) => (f.format = "1"), (f) => delete f.schema,
    (f) => (f.data.ledger = null), (f) => (f.data.ledger.market = null), (f) => delete f.data.ledger.market.entries, (f) => (f.data.ledger.market.marks = []),
    (f) => delete f.data.ledger.market.entries[0].name, (f) => (f.data.ledger.market.entries[0].time = 9e15), (f) => (f.data.ledger.market.entries[0].cents = "12"),
    (f) => (f.data.rates["2026-12-24"] = 0), (f) => (f.data.inventory.items = {}), (f) => (f.data.inventory.items = [{ name: "A" }]),
    (f) => delete f.data.history.events, (f) => (f.data.history.looks = { A: null }), (f) => (f.data.history.events[0].items[0].change = 1e12),
    (f) => f.data["float:AK-47 | Redline (Field-Tested)"].d.push(20001), (f) => (f.data["float:B"] = null), (f) => (f.data.alerts = { offers: 5 }),
    (f) => f.data.alerts.jumps.items.A.days.push([20001, 100]), (f) => (f.data.alerts.jumps.items = { A: null }), (f) => (f.data.alerts.jumps.items.A.up = { at: "x" }),
  ];
  eq(changes.map(altered), changes.map(() => "beschädigt"));
});

await test("Automatische Sicherung: nur eigene alte Dateien dürfen weg", () => {
  const own = Array.from({ length: 10 }, (_, i) => autoName(new Date(2026, 0, i + 1, 9, 5, 7)));
  eq(own[0], "skinledger-automatisch-2026-01-01_09-05-07.json");
  const others = [backupName(new Date(2020, 0, 1)), "skinledger-automatisch.tmp", own[0].replace(".json", " (1).json"), `x${own[0]}`, `${own[0]}.bak`, "skinledger-automatisch-2020-01-01.json"];
  eq(surplus([...others, ...own].reverse(), own[9]), [own[1], own[0]]);
  eq(surplus(own.slice(0, 8), own[7]), []);
  // Bei zurückgestellter Uhr trägt die neue Datei den ältesten Namen und bleibt trotzdem.
  eq(surplus(own, own[0]), [own[2], own[1]]);
});
await test("Automatische Sicherung: deutlich weniger Einträge je Quelle", () => {
  eq(countParts({ ledger: SAVED.ledger, history: SAVED.history, manual: [{}, {}, {}] }), { market: 2, csfloat: 0, manual: 3, history: 1 });
  const before = { market: 100, csfloat: 5, history: 900 };
  const cases = [[before, false], [{ ...before, market: 80 }, false], [{ ...before, market: 79 }, true], [{ market: 500, history: 900 }, true], [{ ...before, history: 0 }, true], [{ ...before, neu: 3 }, false]];
  for (const [now, shrunk] of cases) eq([now, hasShrunk(before, now)], [now, shrunk]);
});
await test("Automatische Sicherung: nur mit vollständigen Daten", () => {
  const ready = { ...SAVED, ledger: { ...SAVED.ledger, eigene: { entries: [{ name: "A", kind: "purchase" }] } } };
  eq([notReady(ready), notReady({}), notReady({ ...ready, syncing: true }), notReady({ ...ready, history: { ...ready.history, older: { time: 1 } } })], [null, "empty", "incomplete", "incomplete"]);
  eq(notReady({ ...ready, ledger: { market: { ...ready.ledger.market, complete: false } } }), "incomplete");
});
await test("Automatische Sicherung: wann sie dran ist und wann sie sich meldet", () => {
  const [DAY, now] = [864e5, 1.79e12];
  const on = { folder: "D:\\Sicherung", days: 7, savedAt: now - 6 * DAY, since: now - 90 * DAY };
  const due = [on, { ...on, savedAt: now - 7 * DAY }, { ...on, savedAt: null }, { ...on, savedAt: now + DAY }, { ...on, savedAt: null, days: 0 }, { ...on, savedAt: null, folder: null }];
  eq(due.map((state) => isBackupDue(state, now)), [false, true, true, true, false, false]);
  const notes = [[{ savedAt: now - 13 * DAY }, "folder"], [{ savedAt: now - 15 * DAY }, "folder"], [{ savedAt: null, since: now - DAY }, "folder"], [{ savedAt: now - 15 * DAY }, "busy"], [{ savedAt: now - 15 * DAY }, null], [{ savedAt: now - 15 * DAY, days: 30 }, "write"], [{ savedAt: now - 15 * DAY, days: 0 }, "folder"]];
  eq(notes.map(([change, problem]) => Boolean(describeBackup({ ...on, ...change }, problem, now).note)), [false, true, false, false, false, false, false]);
});

await test("Erweiterung: Versionen vergleichen", () => {
  const cases = [["1.10.0", "1.9.0", 1], ["1.9.0", "1.10.0", -1], ["1.1.0", "1.1.0", 0], ["1.1", "1.1.0", 0], ["2.0.0", "1.99.99", 1], ["1.1.0.1", "1.1.0", 1], [undefined, "0.0.1", -1], ["0.0.1", null, 1], [undefined, undefined, 0]];
  for (const [a, b, order] of cases) eq([a, b, compareVersions(a, b)], [a, b, order]);
});
await test("Erweiterung: was bei welcher Version zu tun ist", () => {
  const cases = [
    [{ version: "1.10.0", folder: "1.10.0" }, null],
    [{ version: "1.9.0", folder: "1.10.0" }, "reload"],
    [{ version: "1.9.0", folder: "1.9.0" }, "load"],
    [{ version: "1.11.0", folder: "1.11.0" }, "app"],
    // 1.0.0 nennt keine Version. Im Ordner des Programms kennt reader.js trotzdem die neue.
    [{ folder: "1.10.0" }, "reload"], [{}, "load"],
    [{ version: "1.10.0", folder: "1.10.0", outdated: true }, "reload"], [{ version: "1.10.0", folder: "1.9.0", outdated: true }, "load"],
    // Anderes Protokoll, vielleicht ohne Antwort auf die Frage nach der Version.
    [{ bridge: -1 }, "load"], [{ bridge: 1 }, "app"], [{ version: "1.9.0", folder: "1.10.0", bridge: -1 }, "reload"],
  ];
  for (const [install, task] of cases) eq([install, extensionTask({ shipped: "1.10.0", ...install })], [install, task]);
});
await test("Preisalarm: Eingabe", () => {
  const cases = {
    "35": 3500, "35,5": 3550, "35,50": 3550, " 35,50 € ": 3550, "35,50 EUR": 3550, "35.50": 3550, "1.234,50": 123450, "1.234": 123400, "1234,5": 123450, "0,03": 3, "1.000.000": 1e8,
    "": null, "abc": null, "0": null, "0,00": null, "-5": null, "35,505": null, "1,234.56": null, "12.34.56": null, "0.500": null, "35,": null, "1e3": null, "35 bis 40": null, "2.000.000": null,
  };
  for (const [text, cents] of Object.entries(cases)) eq([text, parsePrice(text)], [text, cents]);
  eq(parsePrice(null), null);
});
await test("Preisalarm: jedes Erreichen wird einmal gemeldet", () => {
  for (const [side, prices] of [["below", [3100, 3000, 2900, 3010, 2990, 3059, 2990, 3060, 3000]], ["above", [2900, 3000, 3100, 2990, 3010, 2941, 3010, 2940, 3000]]]) {
    let list = setAlert([], { name: "A", side, target: 3000 }, prices[0]);
    const reported = prices.map((price) => {
      const checked = checkAlerts(list, { A: price });
      list = checked.list;
      return checked.hits.length;
    });
    // Knapp hinter dem Ziel zählt noch nicht als zurück, erst ab 2 %.
    eq([side, reported], [side, [0, 1, 0, 0, 0, 0, 0, 0, 1]]);
  }
  eq([rearmAt({ side: "below", target: 5 }), rearmAt({ side: "above", target: 5 })], [6, 4]);
});
await test("Preisalarm: beim Setzen schon erreicht", () => {
  const [met] = setAlert([], { name: "A", side: "below", target: 3000 }, 2500);
  eq([met.armed, checkAlerts([met], { A: 2400 }).hits.length], [false, 0]);
  const back = checkAlerts([met], { A: 3200 }).list;
  eq(checkAlerts(back, { A: 2999 }).hits.map((h) => h.price), [2999]);
  // Ohne bekannten Preis ließ sich beim Setzen nichts dazu sagen, dann wird gemeldet.
  eq(checkAlerts(setAlert([], { name: "A", side: "above", target: 3000 }, null), { A: 3000 }).hits.length, 1);
});
await test("Preisalarm: ein fehlender Preis ist nicht 0", () => {
  const list = [{ name: "A", side: "below", target: 3000, armed: true }, { name: "B", side: "above", target: 3000, armed: false }];
  for (const prices of [{}, { A: 0, B: 0 }, { A: null, B: undefined }, { A: NaN }]) eq(checkAlerts(list, prices), { list, hits: [] });
});
await test("Preisalarm: je Skin und Richtung einer", () => {
  let list = setAlert([], { name: "A", side: "below", target: 3000 }, 3500);
  list = setAlert(list, { name: "A", side: "above", target: 4000 }, 3500);
  list = setAlert(list, { name: "B", side: "below", target: 100 }, null);
  list = setAlert(list, { name: "A", side: "below", target: 2000 }, 3500);
  eq(list.map((a) => [a.name, a.side, a.target]), [["A", "above", 4000], ["B", "below", 100], ["A", "below", 2000]]);
  eq(removeAlert(list, "A", "below").map((a) => a.target), [4000, 100]);
  eq([cleanList([...list, null, {}, { name: "C", side: "toString", target: 5 }, { name: "C", side: "below", target: "x" }]).length, cleanList(undefined), cleanList({})], [3, [], []]);
});
await test("Preisalarm: Text der Meldung", () => {
  const hit = (name, price) => ({ name, side: "below", target: 3600, price });
  const plain = (cents) => `${cents / 100} €`;
  eq(describeHits([hit("AK-47 | Redline (Field-Tested)", 3540)], plain), { title: "AK-47 | Redline (Field-Tested) kostet jetzt 35.4 €", body: "Dein Ziel: unter 36 €", open: "AK-47 | Redline (Field-Tested)" });
  const many = describeHits(["A", "B", "C", "D", "E"].map((name) => hit(name, 3500)), plain);
  const rows = many.body.split("\n");
  eq([many.title, rows.length, rows.at(-1), many.open], ["5 Preisalarme erreicht", 4, "und 2 weitere", ""]);
});
await test("Preisalarm: jüngster Kurs", () => {
  eq(latestRate({ "2026-12-22": 1.1, "2026-12-24": 1.2 }, { "2026-12-23": 1.3 }), { day: "2026-12-24", value: 1.2 });
  eq([latestRate(), latestRate({}, undefined)], [null, null]);
});
/** Mitternacht in UTC, damit die Stunden in den Tests feste Tage ergeben. */
const JUMP_START = 20000 * 864e5;
/** Prüft einen Artikel nach und nach: (Stunde, Preis) -> gemeldete Sprünge. */
function jumpRun(share) {
  let jumps = noJumps(share);
  return (hour, price, alerted) => {
    const checked = checkJumps(jumps, { owned: ["A"], prices: { A: price }, rate: 1, now: JUMP_START + hour * 36e5, alerted });
    jumps = checked.jumps;
    return checked.hits.map((hit) => [hit.name, hit.side, hit.from, hit.to]);
  };
}
await test("Sprünge: erst bestätigt, dann einmal pro Woche", () => {
  const run = jumpRun(10);
  // Erster Tag nach dem Einschalten: Es fehlt der Vergleich.
  eq([run(0, 8000), run(1, 8000), run(2, 9200)], [[], [], []]);
  const later = jumpRun(10);
  eq([later(0, 8000), later(1, 8000), later(24, 9200)], [[], [], []]);
  eq(later(25, 9200), [["A", "up", 8000, 9200]]);
  eq([26, 48, 90, 190, 200, 300].map((hour) => later(hour, 9300).length), [0, 0, 0, 0, 0, 0]);
  // In der anderen Richtung zählt es neu.
  eq([later(301, 7000), later(302, 7000)], [[], [["A", "down", 9300, 7000]]]);
});
await test("Sprünge: Ausreißer lösen nichts aus", () => {
  const now = jumpRun(10);
  // Ein billiges Angebot am ersten Tag, eines später und eines, das nur im selben Abruf steht.
  eq([[0, 5000], [1, 8000], [24, 8000], [25, 8000], [26, 5000], [27, 8000], [28, 5000], [28.1, 5000], [29, 8000]].flatMap(([hour, price]) => now(hour, price)), []);
  const single = jumpRun(10);
  // Nur eine Prüfung am Tag: Der nächste Tag zählt mit.
  eq([[0, 5000], [24, 8000], [48, 8000], [49, 8000]].flatMap(([hour, price]) => single(hour, price)), []);
  const gap = jumpRun(10);
  gap(0, 8000), gap(1, 8000), gap(24, 9200);
  // Fehlt der Preis, bleibt alles, wie es war.
  eq([gap(25, undefined), gap(26, 9200).length], [[], 1]);
});
await test("Sprünge: nach langer Pause kein alter Stand", () => {
  const run = jumpRun(10);
  eq([[0, 8000], [1, 8000], [24, 9200], [24 * 9, 9200], [24 * 9 + 1, 9200], [24 * 10, 9200], [24 * 10 + 1, 9200]].flatMap(([hour, price]) => run(hour, price)), []);
});
await test("Sprünge: Grenzen, Kleinkram, Doppler und Verkauftes", () => {
  const start = Object.assign({}, ...["A", "B", "C", "★ Karambit | Gamma Doppler (Factory New)"].map((name) => ({ [name]: 1000 })));
  const steps = (last, share = 20, rate = 1, owned = Object.keys(start)) => {
    let jumps = noJumps(share), all = [];
    for (const [hour, prices] of [[0, start], [1, start], [30, last], [31, last]]) {
      const checked = checkJumps(jumps, { owned: hour < 31 ? Object.keys(start) : owned, prices, rate, now: JUMP_START + hour * 36e5 });
      jumps = checked.jumps;
      all.push(...checked.hits);
    }
    return [all.map((hit) => [hit.name, hit.side]), Object.keys(jumps.items)];
  };
  const last = { A: 1200, B: 1199, C: 700, "★ Karambit | Gamma Doppler (Factory New)": 3000 };
  eq(steps(last), [[["C", "down"], ["A", "up"]], ["A", "B", "C"]]);
  eq(steps(last, 20, 1, ["A"]), [[["A", "up"]], ["A"]]);
  // 10 $ sind bei diesem Kurs unter 5 €.
  eq(steps(last, 20, 2.5), [[], []]);
});
await test("Sprünge: nicht doppelt zum Preisalarm", () => {
  const run = jumpRun(10);
  run(0, 8000), run(1, 8000);
  eq([run(30, 9200, ["A"]), run(31, 9200), run(60, 9300)], [[], [], []]);
});
await test("Sprünge: Text und Liste", () => {
  const plain = (cents) => `${cents / 100} €`;
  const hit = (name, from, to) => ({ name, side: to > from ? "up" : "down", from, to });
  eq(describeJumps([hit("AWP | Asiimov (Field-Tested)", 8000, 9200)], plain), { title: "AWP | Asiimov (Field-Tested) ist diese Woche um 15 % gestiegen", body: "Günstigstes Angebot: 92 € statt 80 €", open: "AWP | Asiimov (Field-Tested)" });
  const many = describeJumps(["A", "B", "C", "D"].map((name) => hit(name, 8000, 6000)), plain);
  eq([many.title, many.body.split("\n")[0], many.body.split("\n").at(-1), many.open], ["4 große Preissprünge diese Woche", "A: −25 %, 60 € statt 80 €", "und 1 weitere", JUMPS]);
  const saved = { share: 10, at: 5, items: { A: { days: [], up: { at: JUMP_START, from: 100, to: 120 } }, B: { days: [], down: { at: 5, from: 100, to: 50 } } } };
  eq(recentJumps(saved, JUMP_START + 1000).map((jump) => jump.name), ["A"]);
  eq([cleanJumps(saved), cleanJumps(undefined), cleanJumps({ share: 15, items: {} }), cleanJumps({ share: 10 })], [saved, noJumps(), noJumps(), noJumps()]);
});
await test("Update: Neustart nur, wenn er nichts unterbricht", () => {
  const ready = { phase: "ready", version: "1.2.0" }, idle = { busy: false, open: false };
  const free = (state, now) => Boolean(describeUpdate(state, now).free);
  eq([free(ready, idle), free(ready, { busy: true, open: false }), free(ready, { busy: false, open: true })], [true, false, false]);
  // Sonst würde ein zweiter Installer starten.
  for (const phase of ["none", "available", "loading", "installing"]) eq([phase, free({ ...ready, phase }, idle)], [phase, false]);
});
await test("Update: Symbol und Meldung", () => {
  const idle = { busy: false, open: false };
  eq(describeUpdate({ phase: "none" }, idle), {});
  eq(describeUpdate({ phase: "available", version: "1.2.0" }, idle), { label: "Update auf 1.2.0 laden" });
  eq(describeUpdate({ phase: "loading", version: "1.2.0", percent: 42 }, idle), { label: "Update auf 1.2.0 wird geladen: 42 %" });
  eq(Boolean(describeUpdate({ phase: "available", version: "1.2.0", failed: true }, idle).note), true);
});
await test("Verkaufshilfe: Gebühren am Steam-Markt", () => {
  // 20,36 € sind ein echtes Angebot: 17,71 € für den Verkäufer, 0,88 € für Steam, 1,77 € für CS2.
  for (const [price, net] of [[2036, 1771], [2757, 2399], [115, 100], [100, 88], [10, 8], [4, 2], [3, 1], [2, 0]]) eq([price, steamNet(price)], [price, net]);
});
await test("Verkaufshilfe: Gebühr bei CSFloat wird aufgerundet", () => {
  eq([floatNet(5000, 0.02), floatNet(350, 0.02), floatNet(351, 0.02), floatNet(3, 0.02)], [4900, 343, 343, 2]);
});
await test("Verkaufshilfe: Fazit und Grenzen", () => {
  const plain = (cents) => `${cents} ct`;
  eq(saleVerdict(100, 120, plain), "Mehr Geld: Steam (+20 ct), aber nur als Guthaben.");
  eq(saleVerdict(120, 100, plain), "Mehr Geld: CSFloat (+20 ct), auszahlbar.");
  eq([saleVerdict(null, 100, plain), saleVerdict(100, null, plain)], ["", ""]);
  eq(steamLimits(1.2), { most: 150000, wallet: 165000 });
});
await test("Steam-Preis: lesen, behalten, bremsen", async () => {
  eq(readPrice({ lowest_price: "1 353,85€", median_price: "1.400,--€" }), 135385);
  eq([readPrice({}), readPrice({ lowest_price: "$5.00" })], [null, null]);
  let now = 0, calls = [], status = 200;
  const price = steamPrices(async (url) => (calls.push(url), json({ success: true, lowest_price: "2,00€" }, status)), () => now);
  eq(await Promise.all([price("A | B"), price("A | B")]), [{ cents: 200 }, { cents: 200 }]);
  eq([calls.length, calls[0].endsWith("=A%20%7C%20B")], [1, true]);
  now = 59 * 60000; await price("A | B"); eq(calls.length, 1);
  now = 61 * 60000; await price("A | B"); eq(calls.length, 2);
  // Unbrauchbare Namen gehen nicht hinaus.
  eq([await price(""), await price("a\nb"), await price(5), await price("x".repeat(201)), calls.length], [null, null, null, null, 2]);
  // Nach 429 bleibt es für alle Artikel still, Bekanntes gilt weiter.
  status = 429; eq([await price("C"), await price("D"), await price("A | B"), calls.length], [null, null, { cents: 200 }, 3]);
  now += 16 * 60000; status = 200; eq([await price("C"), calls.length], [{ cents: 200 }, 4]);
  now += 2 * 60000; for (let i = 0; i < 20; i++) await price(`N${i}`);
  eq(calls.length, 16);
});
const KD = "★ Karambit | Doppler (Factory New)";
const kd = (phase) => KD.replace("Doppler", `Doppler ${phase}`);
await test("Wunschliste: erfüllt erst durch etwas Neues", () => {
  const now = new Date(2026, 11, 20, 18).getTime();
  const skin = (part) => ({ name: "A", owned: 0, buys: [], sales: [], got: [], ...part });
  const old = { time: now - 9 * DAY, eur: 1000 };
  const wish = makeWish("A", [skin({ buys: [old] })], now);
  eq([wish.had, wish.start], [0, null]);
  eq([fulfilled(wish, []), fulfilled(wish, [skin({ buys: [old] })])], [null, null]);
  // Ein eigener Eintrag vom selben Tag trägt eine frühere Uhrzeit.
  const today = { time: now - 17 * 36e5, eur: 2000 };
  eq(fulfilled(wish, [skin({ buys: [old, today] })]), { buy: today });
  // Ertauscht, und gekauft und gleich wieder verkauft.
  eq(fulfilled(wish, [skin({ owned: 1, got: [{ time: now + DAY }] })]), { buy: null });
  eq(fulfilled(wish, [skin({ buys: [{ time: now + DAY, eur: 5 }], sales: [{ time: now + 2 * DAY }] })])?.buy.eur, 5);
  // Wer schon zwei hat oder den Wunsch behält, wird erst beim nächsten Stück gefragt.
  const two = [skin({ owned: 2 })];
  eq([fulfilled(makeWish("A", two, now), two), fulfilled(makeWish("A", two, now), [skin({ owned: 3 })])], [null, { buy: null }]);
  const kept = keepWish(wish, [skin({ owned: 1, buys: [today] })]);
  eq([fulfilled(kept, [skin({ owned: 1, buys: [today] })]), Boolean(fulfilled(kept, [skin({ owned: 2, buys: [today, { time: now + DAY, eur: 1 }] })]))], [null, true]);
});
await test("Wunschliste: erster Preis und Änderung", () => {
  const list = [makeWish("A", []), { ...makeWish("B", []), start: 1000 }];
  eq(withStart(list, () => null) === list, true);
  const next = withStart(list, () => 800);
  eq([next.map((wish) => wish.start), withStart(next, () => 700) === next], [[800, 1000], true]);
  eq([changeSince(next[1], 800), changeSince(next[1], null), changeSince(list[0], 800)], [{ diff: -200, ratio: 800 / 1000 - 1 }, null, null]);
  eq([findWish(next, "B").start, findWish(next, "C"), removeWish(next, "A").length], [1000, null, 1]);
});
await test("Wunschliste: Sicherung mit und ohne sie", () => {
  const wish = { ...makeWish("A", []), start: 500, icon: "abc", color: null };
  const back = (wishes) => parseBackup(packBackup({ ledger: {}, ...(wishes ? { wishes } : {}) }, {}, 5), 5).data.wishes;
  eq([back([wish]), back([makeWish("A", [])]).length, back(null)], [[wish], 1, undefined]);
  for (const bad of ["x", [null], [{ ...wish, name: 5 }], [{ ...wish, at: "x" }], [{ ...wish, start: 0 }], [{ ...wish, icon: {} }], [{ ...wish, had: null }]]) {
    eq((() => { try { back(bad); return bad; } catch (e) { return e instanceof BackupError; } })(), true);
  }
  // Beim Laden einer Sicherung ginge auch eine Liste ohne Käufe verloren.
  eq([hasData({ wishes: [wish] }), hasData({ wishes: [] })], [true, false]);
});
await test("Wunschliste: Bild aus dem Kopf der Marktseite", async () => {
  const icon = "i0CoZ81Ui0m-9KwlBY1L_18";
  const page = `<meta property="og:image" content="https://community.steamstatic.com/economy/image/${icon}"/>`;
  let stopped = false;
  const parts = [page.slice(0, 40), page.slice(40), "Rest"].map((text) => new TextEncoder().encode(text));
  const endless = async (url, { signal }) => {
    signal.addEventListener("abort", () => (stopped = true));
    return new Response(new ReadableStream({ pull: (stream) => (parts.length ? stream.enqueue(parts.shift()) : stream.enqueue(new Uint8Array(9))) }));
  };
  eq([await loadItemImage("A | B", endless), stopped], [{ icon }, true]);
  const answer = (body, status) => loadItemImage("A", async () => new Response(body, { status }));
  eq([await answer("", 200), await answer("", 404), await answer("", 429), await loadItemImage("a\nb", endless), await loadItemImage("A", async () => { throw new Error("offline"); })],
    [{ icon: null }, { icon: null }, null, null, null]);
});
await test("Doppler-Phasen: Nummer und Name", () => {
  eq([withPhase(KD, 415), withPhase(KD, 999), withPhase(KD, undefined), withPhase("AK-47 | Redline (Field-Tested)", 415)], [kd("Ruby"), KD, KD, "AK-47 | Redline (Field-Tested)"]);
  // Dieselbe Nummer heißt je Messer anders, dieselbe Phase hat je Messer eine andere Nummer.
  eq(["★ Butterfly Knife", "★ StatTrak™ Shadow Daggers", "★ Talon Knife", "★ Bayonet"].map((knife) => paintOf(`${knife} | Doppler Phase 2 (Factory New)`)), [618, 618, 853, 419]);
  eq(["★ Bayonet | Gamma Doppler Emerald (Factory New)", "Glock-18 | Gamma Doppler Emerald (Factory New)"].map(paintOf), [568, 1119]);
  eq([marketName(kd("Black Pearl")), marketName(KD), paintOf(KD)], [KD, KD, null]);
  for (const name of [KD, "★ Talon Knife | Doppler (Minimal Wear)", "Glock-18 | Gamma Doppler (Field-Tested)"]) {
    for (const phase of phaseNames(name)) eq([phase, hasPhase(phase), lacksPhase(phase), marketName(phase), withPhase(name, paintOf(phase))], [phase, true, false, name, phase]);
  }
  eq([phaseNames(KD).length, phaseNames("★ Bayonet | Gamma Doppler (Factory New)").length, phaseNames(kd("Ruby")), phaseNames("Fracture Case")], [7, 5, [], []]);
});
await test("Doppler-Phasen: Preise und Verlauf von CSFloat", async () => {
  const rows = [[KD, 415, 900000], [KD, 420, 80000], [KD, 999, 5]].map(([market_hash_name, paint_index, min_price]) => ({ market_hash_name, paint_index, min_price }));
  eq([...await loadPhaseList({ fetchFn: async () => json({ data: rows }) })], [[kd("Ruby"), 900000], [kd("Phase 3"), 80000]]);
  const urls = [];
  const fetchFn = async (url) => (urls.push(decodeURIComponent(url.split("/history/")[1])), json([]));
  await loadSalesHistory(kd("Ruby"), { fetchFn });
  await loadSalesHistory(KD, { fetchFn });
  eq(urls, [`${KD}/graph?paint_index=415`, `${KD}/graph`]);
});
await test("Inventar: Phase, Float und Sticker je Stück", async () => {
  const sticker = `<div><img title="Sticker: Crown (Foil)" src="x"><img title="Charm: Lil' Ava"></div>`;
  const asset = (assetid, classid) => ({ assetid, classid, instanceid: "0", amount: "1" });
  const look = (classid, market_hash_name, icon_url, value) => ({ classid, instanceid: "0", market_hash_name, icon_url, marketable: 1, tags: [], descriptions: value ? [{ value }] : [] });
  const props = (assetid, paint, float) => ({ assetid, asset_properties: [{ propertyid: 1, int_value: "412" }, { propertyid: 2, float_value: float }, ...(paint ? [{ propertyid: 7, int_value: String(paint) }] : [])] });
  const main = { success: 1, assets: [asset("1", "a"), asset("2", "b"), asset("3", "a"), asset("4", "c"), asset("5", "d")],
    descriptions: [look("a", KD, "ruby"), look("b", KD, "p3"), look("c", KD, "neu"), look("d", "AK-47 | Redline (Field-Tested)", "ak", sticker)],
    asset_properties: [props("1", 415, "0.01"), props("2", 420, "0.03"), props("3", 415, "0.02"), props("4", 999, "0.04"), props("5", 282, "0.2")] };
  const fetchFn = async (url) => (/xml=1/.test(url) ? new Response("<steamID64>76561198000000000</steamID64>") : json(/\/730\/2\?/.test(url) ? main : { success: 1 }));
  const { items } = await loadInventory({ fetchFn, pauseMs: 0 });
  eq(items.map((i) => [i.name, i.paint ?? null, i.count, i.pieces.map((p) => p.float)]), [[KD, 415, 2, [0.01, 0.02]], [KD, 420, 1, [0.03]], [KD, 999, 1, [0.04]], ["AK-47 | Redline (Field-Tested)", null, 1, [0.2]]]);
  eq(items[3].pieces[0], { float: 0.2, pattern: 412, attached: ["Sticker | Crown (Foil)", "Charm | Lil' Ava"] });
  eq(namePhases([], items).items.map((i) => [i.name, i.count]), [[kd("Ruby"), 2], [kd("Phase 3"), 1], [KD, 1], ["AK-47 | Redline (Field-Tested)", 1]]);
  // Mit dem ersten Byte verrechnet: Feld 3 und 4 als Zahlen, 415 ist 9f 03.
  const bytes = [0x18, 0x07, 0x20, 0x9f, 0x03, 0x28, 0x01, 1, 2, 3, 4];
  eq([certificatePaint(["5a", ...bytes.map((b) => (b ^ 0x5a).toString(16).padStart(2, "0"))].join("")), certificatePaint("kein Zertifikat"), certificatePaint("")], [415, null, null]);
});

const deal = (kind, day, source, more = {}) => ({ kind, name: KD, time: day * DAY, date: new Date(day * DAY), source, cents: 100, currency: "EUR", eur: 100, ...more });
/** Verlauf aus [Tag, Text, Änderung], älteste zuerst angegeben. */
const past = (stock, ...events) => ({ events: events.map(([day, about, ...items]) => ({ time: day * DAY, about, items: items.map((i) => (Array.isArray(i) ? { name: i[0], change: i[1] } : { name: KD, change: i })) })).reverse(),
  looks: { [KD]: { icon: "alt", color: "eb4b4b", sellable: true } }, older: null, stock: { at: 1000 * DAY, items: stock } });
const TRADE = "You traded with •", MARKET = "You purchased an item on the Community Market";
const names = (list) => list.map((one) => one.name);
const mapCounts = (list) => Object.fromEntries(list.map((one) => [one.name, one.count]));
/** Wie `rebuild` in dashboard.js. */
function phased(entries, items, history) {
  const known = namePhases(entries, items);
  return guessPhases(known.entries, known.items, history);
}

await test("Unsicherer Gewinn: eine erschlossene Phase ist erkennbar und wird kein Bestwert", () => {
  const day = today() - 40;
  const buy = (name, eur, more = {}) => ({ ...deal("purchase", day, "market"), name, eur, ...more });
  const entries = [buy(kd("Ruby"), 88000, { guessed: true }), buy(kd("Phase 2"), 20000), buy(AK, 1000), buy("AWP | Asiimov (Field-Tested)", 9000), buy(KD, 100)];
  const items = [{ name: kd("Ruby"), count: 1 }, { name: kd("Phase 2"), count: 1 }, { name: AK, count: 1 }, { name: "AWP | Asiimov (Field-Tested)", count: 1 }, { name: KD, count: 1 }];
  const cents = { [kd("Ruby")]: 900000, [kd("Phase 2")]: 21000, [AK]: 1500, "AWP | Asiimov (Field-Tested)": 8000, [KD]: 5 };
  const prices = Object.fromEntries(Object.entries(cents).map(([name, price]) => [name, { d: [today()], c: [price] }]));
  const skins = buildSkins(entries, items);
  const lotOf = (name, list = skins) => list.find((s) => s.name === name).lots[0];
  const unsure = (name, list, series = prices[name]) => gainToday(lotOf(name, list), series).unsure;
  eq([unsure(kd("Ruby")), unsure(kd("Phase 2")), unsure(AK), unsure(KD)], [true, false, false, true]);
  // Auch ein Preis für alle Phasen und ein Stück mit vermuteter Phase machen das Ergebnis unsicher.
  eq([unsure(kd("Phase 2"), skins, { ...prices[kd("Phase 2")], general: true }), isPriceUnsure(lotOf(AK).skin, prices[AK]), gainToday(lotOf(AK), undefined)], [true, false, null]);
  eq(unsure(kd("Phase 2"), buildSkins(entries, items.map((i) => ({ ...i, guessed: i.name === kd("Phase 2") })))), true);
  const review = reviewYear({ entries, cash: [], skins, crafts: [], prices, priceNow: (name) => cents[name] ?? null, year: entries[0].date.getFullYear() });
  eq([review.best.skin.name, review.worst.skin.name, review.unsure], [kd("Phase 2"), "AWP | Asiimov (Field-Tested)", 2]);
  // Ein einzelner Kauf und Verkauf ohne genannte Phase gehören sicher zusammen, bei zweien nicht mehr.
  const sale = { ...deal("sale", day + 9, "market"), name: KD, eur: 300 };
  const sold = (...list) => buildSkins(list, []).find((s) => s.name === KD).lots.find((l) => l.status === "sold");
  eq([gainToday(sold(buy(KD, 100), sale)).unsure, gainToday(sold(buy(KD, 100), buy(KD, 900), sale)).unsure], [false, true]);
});
await test("Doppler-Phasen: Kauf, Bestand und Verkauf gehören zusammen", () => {
  const items = [{ name: KD, paint: 420, icon: "p3", count: 1 }];
  const history = past(items, [10, TRADE, 1], [17, "Traded", 1], [20, MARKET, 1], [30, TRADE, -1]);
  const entries = [deal("purchase", 9, "csfloat", { paint: 415, icon: "ruby" }), deal("purchase", 20, "market", { icon: "p3" }), deal("sale", 29, "csfloat", { paint: 415, icon: "ruby" })];
  const got = phased(entries, items, history);
  eq(names(got.entries), [kd("Ruby"), kd("Phase 3"), kd("Ruby")]);
  eq([mapCounts(got.items), got.entries.some((e) => e.guessed), [...got.history.unsure]], [{ [kd("Phase 3")]: 1 }, false, []]);
  // Der doppelte Eintrag am Ende des Handelsschutzes heißt wie der Trade und zählt weiter nicht.
  eq(got.history.events.map((e) => names(e.items)), [[kd("Ruby")], [kd("Phase 3")], [kd("Ruby")], [kd("Ruby")]]);
  eq(realEvents(got.history.events).events.map((e) => e.items.length), [1, 1, 0, 1]);
  eq(Object.keys(got.history.looks).sort(), [kd("Phase 3"), kd("Ruby")]);
  const skins = buildSkins(got.entries, got.items, {}, {}, got.history);
  eq(skins.map((s) => [s.name, s.icon, s.lots.map((l) => [l.status, l.count])]), [[kd("Phase 3"), "p3", [["owned", 1]]], [kd("Ruby"), "ruby", [["sold", 1]]]]);
  const old = buildPast(got.history, {}, skins);
  eq([15, 25, 35].map((day) => [...stockOn([day], old.counts, old.events)[0].stock.keys()].sort()), [[kd("Ruby")], [kd("Phase 3"), kd("Ruby")], [kd("Phase 3")]]);
});
await test("Doppler-Phasen: was sich nur erschließen lässt, ist gekennzeichnet", () => {
  // Zwei Kisteninhalte, zwei Phasen im Bestand: Welcher zuerst kam, weiß niemand.
  const items = [{ name: KD, paint: 415, icon: "r", count: 1 }, { name: KD, paint: 420, icon: "p", count: 1 }];
  const history = past(items, [10, "Unlocked a container", 1, ["Chroma Case", -1]], [20, "Unlocked a container", 1, ["Chroma Case", -1]]);
  const got = phased([], items, history);
  eq(got.history.unsure.size, 2);
  const skins = buildSkins(got.entries, got.items, {}, {}, got.history);
  eq(skins.filter((s) => hasPhase(s.name)).map((s) => [s.owned, s.lots.length, s.got.map((p) => p.kind)]), [[1, 1, ["unclear"]], [1, 1, ["unclear"]]]);
  // Bei den Kisten steht dann keine Phase, sonst zählte vielleicht ein Ruby als Inhalt der falschen.
  eq(traceCrafts(got.history, skins, []).map((c) => names(c.results)), [[KD], [KD]]);
  // Mit nur einer Kiste ist es eindeutig.
  const one = phased([], [items[0]], past([items[0]], [10, "Unlocked a container", 1, ["Chroma Case", -1]]));
  eq(traceCrafts(one.history, buildSkins([], one.items, {}, {}, one.history), []).map((c) => names(c.results)), [[kd("Ruby")]]);
  // Zwei Marktkäufe ohne passendes Bild sind geraten, das Bild einer anderen Phase schließt sie aus.
  const long = (end) => `${"x".repeat(30)}${end}`;
  const buy = (day, icon) => deal("purchase", day, "market", { icon });
  const two = [{ name: KD, paint: 415, icon: long("r"), count: 1 }, { name: KD, paint: 420, icon: long("p"), count: 1 }];
  eq(phased([buy(1, "alt1"), buy(2, "alt2")], two, null).entries.map((e) => Boolean(e.guessed)), [true, true]);
  eq(phased([buy(1, long("p")), buy(2, long("r"))], two, null).entries.map((e) => [e.name, Boolean(e.guessed)]), [[kd("Phase 3"), false], [kd("Ruby"), false]]);
});
await test("Doppler-Phasen: Unbekanntes und alte Daten bleiben ohne Phase", () => {
  const plain = [{ name: KD, icon: "p", count: 2 }];
  const history = past(plain, [10, TRADE, 1], [20, TRADE, 1]);
  const old = phased([deal("purchase", 9, "csfloat")], plain, history);
  eq([names(old.entries), mapCounts(old.items), old.history === history], [[KD], { [KD]: 2 }, true]);
  // Eine Lackierung, die es bei Dopplern noch nicht gab, bekommt nie die Phase eines anderen Stücks.
  const got = phased([deal("purchase", 9, "csfloat", { paint: 415 }), deal("purchase", 19, "csfloat", { paint: 999 })], [{ name: KD, paint: 999, icon: "neu", count: 1 }], null);
  eq([names(got.entries), mapCounts(got.items)], [[kd("Ruby"), KD], { [KD]: 1 }]);
  // Inventar noch im alten Format, der Kauf nennt die Phase schon. Jedes Stück zählt weiter einmal.
  const mixed = phased([deal("purchase", 9, "csfloat", { paint: 415 })], plain, history);
  eq([mapCounts(mixed.items), mapCounts(mixed.history.stock.items)], [{ [KD]: 1, [kd("Ruby")]: 1 }, { [KD]: 1, [kd("Ruby")]: 1 }]);
  const skins = buildSkins(mixed.entries, mixed.items, {}, {}, mixed.history);
  eq(skins.reduce((n, s) => n + s.owned, 0), 2);
  eq([phased([], null, null).items, phased([], [], undefined).entries], [null, []]);
});
await test("Doppler-Phasen: Zufällige Verläufe zählen jedes Stück genau einmal", () => {
  let seed = 11;
  const random = (n) => (seed = (seed * 16807) % 2147483647) % n;
  const paints = [415, 418, 419, 420];
  for (let round = 0; round < 300; round++) {
    const held = [], events = [], entries = [];
    for (let day = 1; day < 16; day += 1 + random(3)) {
      if (held.length && random(3) === 0) {
        const paint = held.splice(random(held.length), 1)[0];
        const market = random(2);
        entries.push(deal("sale", day, market ? "market" : "csfloat", market ? {} : { paint }));
        events.push([day, market ? "You sold an item on the Community Market" : TRADE, -1]);
      } else {
        const paint = paints[random(4)], way = random(3);
        held.push(paint);
        if (way < 2) entries.push(deal("purchase", day, way ? "market" : "csfloat", way ? {} : { paint }));
        events.push([day, [TRADE, MARKET, "Unlocked a container"][way], 1]);
        if (!way) events.push([day + 7.5, "Traded", 1]);
      }
    }
    events.sort((a, b) => a[0] - b[0]);
    const items = paints.map((paint) => ({ name: KD, paint, icon: `i${paint}`, count: held.filter((p) => p === paint).length })).filter((i) => i.count);
    const history = past(items, ...events);
    const got = phased(entries, items, history);
    const sum = (list) => list.reduce((n, i) => n + i.count, 0);
    eq([sum(got.items), got.entries.length], [held.length, entries.length]);
    // Was feststeht, bleibt, und an jedem Tag sind es so viele Stücke wie ohne Phasen.
    entries.forEach((e, i) => e.paint && eq(got.entries[i].name, withPhase(KD, e.paint)));
    const total = (h, list, bought) => {
      const p = buildPast(h, {}, buildSkins(bought, list, {}, {}, h));
      return p && stockOn([5, 8, 12, 30], p.counts, p.events).map(({ stock }) => [...stock.values()].reduce((a, b) => a + b, 0));
    };
    const bare = [{ name: KD, count: held.length }].filter((i) => i.count);
    eq([round, total(got.history, got.items, got.entries)], [round, total({ ...history, stock: { ...history.stock, items: bare } }, bare, entries)]);
  }
});
await test("Doppler-Phasen: Angebote aller Phasen nur, wenn es Doppler gibt", async () => {
  const urls = [];
  const fetchFn = async (url) => {
    urls.push(url);
    if (/doppler/.test(url)) return json({ data: [{ market_hash_name: KD, paint_index: 415, min_price: 900 }, { market_hash_name: "★ Bayonet | Doppler (Factory New)", paint_index: 415, min_price: 700 }] });
    if (/price-list/.test(url)) return json([{ market_hash_name: KD, min_price: 300 }, { market_hash_name: "A", min_price: 5 }]);
    return json({}, 500);
  };
  const load = (names, previous = null) => syncInventory(previous, names, { fetchFn, pauseMs: 0 });
  eq((await load(["A"])).floatPrices, { A: 5 });
  eq(urls.some((url) => /doppler/.test(url)), false);
  // Ein eigener Eintrag mit Phase fragt nach demselben Messer.
  eq((await load([kd("Ruby"), "A"])).floatPrices, { [KD]: 300, A: 5, [kd("Ruby")]: 900 });
  const broken = await syncInventory({ items: [], floatPrices: { [KD]: 1, [kd("Ruby")]: 2 } }, [KD], { fetchFn: async (url) => (/price-list$/.test(url) ? fetchFn(url) : json({}, 500)), pauseMs: 0 });
  eq(broken.floatPrices, { [KD]: 300, [kd("Ruby")]: 2 });
});
await test("Sicherung: Phase, Float und Sticker kommen mit, Unsinn nicht", () => {
  const data = (piece, item = {}) => packBackup({ ledger: { csfloat: { entries: [{ name: KD, kind: "purchase", paint: 415, float: 0.01, icon: "x" }] } },
    inventory: { items: [{ name: KD, count: 1, paint: 415, pieces: [piece], ...item }], floatPrices: { [kd("Ruby")]: 5 } } }, {}, 5);
  eq(parseBackup(data({ float: 0.1, pattern: 3, attached: ["Sticker | A"] }), 5).data.inventory.items[0].pieces[0].attached, ["Sticker | A"]);
  for (const bad of [data({ attached: "x" }), data({ float: "x" }), data({}, { pieces: {} })]) eq((() => { try { parseBackup(bad, 5); return "geladen"; } catch (e) { return e instanceof BackupError; } })(), true);
});
await test("Eigene Einträge: Phase im Namen", () => {
  const known = [KD, "AK-47 | Redline (Field-Tested)"].flatMap((name) => [name, ...phaseNames(name)]);
  eq(nameFinder(known)("karambit doppler ruby factory new"), kd("Ruby"));
  eq(bestNames(known, searcher("karambit ruby"), "karambit ruby"), [kd("Ruby")]);
  const mine = { name: kd("Ruby"), kind: "purchase", currency: "EUR", cents: 100, count: 1 };
  eq([sameDeal(mine, 9 * DAY, [deal("purchase", 9, "market")]), sameDeal(mine, 9 * DAY, [deal("purchase", 9, "market")], () => true)?.name], [null, KD]);
});
/** Kurs 100, ab Tag 10 dann 200, ab Tag 20 wieder 100. */
const etfPrice = (day) => (day >= 10 && day < 20 ? 200 : 100);
const at = (day) => new Date(day * DAY + 36e5);
await test("ETF-Vergleich: Einzahlungen und Auszahlungen an ihrem Tag", () => {
  // 100 € bei Kurs 100 sind 1 Anteil, 100 € bei Kurs 200 ein halber. Tag 12: 1,5 × 200 = 300 €.
  // 200 € heraus verkaufen einen Anteil, der halbe übrige ist an Tag 20 noch 50 € wert.
  const flows = [{ day: 0, cents: 10000 }, { day: 10, cents: 10000 }, { day: 15, cents: -20000 }];
  eq(investedLike(flows, etfPrice, [5, 12, 16, 20]), [[10000, 0], [30000, 0], [10000, 0], [5000, 0]].map(([etf, extra]) => ({ etf, extra })));
});
await test("ETF-Vergleich: Bestand fällt nie unter null", () => {
  // Aus 100 € wurden 200 €. Von 500 € Auszahlung fehlen dem ETF also 300 €. Die nächsten 50 € kaufen neu.
  const flows = [{ day: 0, cents: 10000 }, { day: 12, cents: -50000 }, { day: 21, cents: 5000 }];
  eq(investedLike(flows, etfPrice, [12, 21]), [{ etf: 0, extra: 30000 }, { etf: 5000, extra: 30000 }]);
  eq(investedLike([{ day: 0, cents: -700 }], etfPrice, [0]), [{ etf: 0, extra: 700 }]);
});
await test("ETF-Vergleich: eigenes Geld wie bei den Ausgaben", () => {
  const e = (source, kind, day, eur) => ({ source, kind, date: at(day), eur, cents: eur, currency: source === "csfloat" ? "USD" : "EUR" });
  const entries = [e("market", "purchase", 3, 1000), e("market", "sale", 3, 400), e("shop", "purchase", 1, 235), e("shop", "refund", 5, 235), e("manual", "purchase", 5, 700),
    e("csfloat", "purchase", 4, 900), e("csfloat", "sale", 6, 500), { ...e("market", "purchase", 2, 1), eur: null }];
  const cash = [{ date: at(2), eur: 2000 }, { date: at(7), eur: -300 }, { date: null, eur: null }];
  const flows = ownFlows(entries, cash);
  eq(flows.map((f) => [f.day, f.cents]), [[1, 235], [2, 2000], [3, 600], [5, 465], [7, -300]]);
  eq(flows.reduce((sum, f) => sum + f.cents, 0), analyze(entries, "all", at(8), cash).totalOwn);
  // CSFloat-Konto: 2000 ein, 900 für einen Kauf, 500 aus einem Verkauf, 300 ausgezahlt.
  const moves = floatMoves(entries, [{ time: 2 * DAY, cents: 2000 }, { time: 7 * DAY, cents: -300 }, { time: null, cents: 5 }]);
  eq(balances(moves, [1, 2, 4, 6, 7]), [0, 2000, 1100, 1600, 1300]);
  eq(balances([{ day: 1, cents: -5 }], [1]), [0]);
});
await test("ETF-Vergleich: Monatsenden, Abstand und Pause zwischen Abrufen", () => {
  const day = (text) => Date.parse(text) / DAY;
  eq(monthEnds(day("2023-12-20"), day("2024-02-10")).map((m) => [m.day - day("2023-12-31"), m.year, m.month]), [[0, 2023, 11], [31, 2024, 0], [41, 2024, 1]]);
  eq(monthEnds(day("2024-02-10"), day("2024-02-10")).length, 1);
  eq([verdict(11000, 10000), verdict(11200, 10000), verdict(8900, 10000), verdict(0, 0)], ["same", "skins", "etf", "same"]);
  const now = 1e12;
  eq([null, { tried: now - 23 * 36e5, d: [1] }, { tried: now - 24 * 36e5, d: [1] }, { tried: now - 36e5 }, { tried: now - 1000 }].map((saved) => isWorldDue(saved, now)), [true, false, true, true, false]);
});
const LANDS = ["USA", "JPN", "GBR", "CAN", "FRA", "DEU", "AUS", "CHE"];
await test("Welt-ETF: Kurse, Währung, Gewichte und Dividenden", () => {
  const all = (value) => Object.fromEntries(LANDS.map((code) => [code, value]));
  const rate = (usd) => Object.fromEntries(["USD", "JPY", "GBP", "CAD", "AUD", "CHF"].map((c) => [c, c === "USD" ? usd : { "2013-01": 2, "2013-02": 2, "2013-03": 2 }]));
  const dollars = { ...all({ "2013-01": 50, "2013-02": 50 }), USA: { "2013-01": 10, "2013-02": 20 } };
  // Die USA sind 18,7 von 33,5. Verdoppeln sie sich, steigt das Depot um 55,82 %, dazu 2 % Dividende im Jahr.
  const usd = { "2013-01": 1, "2013-02": 1, "2013-03": 0.5 };
  // Im März fehlt die Weltbank. Die OECD-Kurse in Landeswährung sinken überall um 10 %. Die USA bringen das
  // beim halben Dollarkurs verdoppelt in Euro: 2 × 0,9 × 2 = 3,6, die übrigen 14,8 von 33,5 stehen bei 0,9.
  const world = buildWorld(dollars, all({ "2013-02": 100, "2013-03": 90 }), rate(usd));
  const share = 18.7 / 33.5;
  eq(world.d, ["2013-01-15", "2013-02-15", "2013-03-15"].map((t) => Date.parse(t) / DAY));
  [100, 100 * (1 + share) * 1.02 ** (1 / 12), 100 * (3.6 * share + 0.9 * (1 - share)) * 1.02 ** (2 / 12)].forEach((wanted, i) => eq(Math.abs(world.c[i] - wanted) < 0.001, true));
  // Ohne die OECD endet der Verlauf früher, fehlt ein Land ganz, gibt es keinen.
  eq([buildWorld(dollars, {}, rate(usd)).d.length, buildWorld({ ...dollars, CHE: {} }, {}, rate(usd)).d.length], [2, 0]);
});
await test("Welt-ETF: Antworten lesen, Ausfälle verkraften", async () => {
  eq(parseWorldBank([{}, [{ countryiso3code: "", country: { id: "USA" }, date: "2026M08", value: 5 }, { countryiso3code: "JPN", date: "2026M08", value: null }]]), { USA: { "2026-08": 5 } });
  eq(parseTable("\ufeffX,REF_AREA,TIME_PERIOD,OBS_VALUE\r\na,USA,2026-11,224.05\r\na,USA,2026-12,", "REF_AREA"), { USA: { "2026-11": 224.05 } });
  const months = Array.from({ length: 14 }, (_, i) => `${2013 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`);
  const urls = [];
  const fetchFn = (broken) => async (url) => {
    urls.push(url);
    if (url.includes(broken)) return json({}, 500);
    if (url.includes("worldbank")) return json([{}, LANDS.flatMap((code) => months.map((m) => ({ countryiso3code: code, date: m.replace("-", "M"), value: 10 })))]);
    if (url.includes("ecb")) return new Response(["CURRENCY,TIME_PERIOD,OBS_VALUE", ...["USD", "JPY", "GBP", "CAD", "AUD", "CHF"].flatMap((c) => [...months, "2014-03"].map((m) => `${c},${m},1`))].join("\n"));
    return new Response(["REF_AREA,TIME_PERIOD,OBS_VALUE", ...LANDS.flatMap((code) => [`${code},2014-02,100`, `${code},2014-03,100`])].join("\n"));
  };
  const load = (broken) => loadWorld(fetchFn(broken), { retryMs: 0 });
  eq((await load("nichts")).d.length, 15);
  eq(urls[2].includes("startPeriod=2014-02"), true);
  eq((await load("oecd")).d.length, 14);
  // Der Verlauf mit der OECD bleibt dann stehen.
  eq([keepWorld({ d: [1, 2] }, { d: [1] }), keepWorld({ d: [1] }, { d: [1, 2] }), keepWorld(null, { d: [1] }), keepWorld({ d: [1] }, null)].map((w) => w.d.length), [2, 2, 1, 1]);
  const { error } = console;
  console.error = () => {};
  eq([await load("worldbank"), await load("ecb")], [null, null]);
  console.error = error;
});
await test("Übersetzungen: gleiche Platzhalter, alle Mehrzahlformen", () => {
  const marks = (text) => [...text.matchAll(/\{\d\}/g)].map(([mark]) => mark).sort().join();
  const wrong = Object.entries(TEXTS).filter(([key, all]) => all.length !== 3 || all.some((text, i) =>
    (Array.isArray(text) && text.length !== (i ? 3 : 2)) || [text].flat().some((form) => !form || marks(form) !== marks(key))));
  eq(wrong.map(([key]) => key), []);
});
await test("Sprachen: Mehrzahl, Preise und CSV", async () => {
  // Die Sprache steht fest, sobald i18n.js geladen ist. Jede bekommt deshalb eine eigene Seite.
  const inLanguage = (code) => new Promise((done, fail) => {
    const frame = document.createElement("iframe");
    frame.srcdoc = `<base href="${document.baseURI}">${document.querySelector("script[type=importmap]").outerHTML}
      <script>globalThis.skinledgerLanguage = "${code}";</` + `script><script type="module">
        import { plural } from "../extension/lib/i18n.js";
        import { parsePrice } from "../app/ui/alerts.js";
        import { toCsv } from "../extension/lib/ledger.js";
        parent.postMessage([[1, 3, 5].map((n) => plural(n, "Kauf", "Käufe")), ["1,234.50", "35,50", "35.50"].map(parsePrice), toCsv([]).includes(";")], "*");
      </` + `script>`;
    const stop = setTimeout(() => fail(new Error(`${code} antwortet nicht`)), 3000);
    addEventListener("message", ({ data }) => { clearTimeout(stop); frame.remove(); done(data); }, { once: true });
    document.body.append(frame);
  });
  const results = [];
  for (const code of ["de", "en", "ru", "pl"]) results.push(await inLanguage(code));
  eq(results, [
    [["1 Kauf", "3 Käufe", "5 Käufe"], [null, 3550, 3550], true],
    [["1 purchase", "3 purchases", "5 purchases"], [123450, 3550, 3550], false],
    [["1 покупка", "3 покупки", "5 покупок"], [null, 3550, 3550], true],
    [["1 zakup", "3 zakupy", "5 zakupów"], [null, 3550, 3550], true],
  ]);
});
await test("Versionen: Programm überall gleich, Erweiterung nie neuer", () => eq([lock.version, lock.packages[""].version, compareVersions(manifest.version, program.version) <= 0], [program.version, program.version, true]));

lines.push(failed ?`${failed} FEHLGESCHLAGEN` : `ALLE ${lines.length} BESTANDEN`);
document.getElementById("out").textContent = lines.join("\n");
document.title = failed ? "FEHLER" : "BESTANDEN";
