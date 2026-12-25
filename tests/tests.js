// Läuft im Browser gegen erfundene Daten, ohne Netz und ohne Konto. Start: siehe README.
import { deepFind, describeShape, fingerprint, knownFrom, parseMoney, parseSteamDate, pool, request, toDate } from "../extension/lib/util.js";
import { splitName } from "../extension/lib/ui.js";
import { PRICE, resultText } from "../extension/lib/result.js";
import { searcher } from "../extension/lib/search.js";
import { loadMarketHistory, normalizeMarketItem } from "../extension/lib/steam-market.js";
import { loadStoreHistory, normalizeStoreRow } from "../extension/lib/steam-store.js";
import { applySaleProceeds, cashMovements, loadTrades, normalizeTrade, saleProceeds, unknownTypes } from "../extension/lib/csfloat.js";
import { buildSeries, compact, converter, isStale, loadPrice, priceAt, smooth } from "../extension/lib/prices.js";
import { byBox, sumCrafts, traceCrafts, valueCrafts } from "../extension/lib/crafts.js";
import { reviewYear, reviewYears } from "../extension/lib/review.js";
import { allItems, buildSkins, changeOf, gainOf, inventorySeries, sampleDays, totals } from "../extension/lib/portfolio.js";
import { loadRates, parseRates, rateOn } from "../extension/lib/rates.js";
import { analyze, forgetMarks, monthlyFlow, syncHistory, syncInventory, syncRates, syncSource, toCash, toCsv, toEntries } from "../extension/lib/ledger.js";
import { fateBadge, fateText, fatesOf, itemMoves, originText } from "../extension/lib/fate.js";
import { buildPast, endOfDay, realEvents, stockOn } from "../extension/lib/stock.js";
import { loadInventoryHistory, parseClock, readVariable } from "../extension/lib/steam-history.js";
import { historyReport, historyShape } from "../extension/lib/history-report.js";
import { maskText } from "../extension/lib/event-text.js";
import { lookFinder, shopItem, symbolOf } from "../extension/lib/item-look.js";
import { BackupError, FORMAT, backupName, countEntries, hasData, packBackup, parseBackup } from "../app/ui/backup-file.js";
import { CHRISTMAS, PRESETS, STANDARD, contrast, isHex, palette, toHex, toLch } from "../extension/lib/accent.js";
import { checkAlerts, cleanList, describeHits, latestRate, parsePrice, rearmAt, removeAlert, setAlert } from "../app/ui/alerts.js";
import { DEFAULT_DAYS, isDue } from "../app/ui/auto-sync.js";
import { compareVersions, extensionTask } from "../app/ui/extension-version.js";
import { describeUpdate } from "../app/ui/update-text.js";
import manifest from "../extension/manifest.json" with { type: "json" };
import program from "../package.json" with { type: "json" };
import lock from "../package-lock.json" with { type: "json" };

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
  eq([a.spent, a.totalSpent, a.totalEarned, a.purchases, a.sales, a.months], [{ market: 1000, shop: 0, csfloat: 1000 }, 2000, 400, 3, 1, 3]);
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
  eq([a.own, a.totalOwn, a.totalSpent, a.deposits, a.withdrawals], [{ market: 2000, shop: 500, csfloat: 10000 }, 12500, 23500, 1, 0]);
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
  eq((await syncSource("csfloat", undefined, {})).error, "Kein API-Key eingetragen.");
});
await test("CSV: deutsches Format, keine Formeln", () => {
  const entries = toEntries({ market: { entries: [entry(2025, 1, 6, "purchase", 1234, "EUR", '=A1;"x"')] } }, {});
  eq(toCsv(entries).split("\r\n")[1], `06.01.2025;Steam-Markt;Kauf;"'=A1;""x""";12,34;12,34;EUR;`);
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
  eq([state.error, state.entries.length, await same(state)], [null, 250, "bbbsssttxtxtx".replace("ttxtxtx", "txtxtx")]);
  state = await sync(state);
  eq(await same(state), "bstx");
  // Ein Verkauf beginnt und zählt noch nicht.
  seller = [deal(1121, "pending"), ...seller];
  state = await sync(state);
  eq([state.open, state.entries.length, await same(state)], [1, 250, "bstx"]);
  // Er wird fertig: Diese Liste wird ganz geladen, der Erlös kommt aus der neuen Buchung.
  seller = [deal(1122), deal(1121), ...seller.slice(1)];
  tx = [paid(1121), ...tx];
  state = await sync(state);
  eq([state.open, state.entries.length, await same(state)], [0, 252, "bssstx"]);
  eq(state.entries.find((e) => e.name === "Item 1122").gross, true);
  // Kommt die Buchung erst später, wird der Betrag nachgetragen.
  tx = [paid(1122), ...tx];
  state = await sync(state);
  eq([state.entries.find((e) => e.name === "Item 1122").cents, await same(state)], [2022, "bstx"]);
  // Ein offener Trade, der hinter 60 neueren liegt, darf nicht aus dem Blick geraten.
  buyer = [...down(300, 60, (i) => deal(i)), deal(131, "pending"), ...buyer];
  state = await sync(state);
  buyer = buyer.map((t) => (t.id === "t131" ? deal(131) : t));
  state = await sync(state);
  eq([state.open, state.entries.some((e) => e.name === "Item 131")], [0, true]);
  await same(state);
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
  schema: 5, mode: "both", entriesView: "tiles", alerts: { list: [], background: true, checkedAt: null, offers: { A: 12 }, rates: {} }, "float:AK-47 | Redline (Field-Tested)": { at: 1.7e12, offer: null, d: [20000], c: [12.5] }, spaeter: { neu: true },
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
  eq([countEntries(SAVED), hasData(SAVED), hasData({}), hasData({ ledger: { market: { entries: [] } }, mode: "both" })], [2, true, false, false]);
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
  ];
  eq(changes.map(altered), changes.map(() => "beschädigt"));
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
await test("Versionen: Programm überall gleich, Erweiterung nie neuer", () => eq([lock.version, lock.packages[""].version, compareVersions(manifest.version, program.version) <= 0], [program.version, program.version, true]));

lines.push(failed ?`${failed} FEHLGESCHLAGEN` : `ALLE ${lines.length} BESTANDEN`);
document.getElementById("out").textContent = lines.join("\n");
document.title = failed ? "FEHLER" : "BESTANDEN";
