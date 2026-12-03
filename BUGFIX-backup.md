# Bugfix (dringend, vor v1.1): Backup-Export auf dem iPad ist leer

## Beobachtung (iPad, installierte PWA, Safari)
- Datenbestand: **790 Notenseiten** in mehreren Quellen.
- Export über **beide** Wege (Teilen-Menü und Download) ergibt eine **ZIP-Datei mit 0 KB**. Die Dateien-App meldet beim Entpacken: „Die Datei ist leer oder enthält keine lesbaren Objekte.“
- Es erscheint jedes Mal **zusätzlich eine Textdatei**, die nur „Übe-Hub Backup“ enthält.
- Es gab keine Fehlermeldung in der App. Der Export wurde als erfolgreich dargestellt.
- Ob ein kleines Backup (wenige Seiten) funktioniert, ist noch nicht getestet.
- **Nach vollständigem Neustart der App** (aus dem App-Umschalter beendet) werden alle Noten normal und fehlerfrei angezeigt. Die Bilder in IndexedDB sind also lesbar. Ursache 3 ist damit unwahrscheinlich, Ursache 1 bzw. 2 (Speicher/große Blobs beim Export) am wahrscheinlichsten.

## Wahrscheinliche Ursachen (zu prüfen, nicht vorausgesetzt)
1. **Speicherüberlauf bei der ZIP-Erzeugung:** Das ganze Archiv (geschätzt mehrere hundert MB) wird mit JSZip im Arbeitsspeicher aufgebaut. WebKit auf iPadOS bricht das ab oder liefert einen leeren Blob, ohne dass der Fehler bei der App ankommt.
2. **Große Blob-Übergabe:** Sehr große, per Script erzeugte Blobs kommen über `navigator.share` bzw. Blob-URL-Download als 0-Byte-Datei an.
3. **Nicht lesbare Blobs aus IndexedDB:** bekannter WebKit-Fehler, bei dem gespeicherte Blobs nach einiger Zeit oder nach einem Neustart nicht mehr gelesen werden können. Muss ausgeschlossen werden, weil das auch die Notenanzeige selbst betreffen würde.
4. **Textdatei:** `navigator.share` wird mit `text` oder `title` zusätzlich zu `files` aufgerufen. iOS legt den Text als eigene Datei ab.

## Anforderungen an die Lösung

### A. Nie wieder stilles Scheitern
- Vor dem Übergeben prüfen: Blob-Größe > 0 und plausibel (≥ Summe der Bildgrößen). Bei Abweichung **deutliche Fehlermeldung** statt Teilen.
- Alle Fehler (auch Out-of-Memory-Abbrüche, abgelehnte Promises, `share`-Fehler) abfangen und anzeigen. `lastBackupAt` nur nach nachweislich erfolgreichem Export setzen.
- Nach dem Erzeugen jedes Teils: kurze Selbstprüfung (ZIP-Verzeichnis lesbar, Anzahl Einträge stimmt).

### B. Speicherschonender Export: Backup in Teilen
- Backup wird in **mehrere ZIP-Dateien** aufgeteilt, Standardgrenze **ca. 100 MB pro Teil** (Konstante, leicht änderbar):
  - `uebe-hub-backup-YYYY-MM-DD-teil-1-von-N.zip`, …
  - `data.json` vollständig in **Teil 1**, dazu ein Manifest (`backupId`, `partCount`, Liste aller `pageId`s je Teil, Prüfsummen oder Größen).
  - Jeder weitere Teil enthält Bilder und eine kleine `part.json` (`backupId`, Teilnummer).
- Teile werden **nacheinander** erzeugt und einzeln übergeben (pro Teil ein Teilen-Vorgang bzw. Download, mit Anzeige „Teil 2 von 5 – bereit, jetzt sichern“). Speicher zwischen den Teilen freigeben.
- Bilder ohne Kompression (STORE) hinzufügen. Prüfen, ob eine Streaming-Lösung (z. B. `fflate` oder `client-zip`) den Spitzenspeicher weiter senkt, und die speicherschonendste Variante wählen.
- Fortschrittsanzeige über alle Teile.

### C. Import mehrerer Teile
- Import akzeptiert **mehrere Dateien auf einmal** (Mehrfachauswahl in der Dateien-App).
- Prüft anhand des Manifests: gleiche `backupId`, alle Teile vorhanden, nichts doppelt. Sonst klare Meldung, welcher Teil fehlt, **bevor** irgendetwas gelöscht wird.
- Ältere Einzeldatei-Backups (falls je erfolgreich erzeugt) bleiben importierbar.
- Erst nach vollständiger Prüfung im Modus „Ersetzen“ die bestehenden Daten löschen. Bilder teilweise einlesen, ohne alles gleichzeitig im Speicher zu halten.

### D. Textdatei entfernen
- `navigator.share({ files: [file] })` **ohne** `text` und `title` aufrufen.

### E. Datenprüfung (Einstellungen)
- Neuer Button „**Daten prüfen**“: Liest jedes gespeicherte Notenbild einmal tatsächlich aus (z. B. `blob.slice(0, 16).arrayBuffer()`) und meldet: „790 von 790 Seiten lesbar“ bzw. listet nicht lesbare Seiten mit Quelle und Seitenzahl.
- Das klärt Ursache 3. Falls Blobs tatsächlich unlesbar werden: Speicherform auf **ArrayBuffer statt Blob** in IndexedDB umstellen (bekannte Abhilfe für den WebKit-Fehler), inklusive Migration aller noch lesbaren Bilder.
- Die Export-Funktion führt diese Prüfung automatisch vorab aus und bricht mit Erklärung ab, wenn Seiten nicht lesbar sind.

## Tests
- [ ] Playwright **mit WebKit**: synthetischer Bestand von **800 Seiten à ca. 500 KB** → Export erzeugt mehrere Teile, jeder > 0 Byte und gültig. Import aller Teile in eine leere App → Roundtrip identisch.
- [ ] Unit-Test: Aufteilung respektiert die Teilgrenze, jede Seite liegt in genau einem Teil, Manifest stimmt.
- [ ] Import mit fehlendem Teil → Abbruch mit Meldung, **bestehende Daten unverändert**.
- [ ] Simulierter Fehler bei der ZIP-Erzeugung → Fehlermeldung, `lastBackupAt` unverändert.
- [ ] Teilen erzeugt keine zusätzliche Textdatei.
- [ ] Datenprüfung erkennt eine absichtlich beschädigte Seite.
- [ ] **Manuell auf dem iPad** mit dem echten Bestand (790 Seiten): Export aller Teile in „Dateien“, jede Datei lässt sich in der Dateien-App entpacken. Import auf einem zweiten Gerät (iPhone oder Surface) ist vollständig.

## Reihenfolge
Zuerst **A + D**, dann **B + C** (Kern der Lösung), danach **E** als zusätzliche Absicherung. Wenn Claude Code mit einer schnellen Diagnose (z. B. Export eines Bestands mit nur wenigen Seiten oder Messen der Blob-Größe vor dem Teilen) die Ursache eindeutig bestätigen kann, das vorab tun. Erst danach mit v1.1 weitermachen.
