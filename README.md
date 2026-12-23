<img src="assets/icon.svg" width="64" height="64" alt="">

# SkinLedger

Created in [T3 Code](https://t3.codes).

Zeigt, was du bei Steam und CSFloat für CS ausgegeben hast. Browser-Erweiterung für Brave, Chrome und Edge. Sie liest nur, alles bleibt lokal.

Das Dashboard zeigt das eingesetzte eigene Geld, alle Käufe, den Verlauf nach Monat oder Jahr, Aufteilung nach Quelle, Verkäufe auf Wunsch und eine durchsuchbare Liste mit CSV-Export. `test.html` (Link in den Einstellungen) zeigt, was jede Quelle liefert.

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

## Tests

Laufen im Browser, ohne Netz und ohne Konto:

```
msedge --headless=new --user-data-dir=%TEMP%\skinledger-tests --allow-file-access-from-files --virtual-time-budget=8000 --dump-dom file:///<Projektordner>/tests/index.html
```
