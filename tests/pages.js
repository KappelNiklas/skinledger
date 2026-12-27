/**
 * Nachgebaute Handelsseiten für „Diese Seite übernehmen“: { path, title, html }. Alles erfunden, nur die Bauart ist typisch.
 * Heute ist dort immer der 27.12.2026.
 */

const pick = (list) => list.join("\n");

/** Englische Tabelle mit Kopfzeile, Handelspartner, Kontostand und Knopf je Zeile. */
export const table = {
  path: "/account/purchases", title: "SkinTrade | Buy & sell skins",
  html: `<nav><a class="active" href="#">Purchases</a> <a href="#">Sales</a> <span>Balance: $1,204.50</span></nav><h1>My purchases</h1>
<table><thead><tr><th>Item</th><th>Seller</th><th>Price</th><th>Date</th><th>Status</th><th>Balance after</th><th></th></tr></thead><tbody>
${pick([["AK-47 | Redline (Field-Tested)", "john.doe@example.com", "$12.50", "Dec 24, 2026 6:30 PM", "Completed", "$88.00"], ["StatTrak™ M4A1-S | Hyper Beast (Minimal Wear)", "Karambit King", "$1,034.99", "Dec 20, 2026 9:05 AM", "Completed", "$100.50"],
    ["Kilowatt Case", "MaxMuster", "$0.80", "Dec 19, 2026 11:00 PM", "Cancelled", "$1,135.49"], ["AWP | Asiimov (Battle-Scarred)", "MaxMuster", "$70.00", "Dec 18, 2026 11:00 PM", "Trade protected", "$1,135.49"]]
    .map(([item, seller, price, date, status, balance]) => `<tr><td><img alt="${item}"><a href="#">${item}</a></td><td>${seller}</td><td>${price}</td><td>${date}</td><td><span>${status}</span></td><td>${balance}</td><td><button>Sell</button></td></tr>`))}
</tbody></table>`,
};

/** Deutsche Karten: Waffe, Lackierung und Zustand getrennt, alter Preis durchgestrichen, Tage als Zwischenüberschrift. */
export const cards = {
  path: "/de/konto/verlauf", title: "Mein Konto",
  html: `<h2>Verlauf</h2><section><h3>24. Dezember 2026</h3><ul>
<li class="deal"><div><div>AK-47</div><div>Redline</div><div>FT</div><div>0.2543</div></div><div><s>15,00 €</s><div>12,50 €</div></div><div>Gekauft</div><div>14:05 Uhr</div><div>Verkäufer: Max Muster</div></li>
<li class="deal sold"><div><div>★ Karambit</div><div>Doppler</div><div>FN / Phase 2</div><div>StatTrak™</div></div><div><div>1.234,00 €</div></div><div>Verkauft</div><div>09:12 Uhr</div><div>Käufer: Erika</div></li></ul></section>
<section><h3>Gestern</h3><ul><li class="deal"><div><div>Desert Eagle</div><div>Printstream</div><div>MW</div></div><div><div>49,99 €</div></div><div>Gekauft</div></li></ul></section>`,
};

/** Tief verschachtelte div ohne sprechende Klassen, Kopfzeile aus div, Preis in Einzelteilen, amerikanisches Datum. */
const deep = (name, wear, whole, cents, date, kind) => `<div class="css-1x"><div class="css-2y"><div><div><div><span>${name}</span></div><div><span>${wear}</span></div></div></div><div><div><span>£</span><span>${whole}</span><span>.${cents}</span></div></div><div><span>${date}</span></div><div><span>${kind}</span></div></div></div>`;
export const nested = {
  path: "/app?tab=transactions", title: "App",
  html: `<div><div><div class="css-0"><div><div>Item</div><div>Amount</div><div>Date</div><div>Type</div></div></div><div><div>
${deep("Glock-18 | Fade", "Factory New", "1,250", "00", "12/24/2026 18:30", "Buy")}${deep("USP-S | Kill Confirmed", "Well-Worn", "45", "10", "12/03/2026 08:15", "Sell")}${deep("Souvenir AWP | Dragon Lore", "Field-Tested", "9", "99", "12/02/2026 08:15", "Withdrawal")}
</div></div></div></div>`,
};

/** Raster aus role=row, chinesisch beschriftet, Preise in Yuan. */
export const grid = {
  path: "/market/buy_order/history?game=csgo", title: "我的购买",
  html: `<div role="grid"><div role="row"><span role="columnheader">商品名称</span><span role="columnheader">价格</span><span role="columnheader">时间</span><span role="columnheader">状态</span></div>
${pick([["M4A4 | Neo-Noir (Field-Tested)", "¥ 71.90", "2026-12-24 18:30:11", "交易成功"], ["Sticker | Crown (Foil)", "¥ 3888", "2026-11-02 08:00:00", "已取消"]].map((cells) => `<div role="row">${cells.map((cell) => `<div role="gridcell">${cell}</div>`).join("")}</div>`))}</div>`,
};

/** Endlosliste mit Tagen wie „2 days ago“. Mit `more` ist weiter nach unten gescrollt. */
export const endless = (more = false) => ({
  path: "/profile/history", title: "History",
  html: `<div role="tablist"><button role="tab" aria-selected="true">Bought</button><button role="tab">Sold</button></div><div>
${pick([["AK-47 | Redline FT", "$12.50", "3 hours ago"], ["Revolution Case", "$0.51", "yesterday, 10:15"], ["Revolution Case", "$0.51", "yesterday, 10:15"], ["AWP | Asiimov BS", "$70.00", "2 days ago"], ...(more ? [["MP9 | Hot Rod FN", "$88.00", "12 Nov 2026 07:00"], ["P250 | See Ya Later MW", "$5.10", "3 Nov 2026 07:00"]] : [])]
    .map(([name, price, when]) => `<article><div><p>${name}</p></div><div><b>${price}</b><small>${when}</small></div></article>`))}</div><p>Loading…</p>`,
});

/** Bestellungen mit mehreren Artikeln unter einem Kopf, dazu eine mit nur einem Gesamtpreis. */
export const orders = {
  path: "/orders", title: "Bestellungen",
  html: `<h1>Meine Bestellungen</h1>
<div class="order"><div><span>Bestellung #10023</span> <time datetime="2026-12-24T17:30:00Z">vor 3 Tagen</time><div>Abgeschlossen</div></div><div><div><p>AK-47 | Redline (Field-Tested)</p><p>12,50 €</p></div><div><p>2x Kilowatt Case</p><p>1,60 €</p></div></div></div>
<div class="order"><div><span>Bestellung #10017</span> <time datetime="2026-12-01T17:30:00Z">vor 26 Tagen</time><div>Storniert</div></div><div><div><p>AWP | Asiimov (Field-Tested)</p><p>99,00 €</p></div></div></div>`,
};

/** Kein Kauf dabei: Inventar mit Preisvorschlag und Handelssperre. */
export const inventory = {
  path: "/inventory", title: "Inventory",
  html: `<h1>Inventory</h1><div>${pick(["AK-47 | Redline (Field-Tested)", "AWP | Asiimov (Field-Tested)", "Kilowatt Case"].map((name) => `<div><div>${name}</div><div>$12.50</div><div>Tradable after Jan 3, 2027</div><button>Sell</button></div>`))}</div>`,
};

/** Kein Kauf dabei: eigene Angebote mit dem Tag, an dem sie eingestellt wurden. */
export const offers = {
  path: "/account/listings", title: "My account",
  html: `<h1>My listings</h1><table><tr><th>Item</th><th>Price</th><th>Date</th><th>Status</th></tr><tr><td>AK-47 | Redline (Field-Tested)</td><td>$12.50</td><td>2026-12-24</td><td>Active</td></tr><tr><td>Kilowatt Case</td><td>$1.50</td><td>2026-12-23</td><td>Active</td></tr></table>`,
};

/** Kein eigener Kauf dabei: laufende Verkäufe aller auf der Startseite. */
export const feed = {
  path: "/", title: "Buy CS2 skins | SkinTrade",
  html: `<h1>Buy and sell CS2 skins</h1><h2>Recently sold</h2><div>${pick(["AK-47 | Redline (Field-Tested)", "AWP | Asiimov (Field-Tested)", "M4A4 | Howl (Factory New)"].map((name, i) => `<div><p>${name}</p><p>$1${i}.50</p><p>${i + 1} min ago</p></div>`))}</div>`,
};

/** Guthaben der Seite statt Geld. */
export const coins = {
  path: "/account/history", title: "History",
  html: `<h1>Purchase history</h1><div>${pick(["AK-47 | Redline (Field-Tested)", "AWP | Asiimov (Field-Tested)"].map((name) => `<div><p>${name}</p><p><img src="/img/coin.svg" alt=""> 1250.00</p><p>2026-12-24 10:00</p></div>`))}</div>`,
};

/** Tauschgeschäfte: gegeben und bekommen, mit Preisen je Artikel, aber ohne bezahltes Geld. */
const side = (title, name) => `<div><h4>${title}</h4><div><div><p>${name}</p><p>$25.00</p></div></div></div>`;
export const swaps = {
  path: "/trading-history", title: "Trading history",
  html: `<h1>Trading history</h1>${pick(["2026-12-24 10:00", "2026-12-22 11:00"].map((date) => `<div class="trade"><div>${date}</div>${side("You gave", "AK-47 | Redline (Field-Tested)")}${side("You received", "AWP | Asiimov (Field-Tested)")}</div>`))}`,
};
