/**
 * Antworten offizieller Schnittstellen, deren Felder der Marktplatz selbst beschreibt (geprüft am 27.12.2026):
 * - Skinport `GET /v1/account/transactions`: https://docs.skinport.com/account/transactions
 * - Waxpeer `POST /v2/my-history`: https://docs.waxpeer.com/api/user/my-history-v2.md und https://api.waxpeer.com/docs
 * - DMarket `GET /marketplace-api/v1/user-offers/closed` und `…/user-targets/closed`: https://docs.dmarket.com/v1/swagger.html
 *
 * Jeder Leser liefert { deals, dropped } wie convertTable in import-rows.js. `row` ist die Nummer, unter
 * der der Marktplatz das Geschäft führt. Daran erkennt der Import es später wieder.
 */
import { localDay } from "./lib/import-values.js";
import { phaseNames, withPhase } from "./lib/phases.js";

const isList = Array.isArray;
/** Wer mehrere Seiten abruft, darf ihre Antworten als Liste in eine Datei legen. */
const pages = (data) => (isList(data) ? data : [data]);
const cents = (value) => (typeof value === "number" && Number.isFinite(value) ? Math.round(value * 100) : null);
const when = (value) => {
  const time = typeof value === "string" && value ? Date.parse(value) : NaN;
  return Number.isNaN(time) ? { day: "", time: null } : { day: localDay(time), time };
};

/** Teilt einen Betrag nach Anteilen auf ganze Cent auf, ohne dass etwas übrig bleibt. */
export function splitCents(total, parts) {
  const sum = parts.reduce((a, b) => a + b, 0);
  let [given, reached] = [0, 0];
  return parts.map((part) => {
    reached += part;
    const share = Math.round((total * reached) / sum) - given;
    given += share;
    return share;
  });
}

function skinport(data) {
  const all = pages(data).flatMap((page) => (isList(page?.data) ? page.data : [page]));
  const [deals, dropped] = [[], []];
  // Eine Erstattung ändert den ursprünglichen Kauf oder Verkauf nicht, sie nennt nur dieselbe sale_id.
  const undone = new Map();
  for (const t of all) {
    if (!["refund", "reversal"].includes(t.type)) continue;
    for (const item of t.items ?? []) undone.set(`${t.type === "refund" ? "purchase" : "credit"} ${item.sale_id}`, t.status);
  }
  all.forEach((t, i) => {
    const line = i + 1;
    const items = isList(t.items) ? t.items : [];
    const text = items.map((item) => item.market_hash_name).join(", ") || String(t.type);
    const drop = (reason, bad = false, rows) => dropped.push({ line, text, reason, bad, rows });
    if (!["purchase", "credit"].includes(t.type)) {
      if (t.type === "refund" || t.type === "reversal") {
        const rows = items.map((item) => `skinport ${t.type === "refund" ? "purchase" : "credit"} ${item.sale_id}`);
        const missing = items.some((item) => !all.some((o) => o.type === (t.type === "refund" ? "purchase" : "credit") && o.items?.some((x) => x.sale_id === item.sale_id)));
        return drop(missing ? "Erstattung zu einem Geschäft, das nicht in dieser Datei steht" : "Erstattung", missing, rows);
      }
      return drop(`Art „${t.type}“ ist kein Kauf oder Verkauf`);
    }
    if (t.status !== "complete") return drop(`Nicht abgeschlossen („${t.status}“)`);
    const amounts = items.map((item) => cents(item.amount));
    const total = cents(t.amount);
    // `amount` ist beim Verkauf der Preis vor der Gebühr.
    const fee = t.type === "credit" ? cents(t.fee ?? 0) : 0;
    if (!items.length || total === null || fee === null || amounts.some((a) => !(a > 0))) return drop("Artikel oder Betrag fehlt", true);
    if (items.some((item) => item.currency !== t.currency)) return drop("Mehrere Währungen in einem Geschäft", true);
    const shares = splitCents(total - fee, amounts);
    items.forEach((item, n) => {
      const row = `skinport ${t.type} ${item.sale_id}`;
      const back = undone.get(`${t.type} ${item.sale_id}`);
      if (back) return dropped.push({ line, text: item.market_hash_name, reason: back === "complete" ? "Wurde erstattet" : `Erstattung läuft („${back}“)`, bad: false });
      deals.push({ line, row, kind: t.type === "credit" ? "sale" : "purchase", name: withPhase(String(item.market_hash_name ?? ""), item.finish), count: 1, cents: shares[n], currency: t.currency, ...when(t.created_at) });
    });
  });
  return { deals, dropped };
}

function waxpeer(data) {
  const [deals, dropped] = [[], []];
  pages(data).flatMap((page) => page.data.trades).forEach((t, i) => {
    const line = i + 1;
    const row = `waxpeer ${t.id}`;
    const drop = (reason, bad = false, rows) => dropped.push({ line, text: String(t.name ?? t.id), reason, bad, rows });
    if (t.game && t.game !== "csgo") return drop(`Anderes Spiel („${t.game}“)`);
    if (t.status === 6) return drop("Abgebrochen oder erstattet", false, [row]);
    if (t.status !== 5) return drop("Noch nicht abgeschlossen");
    if (t.action !== "buy" && t.action !== "sell") return drop(`Art „${t.action}“ ist kein Kauf oder Verkauf`, true);
    // 1000 sind ein US-Dollar. Beim Kauf ist `price` das Bezahlte, beim Verkauf `give_amount` das Bekommene.
    const amount = t.action === "buy" ? t.price : t.give_amount;
    if (!Number.isFinite(amount)) return drop("Betrag fehlt", true);
    const name = String(t.name ?? "");
    deals.push({ line, row, kind: t.action === "buy" ? "purchase" : "sale", name: phaseNames(name).find((n) => n.includes(` ${t.phase} (`)) ?? name, count: 1, cents: Math.round(amount / 10), currency: "USD", ...when(t.date) });
  });
  const moves = pages(data).flatMap((page) => page.data.transactions ?? []);
  for (const move of moves) dropped.push({ line: null, text: String(move.type ?? "Zahlung"), reason: "Ein- oder Auszahlung", bad: false });
  return { deals, dropped };
}

function dmarket(data) {
  const [deals, dropped] = [[], []];
  pages(data).flatMap((page) => page.Trades).forEach((t, i) => {
    const line = i + 1;
    // Verkäufe haben `OfferClosedAt`, Käufe über ein Kaufgebot `ClosedAt`.
    const sale = t.OfferClosedAt !== undefined;
    const row = `dmarket ${sale ? "sale" : "purchase"} ${t.OfferID || t.TargetID} ${t.AssetID}`;
    const drop = (reason, bad = false, rows) => dropped.push({ line, text: String(t.Title ?? row), reason, bad, rows });
    if (t.Status === "reverted") return drop("Rückgängig gemacht", false, [row]);
    if (t.Status !== "successful") return drop(`Noch nicht abgeschlossen („${t.Status}“)`);
    if (String(t.Amount ?? 1) !== "1") return drop("Mehrere Stück: DMarket sagt nicht, ob der Preis für eines oder alle gilt", true);
    const [price, fee] = [cents(t.Price?.Amount), sale ? cents(t.Fee?.Amount?.Amount) : 0];
    if (price === null) return drop("Betrag fehlt", true);
    if (fee === null) return drop("Verkaufsgebühr fehlt", true);
    if (sale && t.Fee.Amount.Currency !== t.Price.Currency) return drop("Preis und Gebühr in verschiedenen Währungen", true);
    const seconds = Number(sale ? t.OfferClosedAt : t.ClosedAt);
    const time = seconds > 0 ? seconds * 1000 : null;
    deals.push({ line, row, kind: sale ? "sale" : "purchase", name: String(t.Title ?? ""), count: 1, cents: price - fee, currency: String(t.Price.Currency), day: time ? localDay(time) : "", time });
  });
  return { deals, dropped };
}

const FORMATS = [
  {
    place: "Skinport", label: "Transaktionen aus der Schnittstelle von Skinport", read: skinport,
    test: (data) => {
      const first = pages(data).flatMap((page) => (isList(page?.data) ? page.data : [page]));
      return first.length > 0 && first.every((t) => t && ["id", "type", "status", "amount", "currency", "items", "created_at"].every((key) => key in Object(t)));
    },
  },
  {
    place: "Waxpeer", label: "Verlauf aus der Schnittstelle von Waxpeer", read: waxpeer,
    test: (data) => pages(data).length > 0 && pages(data).every((page) => isList(page?.data?.trades) && page.data.trades.every((t) => ["action", "price", "give_amount", "status"].every((key) => key in Object(t)))),
  },
  {
    place: "DMarket", label: "Abgeschlossene Geschäfte aus der Schnittstelle von DMarket", read: dmarket,
    test: (data) => pages(data).length > 0 && pages(data).every((page) => isList(page?.Trades) && page.Trades.every((t) => ["Title", "Price", "Status"].every((key) => key in Object(t)))),
  },
];

/** Bekanntes Format zu einer JSON-Datei oder null. */
export const formatOf = (data) => FORMATS.find((format) => format.test(data)) ?? null;
