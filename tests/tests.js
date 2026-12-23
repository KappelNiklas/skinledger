// Läuft im Browser gegen erfundene Daten, ohne Netz und ohne Konto. Start: siehe README.
import { deepFind, describeShape, parseMoney, parseSteamDate, toDate } from "../extension/lib/util.js";
import { loadMarketHistory, normalizeMarketItem } from "../extension/lib/steam-market.js";
import { loadStoreHistory, normalizeStoreRow } from "../extension/lib/steam-store.js";
import { applySaleProceeds, cashMovements, loadTrades, normalizeTrade, unknownTypes } from "../extension/lib/csfloat.js";
import { compact, isStale, loadPrice, priceAt, smooth } from "../extension/lib/prices.js";
import { buildSkins, changeOf, inventorySeries, paidFor, sampleDays } from "../extension/lib/portfolio.js";
import { loadRates, parseRates, rateOn } from "../extension/lib/rates.js";
import { analyze, syncInventory, syncSource, toCash, toCsv, toEntries } from "../extension/lib/ledger.js";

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
  eq(applySaleProceeds(sales, tx).map((s) => [s.cents, s.feeCents ?? null, !!s.gross]), [[980, 20, false], [1000, null, true]]);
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
const at = (day) => ({ time: (day * DAY) / 1000, price_median: 0, purchases: 1 });
await test("Preisverlauf: neu täglich, alt wöchentlich, Ausreißer geglättet", () => {
  const now = 20000 * DAY;
  const daily = compact([{ ...at(19999), price_median: 1 }, { ...at(19999), price_median: 3 }, { ...at(19999), price_median: 2 }, { ...at(20000), price_median: 5 }], now);
  eq(daily, { d: [19999, 20000], c: [200, 500] });
  const old = compact(Array.from({ length: 70 }, (_, i) => ({ ...at(7 * 1000 + i), price_median: 1 })), now);
  eq(old.d.length, 10);
  eq(smooth({ d: [1, 2, 3, 4, 5], c: [10, 10, 900, 10, 12] }).c, [10, 10, 10, 12, 12]);
  eq(smooth({ d: [1, 2], c: [10, 20] }).c, [10, 20]);
  eq(smooth({ d: [0, 30, 60, 90, 120, 150, 180], c: [100, 100, 40, 99, 1, 100, 100] }).c, [99, 99, 99, 99, 99, 99, 99]);
});
await test("Preis an einem Tag", () => {
  const s = { d: [10, 20, 30], c: [1, 2, 3] };
  eq([5, 10, 19, 20, 99].map((d) => priceAt(s, d)), [1, 1, 1.9, 2, 3]);
  eq([priceAt(undefined, 1), priceAt({ d: [], c: [] }, 1)], [null, null]);
});
await test("Preisabruf: kein Verlauf, fremde Währung", async () => {
  const load = (data) => loadPrice("X", { fetchFn: async () => json({ data }), now: 20000 * DAY });
  eq(await load(null), { at: 20000 * DAY, d: [], c: [] });
  eq((await load({ ecurrency: 3, prices: [{ ...at(19990), price_median: 1.5 }] })).c, [150]);
  eq(/nicht in Euro/.test((await load({ ecurrency: 1, prices: [at(1)] }).catch((e) => e)).message), true);
  eq([isStale(undefined), isStale({ at: 0, d: [1] }, 19 * 36e5), isStale({ at: 0, d: [1] }, 21 * 36e5), isStale({ at: 0, d: [] }, 21 * 36e5)], [true, false, true, false]);
});

const invPage = (assets, more) => ({ success: 1, assets: assets.map(([assetid, classid]) => ({ assetid, classid, instanceid: "0", amount: "1" })), ...(more ? { more_items: 1, last_assetid: more } : {}),
  descriptions: [{ classid: "a", instanceid: "0", market_hash_name: "Case", icon_url: "i", marketable: 1 }, { classid: "m", instanceid: "0", market_hash_name: "Medaille", icon_url: "i", marketable: 0 }] });
const withUrl = (res, url) => Object.defineProperty(res, "url", { value: url });
const steam = (over = {}) => async (url) => {
  const u = new URL(url);
  if (u.pathname === "/my/") return withUrl(new Response("<x/>"), over.login ? "https://steamcommunity.com/login/home/" : "https://steamcommunity.com/profiles/76561190000000001/?xml=1");
  if (u.host === "csfloat.com") return json([{ market_hash_name: "Case", min_price: 50 }, { market_hash_name: "Alt", min_price: 9 }, { market_hash_name: "Egal", min_price: 1 }]);
  if (u.pathname.endsWith("/16")) return over.noProtected ? json(null, 403) : json(invPage([["9", "a"]]));
  return u.searchParams.get("start_assetid") ? json(invPage([["3", "a"], ["4", "m"]])) : json(invPage([["1", "a"], ["2", "a"]], "2"));
};
await test("Inventar: alle Seiten, geschützte Artikel, Medaillen raus", async () => {
  const inv = await syncInventory(null, ["Alt"], { fetchFn: steam(), pauseMs: 0 }, 7);
  eq(inv, { items: [{ name: "Case", icon: "i", count: 4 }], floatPrices: { Alt: 9, Case: 50 }, error: null, protectedMissing: false, syncedAt: 7 });
  eq((await syncInventory(null, [], { fetchFn: steam({ noProtected: true }), pauseMs: 0 })).protectedMissing, true);
});
await test("Inventar: ohne Anmeldung hilft die SteamID von CSFloat, sonst bleibt der alte Stand", async () => {
  eq((await syncInventory(null, [], { fetchFn: steam({ login: true }), pauseMs: 0, fallbackId: "1" })).items.length, 1);
  const kept = await syncInventory({ items: [{ name: "Case", count: 2 }], syncedAt: 3 }, [], { fetchFn: steam({ login: true }), pauseMs: 0 });
  eq([kept.items[0].count, kept.syncedAt, /Nicht bei Steam angemeldet/.test(kept.error)], [2, 3, true]);
});

const trade = (day, kind, eur, name = "X", source = "market") => ({ name, kind, eur, source, time: day * DAY, date: new Date(day * DAY) });
await test("Skins: Käufe, Verkäufe und Bestand zuordnen", () => {
  const skins = buildSkins([
    trade(1, "purchase", 100), trade(2, "purchase", 200), trade(3, "purchase", 300), trade(4, "sale", 150),
    trade(1, "purchase", 5, "Geöffnet"), trade(1, "purchase", 5, "Weg"), trade(2, "sale", 9, "Weg"),
    trade(1, "sale", 9, "Drop"), trade(1, "purchase", 235, "Key", "shop"),
  ], [{ name: "X", icon: "i", count: 1 }, { name: "Geschenk", icon: "g", count: 2 }], { Weg: "w" });
  const by = Object.fromEntries(skins.map((s) => [s.name, s]));
  eq(Object.keys(by).sort(), ["Geschenk", "Geöffnet", "Weg", "X"]);
  eq([by.X.status, by.X.held.map((b) => b.eur), by.X.sold, by.X.gone], ["owned", [300], 1, 1]);
  eq([by["Geöffnet"].status, by.Weg.status, by.Weg.icon, by.Geschenk.held.length], ["gone", "sold", "w", 0]);
  eq(buildSkins([trade(1, "purchase", 5)], null, {})[0].status, "unknown");
});
await test("Preisänderung vergleicht Steam mit Steam, nicht mit dem bezahlten Preis", () => {
  const [skin] = buildSkins([trade(10, "purchase", 70, "X", "csfloat"), trade(20, "purchase", 80, "X", "csfloat")], [{ name: "X", count: 2 }], {});
  const series = { d: [10, 20, 30], c: [100, 200, 300] };
  eq(changeOf(skin, series, null, 30), { from: 10, before: 150, current: 300, diff: 150, ratio: 1 });
  eq(changeOf(skin, series, 10, 30).diff, 100);
  eq(paidFor(skin), 75);
  eq(changeOf({ ...skin, held: [] }, series, null, 30), null);
  eq(changeOf(skin, undefined, 10, 30), null);
});
await test("Inventarwert im Verlauf", () => {
  const prices = { A: { d: [1, 5], c: [10, 20] }, B: { d: [3], c: [100] }, C: { d: [], c: [] } };
  eq(inventorySeries([{ name: "A", count: 2 }, { name: "B", count: 1 }, { name: "C", count: 9 }], prices, [1, 5]), [{ day: 1, value: 120 }, { day: 5, value: 140 }]);
  const days = sampleDays(0, 1000, 100);
  eq([days.at(-1), days.length <= 101, sampleDays(5, 7)], [1000, true, [5, 6, 7]]);
});

lines.push(failed ? `${failed} FEHLGESCHLAGEN` : `ALLE ${lines.length} BESTANDEN`);
document.getElementById("out").textContent = lines.join("\n");
document.title = failed ? "FEHLER" : "BESTANDEN";
