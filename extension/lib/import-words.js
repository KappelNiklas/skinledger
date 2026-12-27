/** Wörter, an denen Spalten, Art, Status und Währung zu erkennen sind, deutsch, englisch und chinesisch (BUFF163). Für Dateien und Webseiten. */

/** "createdAt", "market_hash_name", "Betrag (EUR)" -> Kleinbuchstaben mit Leerzeichen, ohne Zusatz in Klammern. */
export const plainHeading = (text) => text.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[([（].*?[)\]）]/g, " ").replace(/[_.\-/:]+/g, " ").replace(/\s+/g, " ").trim().toLowerCase();

/** Je Feld die Überschriften, die besten zuerst. */
export const HEADINGS = {
  name: [/^market hash name$/, /^(artikel(name|bezeichnung)?|item( name| title)?|skin( ?name)?|gegenstand|produkt(name)?|product( name)?|饰品(名称)?|商品(名称)?|物品(名称)?)$/, /^(name|title|titel|bezeichnung|名称)$/, /\b(item|artikel|skin|product|produkt)\b.*\bname\b/, /^(beschreibung|description)$/],
  date: [/^(datum|date|tag|day|zeitpunkt|datum uhrzeit|date time|日期|时间)$/, /^(transaktions|transaction |trade |order |bestell)(datum|date|zeit|time)$/, /^((ver)?kauf(s)?datum|(ver|ge)kauft am|(purchased?|sale|sold|bought|buy|sell)( date| time| at| on))$/, /^(created|completed|closed|finished|erstellt|abgeschlossen)( at| on| am| date| time)?$/, /^(uhr)?zeit$|^time(stamp)?$/, /交易时间|成交时间|购买时间/],
  amount: [/^originalbetrag$/, /^(gesamt(betrag|preis|summe)?|total( price| amount| cost| paid)?|summe|总价)$/, /^(betrag|amount|bezahlt|paid|you paid|成交价|金额)( [a-z]{3}| €| \$)?$/, /^((ver)?kaufs?preis|(einzel|stück)preis|preis|price|kosten|cost|(unit|item|purchase|sale|sell|buy|sold|bought) price|(preis|price) (pro stück|per item|per unit|each)|价格|单价)( [a-z]{3}| €| \$)?$/, /\b(betrag|amount|preis|price)\b/],
  kind: [/^(art|typ|type|kind|transaktions(art|typ)|(transaction|trade|order|operation) type|vorgang|aktion|action|side|direction|richtung|buy sell|kauf verkauf|类型|交易类型)$/, /\b(art|typ|type|action|operation)\b/, /^(event|beschreibung|description)$/],
  count: [/^(anzahl|menge|stück(zahl)?|quantity|qty|count|pieces|数量)$/],
  currency: [/^originalwährung$/, /^(währung|currency( code)?|币种|货币)$/, /währung|currency/],
  fee: [/^((verkaufs)?gebühr(en)?|provision|(sale |seller |selling |market )?(fee|fees|commission)|手续费)( [a-z]{3}| €| \$)?$/],
  status: [/^(status|state|trade status|order status|状态|交易状态)$/, /\bstatus\b/],
  place: [/^(marktplatz|marketplace|plattform|platform|market|börse|平台)$/, /^(quelle|source|seite|site|shop|wo|where)$/],
};
/** Sehen wie ein Betrag oder Datum aus, sind es aber nicht. */
export const NOT_MEANT = { amount: /steam|average|durchschnitt|balance|saldo|guthaben|market value|marktwert|suggested/, date: /update|aktualisiert|release|payout|auszahlung|expire/ };

/** Wie viele verschiedene Felder in einer Zeile als Überschrift stehen. */
export const headingScore = (cells) => Object.values(HEADINGS).filter((tests) => cells.some((cell) => cell.length < 60 && tests.some((test) => test.test(plainHeading(cell))))).length;

const word = (list) => new RegExp(`(?<!\\p{L})(${list})(?!\\p{L})`, "iu");
const OTHER = /refund|erstattung|reversal|cancel|storn|deposit|withdraw|einzahl|auszahl|payout|top.?up|aufladung|bonus|退款|充值|提现/i;
const BUY = word("buy|buying|bought|purchase|purchases|purchased|kauf|käufe|gekauft|einkauf|ankauf|покупка|покупки|куплено");
const SELL = word("sell|selling|sold|sale|sales|verkauf|verkäufe|verkauft|продажа|продажи|продано");

/** "purchase", "sale", "other" (Einzahlung, Erstattung und Ähnliches) oder null, wenn nichts davon passt. */
export function kindOf(text) {
  if (OTHER.test(text)) return "other";
  const [buy, sell] = [BUY.test(text) || /购买|买入|购入|求购/.test(text), SELL.test(text) || /出售|卖出/.test(text)];
  return buy === sell ? null : buy ? "purchase" : "sale";
}

const UNFINISHED = /pending|process|waiting|active|cancel|abgebrochen|storn|refund|erstattet|fail|fehlgeschlagen|revert|revers|expired|abgelaufen|declined|rejected|abgelehnt|offen|ausstehend|bearbeitung|protected|hold|^open$|delivering|in delivery|on the way|unterwegs|awaiting|wartet|listed|(on|for) sale|zum verkauf|eingestellt|in progress|queued|returned|zurückgegeben|disput|gesperrt|locked|失败|取消|退款|等待/i;
const FINISHED = /^(completed?|success(ful)?|succeeded|finished|done|paid|delivered|received|sold|bought|purchased|released|verified|closed|accepted|ok|abgeschlossen|erfolgreich|fertig|erledigt|bezahlt|geliefert|zugestellt|erhalten|abgewickelt|verkauft|gekauft|交易成功|已完成|完成|成功)$/i;

/** true für abgeschlossen, false für offen oder abgebrochen, null für Unbekanntes. */
export const isFinished = (text) => (UNFINISHED.test(text) ? false : FINISHED.test(text.trim()) ? true : null);

/** Währungen mit EZB-Kurs. RUB, HRK und BGN gab es nur früher, dann fehlt der Kurs des Tages. */
export const CURRENCIES = ["EUR", "USD", "CNY", "GBP", "PLN", "CHF", "CZK", "DKK", "SEK", "NOK", "HUF", "RON", "TRY", "BRL", "CAD", "AUD", "NZD", "JPY", "KRW", "HKD", "SGD", "INR", "IDR", "ILS", "ISK", "MXN", "MYR", "PHP", "THB", "ZAR", "BGN", "HRK", "RUB"];
/** Zeichen, die für mehrere Währungen stehen, nennen alle. Bei „$“ allein ist der US-Dollar gemeint. */
const SIGNS = new Map(Object.entries({
  "€": ["EUR"], euro: ["EUR"], "$": ["USD", "CAD", "AUD", "NZD", "HKD", "SGD", "MXN"], us$: ["USD"], $us: ["USD"], "us-$": ["USD"], dollar: ["USD"], "£": ["GBP"], "zł": ["PLN"], "₽": ["RUB"], "₺": ["TRY"], "₩": ["KRW"], "₹": ["INR"], r$: ["BRL"], "kč": ["CZK"],
  "¥": ["CNY", "JPY"], "￥": ["CNY", "JPY"], "cn¥": ["CNY"], rmb: ["CNY"], "元": ["CNY"], "人民币": ["CNY"], "kr": ["SEK", "NOK", "DKK", "ISK"], "kr.": ["DKK", "NOK", "SEK", "ISK"],
}));

/** Mögliche Währungen zu einem Zeichen oder Kürzel. Leerer Text ergibt [], Unbekanntes null. */
export function currenciesOf(text) {
  const plain = text.trim();
  if (!plain) return [];
  return SIGNS.get(plain.toLowerCase()) ?? (CURRENCIES.includes(plain.toUpperCase()) ? [plain.toUpperCase()] : null);
}
/** Was ein Zeichen ohne weitere Angabe heißt. „¥“ und „kr“ bleiben offen. */
export const onlyCurrency = (list) => (list?.length === 1 || list?.[0] === "USD" ? list[0] : null);
