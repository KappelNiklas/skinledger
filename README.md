<img src="assets/icon.svg" width="64" height="64" alt="">

# SkinLedger

SkinLedger zeigt dir, was du bei Steam und CSFloat für CS ausgegeben hast, was deine Skins heute wert sind und ob du im Plus oder Minus bist.

**[SkinLedger für Windows herunterladen](https://github.com/KappelNiklas/skinledger/releases/latest/download/SkinLedger-Setup.exe)** (rund 100 MB, kostenlos)

![Inventar in SkinLedger: heutiger Wert und Verlauf über ein Jahr](docs/bilder/inventar.png)

<a href="docs/bilder/skins.png"><img src="docs/bilder/skins.png" width="49%" alt="Skins als Karten mit Kaufpreis, heutigem Preis und Gewinn oder Verlust"></a> <a href="docs/bilder/ausgaben.png"><img src="docs/bilder/ausgaben.png" width="49%" alt="Ausgaben der letzten zwölf Monate nach Steam-Markt, Steam-Shop und CSFloat"></a>

Die Käufe, Bestände und Verläufe auf den Bildern sind erfunden.

## Was es kann

- **Ausgaben:** wie viel eigenes Geld in CS steckt, nach Monat, Jahr und Quelle. Käufe aus Verkaufserlösen zählen nicht doppelt.
- **Inventar:** heutiger Wert auf CSFloat und Verlauf über bis zu drei Jahre. Ein Klick auf einen Tag zeigt, welche Skins damals da waren.
- **Skins:** jeder Skin als Karte mit Kaufpreis, heutigem Preis, Gewinn oder Verlust und Preisverlauf.
- **Kisten und Trade-Ups:** was sie gekostet und gebracht haben.
- **Rückblick:** dein CS-Jahr auf einer Seite, auch als Bild zum Speichern.
- **Wunschliste und Preisalarme:** Skins beobachten und eine Windows-Meldung bekommen, wenn der Preis passt.
- **Hat es sich gelohnt?** Vergleicht deine Skins mit demselben Geld in einem nachgebildeten Welt-ETF.
- **Verkaufshilfe:** was ein Verkauf nach Gebühren bringt, bei CSFloat und am Steam-Markt.
- **Käufe von anderen Seiten:** selbst eintragen, aus einer CSV- oder JSON-Datei einlesen oder im Browser mit „Diese Seite übernehmen“ holen.
- **Vier Sprachen:** Deutsch, Englisch, Russisch und Polnisch, umzustellen in den Einstellungen.
- **Sicherung:** alle Daten in einer Datei, auf Wunsch jede Woche oder jeden Monat von selbst.

![„Hat es sich gelohnt?“: Skins und Welt-ETF im Verlauf](docs/bilder/gelohnt.png)

## Einrichten

Du brauchst Windows und Brave, Chrome oder Edge. Gelesen werden deine Daten über eine Browser-Erweiterung, denn nur im Browser bist du bei Steam angemeldet. Sie liegt dem Programm bei.

1. **Installieren:** [SkinLedger-Setup.exe](https://github.com/KappelNiklas/skinledger/releases/latest/download/SkinLedger-Setup.exe) herunterladen und starten. Windows warnt womöglich, weil der Installer nicht signiert ist. Dann auf „Weitere Informationen“ und „Trotzdem ausführen“ klicken, aber nur, wenn die Datei von hier stammt.
2. **Erweiterungsseite öffnen:** SkinLedger zeigt dir beim ersten Start die Adresse für deinen Browser, zum Beispiel `chrome://extensions`. Schalte dort den Entwicklermodus ein.
3. **Erweiterung laden:** Klicke auf „Entpackte Erweiterung laden“ und wähle den Ordner, den SkinLedger dir nennt.
4. **Anmelden:** Melde dich im selben Browser bei [steamcommunity.com](https://steamcommunity.com), [store.steampowered.com](https://store.steampowered.com) und, falls du es benutzt, [csfloat.com](https://csfloat.com) an.
5. **Daten laden:** Steht in SkinLedger „Browser verbunden“, klicke auf „Aktualisieren“. Das erste Mal dauert ein paar Minuten, lass den Browser so lange offen.

Neue Versionen meldet SkinLedger selbst, ein Klick installiert sie. Die Erweiterung aktualisiert sich dabei mit, solange sie aus dem Ordner geladen ist, den SkinLedger dir genannt hat.

## Gut zu wissen

- **CSFloat geht ohne API-Key.** Es reicht, im Browser angemeldet zu sein. CSFloat verbietet in seinen [Bedingungen](https://csfloat.com/legal/terms-of-service) allgemein, Daten automatisch auszulesen, und das gilt womöglich auch hier. Der von CSFloat beschriebene Weg ist ein eigener Key, den du in den Einstellungen eintragen kannst.
- **„Diese Seite übernehmen“ ist neu** und mit echten Handelsseiten noch nicht geprüft. Vor dem Speichern siehst du eine Vorschau, sieh sie dir genau an. Manche Seiten verbieten automatisches Auslesen, bei den bekannten warnt SkinLedger vorher.
- **Preise sind Schätzungen** nach Verkäufen und Angeboten auf CSFloat. Float, Muster und Sticker rechnet SkinLedger nicht ein.

## Datenschutz

Deine Käufe, Verkäufe und dein Inventar bleiben auf deinem Rechner, SkinLedger hat keinen eigenen Server und ändert nichts an deinen Konten. Ins Netz geht es nur, um Daten, Preise, Kurse, Bilder und neue Versionen abzurufen, [hier stehen die Quellen](docs/technik.md#datenquellen).

## Mehr

[Technik und Einzelheiten](docs/technik.md): wie gerechnet wird, was SkinLedger wann lädt und wie du es selbst baust.

SkinLedger ist ein privates Projekt und nicht mit Valve oder CSFloat verbunden. Steam und Counter-Strike sind Marken von Valve.

Created in [T3 Code](https://t3.codes).
