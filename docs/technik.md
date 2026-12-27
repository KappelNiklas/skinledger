# SkinLedger: Technik und Einzelheiten

Alles, was für die [Startseite](../README.md) zu lang ist: was die Bereiche genau zeigen, woher die Daten kommen, wie gerechnet wird und wie man SkinLedger selbst baut.

- **Benutzen:** [Funktionen](#funktionen-im-einzelnen), [Neue Version](#neue-version), [Was wann geladen wird](#was-wann-geladen-wird), [Preisalarme](#wie-preisalarme-funktionieren), [Dateien einlesen](#welche-dateien-skinledger-einlesen-kann), [Webseiten übernehmen](#was-skinledger-von-einer-webseite-liest)
- **Rechnung:** [Was gezählt wird](#was-gezählt-wird), [Preise und Ergebnisse](#wie-preise-und-ergebnisse-entstehen), [Verkaufshilfe](#wie-die-verkaufshilfe-rechnet), [Welt-ETF](#wie-der-vergleich-mit-einem-welt-etf-rechnet), [Inventar von früher](#wie-das-inventar-von-früher-entsteht), [Kisten und Trade-Ups](#wie-die-bilanz-von-kisten-und-trade-ups-entsteht)
- **Entwickeln:** [Selbst bauen](#selbst-bauen), [Veröffentlichen](#neue-version-veröffentlichen), [Aufbau](#wie-programm-und-erweiterung-zusammenarbeiten), [Datenquellen](#datenquellen), [CSFloat ohne Key](#csfloat-ohne-api-key), [Tests](#tests)

## Funktionen im Einzelnen

- **Ausgaben**: eingesetztes eigenes Geld, alle Käufe, Verlauf nach Monat oder Jahr, Ausgaben und Einnahmen pro Monat als Linien, Aufteilung nach Quelle, Verkäufe auf Wunsch. Alle Einträge gibt es als Liste oder als Kacheln, mit Bild, Suche und CSV-Export.
- **Inventar**: heutiger Wert auf CSFloat, Verlauf über bis zu drei Jahre, Ergebnis seit Kauf, größte Gewinner und Verlierer. Ein Klick ins Diagramm oder ein Datum zeigt, welche Skins an diesem Tag da waren und was sie damals wert waren.
- **Skins**: jeder Artikel, den du gekauft oder bekommen hast, als Karte mit Kaufpreis, Verkaufspreis, heutigem Preis und Gewinn oder Verlust. Auch Drops, Kisteninhalte und Ertauschtes sind dabei, die Auswahl „Herkunft“ grenzt sie ein. Bei Verschwundenem steht, was daraus wurde. Ein Klick zeigt den ganzen Preisverlauf mit den eigenen Käufen und Verkäufen, dazu Float, Muster, Sticker und Anhänger der Stücke im Inventar. Bei Dopplern hat jede Phase ihre eigene Karte und ihren eigenen Preis.
- **Kisten**: was geöffnete Kisten und Trade-Ups gekostet und gebracht haben, insgesamt, je Kistenart und jede einzeln.
- **Rückblick**: ein Jahr auf einer Seite, mit teuerstem Monat, bestem und schlechtestem Kauf, bestem Kisteninhalt und Wert des Inventars. Lässt sich als Bild speichern.

Inventar und Skins haben oben eine Suche, die Schreibweise und Reihenfolge nicht genau nimmt („ak47 redline ft“). Im Inventar findet sie auch, was am gewählten früheren Tag da war.

Unter „Einstellungen“ lässt sich die Farbe der Oberfläche wählen, fertig oder frei. Sie bleibt gespeichert, auch wenn die übrigen Daten gelöscht werden. Dort gibt es auch einen Weihnachtsmodus mit Schnee, Musik und Rot-Grün.

**Sicherung**: „Sicherung speichern“ in den Einstellungen legt alle Daten samt Farbe in einer Datei ab, „Sicherung laden“ holt sie zurück, auf einem neuen PC auch gleich beim ersten Start. Eine Sicherung ersetzt alles, was vorher gespeichert war. Vorher prüft SkinLedger die ganze Datei, passt etwas nicht, bleiben die Daten unberührt. Ein CSFloat-Key ist nie dabei. Die Datei ist nicht verschlüsselt und enthält alle Käufe und Verkäufe.

„Automatisch sichern“ legt jede Woche oder jeden Monat von selbst so eine Datei in einen Ordner deiner Wahl, `skinledger-automatisch-<Datum>_<Uhrzeit>.json`. Vorgegeben ist „Aus“. Geprüft wird beim Start, jede Stunde und nach dem Aktualisieren, gesichert nur mit vollständig geladenen Daten. Von den eigenen automatischen Dateien bleiben die letzten 8, andere Dateien rührt SkinLedger nicht an. Hat eine alte Sicherung in einem Teil deutlich mehr Einträge als die neue (über 20 %), bleibt sie zusätzlich liegen, falls Daten verloren gegangen sind. Fehlt der Ordner, etwa ein USB-Stick, versucht es SkinLedger jede Stunde wieder und meldet sich erst, wenn es doppelt so lange wie der Zeitraum nicht geklappt hat. Ordner und Zeitraum gelten nur für diesen PC und stehen nicht in der Sicherung. Wer den Ordner in eine Cloud legt, sollte wissen: Auch diese Dateien sind nicht verschlüsselt.

**Preisalarm**: Im Fenster eines Skins lässt sich ein Preis festlegen, unter oder über dem SkinLedger eine Windows-Meldung zeigt. Die Karte trägt dann eine Glocke, alle Alarme stehen in den Einstellungen.

**Große Sprünge**: Auf Wunsch meldet SkinLedger von selbst, wenn ein Skin aus deinem Bestand innerhalb einer Woche um 10, 20 oder 30 % steigt oder fällt, ohne einzelnen Alarm.

**Wunschliste**: Unter „Wünsche“ lassen sich Skins sammeln, die du noch nicht hast, mit heutigem günstigsten Angebot, Veränderung seit dem Hinzufügen und auf Wunsch einem Zielpreis. Der Zielpreis ist ein gewöhnlicher Preisalarm und steht auch in den Einstellungen. Ein Klick zeigt den Preisverlauf. Hast du den Skin später, sagt die Liste das und bietet an, ihn herunterzunehmen. Wünsche zählen in keiner Auswertung mit und sind in der Sicherung dabei.

**Verkaufshilfe**: Bei einem Skin, den du noch hast, steht, was ein Verkauf heute nach Gebühren bringt, bei CSFloat und am Steam-Markt nebeneinander, und wo es mehr ist.

**Hat es sich gelohnt?** Unten im Inventar steht, was dein eigenes Geld in Skins heute wert ist und was daraus geworden wäre, wenn es an denselben Tagen in einen Welt-ETF geflossen wäre, mit Verlauf. Siehe [Wie der Vergleich mit einem Welt-ETF rechnet](#wie-der-vergleich-mit-einem-welt-etf-rechnet).

**Eigene Einträge**: Käufe und Verkäufe von anderen Seiten oder unter Freunden lassen sich unter „Ausgaben“ mit „Eintragen“ oder im Fenster eines Skins selbst eintragen, auch ändern und löschen. Unter „Nicht mehr da“ hat jeder Skin, der per Trade oder ungeklärt wegging, dafür den Knopf „Verkauf eintragen“. Artikel und Tag stehen dann schon da, es fehlen nur Betrag und Ort. Das geht auch ohne Browser und schon beim ersten Start. Sie zählen überall mit wie eine eigene Quelle. Bei einem Doppler gehört die Phase in den Namen, zum Beispiel „★ Karambit | Doppler Ruby (Factory New)“, die Vorschläge nennen sie.

**Datei einlesen**: Käufe und Verkäufe von anderen Marktplätzen lassen sich unter „Ausgaben“ aus einer CSV- oder JSON-Datei übernehmen. SkinLedger erkennt Spalten, Datum, Beträge und Währung, die Zuordnung lässt sich ändern. Vor dem Übernehmen zeigt eine Vorschau, was neu, schon vorhanden, übersprungen und fehlerhaft ist. Dieselbe Datei zählt nie doppelt, und ein ganzer Import lässt sich wieder entfernen.

**Diese Seite übernehmen**: Ohne Datei und ohne API-Key geht es von fast jeder Handelsseite. Im Browser anmelden, dort die eigene Kauf- oder Verkaufshistorie öffnen, auf das SkinLedger-Symbol und dann auf „Diese Seite übernehmen“ klicken. Im Programm öffnet sich dieselbe Vorschau wie bei einer Datei, gespeichert wird erst nach der Bestätigung. Mit echten Handelsseiten ist das noch nicht geprüft, nur mit nachgebauten. Siehe [Was SkinLedger von einer Webseite liest](#was-skinledger-von-einer-webseite-liest).

Der Datentest (`test.html`, im Browser hinter dem SkinLedger-Symbol) zeigt, was jede Quelle liefert, und prüft, ob der Inventarverlauf zum heutigen Inventar passt.

## Neue Version

Gibt es eine neue Version, erscheint neben „Einstellungen“ ein kleines Download-Symbol. Ein Klick lädt sie, danach installiert SkinLedger sie ohne Fragen und startet selbst neu. Werden gerade Daten geladen oder ist ein Fenster wie die Einstellungen offen, wartet der Neustart so lange. Wer das Programm vorher beendet, bekommt die neue Version dabei. Das klappt ab Version 1.4.0, auf die muss man noch einmal mit dem Installer wechseln.

Nachgesehen wird kurz nach dem Start und dann alle sechs Stunden. Dabei fragt SkinLedger nur bei GitHub nach der neuesten Version. GitHub sieht wie bei jedem Aufruf die IP-Adresse und beim Laden auch, von welcher Version aus aktualisiert wird. Eine Anmeldung braucht es nicht. Daten, CSFloat-Key oder eine Gerätekennung gehen nicht mit. Geladen wird erst nach dem Klick, geprüft wird die Datei mit der Prüfsumme (SHA-512) aus derselben Veröffentlichung. Der Installer ist nicht signiert: Wer Schreibzugriff auf dieses Repo hat, kann also allen eine neue Version schicken.

Ein Update ersetzt auch den Ordner der Erweiterung, der Browser benutzt aber bis zum Neuladen die alte. SkinLedger vergleicht deshalb bei jeder Verbindung die Versionen (`extension-version.js`) und sagt, was zu tun ist:

- **Im Ordner liegt schon die neue:** Die Erweiterung lädt sich beim nächsten Verbinden selbst neu (`reloadIfNew` in `reader.js`), je Version einmal. Bleibt der Browser trotzdem bei der alten, erscheint der Hinweis, auf der Erweiterungsseite bei SkinLedger auf den runden Pfeil zu klicken.
- **Der Browser benutzt einen anderen Ordner:** dort würde der Pfeil nur die alte Kopie neu laden. Stattdessen den Ordner des Programms mit „Entpackte Erweiterung laden“ wählen und die alte Erweiterung vorher nicht entfernen.
- **Die Erweiterung ist neuer als das Programm:** das Programm aktualisieren.

Nach dem Neuladen verschwindet der Hinweis von selbst. Aktualisieren geht trotz einer älteren Erweiterung weiter, außer ihr fehlen Berechtigungen oder `BRIDGE` in `bridge.js` passt nicht mehr. Version 0.8.1 und ältere melden sich nie beim Programm. Zu erkennen sind sie daran, dass ein Klick auf das SkinLedger-Symbol eine Webseite öffnet.

Die Version des Programms steht in `package.json` und `package-lock.json`. Die Erweiterung hat ihre eigene in `extension/manifest.json`. Sie steigt nur, wenn sich am Lesen der Daten etwas ändert, denn jedes Mal muss der Browser neu geladen werden. Neuer als das Programm ist sie nie, die Tests prüfen das.

Wer SkinLedger bis Version 0.9 nur im Browser benutzt hat, muss nichts eintragen: Daten, Key und Farbe kommen beim ersten Verbinden von selbst ins Programm. Die alte Erweiterung vorher nicht entfernen, sonst sind ihre Daten weg.

## Selbst bauen

Nötig ist Node.js. `npm install`, dann `npm run build`, der Installer liegt danach unter `dist/SkinLedger-Setup.exe`. Er ist nicht signiert, Windows warnt deshalb womöglich davor.

`npm start` startet das Programm ohne Installer. Nach Änderungen an der Oberfläche reicht dort F5. In den Browser kommt beim Entwickeln der Ordner `extension`. Nach Änderungen daran die Erweiterung unter `brave://extensions` neu laden.

Der Zugriff auf `login.steampowered.com` ist nötig, weil Steam abgelaufene Anmeldungen über diese Adresse erneuert. Ohne ihn meldet Brave dann nur „Keine Verbindung“.

## Neue Version veröffentlichen

Die Installer liegen bei den Veröffentlichungen dieses Repos. Es muss öffentlich bleiben, sonst findet SkinLedger sie ohne Anmeldung nicht. Eingetragen ist es unter `publish` in `package.json`.

1. Bei Änderungen an `background.js`, `reader.js`, `popup.js` oder den Dateien zum Laden der Quellen die Version in `extension/manifest.json` erhöhen. Alles committen und pushen.
2. `npm run release -- 1.4.0` trägt die Version ein, lässt die Tests laufen, baut, committet und pusht die neue Version und veröffentlicht sie. Ohne Zahl gilt die Version aus `package.json`.

Hochgeladen wird in einen Entwurf, erst wenn alles da ist, wird er veröffentlicht. Geht vorher etwas schief, verschwindet der Entwurf wieder. Scheitern schon Tests oder Build, steht in `package.json` wieder die alte Version. Danach ist sie schon committet, dann reicht `git push` und `npm run release` ohne Zahl. Zum Schluss lädt das Skript die Dateien noch einmal und vergleicht die Prüfsummen.

Der Tag zeigt immer auf den Commit, aus dem gebaut wurde. Deshalb bricht das Skript ab, wenn etwas nicht committet ist oder der Stand nicht dem auf GitHub entspricht. `npm run release -- --dry-run` prüft und baut nur, das geht auch mit offenen Änderungen.

Angemeldet wird mit [GitHub CLI](https://cli.github.com), einmalig mit `gh auth login`. Ein eigenes Token braucht es nicht. Das Skript holt sich die Anmeldung nur in den Speicher, Tests und Build bekommen sie nicht.

Der Build packt am Stück (`differentialPackage: false`), das spart rund 10 MB. Dafür lädt jedes Update die ganzen rund 100 MB. Dateien einer Veröffentlichung nicht austauschen, sondern eine neue Version machen.

## Wie Programm und Erweiterung zusammenarbeiten

Nur im Browser gelten die Anmeldungen bei Steam und CSFloat, deshalb liest weiterhin die Erweiterung. Das Programm rechnet, zeigt an und speichert.

| Teil | Aufgabe |
|---|---|
| `app/main.js`, `app/link.js` | Fenster, verschlüsselter CSFloat-Key, falls es einen gibt, Verbindung zur Erweiterung |
| `app/language.js` | Datenordner und Sprache, wird zuerst geladen |
| `app/background.js` | Preise für die Alarme, Meldungen, Symbol neben der Uhr, Start mit Windows |
| `app/backup.js` | Ordner und Dateien der automatischen Sicherung |
| `app/steam-price.js` | Preis am Steam-Markt für die Verkaufshilfe |
| `app/item-image.js` | Bilder für die Wunschliste |
| `app/world-index.js` | Aktienkurse für den Vergleich mit einem Welt-ETF |
| `app/update.js` | sucht, lädt und installiert neue Versionen |
| `app/ui/` | Oberfläche. Was sie von `extension/lib`, Schriften und Farben braucht, kommt direkt von dort |
| `app/ui/browser.js` | schickt der Erweiterung Aufträge |
| `extension/background.js` | sucht alle 30 Sekunden das Programm und öffnet dann `reader.html` |
| `extension/reader.js` | führt die Aufträge auf einer unsichtbaren Seite aus und speichert nichts |
| `extension/popup.js` | Fenster hinter dem SkinLedger-Symbol, liest auf Klick die offene Seite (`page-capture.js`, `page-rows.js`) |

Das Programm wartet an `127.0.0.1:27183`, erreichbar nur von diesem Rechner, und nimmt nur diese Erweiterung an. Webseiten kommen nicht durch. Ein anderes Programm auf demselben Rechner könnte sich als eine der beiden Seiten ausgeben.

Von sich aus schickt die Erweiterung nur eine Art Nachricht: die Einträge einer Seite, die jemand gerade übernehmen will. `page-entries.js` prüft sie Feld für Feld, und sie kann nur die Vorschau öffnen, nichts speichern.

Gespeichert wird unter `%APPDATA%\SkinLedger`, der CSFloat-Key von Windows verschlüsselt. Das Fenster selbst lädt aus dem Netz nur Artikelbilder. Preisliste und Wechselkurs für die Preisalarme holt das Programm dahinter, ohne Browser und ohne Anmeldung, ebenso den Steam-Preis der Verkaufshilfe, die Artikelnamen und Kurse für eigene Einträge, die Adressen der Bilder für die Wunschliste, die Aktienkurse für den Welt-ETF und neue Versionen.

## Datenquellen

| Quelle | Aufruf |
|---|---|
| Steam-Markt | `GET steamcommunity.com/market/actions?q=QueryMyHistory&qp=[start,anzahl]` mit Header `x-valve-request-type: queryAction` |
| Steam-Kaufverlauf | `store.steampowered.com/account/history/`, ältere Einträge über `AjaxLoadMoreHistory` |
| CSFloat | `GET csfloat.com/api/v1/me/trades` und `/me/transactions` mit der Anmeldung im Browser oder, falls gespeichert, nur mit API-Key |
| Preisverläufe | `GET csfloat.com/api/v1/history/<Artikel>/graph`, ohne Key. Eine Doppler-Phase mit `?paint_index=<Nummer>` |
| Inventar | `GET steamcommunity.com/inventory/<SteamID>/730/2`, frisch getauschte Artikel unter `/16`. Float, Muster und Nummer der Lackierung stehen dort in `asset_properties`, Sticker und Anhänger in der Beschreibung |
| Inventarverlauf | `GET steamcommunity.com/my/inventoryhistory/?app[]=730`, ältere Einträge mit `ajax=1` und `cursor[…]` |
| Heutige Angebote | `GET csfloat.com/api/v1/listings/price-list`, niedrigstes Angebot je Artikel |
| Angebote je Doppler-Phase | `GET csfloat.com/api/v1/listings/price-list/doppler`, niedrigstes Angebot je Artikel und `paint_index` |
| Preis am Steam-Markt | `GET steamcommunity.com/market/priceoverview/?appid=730&currency=3&market_hash_name=<Artikel>`, ohne Anmeldung |
| Bild eines Wunsches | `og:image` im Kopf von `steamcommunity.com/market/listings/730/<Artikel>`, ohne Anmeldung, einmal je Wunsch. Doppler mit Phase bekommen keins, Steam zeigt für alle Phasen dasselbe |
| Wechselkurse | EZB-Referenzkurs USD/EUR von `data-api.ecb.europa.eu` |
| Kurse anderer Währungen | Nur beim Einlesen einer Datei, ebenfalls von der EZB. Gesendet werden Währung und Zeitraum |
| Aktienkurse je Land | Weltbank, Global Economic Monitor (CC BY 4.0): `GET api.worldbank.org/v2/country/<Länder>/indicator/DSTKMKTXD?source=15`. Für die letzten Monate OECD, Share prices: `GET sdmx.oecd.org/public/rest/data/OECD.SDD.STES,DSD_STES@DF_FINMARK,4.0/<Länder>.M.SHARE......`. Umgerechnet mit Monatskursen der EZB |

Keine der Steam-Schnittstellen ist dokumentiert. Das ältere `market/myhistory` antwortet seit dem Umbau des Steam-Markts mit 404 (Stand Dezember 2026, ohne Anmeldung geprüft).

## CSFloat ohne API-Key

Wie bei Steam reicht die Anmeldung im Browser. Einen Key braucht nur, wer dort nicht angemeldet ist, eintragen lässt er sich in den Einstellungen unter „CSFloat“. Ist einer gespeichert, gilt nur er.

- SkinLedger liest nur die zwei Adressen aus der Tabelle oben, mit Pausen und danach nur Neues. CSFloats [eigene Erweiterung](https://github.com/csfloat/extension) fragt die Trades genauso mit der Anmeldung ab. Zusätzliche Kopfzeilen oder Berechtigungen sind nicht nötig.
- Die [Nutzungsbedingungen](https://csfloat.com/legal/terms-of-service) verbieten allgemein, Daten automatisch auszulesen. Ob das auch für die eigenen Käufe und Verkäufe gilt, ist nicht geklärt. Automatische Zugriffe, auch mit Key, sind laut CSFloat auf eigenes Risiko. Offiziell beschrieben ist nur der Weg mit Key.
- Ohne Anmeldung überspringt SkinLedger CSFloat und sagt das unter „Ausgaben“. Ein Fehler ist es nur, wenn von dort schon Einträge da sind.
- Zwei Konten werden nie vermischt. Ist im Browser ein anderes angemeldet als bisher, bleibt der alte Stand mit einem Hinweis stehen. „Käufe und Verkäufe neu laden“ wechselt zum neuen Konto. Ein anderer Key gilt sofort.
- Nötig ist die Erweiterung ab Version 1.4.0. Mit einer älteren geht CSFloat nur mit Key, das Programm sagt es.

## Was wann geladen wird

- Beim Öffnen gilt der gespeicherte Stand, auch ohne Browser. Geladen wird nur, was noch fehlt, sobald der Browser verbunden ist.
- Ist der Stand älter als ein Tag, aktualisiert SkinLedger von selbst, sobald der Browser verbunden ist, und prüft das im offenen Programm jede Stunde. Es zählt der älteste Teil, CSFloat nur, wenn du dort angemeldet bist oder warst. Die Dauer steht in den Einstellungen, dort lässt es sich auch ausschalten. Nach jedem Versuch, auch einem gescheiterten, ist mindestens zwölf Stunden Pause (`auto-sync.js`). Das erste Laden startet immer der Klick auf „Aktualisieren“.
- „Aktualisieren“ lädt Käufe und Verkäufe nur so weit zurück, bis Bekanntes kommt (`knownFrom` in `util.js`). Passt etwas nicht zusammen, etwa die Gesamtzahl, wird die Quelle ganz geladen, außerdem alle 30 Tage. „Käufe und Verkäufe neu laden“ in den Einstellungen erzwingt das.
- Jede Quelle wird gespeichert, sobald sie fertig ist. Wer das Programm währenddessen schließt, macht dort weiter.
- Ein Preisverlauf wird erneuert, wenn sich das günstigste Angebot seit dem letzten Laden merklich bewegt hat (5 %, ohne Bestand 15 %), spätestens nach 7 Tagen (ohne Bestand 30), und beim Öffnen des Skins. Die Angebote selbst kommen bei jedem Aktualisieren.
- Die Angebote je Doppler-Phase holt ein einziger weiterer Abruf, und nur, wenn unter deinen Artikeln ein Doppler ist oder war. Einen eigenen Verlauf lädt SkinLedger nur für Phasen, die dir gehören oder gehörten.
- Ändert eine neue Version den Aufbau der gespeicherten Daten, wird in `FORMATS` (`ledger.js`) nur die Zahl der betroffenen Quelle erhöht.
- Der Inventarverlauf kommt beim ersten Mal komplett, in Seiten zu 50 Einträgen mit Pause. Jede Seite wird sofort gespeichert. Danach werden nur neue Einträge geladen, und ältere, falls beim letzten Mal welche fehlten.
- Artikel unter 20 US-Cent bekommen keinen eigenen Preisverlauf, wenn sie nicht gekauft wurden und nicht im Inventar liegen. Für sie gilt auch früher das heutige Angebot.

## Wie Preisalarme funktionieren

- Verglichen wird das günstigste Angebot auf CSFloat, umgerechnet mit dem neuesten EZB-Kurs. Ein Verkauf bringt etwas weniger, davon gehen 2 % Gebühr ab.
- Geprüft wird beim Start, jede Stunde und nach dem Aufwachen des Rechners, immer mit einem einzigen Abruf der ganzen Liste, bei einem Alarm auf eine Doppler-Phase mit einem zweiten für die Phasen. Dieselbe Prüfung holt die Preise der Wunschliste. Wünsche ohne Zielpreis halten das Programm nach dem Schließen nicht im Hintergrund. Ohne Alarm, ohne „Große Sprünge melden“ und ohne Wünsche wird nichts abgerufen. Scheitert ein Abruf, bleibt der alte Stand und der nächste Versuch kommt nach 1, 2, 4 … Minuten, höchstens nach einer Stunde.
- Jedes Erreichen wird einmal gemeldet. Danach zählt ein Alarm erst wieder, wenn der Preis 2 % hinter das Ziel zurückgegangen ist. Fehlt ein Artikel in der Liste, bleibt sein Alarm, wie er war.
- Ein Alarm auf eine Doppler-Phase gilt nur für sie. Einer auf den Namen ohne Phase, wie es ihn vor Version 1.3.0 nur gab, gilt weiter für das günstigste Angebot aller Phasen, das steht auch dabei.
- Solange es einen Alarm gibt oder große Sprünge gemeldet werden, versteckt Schließen das Fenster nur, SkinLedger bleibt neben der Uhr und startet mit Windows (`--hidden`, nur im installierten Programm). „Beenden“ steht im Menü des Symbols. Ohne beides oder mit ausgeschaltetem „Im Hintergrund weiterlaufen“ beendet Schließen das Programm, und der Eintrag im Autostart verschwindet.
- Gerechnet wird im Fenster (`alerts.js`, `jumps.js`, `view-alerts.js`), auch im versteckten. `background.js` lädt nur, meldet und kümmert sich um Symbol und Autostart.

## Wie große Sprünge erkannt werden

„Große Sprünge melden“ in den Einstellungen ist zuerst aus und lässt sich auf 10, 20 oder 30 % stellen. Es gilt für alles im Bestand, auch in Lagereinheiten, was vor dem Sprung mindestens 5 € wert war.

- Gerechnet wird mit demselben Abruf wie bei den Preisalarmen, in US-Dollar, damit der Wechselkurs keinen Sprung vortäuscht. Gespeichert werden je Artikel der niedrigste und höchste Stand der letzten acht Tage.
- Verglichen wird mit dem Tag vor einer Woche, sonst mit dem ältesten seitdem. Ein Anstieg muss den höchsten Stand dieses Tages übertreffen, ein Fall den niedrigsten unterbieten. Ein Tag mit nur einer Prüfung zählt zusammen mit dem nächsten. So löst ein einzelnes zu billiges Angebot nichts aus.
- Gemeldet wird erst, wenn eine zweite Prüfung mindestens eine halbe Stunde später den Sprung bestätigt, je Artikel und Richtung einmal pro Woche. Mehrere stehen in einer Meldung. Kam in den letzten 24 Stunden schon der Preisalarm des Artikels, bleibt der Sprung stumm.
- Nach dem Einschalten oder über einer Woche Pause wird neu gesammelt, die erste Meldung kommt frühestens am nächsten Tag.
- Doppler und Gamma Doppler sind ausgenommen: Der Preis für alle Phasen zusammen springt mit jeder günstigen Phase, und von einer einzelnen Phase gibt es zu wenige Angebote.

## Wie die Verkaufshilfe rechnet

- **CSFloat:** der heutige Preis minus 2 % Gebühr, auf den Cent aufgerundet ([FAQ](https://csfloat.com/faq)). Beim Auszahlen gehen je nach bisherigem Umsatz weitere 0,5 bis 2,5 % ab, für die Umrechnung aus US-Dollar womöglich 0,6 bis 1 %. Das ist nicht abgezogen, das Fenster nennt es.
- **Steam-Markt:** das günstigste Angebot oder, falls niedriger, der mittlere Verkaufspreis des letzten Tages. 5 % für Steam und 10 % für CS2 kommen auf den Betrag des Verkäufers obendrauf, jeweils abgerundet und mindestens 1 Cent ([Markt-FAQ](https://help.steampowered.com/faqs/view/61F0-72B7-9A18-C70B), `economy_common.js`). Vom Marktpreis fehlen deshalb rund 13 %, nicht 15 %.
- Steam erlaubt höchstens etwa 1.800 US-Dollar je Angebot und 2.000 US-Dollar Guthaben, in Euro ungefähr dasselbe. Ist ein Skin auf CSFloat mehr wert, steht statt eines Steam-Preises dieser Grund da.
- Den Steam-Preis lädt SkinLedger nur beim Öffnen eines Skins und behält ihn eine Stunde, höchstens zwölf Abrufe pro Minute. Bremst Steam (429), fragt es 15 Minuten nicht mehr (`steam-price.js`).
- Steam trennt nicht nach Doppler-Phasen. Kennt SkinLedger die Phase, steht bei CSFloat ihr Preis und bei Steam der des günstigsten Dopplers. Dann heißt es nicht, wo es mehr gibt, denn das wäre geraten.

## Was gezählt wird

- **Eigenes Geld** (Hauptzahl): Steam-Käufe minus Steam-Verkäufe plus CSFloat-Einzahlungen minus Auszahlungen plus eigene Einträge (Käufe minus Verkäufe). Käufe aus Verkaufserlösen zählen so nicht nochmal.
- **Alle Käufe**: Summe sämtlicher Käufe, auch der aus Verkaufserlösen bezahlten.
- Steam-Markt: Käufe inklusive Käufergebühr, Verkäufe nach Gebühren.
- Steam-Shop: nur CS-Einträge. Markt-Sammeleinträge und Guthaben-Aufladungen zählen nicht, Erstattungen werden abgezogen.
- CSFloat: nur abgeschlossene Trades (`verified`). Verkäufe zählen mit dem Betrag, den CSFloat gutgeschrieben hat, also nach 2 % Gebühr. Fehlt die Gutschrift, werden die 2 % geschätzt. Strafen und Einzahlungsgebühren sind nicht enthalten.
- Eigene Einträge: der eingetragene Gesamtbetrag. Ein Eintrag mit mehreren Stück ist ein Kauf, bei den Skins zählt jedes Stück einzeln mit seinem Anteil. Gespeichert sind sie getrennt von den geladenen Quellen (`manual`), deshalb ändert kein Aktualisieren und kein Neuladen etwas daran. In der Sicherung sind sie dabei, „Gespeicherte Daten … löschen“ löscht auch sie.
- US-Dollar werden mit dem EZB-Kurs vom Tag des Geschäfts umgerechnet.
- Eingelesene Dateien: Gebühren gehen vom Verkauf ab und kommen beim Kauf dazu. Andere Währungen werden beim Einlesen mit dem EZB-Kurs vom Tag des Geschäfts in Euro umgerechnet, der alte Betrag bleibt sichtbar. Offene und abgebrochene Geschäfte zählen nicht, Zeilen von Steam und CSFloat auch nicht, die lädt SkinLedger selbst.
- Scheitert ein Abgleich, bleibt der letzte vollständige Stand der Quelle erhalten.

## Welche Dateien SkinLedger einlesen kann

Jede CSV mit Überschriften und mindestens Artikel, Datum und Betrag. Diese Antworten offizieller Schnittstellen erkennt SkinLedger als JSON ohne Zuordnung. Abrufen musst du sie selbst mit deinem eigenen Schlüssel, SkinLedger fragt nicht danach:

| Marktplatz | Abruf | Dokumentation |
| --- | --- | --- |
| Skinport | `GET /v1/account/transactions` | [docs.skinport.com](https://docs.skinport.com/account/transactions) |
| Waxpeer | `POST /v2/my-history` | [docs.waxpeer.com](https://docs.waxpeer.com/api/user/my-history-v2.md) |
| DMarket | `GET /marketplace-api/v1/user-offers/closed` (Verkäufe) und `…/user-targets/closed` (nur Käufe über Kaufgebote) | [docs.dmarket.com](https://docs.dmarket.com/v1/swagger.html) |

Mehrere Seiten einer Antwort dürfen als Liste in einer Datei stehen. Für andere Marktplätze wie BUFF163 oder SkinBaron nimmst du eine eigene Tabelle als CSV oder „Diese Seite übernehmen“.

## Was SkinLedger von einer Webseite liest

- **Nur auf Klick, nur diese Seite.** Die Erweiterung hat keinen Zugriff auf alle Webseiten. `activeTab` und `scripting` gelten für den Tab, in dem das Symbol angeklickt wurde. Sie klickt dort nichts, lädt nichts nach und ruft keine Schnittstelle auf.
- **Nur, was geladen ist**, höchstens 2.000 Einträge auf einmal. Bei Listen mit mehreren Seiten umblättern oder weiter scrollen und noch einmal übernehmen. Was schon da ist, zählt nicht doppelt. Zwei gleiche Käufe am selben Tag ohne Uhrzeit zählen nur als zwei, wenn beide auf derselben geladenen Seite stehen.
- **An das Programm gehen** Name der Seite, Artikel, Tag, Betrag, Gebühr, Anzahl, Kauf oder Verkauf und Status. Handelspartner, E-Mail-Adressen, Kontostand und Cookies bleiben im Browser.
- **Geraten wird nichts.** Tage wie „vor 2 Tagen“ oder ohne Jahr kommen nur mit einem eigenen Häkchen dazu. Fehlt die Währung oder ist unklar, ob etwas Kauf oder Verkauf war, fragt die Vorschau. Tausch, Pakete mit einem Gesamtpreis, Guthaben der Seite (Coins) und Kryptowährungen werden nie zu einem Eurobetrag.
- **Inventar, Angebote und Verkäufe von allen** lehnt SkinLedger ab. Es braucht einen Hinweis darauf, dass es die eigene Historie ist.
- **Regeln der Seiten:** Einige verbieten, Daten automatisch auszulesen, zum Beispiel BUFF163, CS.MONEY, Waxpeer und ShadowPay. Die bekannten stehen in `sites.js`, dort erscheint vor dem Klick ein Hinweis.
- Seiten in fremden Rahmen (`iframe`) sind nicht lesbar. Wird nichts erkannt, bleiben Datei und „Eintragen“.

## Wie Preise und Ergebnisse entstehen

- „Heute“ ist der übliche Verkaufspreis auf CSFloat (Median der letzten sieben Verkaufstage), höchstens aber das günstigste Angebot. Liegt der letzte Verkauf über 45 Tage zurück, gilt das Angebot.
- Verkäufe und Bestand sind getrennte Posten. Verkauft gilt zuerst, was zuerst gekauft wurde. Gewinn und Verlust vergleichen mit dem tatsächlich bezahlten Preis, Verkäufe zählen nach Gebühren.
- Skins, die oft mit teuren Stickern verkauft werden, haben bei CSFloat viel zu hohe Tagesdurchschnitte. Ihr Verlauf wird auf das günstigste Angebot umgerechnet, das Fenster sagt das dazu.
- Das Inventardiagramm hat zwei Ansichten. „Wie es war“ zeigt, was an jedem Tag wirklich im Inventar lag. „Nur heutige Artikel“ zeigt, was die heute vorhandenen Artikel früher wert waren.
- Dollarpreise werden mit dem EZB-Kurs des jeweiligen Tages umgerechnet. CSFloat-Verläufe reichen höchstens bis 2020 zurück.
- Pro Artikel gibt es einen Preis, bei Dopplern und Gamma Dopplern einen je Phase. Float und Muster stehen nur da und ändern den Preis nicht. Sticker und Anhänger zeigt das Fenster mit ihrem günstigsten Einzelangebot, zum Skin gerechnet werden sie nicht: Beim Verkauf bringen sie nur einen kleinen, schwankenden Teil davon.
- Die Verkaufsgebühr von CSFloat (2 %) ist beim heutigen Wert nicht abgezogen, unter „Skins“ steht, wie viel das wäre.
- Artikel in Lagereinheiten und solche, die gerade zum Verkauf stehen, liefert Steam nicht mit dem Inventar. SkinLedger liest sie aus dem Inventarverlauf und zählt sie mit: eingelagert und nicht wieder herausgeholt, angeboten und weder verkauft noch zurückgezogen. Angebotenes zählt nur, wenn die Marktverkäufe vollständig geladen sind.
- Bis zu sechs Preisverläufe laden gleichzeitig. CSFloat erlaubt etwa 500 Abrufe pro Tag, was dann noch fehlt, kommt beim nächsten Mal.

## Wie die Phase eines Dopplers bekannt wird

Bei Steam heißen alle Phasen gleich, ein Ruby wie eine Phase 1. SkinLedger schreibt die Phase in den Namen, sobald sie feststeht (`phases.js`, `own-phases.js`). Gespeichert bleiben die Daten so, wie sie geladen wurden.

- **Sicher** ist sie im Inventar und bei CSFloat, beide nennen die Nummer der Lackierung. Hat ein Geschäft am Steam-Markt dasselbe Bild wie ein solches Stück, gehört es zur selben Phase.
- **Erschlossen** wird sie sonst aus dem Bestand und der Reihenfolge, zuerst Gekauftes geht zuerst. Kommen mehrere Phasen in Frage, steht im Fenster des Skins, dass ein Geschäft zu einer anderen gehören kann.
- **Unsicherer Gewinn:** Kann der Kauf, der Verkauf oder der heutige Preis zu einer anderen Phase gehören, steht das Ergebnis auf der Karte als „Unsicher“ und ohne Farbe. Beim Sortieren nach Gewinn oder Verlust kommt es nach allen sicheren, bester oder schlechtester Kauf wird es nie. Unter „Am stärksten gestiegen“ und „gefallen“ fehlen Doppler, deren Phase oder Preis nicht feststeht. In den Summen zählt alles mit.
- **Unbekannt** bleibt sie, wenn nichts darauf hindeutet, etwa bei früher Verkauftem oder einer Nummer, die SkinLedger nicht kennt. Dann gilt wie bisher der Preis für alle Phasen zusammen, mit Hinweis. Ebenso, wenn es für eine Phase keinen Preis gibt.
- Jedes Stück zählt genau einmal, unter seiner Phase oder unter dem Namen ohne Phase. Bei sehr vielen Dopplern desselben Messers kann an einzelnen früheren Tagen ein Stück zu viel stehen. Der heutige Bestand stimmt immer.
- Nötig ist die Erweiterung ab Version 1.3.0. Mit einer älteren gilt der Preis für alle Phasen zusammen. Nach dem Wechsel lädt „Aktualisieren“ die Käufe einmal neu, bei denen die Phase fehlt.

## Wie der Vergleich mit einem Welt-ETF rechnet

`worth.js` nimmt das eigene Geld aus „Was gezählt wird“, jeden Betrag an seinem Tag, und legt es rechnerisch in einen ETF. Verkäufe, Erstattungen und Auszahlungen verkaufen dort Anteile.

- **Auf der Seite der Skins** steht das Inventar mit heutigen Preisen samt Lagereinheiten und Angebotenem, dazu das Guthaben bei CSFloat aus Einzahlungen, Auszahlungen, Käufen und Verkäufen. Drops zählen mit.
- **Steam-Guthaben** zählt nicht: Ein Verkauf am Steam-Markt gilt an diesem Tag als zurückbekommenes Geld, auch wenn es bei Steam bleibt.
- **Schlüssel, geöffnete Kisten und Pässe** zählen als Ausgabe, auch wenn nichts davon übrig ist.
- **Mehr herausgeholt als der ETF wert war:** Der ETF fällt auf null, nie darunter. Was er nicht hergegeben hätte, zählt auf der Seite der Skins dazu.
- **Der ETF ist nachgebildet**, denn für echte Kurse fand sich keine Quelle, die den Abruf ohne Vertrag erlaubt. `world-index.js` nimmt Aktienkurse aus den USA, Japan, Großbritannien, Kanada, Frankreich, Deutschland, Australien und der Schweiz, gewichtet nach dem Börsenwert Ende 2012 und seitdem gehalten, in Euro. Für Dividenden nach Kosten sind 2 % im Jahr angenommen. Gegen die Rendite aller Industrieländer geprüft, lag das Ergebnis bis August 2026 je nach Startmonat zwischen 8 % darunter und 3 % darüber. Unter 10 % Abstand heißt es deshalb „ungefähr dasselbe“.
- Die Kurse sind Monatswerte. Geladen werden sie erst, wenn der Vergleich zu sehen ist, höchstens einmal am Tag und für alle gleich, ohne eigene Daten. Ohne Netz gilt der letzte Stand, sein Monat steht unter „Was mitzählt“. In der Sicherung sind sie nicht.
- Was ein Verkauf heute kosten würde, auch an Steuern, ist auf keiner Seite abgezogen. Preise von CSFloat reichen höchstens bis 2020 zurück, davor ist die Linie der Skins nur grob.

## Wie das Inventar von früher entsteht

Steam nennt nur Zu- und Abgänge, keine früheren Bestände. SkinLedger rechnet deshalb vom heutigen Inventar rückwärts (`stock.js`): Was an einem Tag dazukam, war vorher nicht da, was wegging, war vorher noch da.

- Getauschte Artikel stehen bei Steam doppelt im Verlauf: beim Trade („You traded with …“) und noch einmal ohne Handelspartner („Traded“), wenn nach sieben Tagen der Handelsschutz endet. Der zweite Eintrag zählt nicht, wenn derselbe Artikel mindestens sechs Tage vorher aus einem Trade kam.
- Einlagern und Anbieten zählt nicht als Abgang, solange das Stück noch da ist.
- Fehlt im Verlauf ein Abgang, lässt sich nicht sagen, wie lange ein Artikel da war. Solche Stücke fehlen in früheren Beständen, die Tagesansicht nennt ihre Zahl.
- Gerechnet wird nur mit einem Inventar, das beim selben Aktualisieren geladen wurde wie der Verlauf.
- Namen von Handelspartnern werden weder gespeichert noch angezeigt.

## Woher ein Artikel kam und was aus ihm wurde

`fate.js` liest das aus den englischen Ereignistexten des Inventarverlaufs, die auch in Valves Sprachdatei `csgo_english.txt` stehen (`ItemHistory_…`), zum Beispiel „Crafted“ für Trade-Ups und „Unlocked a container“ für geöffnete Kisten.

- Sagt ein Text nichts, zählt die Zusammensetzung: Zehn oder fünf Skins weg und einer dazu ist ein Trade-Up. Dann steht „vermutlich“ dabei.
- Steam nennt nur Artikelnamen, keine einzelnen Exemplare. Kommen für gleichnamige Stücke mehrere Gründe in Frage, steht ebenfalls „vermutlich“ dabei.
- Was nicht gekauft wurde, ist ein eigener Posten ohne Kaufpreis. Verkäufe zählen zuerst zu den Käufen, so ändern Drops und Kisteninhalte nichts am Ergebnis.
- Ein eigener Eintrag gehört zum zeitlich nächsten Trade mit demselben Artikel, der noch keinem Kauf oder Verkauf zugeordnet ist. Der Trade zählt dann nicht noch einmal. Steam-Markt, Steam-Shop und CSFloat haben Vorrang.
- Ob etwas noch in einer Lagereinheit liegt, verrät Steam nicht direkt. Belegt ist nur der Text fürs Einlagern. Kommt derselbe Artikel später mit einem unbekannten Text zurück, gilt er als herausgeholt. Texte für Charms, Patches und Terminals sind nicht belegt.

## Wie die Bilanz von Kisten und Trade-Ups entsteht

`crafts.js` nimmt jedes Ereignis, bei dem eine Kiste geöffnet oder ein Trade-Up gemacht wurde, und rechnet Ergebnis minus Einsatz.

- Kisten und Skins zählen mit ihrem Kaufpreis, zuerst Gekauftes zuerst. Nicht gekaufte Kisten zählen mit 0 €, nicht gekaufte Skins im Trade-Up mit ihrem Preis an dem Tag.
- Schlüssel kommen aus den Käufen im Steam-Shop. Fehlt der passende, gilt der Preis des zeitlich nächsten Schlüsselkaufs, ganz ohne Schlüsselkauf 2,35 €.
- Das Ergebnis zählt mit dem Erlös, falls es verkauft wurde, sonst mit dem heutigen Preis. Fehlt ein Preis, zählt die ganze Öffnung nicht mit, die Seite nennt ihre Zahl.

## Sprachen

Deutsch, Englisch, Russisch und Polnisch. Beim ersten Start gilt die Sprache von Windows, sonst Englisch. Umgestellt wird in den Einstellungen, danach startet SkinLedger neu. Die Wahl steht in `language.txt` im Datenordner. Die Erweiterung übernimmt die Sprache des Programms beim nächsten Aktualisieren.

Im Code steht jeder Text auf Deutsch und mit ``t`…` `` davor (`extension/lib/i18n.js`). Der deutsche Text ist der Schlüssel in `extension/lib/texts.js`, `{0}` steht für den ersten eingesetzten Wert. Wer einen Text ändert oder ergänzt, trägt dort `[Englisch, Russisch, Polnisch]` ein, sonst schlägt `npm test` fehl. Mehrzahl geht mit `plural`, die Formen stehen dann als Liste da: Englisch zwei, Russisch und Polnisch drei.

Artikelnamen bleiben Englisch wie bei Steam. Der Datentest ist nur Deutsch.

## Tests

`npm test` lässt sie in einem unsichtbaren Edge laufen, ohne Netz und ohne Konto. Im Browser geht es auch direkt mit `tests/index.html`, dann mit dem Schalter `--allow-file-access-from-files`.

## Schrift

Barlow von The Barlow Project Authors, SIL Open Font License 1.1, siehe `extension/fonts/OFL.txt`. Kyrillische Buchstaben hat Barlow nicht, Russisch erscheint deshalb in Segoe UI von Windows.

## Musik

Im Weihnachtsmodus spielt „Stille Nacht“ (Melodie: Franz Xaver Gruber, 1818, gemeinfrei). Satz und Klang stammen aus diesem Projekt, fremde Aufnahmen oder Klänge sind nicht enthalten. `node scripts/winter-music.js` erzeugt `app/ui/winter-music.mp3` neu und braucht dafür `ffmpeg`.
