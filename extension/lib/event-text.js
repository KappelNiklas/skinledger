// Steam nennt in Ereignistexten auch Handelspartner. Gespeichert und angezeigt werden sie nie.

/** Nur diese Wörter bleiben in Ereignistexten stehen. Alles andere könnte ein Name sein. */
const WORDS = new Set(`
a an and are as at back because been by for from had has have in into is it its no not of off on onto or other out over
that the their them they this to up was were when which with without you your
item items container containers unlocked unlock opened open purchased purchase bought buy sold sell sale listed listing listings
community market steam store shop game games in-game ingame counter-strike cs valve server support
trade traded trades trading offer offers exchange exchanged swapped swap
hold held cancelled canceled cancellation cancel expired expire expiration returned return returns received receive
gift gifted given gave got get gets drop dropped drops earned earn new rank level leveled leveling awarded award awards reward rewards rewarded
used use uses using consumed consume crafted craft crafting contract recycled
sticker stickers patch patches charm charms keychain graffiti spray sealed unsealed applied apply removed remove scraped scrape attached attach detached detach
name tag tags renamed rename named nametag stattrak swap tool music kit
storage unit units casket moved move moves deposited deposit withdrawn withdraw stored placed put taken retrieved
deleted delete destroyed destroy lost discarded deployed created create added add
mission missions operation operations pass passes coin coins star stars redeemed redeem activated activate armory credit credits
restored restore restoration rolled rollback reversed reverse reversal reverted revert protection protected escrow delivered delivery deliver
upgraded upgrade graduated completed complete collection collections weapon weapons case cases key keys souvenir package packages viewer
wallet free weekly daily bonus terminal inspected inspect changed change transaction transactions pending failed
ein eine einen einem einer eines der die das den dem des und oder von vom aus auf an am in im ins für mit zu zum zur durch bei beim
sie ihr ihre ihren ihrem ihrer dein deine deinen deinem deiner du haben hat wurde wurden ist sind war nicht wieder zurück neu neuer neue neuen
gegenstand gegenstände gegenständen artikel behälter kiste kisten schlüssel geöffnet öffnen freigeschaltet gekauft kauf verkauft verkauf angeboten angebot angebote
communitymarkt markt spiel handel gehandelt getauscht tausch handelsangebot abgebrochen storniert abgelaufen zurückgegeben zurückgezogen erhalten
geschenk geschenkt verschenkt bekommen verdient rang stufe aufgestiegen belohnung belohnungen verwendet benutzt verbraucht hergestellt
aufkleber angebracht entfernt abgekratzt namensschild umbenannt lagereinheit verschoben eingelagert entnommen gelöscht gelöschte
operationspass mission münze sterne eingelöst aktiviert wiederhergestellt rückgängig gemacht rückgabe handelsschutz geschützt zugestellt hinzugefügt sammlung
`.trim().split(/\s+/));

/** "You traded with <a>Name</a>." -> "You traded with •" */
export function maskText(node) {
  if (!node) return "(ohne Text)";
  const copy = node.cloneNode(true);
  copy.querySelectorAll("a").forEach((link) => link.replaceWith(" • "));
  const words = copy.textContent.match(/[\p{L}\p{N}’'-]+|•/gu) ?? [];
  return words.map((w) => (WORDS.has(w.toLowerCase()) ? w : "•")).join(" ").replace(/•(?: •)+/g, "•") || "(leer)";
}
