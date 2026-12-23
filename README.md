<img src="assets/icon.svg" width="64" height="64" alt="">

# SkinLedger

Created in [T3 Code](https://t3.codes).

Zeigt, was du bei Steam und CSFloat für CS ausgegeben hast und wie sich die Preise deiner Skins entwickeln. Browser-Erweiterung für Brave, Chrome und Edge. Sie liest nur, alles bleibt lokal.

- **Ausgaben**: eingesetztes eigenes Geld, alle Käufe, Verlauf nach Monat oder Jahr, Aufteilung nach Quelle, Verkäufe auf Wunsch, durchsuchbare Liste mit CSV-Export.
- **Inventar**: heutiger Wert, Verlauf über bis zu drei Jahre, größte Gewinner und Verlierer.
- **Skins**: jeder gekaufte oder vorhandene Artikel mit Preisverlauf, Änderung seit dem Kauf und den eigenen Käufen und Verkäufen im Diagramm.

`test.html` (Link in den Einstellungen) zeigt, was jede Quelle liefert.

## Installieren

1. `brave://extensions` öffnen und oben rechts den Entwicklermodus einschalten.
2. „Entpackte Erweiterung laden“ wählen und den Ordner `extension` auswählen.
3. In Brave bei steamcommunity.com und store.steampowered.com angemeldet sein.
4. Auf das SkinLedger-Symbol klicken, unter „Einstellungen“ den CSFloat-Key eintragen und „Aktualisieren“ wählen.

Nach Änderungen am Code die Erweiterung unter `brave://extensions` neu laden.

## Datenquellen

| Quelle | Aufruf |
|---|---|
| Steam-Markt | `GET steamcommunity.com/market/actions?q=QueryMyHistory&qp=[start,anzahl]` mit Header `x-valve-request-type: queryAction` |
| Steam-Kaufverlauf | `store.steampowered.com/account/history/`, ältere Einträge über `AjaxLoadMoreHistory` |
| CSFloat | `GET csfloat.com/api/v1/me/trades` und `/me/transactions` mit API-Key |
| Preisverläufe | `GET steamcommunity.com/market/actions?q=QueryPriceHistory&qp=[730,name]`, gleicher Header |
| Inventar | `GET steamcommunity.com/inventory/<SteamID>/730/2`, frisch getauschte Artikel unter `/16` |
| CSFloat-Preise | `GET csfloat.com/api/v1/listings/price-list`, niedrigstes Angebot je Artikel |
| Wechselkurse | EZB-Referenzkurs USD/EUR von `data-api.ecb.europa.eu` |

Keine der Steam-Schnittstellen ist dokumentiert. Das ältere `market/myhistory` antwortet seit dem Umbau des Steam-Markts mit 404 (Stand Dezember 2026, ohne Anmeldung geprüft).

## Was gezählt wird

- **Eigenes Geld** (Hauptzahl): Steam-Käufe minus Steam-Verkäufe plus CSFloat-Einzahlungen minus Auszahlungen. Käufe aus Verkaufserlösen zählen so nicht nochmal.
- **Alle Käufe**: Summe sämtlicher Käufe, auch der aus Verkaufserlösen bezahlten.
- Steam-Markt: Käufe inklusive Käufergebühr, Verkäufe nach Gebühren.
- Steam-Shop: nur CS-Einträge. Markt-Sammeleinträge und Guthaben-Aufladungen zählen nicht, Erstattungen werden abgezogen.
- CSFloat: nur abgeschlossene Trades (`verified`). Verkäufe zählen mit dem Betrag, den CSFloat gutgeschrieben hat. Strafen und Einzahlungsgebühren sind nicht enthalten.
- US-Dollar werden mit dem EZB-Kurs vom Tag des Geschäfts umgerechnet.
- Scheitert ein Abgleich, bleibt der letzte vollständige Stand der Quelle erhalten.

## Wie Preise und Inventarwert entstehen

- Der Inventarverlauf zeigt, was die **heute** vorhandenen Artikel früher wert waren. Frühere Käufe und Verkäufe verändern ihn nicht.
- „Seit Kauf“ vergleicht den Steam-Preis am Kauftag mit dem Steam-Preis heute, nicht mit dem bezahlten Betrag. Weil CSFloat meist günstiger ist, sähe sonst jeder Kauf dort sofort wie ein Gewinn aus.
- Steam-Preise enthalten die Käufergebühr. Beim Verkauf kommt weniger an.
- Einzelne Ausreißer werden geglättet (Median aus drei, bei selten verkauften Artikeln aus fünf Werten). Vor dem ersten bekannten Verkauf gilt der erste Preis.
- Pro Artikel gibt es einen Preis. Float, Sticker und Doppler-Phasen zählen nicht extra, sehr teure Artikel stoßen an Steams Preisgrenze.
- Artikel in Lagereinheiten und solche, die gerade zum Verkauf stehen, liefert Steam nicht mit dem Inventar. Sie erscheinen als „Nicht mehr da“, ebenso geöffnete Kisten.
- Preisverläufe werden nacheinander mit Pause geladen und höchstens einmal am Tag erneuert.

## Tests

Laufen im Browser, ohne Netz und ohne Konto:

```
msedge --headless=new --user-data-dir=%TEMP%\skinledger-tests --allow-file-access-from-files --virtual-time-budget=8000 --dump-dom file:///<Projektordner>/tests/index.html
```
