<img src="assets/icon.svg" width="64" height="64" alt="">

# SkinLedger

Created in [T3 Code](https://t3.codes).

Zeigt, was du bei Steam und CSFloat für CS ausgegeben hast und wie sich die Preise deiner Skins entwickeln. Browser-Erweiterung für Brave, Chrome und Edge. Sie liest nur, alles bleibt lokal.

- **Ausgaben**: eingesetztes eigenes Geld, alle Käufe, Verlauf nach Monat oder Jahr, Aufteilung nach Quelle, Verkäufe auf Wunsch. Alle Einträge gibt es als Liste oder als Kacheln, mit Bild, Suche und CSV-Export.
- **Inventar**: heutiger Wert auf CSFloat, Verlauf über bis zu drei Jahre, Ergebnis seit Kauf, größte Gewinner und Verlierer. Ein Klick ins Diagramm oder ein Datum zeigt, welche Skins an diesem Tag da waren und was sie damals wert waren.
- **Skins**: jeder gekaufte oder vorhandene Artikel als Karte mit Kaufpreis, Verkaufspreis, heutigem Preis und Gewinn oder Verlust. Ein Klick zeigt den ganzen Preisverlauf mit den eigenen Käufen und Verkäufen.

Inventar und Skins haben oben eine Suche, die Schreibweise und Reihenfolge nicht genau nimmt („ak47 redline ft“). Im Inventar findet sie auch, was am gewählten früheren Tag da war.

Unter „Einstellungen“ lässt sich die Farbe der Oberfläche wählen, fertig oder frei. Sie bleibt in diesem Browser gespeichert, auch wenn die übrigen Daten gelöscht werden. Dort gibt es auch einen Weihnachtsmodus mit Schnee, Musik und Rot-Grün.

`test.html` (Link in den Einstellungen) zeigt, was jede Quelle liefert, und prüft, ob der Inventarverlauf zum heutigen Inventar passt.

## Installieren

1. `brave://extensions` öffnen und oben rechts den Entwicklermodus einschalten.
2. „Entpackte Erweiterung laden“ wählen und den Ordner `extension` auswählen.
3. In Brave bei steamcommunity.com und store.steampowered.com angemeldet sein.
4. Auf das SkinLedger-Symbol klicken, unter „Einstellungen“ den CSFloat-Key eintragen und „Aktualisieren“ wählen.

Nach Änderungen am Code reicht es, die Seite neu zu laden. Nur wenn sich Berechtigungen im Manifest ändern, muss die Erweiterung unter `brave://extensions` neu geladen werden. SkinLedger weist darauf hin, wenn das noch aussteht.

Der Zugriff auf `login.steampowered.com` ist nötig, weil Steam abgelaufene Anmeldungen über diese Adresse erneuert. Ohne ihn meldet Brave dann nur „Keine Verbindung“.

## Datenquellen

| Quelle | Aufruf |
|---|---|
| Steam-Markt | `GET steamcommunity.com/market/actions?q=QueryMyHistory&qp=[start,anzahl]` mit Header `x-valve-request-type: queryAction` |
| Steam-Kaufverlauf | `store.steampowered.com/account/history/`, ältere Einträge über `AjaxLoadMoreHistory` |
| CSFloat | `GET csfloat.com/api/v1/me/trades` und `/me/transactions` mit API-Key |
| Preisverläufe | `GET csfloat.com/api/v1/history/<Artikel>/graph`, ohne Key |
| Inventar | `GET steamcommunity.com/inventory/<SteamID>/730/2`, frisch getauschte Artikel unter `/16` |
| Inventarverlauf | `GET steamcommunity.com/my/inventoryhistory/?app[]=730`, ältere Einträge mit `ajax=1` und `cursor[…]` |
| Heutige Angebote | `GET csfloat.com/api/v1/listings/price-list`, niedrigstes Angebot je Artikel |
| Wechselkurse | EZB-Referenzkurs USD/EUR von `data-api.ecb.europa.eu` |

Keine der Steam-Schnittstellen ist dokumentiert. Das ältere `market/myhistory` antwortet seit dem Umbau des Steam-Markts mit 404 (Stand Dezember 2026, ohne Anmeldung geprüft).

## Was wann geladen wird

- Beim Öffnen oder Neuladen der Seite gilt der gespeicherte Stand. Geladen wird nur, was noch fehlt.
- „Aktualisieren“ lädt Käufe und Verkäufe nur so weit zurück, bis Bekanntes kommt (`knownFrom` in `util.js`). Passt etwas nicht zusammen, etwa die Gesamtzahl, wird die Quelle ganz geladen, außerdem alle 30 Tage. „Käufe und Verkäufe neu laden“ in den Einstellungen erzwingt das.
- Jede Quelle wird gespeichert, sobald sie fertig ist. Wer die Seite währenddessen neu lädt, macht dort weiter.
- Ein Preisverlauf wird erneuert, wenn sich das günstigste Angebot seit dem letzten Laden merklich bewegt hat (5 %, ohne Bestand 15 %), spätestens nach 7 Tagen (ohne Bestand 30), und beim Öffnen des Skins. Die Angebote selbst kommen bei jedem Aktualisieren.
- Ändert eine neue Version den Aufbau der gespeicherten Daten, wird in `FORMATS` (`ledger.js`) nur die Zahl der betroffenen Quelle erhöht.
- Der Inventarverlauf kommt beim ersten Mal komplett, in Seiten zu 50 Einträgen mit Pause. Jede Seite wird sofort gespeichert. Danach werden nur neue Einträge geladen, und ältere, falls beim letzten Mal welche fehlten.
- Artikel unter 20 US-Cent bekommen keinen eigenen Preisverlauf, wenn sie nicht gekauft wurden und nicht im Inventar liegen. Für sie gilt auch früher das heutige Angebot.

## Was gezählt wird

- **Eigenes Geld** (Hauptzahl): Steam-Käufe minus Steam-Verkäufe plus CSFloat-Einzahlungen minus Auszahlungen. Käufe aus Verkaufserlösen zählen so nicht nochmal.
- **Alle Käufe**: Summe sämtlicher Käufe, auch der aus Verkaufserlösen bezahlten.
- Steam-Markt: Käufe inklusive Käufergebühr, Verkäufe nach Gebühren.
- Steam-Shop: nur CS-Einträge. Markt-Sammeleinträge und Guthaben-Aufladungen zählen nicht, Erstattungen werden abgezogen.
- CSFloat: nur abgeschlossene Trades (`verified`). Verkäufe zählen mit dem Betrag, den CSFloat gutgeschrieben hat, also nach 2 % Gebühr. Fehlt die Gutschrift, werden die 2 % geschätzt. Strafen und Einzahlungsgebühren sind nicht enthalten.
- US-Dollar werden mit dem EZB-Kurs vom Tag des Geschäfts umgerechnet.
- Scheitert ein Abgleich, bleibt der letzte vollständige Stand der Quelle erhalten.

## Wie Preise und Ergebnisse entstehen

- „Heute“ ist der übliche Verkaufspreis auf CSFloat (Median der letzten sieben Verkaufstage), höchstens aber das günstigste Angebot. Liegt der letzte Verkauf über 45 Tage zurück, gilt das Angebot.
- Verkäufe und Bestand sind getrennte Posten. Verkauft gilt zuerst, was zuerst gekauft wurde. Gewinn und Verlust vergleichen mit dem tatsächlich bezahlten Preis, Verkäufe zählen nach Gebühren.
- Skins, die oft mit teuren Stickern verkauft werden, haben bei CSFloat viel zu hohe Tagesdurchschnitte. Ihr Verlauf wird auf das günstigste Angebot umgerechnet, das Fenster sagt das dazu.
- Das Inventardiagramm hat zwei Ansichten. „Wie es war“ zeigt, was an jedem Tag wirklich im Inventar lag. „Nur heutige Artikel“ zeigt, was die heute vorhandenen Artikel früher wert waren.
- Dollarpreise werden mit dem EZB-Kurs des jeweiligen Tages umgerechnet. CSFloat-Verläufe reichen höchstens bis 2020 zurück.
- Pro Artikel gibt es einen Preis. Float, Sticker und Doppler-Phasen zählen nicht extra. Die Verkaufsgebühr von CSFloat (2 %) ist beim heutigen Wert nicht abgezogen, unter „Skins“ steht, wie viel das wäre.
- Artikel in Lagereinheiten und solche, die gerade zum Verkauf stehen, liefert Steam nicht mit dem Inventar. Sie erscheinen als „Nicht mehr da“, ebenso geöffnete Kisten.
- Bis zu sechs Preisverläufe laden gleichzeitig. CSFloat erlaubt etwa 500 Abrufe pro Tag, was dann noch fehlt, kommt beim nächsten Mal.

## Wie das Inventar von früher entsteht

Steam nennt nur Zu- und Abgänge, keine früheren Bestände. SkinLedger rechnet deshalb vom heutigen Inventar rückwärts (`stock.js`): Was an einem Tag dazukam, war vorher nicht da, was wegging, war vorher noch da.

- Getauschte Artikel stehen bei Steam doppelt im Verlauf: beim Trade („You traded with …“) und noch einmal ohne Handelspartner („Traded“), wenn nach sieben Tagen der Handelsschutz endet. Der zweite Eintrag zählt nicht, wenn derselbe Artikel mindestens sechs Tage vorher aus einem Trade kam.
- Fehlt im Verlauf ein Abgang, etwa bei Lagereinheiten, lässt sich nicht sagen, wie lange ein Artikel da war. Solche Stücke fehlen in früheren Beständen, die Tagesansicht nennt ihre Zahl.
- Gerechnet wird nur mit einem Inventar, das beim selben Aktualisieren geladen wurde wie der Verlauf.
- Namen von Handelspartnern werden weder gespeichert noch angezeigt.

## Tests

Laufen im Browser, ohne Netz und ohne Konto:

```
msedge --headless=new --user-data-dir=%TEMP%\skinledger-tests --allow-file-access-from-files --virtual-time-budget=8000 --dump-dom file:///<Projektordner>/tests/index.html
```

## Schrift

Barlow von The Barlow Project Authors, SIL Open Font License 1.1, siehe `extension/fonts/OFL.txt`.
