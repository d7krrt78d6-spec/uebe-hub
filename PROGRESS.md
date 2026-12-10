# Fortschritt

## Meilenstein 1: Grundgerüst (fertig)

**Umfang**
- Vite 8 + Svelte 5 + TypeScript 6, Hash-Router, Seitenleiste (ab 700 px) bzw. Tab-Leiste (iPhone).
- Dexie-Schema v1 mit allen Tabellen aus SPEC §4 (Migrationsregeln in `src/db/db.ts`), Seed für 18 Kategorien und 13 Quellen, Settings-Datensatz.
- Theme: System/Hell/Dunkel über CSS-Variablen, Safe-Area-Insets, Tap-Ziele ≥ 44 px.
- Einstellungen: Theme, Noten-Invertierung (Flag, wirkt ab Meilenstein 2), Standardlänge, Pausen, Signal/Vibration, Speicherstatus mit `persist()`-Anforderung, Reset mit doppelter Bestätigung, Version.
- PWA: Manifest, Service Worker (Workbox, Update-Hinweis), eigene Icons (`npm run icons`), GitHub-Pages-Workflow, README.
- `uuid()`-Fallback, weil `crypto.randomUUID` über http im WLAN fehlt.

**Stand der Prüfungen**
- `npm run check`: 0 Fehler, `npm test`: 8/8 grün, `npm run build`: ok (PWA, 15 Precache-Einträge).
- Im Dev-Server geprüft: Seed legt 18 Kategorien an, Navigation und Dunkelmodus funktionieren.

**Noch nicht geprüft**
- Offline-Start und Installation als PWA (braucht Produktions-Build über HTTPS, am besten nach dem ersten Deploy auf dem iPad).
- Playwright-Smoke-Test: kommt mit einem späteren Meilenstein.

**Platzhalter für später:** Generator-Buttons (M4), Backup-Buttons (M7), Verlauf (M6).

## Meilenstein 2: Quellen & Import (fertig)

**Umfang**
- Import (`src/import/`): PDF (pdf.js, eigener Worker, Seite für Seite → JPEG, lange Kante 2400 px, Thumbnails 300 px), Bilder (JPG/PNG/HEIC → JPEG, EXIF-Ausrichtung, weißer Hintergrund). Mehrere Dateien in natürlicher Namensreihenfolge, jede Seite wird sofort gespeichert (flacher Speicherverbrauch, Abbrechen behält den Stand). Datei-Dialog und Drag & Drop, Fortschritt „Seite 37 / 212“.
- Seitenverwaltung (`src/db/pages.ts`): Anhängen, Löschen (inkl. Bilder und Verweise aus Übungen), Umsortieren (±1, Anfang, Ende), 90°-Drehung, gedruckte Seitenzahl setzen oder ab einer Seite fortlaufend nummerieren, Quelle löschen.
- UI: Quellenliste mit Cover, Seitenzahl und Übungsanzahl, Quelle anlegen/bearbeiten/löschen, Detailansicht mit Thumbnail-Raster (lazy), Bearbeitungsmodus mit Mehrfachauswahl, Import-Dialog.
- `ScoreViewer`: Pinch-Zoom und Doppeltipp, Wischen und Randtipp zum Blättern, Pfeiltasten/Bild-Tasten (Blätterpedal), Vollbild (UI ausblenden), Invertierung nur im Dunkelmodus, aktuelle Seite ±1 vorgeladen, `crop`-Unterstützung (wird in Meilenstein 3 genutzt).

**Prüfungen**
- `npm run check` 0 Fehler, 19 Tests grün (u. a. Seitenoperationen, Natursort, synthetisches Test-PDF), Build ok.
- Im Browser: synthetisches PDF mit 230 Seiten plus ein PNG in 18 s importiert, UI blieb flüssig (größte Frame-Lücke 34 ms). Durchblättern, Drehen und Seitenzahl-Nummerierung funktionieren.

**Noch nicht geprüft**
- Touch-Gesten (Pinch, Wischen, Doppeltipp) und HEIC auf dem echten iPad. Die Pointer-Logik ist implementiert, aber nur Tastatur und Klicks wurden getestet.
- Ausschnitt-Darstellung im ScoreViewer (kommt mit dem Ausschnitt-Editor in Meilenstein 3).
- Umsortieren per Ziehen: derzeit nur über Buttons.

## Meilenstein 3: Übungen (fertig)

**Umfang**
- Übungs-CRUD (`src/db/exercises.ts`): anlegen, bearbeiten, löschen (auch aus gespeicherten Programmen), Favorit/aktiv umschalten; Eingaben werden bereinigt (Dauer, Mindestdauer ≤ Richtdauer, Tags, Tempo).
- Formular mit Kategorien (erste = Hauptkategorie, bestimmt den Programmabschnitt), Quelle, Seiten und Ausschnitten, Schwierigkeit, Dauer, Tempo, Hinweisen, Tags, Favorit, aktiv. Seitenwahl über die Thumbnails der Quelle, danach optional ein Ausschnitt. Mehrere Verweise pro Übung (auch über mehrere Seiten), umsortierbar, mit Live-Vorschau im ScoreViewer.
- `CropEditor`: Rahmen aufziehen, Ecken ziehen, Rahmen verschieben (Pointer Events, Touch und Pencil); normierte Koordinaten 0..1 (`src/lib/crop.ts`).
- Liste mit Kategorie-Kacheln als Einstieg (mehrfach wählbar), Volltextsuche (ohne Groß/Kleinschreibung und Umlaute), Filter (Quelle, Schwierigkeit, Favoriten, aktiv/inaktiv, „lange nicht geübt“ > 14 Tage), Sortierung (Titel, Quelle und Seite, zuletzt geübt, Schwierigkeit). Filterzustand bleibt beim Wechsel zur Detailseite erhalten.
- Detailansicht mit ScoreViewer, Angaben, Verlauf der Übung (leer bis Meilenstein 5), „Jetzt üben“ und „Zum Programm hinzufügen“ noch deaktiviert (M5 und M4).
- Kategorienverwaltung: anlegen, umbenennen, Phase und Farbe, sortieren, archivieren; Löschen nur ohne Übung, die sie als einzige Kategorie hat, sonst mit Zielkategorie.
- Aus der Quelle: im Durchblättern „+ Übung daraus erstellen“ öffnet das Formular mit der Seite und direkt dem Ausschnitt-Editor.

**Prüfungen**
- `npm run check` 0 Fehler, 33 Tests grün (Filter, Suche, Sortierung, Crop-Geometrie, Kategorie-Löschregeln, CRUD), Build ok.
- Im Browser: Übung aus Quellenseite erstellt, Ausschnitt gezogen, gespeichert; Detail zeigt nur den Ausschnitt. Kategoriefilter und Suche geprüft.

**Noch nicht geprüft**
- Ausschnitt-Editor mit Finger oder Pencil auf dem iPad (getestet mit Maus-Ziehen).
- Kategorie löschen mit Zielkategorie über die Oberfläche (Logik per Test abgedeckt).

## Meilenstein 4: Generator (fertig)

**Umfang**
- `src/generator/` als reine Funktionen ohne DB-Zugriff: `budget.ts` (Zeittabelle als Konstante, Pausenzeit verteilt sich bei „Pausen aus“ anteilig auf Technik und Repertoire), `prng.ts` (Seed-PRNG), `pauses.ts` (nach ca. 13 Min. Spielzeit, 1 bis 3 Min., nie am Anfang, am Ende oder im/nach dem Einblasen-Block), `select.ts` (Gewichtung als Liste von Faktorfunktionen: Fokus ×4, Staleness 1 bis 3, Favorit ×1,3; Vielfalt in der Technik; Fokus-Anteil 50 bis 70 % der Technik- und Repertoire-Zeit; Kürzen bis zur Mindestdauer), `index.ts` (`generateProgram`, `rerollProgram` mit Sperren, `swapCandidate`), `edit.ts` (Dauer, Entfernen, Verschieben, Sperren, Einfügen).
- Invariante: Summe aller Schritte = gewählte Länge, sobald mindestens eine aktive Übung existiert. Phasen ohne Übungen geben ihre Minuten an die anderen ab und erzeugen einen Hinweis („Keine Übungen für Cool-down vorhanden.“). Reichen die Übungen nicht, werden sie verlängert (Hinweis).
- Ohne aktive Übungen entsteht ein leeres Programm mit Hinweis (die Summe kann dann nicht stimmen).
- `Program` hat zwei optionale Zusatzfelder: `pausesEnabled` und `warnings`.
- Startseite: 30/45/60/90 Min., Fokus-Chips, Pausen-Schalter, Vorlagen, „Lange nicht geübt“ (5 Übungen). Das generierte Programm wird als Entwurf (`programs`-Eintrag `current`) gespeichert und überlebt ein Neuladen.
- Programm-Vorschau (`/programm`): Gesamtzeit live mit Abweichung vom Ziel, Tauschen, Sperren, Dauer ±1, Entfernen, Umsortieren per Ziehen am Griff (Touch, Pencil) oder Pfeiltasten, Übung per Suche hinzufügen, „Neu würfeln“, als Vorlage speichern. Vorlagen öffnen als Kopie.
- „Starten“ ist noch deaktiviert (Meilenstein 5).

**Prüfungen**
- `npm run check` 0 Fehler, 56 Tests grün. Generator-Tests: Summe exakt für alle Längen, mit und ohne Pausen, 150 Seeds, auch mit 1 bis 3 Übungen und fehlenden Phasen; Pausenregeln; Fokus-Anteil (mit Fokus > 45 %, ohne < 25 %); Vielfalt; Staleness-Bevorzugung (> 1,4× häufiger); Sperren bleiben beim Neu-Würfeln; Tauschen nur innerhalb der Kategorie und ohne Duplikate.
- Im Browser: Programm mit Fokus erzeugt, Sperren, Neu würfeln, ±1 Min., Tauschen, Entfernen, Vorlage speichern und öffnen funktionieren.
- Beim Test gefunden und behoben: Svelte-State-Proxys lassen sich nicht in IndexedDB speichern (DataCloneError). Das Programm liegt deshalb in `$state.raw`. Wer künftig Objekte aus `$state` in Dexie schreibt, muss `$state.snapshot` nutzen.

**Noch nicht geprüft**
- Ziehen zum Umsortieren mit dem Finger auf dem iPad (Pointer-Events umgesetzt, nur Pfeiltasten getestet).

## Meilenstein 5: Übe-Modus (fertig)

**Umfang**
- `src/practice/engine.ts`: reiner, zeitstempelbasierter Zustandsautomat (Timer, Pause/Weiter, +1 Min., Fertig/Überspringen, Übergang zwischen Übungen, Abbruch, Wiederherstellen, Zusammenfassung, Session-Aufbau). Nichts zählt Ticks, alles wird aus `now` berechnet, daher stimmt der Timer nach Hintergrund oder Bildschirmsperre.
- Datenbank-Schema **v2** (neue Tabelle `practice`, ein Datensatz für die laufende Einheit; Migration von v1 getestet). Der Zustand wird bei jeder Änderung und alle 10 Sekunden als Herzschlag gespeichert.
- Ansicht `/ueben`: iPad quer Noten ca. 70 % und Panel rechts, Hochformat und iPhone Noten oben und einklappbares Panel unten. Panel mit Titel, Quelle und Seite, Tempo, Übehinweisen, Timer, Schrittbalken, Gesamtfortschritt („23 / 60 Min.“), Pause/Weiter, Fertig, Überspringen, +1 Min., optionalem Tempo (±4) und Notiz, kommenden Schritten. Pausen-Schritte zeigen einen großen Countdown statt Noten. Leertaste = Pause/Weiter, Pfeiltasten blättern (ScoreViewer).
- Am Schrittende Signalton (Web Audio) und Vibration, falls aktiviert und verfügbar. Kein automatischer Wechsel, der Timer läuft ins Minus. Übergangs-Countdown zwischen zwei Übungen (Einstellung „Übergang“), mit „Jetzt starten“.
- Wake Lock solange der Übe-Modus offen ist (wird bei Rückkehr in den Vordergrund neu angefordert).
- Fortsetzen: Nach Neuladen oder App-Neustart bleibt der Timer pausiert (Zeit bis zum letzten Herzschlag zählt), Hinweis auf der Startseite („Fortsetzen“ oder „Verwerfen“).
- Abbruch: „Beenden“ fragt, ob der Stand gespeichert werden soll. Zusammenfassung mit Bewertung und Notiz, dann `Session` speichern, `lastPracticedAt` und `practiceCount` der erledigten Übungen aktualisieren. Wurde ein Tempo eingetragen, wird `tempoCurrent` der Übung entsprechend gesetzt.
- Einzel-Übe-Modus über „Jetzt üben“ in der Übungsdetailansicht: eine Übung mit Stoppuhr.

**Prüfungen**
- `npm run check` 0 Fehler, 77 Tests grün (Timer nach Sperre, Pause, +1 Min. und Alarm, Übergänge, Wiederherstellen, Session-Aufbau, Speichern mit Aktualisierung der Übungen, Migration v1 zu v2).
- Im Browser: Programm gestartet, Neuladen mit Fortsetzen (7 Min. nachgezählt, −2:00 Überzeit, +1 Min.), Übergang, Tempo, Pause, Durchlauf bis zur Zusammenfassung, Speichern (Session, `practiceCount`, Tempo aktualisiert), Beenden-Dialog, Einzelmodus mit Ausschnitt, Querformat.

**Noch nicht geprüft**
- Echte Bildschirmsperre und Wake Lock auf dem iPad, Signalton und Vibration (iOS hat keine Vibration im Browser), App-Neustart als installierte PWA.
- Der Verlauf-Bildschirm zeigt Einheiten erst in Meilenstein 6.

## Meilenstein 6: Verlauf & Startseite (fertig)

**Umfang**
- `src/lib/stats.ts` (rein, getestet): Wochen ab Montag mit KW, Minuten pro Woche, pro Tag und pro Kategorie (nach Hauptkategorie, gelöschte Übungen als eigene Zeile), letzte Einheit, „Lange nicht geübt“ (5 aktive Übungen mit ältestem `lastPracticedAt`, nie geübte zuerst), Backup-Erinnerung, „vor X Tagen“.
- Verlauf (`/verlauf`): Wochenübersicht mit Blättern durch die Wochen, schlichte Balken ohne Chart-Bibliothek (Minuten pro Tag und pro Kategorie, Pausen nicht eingerechnet), Liste aller Einheiten (Datum, Dauer, Bewertung, erledigte Übungen), Detailansicht mit Einträgen, Tempo und Notizen, Einheit löschen.
- Löschen einer Einheit berechnet `practiceCount` und `lastPracticedAt` der betroffenen Übungen aus den übrigen Einheiten neu (`src/db/sessions.ts`).
- Startseite: Kurzstatistik (Minuten diese Woche, letzte Einheit), „Lange nicht geübt“ mit Hinweis, wie lange es her ist, Backup-Hinweis (älter als 14 Tage, oder noch nie und es gibt Daten), Hinweis bei nicht dauerhaftem Speicher (aus Meilenstein 1).

**Prüfungen**
- `npm run check` 0 Fehler, 86 Tests grün (Wochengrenzen, Tagesbuckets, Kategorie-Minuten, Backup-Logik, Löschen mit Neuberechnung).
- Im Browser: Verlauf mit Wochenansicht, Detail, Löschen (Zähler zurückgesetzt), Startseite mit Statistik und Backup-Hinweis.

**Hinweis:** Der Backup-Hinweis verweist auf die Einstellungen, der Export selbst folgt in Meilenstein 7.

## Meilenstein 7: Backup (fertig)

**Umfang**
- `src/backup/`: `format.ts` (Aufbau von `data.json`, Prüfung, schrittweise Migration älterer `schemaVersion`, lesbare Fehlertexte), `export.ts`, `import.ts`.
- Export: `uebe-hub-backup-YYYY-MM-DD.zip` mit `data.json` (alle Tabellen außer Bildern und der laufenden Einheit, mit `schemaVersion` und `exportedAt`) und `pages/<pageId>.jpg`. Bilder werden unkomprimiert abgelegt (STORE), Thumbnails nicht exportiert. Fortschrittsanzeige. Teilen über das Share-Sheet (`navigator.share` mit Datei), sonst Download; beides wird erst per Tipp ausgelöst, weil Safari es nach langer Arbeit sonst ablehnt. `lastBackupAt` wird nach erfolgreichem Teilen oder Herunterladen gesetzt.
- Import: Datei prüfen und Zusammenfassung zeigen (Quellen, Seiten, Übungen, Einheiten, Exportdatum), Modus **Ersetzen**. Reihenfolge für Sicherheit: erst die Bilder, dann ein einziger Transaktionsschritt, der alle Tabellen tauscht und verwaiste Bilder entfernt, danach werden die Thumbnails neu erzeugt. Schlägt ein Bild fehl oder ist das Backup unvollständig, bleiben die alten Daten unverändert. Einstellungen kommen aus dem Backup, der gerätespezifische Speicherstatus (`persistStatus`) bleibt lokal.
- Datenformat bleibt mergefähig (stabile UUIDs, `updatedAt`), Zusammenführen ist weiterhin eine spätere Erweiterung.

**Prüfungen**
- `npm run check` 0 Fehler, 96 Tests grün, darunter der Roundtrip (Export → Zurücksetzen → Import ergibt identische Tabellen und byteidentische Notenbilder), Thumbnails, STORE-Kompression, Fehlerfälle (kein ZIP, fehlende data.json, falsches Format, neuere Version, unvollständig, Abbruch mitten im Import), Migration von Version 1.
- Im Browser: 231 Seiten (10,7 MB): Export in 0,4 s, Daten zurücksetzen, Import in 12 s (überwiegend Thumbnails), danach identische Zähler und identische Bildbytes.

**Noch nicht geprüft**
- Teilen und Speichern in der Dateien-App auf dem iPad, sehr große Backups (mehrere hundert MB) auf dem iPad mit begrenztem Arbeitsspeicher (JSZip hält das Archiv im Speicher).

## Meilenstein 8: Feinschliff (fertig)

**Umfang**
- **Stapel-Import eigener Übungen:** Beim Import in eine Quelle vom Typ „Eigene Übungen“ legt die App pro Datei eine Übung an. `Kategorie - Titel.pdf` (oder `.png`) füllt Titel und Kategorie vor (Groß/Kleinschreibung, Umlaute und Satzzeichen werden großzügig verglichen, Gedankenstrich geht auch). Vorschau vor dem Anlegen, Titel und Kategorie sind änderbar, Dateien ohne passende Kategorie werden nur als Seiten importiert. Eine mehrseitige PDF wird eine Übung mit allen Seiten (`src/import/filename.ts`, `createExercisesFromImport`).
- **iPhone:** Alle Ansichten bei 375 px geprüft. Behoben: Filterleiste der Übungsliste lief über, Listeneinträge werden schmal umbrochen, kürzere Filterbeschriftungen.
- **Smoke-Test (Playwright, `npm run e2e`):** Läuft gegen den Produktions-Build. Ablauf: Kategorien, PDF-Import und Durchblättern, Stapel-Import, Programm erzeugen (Summe exakt 30 Min.), Übe-Modus mit Pause und allen Schritten, Speichern, Verlauf, Backup exportieren, Daten zurücksetzen, Backup importieren. Zweiter Test: Start im **Flugmodus** nach dem ersten Besuch (Service Worker, Neuladen ohne Netz, Navigation).
- **Deploy:** Workflow prüft, testet (inkl. E2E) und veröffentlicht auf GitHub Pages. Build mit Basispfad `/uebe-hub/` geprüft (Manifest, Scope, Assets, Precache). README komplett überarbeitet. Version 1.0.0.

**Prüfungen**
- `npm run check` 0 Fehler, 103 Unit-Tests und 2 E2E-Tests grün, Build ok.

## Abnahmekriterien (SPEC §16)

| Kriterium | Stand |
|---|---|
| Installierbar über HTTPS, Start im Flugmodus | Flugmodus-Start per E2E-Test belegt. Installation als PWA auf dem iPad **noch zu prüfen** (braucht HTTPS-Deploy). |
| PDF mit 200+ Seiten ohne Einfrieren | Erfüllt: 231 Seiten in 18 s, größte Frame-Lücke 34 ms. |
| Einzelne Fotos (JPG/HEIC) in „Lose Blätter“ | JPG und PNG geprüft. **HEIC noch auf dem iPad prüfen.** |
| Ausschnitt-Verweis, im Übe-Modus nur der Ausschnitt | Erfüllt (Browser). Zeichnen mit Pencil **noch auf dem iPad prüfen**. |
| Generator: Summe exakt, viele Seeds, wenige Übungen | Erfüllt (Unit-Tests). |
| Fokus stärker vertreten, Mischung, Staleness (statistisch) | Erfüllt (Unit-Tests). |
| Gesperrte Schritte bleiben beim Neu-Würfeln | Erfüllt (Unit-Test, Browser). |
| Timer nach 5 Min. Sperre, Fortsetzen nach App-Abbruch | Zeitstempel-Logik und Wiederherstellen per Unit-Test und Browser belegt. **Echte Bildschirmsperre auf dem iPad noch prüfen.** |
| Nach der Einheit `lastPracticedAt` und Verlauf | Erfüllt (Test, Browser, E2E). |
| Backup → Zurücksetzen → Import identisch inkl. Bilder | Erfüllt (Roundtrip-Test, Browser, E2E). |
| Hell/Dunkel nach System, manuell umschaltbar | Erfüllt (System-Dunkelmodus gesehen, Umschalter vorhanden). |
| iPhone: alles erreichbar und bedienbar | Alle Ansichten bei 375 px geprüft, ohne seitliches Überlaufen. Feinpolitur bewusst nicht Teil von v1. |

## Backup-Bugfix (nach BUGFIX-backup.md) – fertig

- **A + D:** Export prüft Archivgröße und Einträge, zeigt Fehler an, `lastBackupAt` wird erst nach dem Sichern **aller** Teile gesetzt. `navigator.share` nur mit `files` (keine Zusatz-Textdatei).
- **B:** Backup in Teilen (ca. 100 MB, Konstante `DEFAULT_PART_LIMIT_BYTES`), `manifest.json` + `part.json`, eigener ZIP-Writer (STORE, Blobs werden referenziert) und -Reader (nur Inhaltsverzeichnis, Slices). Teile werden nacheinander gebaut, selbstgeprüft und einzeln geteilt oder heruntergeladen.
- **C:** Import mehrerer Dateien, Prüfung (gleiche `backupId`, fehlende oder doppelte Teile, Größen) vor dem Löschen; alte Einzeldatei-Backups bleiben importierbar.
- **E:** „Daten prüfen“ liest jedes Notenbild wirklich aus, der Export macht das vorab. Eine Umstellung auf ArrayBuffer war nicht nötig (die Bilder waren lesbar).
- **Fund über den WebKit-Test:** Speichert man `Blob.slice()` einer Datei in IndexedDB, schreibt WebKit pro Seite die **ganze** Datei (77 GB bei 800 Seiten). Der Import kopiert die Bytes jetzt in frische Blobs. Vermutlich wäre das Einspielen mehrteiliger Backups auf dem iPad daran gescheitert.
- **Tests:** Unit-Tests (Aufteilung, ZIP, Roundtrip, Fehlerfälle, Datenprüfung) und Playwright **mit WebKit**: 800 Seiten à ca. 500 KB, mehrere gültige Teile, fehlender Teil wird abgelehnt, Roundtrip identisch, Plattenverbrauch begrenzt. WebKit braucht ein persistentes Profil (das Standard-Testprofil kann keine Blobs speichern).
- **Noch manuell auf dem iPad:** Export des echten Bestands (790 Seiten) in „Dateien“, Entpacken jedes Teils, Import auf einem zweiten Gerät.

## v1.1 – Stand

| # | Punkt | Stand |
|---|---|---|
| 5 | Freie Länge (10–180 Min.) und Phasen | **fertig** (Unit-Tests über alle Längen und Kombinationen) |
| 1 | Teilen-Export, Platzhalterseiten, Fehlende Seiten auffüllen | **fertig** (Unit- und E2E-Test inkl. Versatz und Ausschnitten) |
| 2 | Metronom im Übe-Modus | **fertig** (Scheduler getestet; Hören und Blinken auf iPad/iPhone noch zu prüfen) |
| 3 | Pencil-Annotationen | **fertig** (Pencil, Touch und Handballen noch auf dem iPad zu prüfen) |

Schema 3 ist für alle v1.1-Punkte vorbereitet (`sources.shareable`, `annotations`, `exercises.metronome`/`visibleLayers`, Settings-Felder, `programs.phases`).

## v1.1 Punkt 2: Metronom (fertig)

**Umfang**
- `src/metronome/schedule.ts` (rein, ohne Audio): Taktarten 1–16 / 2, 4, 8, 16, Bezugswert (Viertel, Achtel, punktierte Viertel, Halbe), Gruppierung (z. B. 7/8 als 2+2+3), neun Unterteilungen inkl. Swing-Achtel, Akzentmuster pro Schlag und pro Unterteilung (Akzent → normal → stumm), Voreinstellungen „Standard“, „2 und 4“, „Nur Offbeats“, „Nur die Eins“, Verschieben des Musters, stille Takte (fest x spielen / y stumm, zufällig mit Wahrscheinlichkeit und höchstens 2 stummen Takten in Folge), Tempo-Treppe (auf-/abwärts, Takte oder Sekunden, Halten oder Stoppen am Ziel, Pendeln „2 vor, 1 zurück“, „Halten“ und „Zurück“, Wechsel nur auf der Eins). Änderungen während des Spielens gelten ab dem nächsten Schlag, Taktartwechsel ab dem nächsten Takt.
- `src/metronome/audio.ts`: Web Audio mit Look-ahead-Scheduler (Timer im Worker alle 25 ms, 100 ms im Voraus auf `AudioContext.currentTime`), drei selbst synthetisierte Klänge (Klick, Holzblock, Piepton) mit getrennten Lautstärken für Akzent, Schlag und Unterteilung, Blinken an derselben Uhr (plus Ausgabelatenz), iOS-Stummschalter-Workaround (`navigator.audioSession` oder stilles Audio-Element), stoppt beim Verlassen der App.
- `MetronomePanel` im Übe-Modus (auch Einzelübung): großer Start/Stopp, Tempo mit −/+ (Halten beschleunigt), Zahleneingabe, Schieberegler, Tap-Tempo (Mittel der letzten 4 Taps, Reset nach 2 s), Schlag-Kacheln, aufklappbare Bereiche für Takt, Akzente (mit eigenen benannten Voreinstellungen), Klang, stille Takte und Treppe. Rand-Blitz (Kategoriefarbe beim Akzent, im Dunkelmodus gedämpft), „Nur Blinken“.
- Pro Übung gespeichert (`exercise.metronome`, automatisch beim Verlassen des Schritts), vorbelegt mit aktuellem Tempo, sonst Zieltempo, sonst 80. Startet nie von selbst, stoppt beim Wechsel des Schritts. Taste **M** und wählbar die Leertaste (Einstellungen → Metronom) starten/stoppen.
- „Fertig“ schlägt das gespielte Tempo (bei Treppe das höchste erreichte) als erreichtes Tempo vor; ein Tipp übernimmt es nach `tempoCurrent` und in den Verlaufseintrag. Die Übungsansicht zeigt die Tempoentwicklung als Linie und Liste.
- Backup und Teilen-Export enthalten die Metronom-Einstellungen (Roundtrip-Test).

**Prüfungen**
- 40 Scheduler-Tests: 1000 Schläge bei 30 und 300 BPM mit Abweichung unter 1 ms (tatsächlich unter 1e-9 s), alle Unterteilungen und Taktarten, Gruppierungen, Akzentvoreinstellungen, stille Takte (Raster bleibt exakt), Treppe (Schrittzahl, nur auf der Eins, auf-/abwärts, Pendeln, Stoppen, Halten, Zurück), Live-Änderungen, Wertebereiche. Gesamt 194 Unit-Tests und 3 E2E-Tests grün.
- Im Browser: Metronom läuft, Kacheln leuchten im Takt, Treppe 200 → 240 BPM, 7/8 mit Gruppierung, Einstellungen bleiben nach Neuladen erhalten, Taste M.

**Noch auf dem Gerät zu prüfen** (Abnahmekriterien, die nur dort gehen): Klick und Blinken sichtbar und hörbar synchron auf dem iPad, Klick bei eingeschaltetem Stummschalter auf dem iPhone, Verhalten nach Bildschirmsperre.

## v1.1 Punkt 3: Pencil-Annotationen (fertig)

**Umfang**
- Markierungen hängen an der **Seite** (`annotations`, Index `pageId`) und erscheinen überall, wo die Seite gezeigt wird: Quelle durchblättern, jede Übung, Übe-Modus. Bei einem Ausschnitt wird derselbe Ausschnitt-Rahmen verwendet, außerhalb Liegendes bleibt unsichtbar.
- Drei Ebenen mit frei benennbaren Namen und Farben (Einstellungen → Markierungen), je ein Auge zum Ein- und Ausblenden, „Alle an/aus“. Gezeichnet wird in die aktive Ebene, die anderen erscheinen abgedunkelt. Eine Übung kann sich eigene sichtbare Ebenen merken (`visibleLayers`, im Übungsformular).
- Werkzeuge: Stift (Ebenenfarbe oder 4 Farben, 3 Stärken, druckempfindlich, geglättet), Textmarker (3 Farben, halbtransparent, Multiply), Radierer (ganzer Strich oder punktgenau, nur aktive Ebene), Lasso (auswählen, verschieben, löschen, in andere Ebene verschieben), Text-Notiz (3 Größen, bearbeitbar), Rückgängig/Wiederholen (60 Schritte pro Seite, solange der Bearbeitungsmodus offen ist), „Ebene leeren“ mit Bestätigung.
- **Zeichnen nur im Bearbeitungsmodus** (Stift-Symbol in der Notenansicht). Dort zeichnen Pencil und Maus, der **Finger zoomt und verschiebt**, Berührungen kurz nach einem Stiftkontakt (Handballen) werden ignoriert; Einstellung „Mit Finger zeichnen“ für Geräte ohne Stift (ein zweiter Finger zoomt dann). Blättern im Bearbeitungsmodus nur über die Buttons und Pfeiltasten.
- Darstellung als Vektoren (SVG) auf der Seite, scharf bei jedem Zoom; im Dunkelmodus mit invertierten Noten bekommen die Markierungen denselben Filter. Speichern automatisch (nach jeder Aktion, beim Seitenwechsel und beim Verlassen). Thumbnails mit Stift-Symbol bei markierten Seiten.
- Löscht man eine Seite oder Quelle, gehen die Markierungen mit. Dreht man eine Seite, drehen die Markierungen mit. „Fehlende Seiten auffüllen“ lässt sie unverändert, sie erscheinen auf den nachgeladenen Bildern. Backup und Teilen-Export (Ebenenauswahl, nur Quellen mit Noten) enthalten sie.
- Datenmodell vorbereitet für spätere Stempel (`kind`).

**Prüfungen**
- 216 Unit-Tests (Geometrie, Radierer, Lasso, Drehen und Zurückdrehen, Rückgängig mit Limit, Zeichen-Routing Pencil/Finger/Handballen, Ebenen-Sichtbarkeit, Datenbank, Kaskade, Drehung; 500 Striche à 100 Punkte in unter einer Sekunde) und der E2E-Test `annotations.spec.ts`: außerhalb des Bearbeitungsmodus entsteht nichts, Zeichnen, Ebenen, Radierer wirkt nur auf die aktive Ebene, Rückgängig und Wiederholen, Ebene aus- und einblenden, Textnotiz, Ausschnitt, Neuladen, Thumbnail-Symbol.

**Noch auf dem iPad zu prüfen:** Pencil zeichnet, Finger zoomt, Handballen erzeugen keine Striche; Druckempfindlichkeit; flüssiges Zoomen und Blättern bei einer Seite mit 500 Strichen; Lesbarkeit der Farben im Dunkelmodus. Die Werkzeugleiste ist auf dem iPhone hoch und lässt wenig Platz für die Noten (nicht feinpoliert).

## v1.2 Schritt 1: Probespiele und Programm (fertig, lokal; nicht veröffentlicht)

Nach `ROADMAP-v1.2.md`, Reihenfolge Schritt 1: Datenmodell, Migration, Probespiele und Programm inkl. „Liste einfügen“. Die übrigen Schritte (2 Bereitschaft, 3 Rotation, 4 Simulation, 5 Kalender und Tagesvorschlag, 6 ohne Instrument, 7 Archiv) sind **offen**.

**Umfang**
- **Schema 4** (neue Tabelle `auditions`), Migration von 1.1-Datenbanken und 1.1-Backups. Das Datenmodell enthält schon alle Felder für die späteren Schritte (`Exercise`: `composer`, `work`, `defaultVoice`, `defaultInstrument`, `passage`, `readiness`, `readinessUpdatedAt`, `links`; `Session`: `kind`, `auditionId`, Eintrags-`result`; `Audition` mit Ergebnis und Limits; `Settings.activeAuditionId`).
- **Bereich „Probespiele“** (Seitenleiste und Tab-Leiste): Liste anstehend und Archiv mit Countdown, Detailseite mit Angaben (Orchester, Position, Datum, Uhrzeit, Ort, Status, Tageslimits, Notizen), Programm sortierbar, je Stelle Art (Pflichtstück oder Orchesterstelle), Stimme, Instrument, Abschnitt und Notiz nur für dieses Probespiel, Hinweis „Noten fehlen“. Probespiel duplizieren, löschen, als aktiv wählen (Standard: das nächste anstehende).
- **Stellen sind normale Übungen**: dieselbe Stelle in mehreren Probespielen verweist auf dieselbe Übung. Das Übungsformular hat die neuen Felder (Komponist, Werk, Abschnitt, Stimme, Instrument), die Übungsansicht zeigt sie.
- **Liste einfügen:** `src/auditions/parse.ts` (rein) zerlegt Zeilen in Komponist, Werk, Abschnitt (Takte, Ziffern, Sätze), Stimme, Instrument (B, C, Es, D, Piccolo, Deutsche B) und Art. Der Abgleich sucht unscharf nach vorhandenen Übungen; bei anderer Stimme oder anderem Instrument wird **nicht** automatisch zugeordnet, sondern „neu anlegen“ vorgeschlagen. Die Vorschau lässt alles korrigieren, **vorher wird nichts angelegt**. Neue Stellen entstehen ohne Noten in „Orchesterstellen“ bzw. „Solo-Literatur“.
- Backup enthält Probespiele; **der Teilen-Export enthält sie nie** (Übungsfelder wie Werk und Stimme gehen mit, `readiness` wird zurückgesetzt). Löscht man eine Übung, verschwindet sie aus allen Programmen.

**Prüfungen**
- 247 Unit-Tests (Parser mit realistischen Einladungszeilen, Abgleich, Probespiel-Funktionen, Datumsrechnung, Migration 3 zu 4, Backup-Roundtrip, Teilen-Export ohne Probespiele, 1.1-Backup importierbar), dazu der E2E-Test `probespiele.spec.ts` (Anlegen, Liste einfügen mit Vorschau, nichts vor der Bestätigung angelegt, dieselbe Stelle in zwei Probespielen = eine Übung).

**Hinweis zum Parser:** Er ist bewusst heuristisch. Für echte Einladungen wären 5 bis 10 Originalzeilen hilfreich, um die Erkennung nachzuschärfen.

## v1.2 Schritt 2: Bereitschaft und Übersicht (fertig, lokal; nicht veröffentlicht)

**Umfang**
- Vier Stufen pro Übung (`readiness`: neu, unsicher, sicher, probespielreif, mit Datum), global für alle Probespiele. Die Namen sind unter Einstellungen → Probespiel-Stand umbenennbar. Ohne Angabe gilt „neu“.
- **Übersicht im Probespiel:** „x von y probespielreif“, Countdown, gestapelter Balken mit Legende, Ampel an jeder Stelle (grau, rot, gelb, grün), je Stelle Stimme, Instrument, zuletzt gespielt, letztes Tempo, Stufenwahl direkt in der Zeile, „Jetzt üben“. Sortierung: Reihenfolge der Einladung (nur dort ist Umsortieren möglich), schwächste zuerst, am längsten nicht gespielt zuerst.
- **Warnhinweise:** Stellen ohne Noten, seit mehr als 7 Tagen (oder noch nie) nicht gespielt, noch „neu“ bei weniger als 14 Tagen Restzeit. Zusammenfassung oben, Details in der Zeile; nach dem Termin keine Warnungen mehr.
- **Stand setzen:** in der Übersicht, in der Übungsansicht und im Übe-Modus bei „Fertig“ (vorbelegt mit dem bisherigen Stand, wird bei „Überspringen“ nicht gespeichert).
- **Startseite:** Karte des aktiven Probespiels mit Countdown, Fortschritt und Balken. Der Button „Programm für heute“ gehört zu Schritt 3 und fehlt noch.
- Backup enthält den Stand, der Teilen-Export setzt ihn zurück.

**Prüfungen**
- 255 Unit-Tests (Stufen, Fortschritt, Warngrenzen genau bei 7 und 14 Tagen, Sortierung, Datenbank, Einstellungen) und der E2E-Test `bereitschaft.spec.ts` (Übersicht, Warnungen, Stufen setzen, Sortierung, Startseitenkarte, Üben mit Stand bei „Fertig“, Übungsansicht).

## v1.2 Schritt 3: Rotation im Generator und Tagesvorschlag (fertig, lokal; nicht veröffentlicht)

**Umfang**
- **Probespiel-Vorbereitung** (Startseite, Schalter; automatisch an, solange ein geplantes Probespiel in den nächsten 8 Wochen liegt, abschaltbar): Die **Repertoire-Phase** zieht nur aus den Programmen dieser Probespiele (Vereinigung, Pflichtstück gewinnt, Nähe = nächster Termin). Einblasen, Technik und Cool-down bleiben wie bisher. Neu würfeln und Tauschen bleiben innerhalb des Probespielprogramms.
- **Gewichtung** (`src/generator/audition.ts`, alle Konstanten in `AUDITION_RULES`): `max(0,2; fällig) × Standfaktor × Nähe`; Zieltakt neu 1, unsicher 1,5, sicher 3,5, reif 6 Tage; Standfaktor 1,5 / 1,4 / 1,0 / 0,7; nie gespielt gilt als deutlich fällig.
- **Repertoire-Anteil** wächst zulasten der Technik: über 28 Tage unverändert, 28–8 Tage ×1,3, 7–2 Tage ×1,5.
- **Pflichtstücke** bekommen 30 % der Repertoire-Zeit (40 % in den letzten 7 Tagen). Wenn das Pflichtstück in einem Stück nicht genau passt, geht der Rest an die Stellen.
- **Instrumente bündeln:** Stellen werden nach Instrument gruppiert, die erste Gruppe ist das Instrument des Pflichtstücks. Im Programm und im Übe-Modus erscheint „Wechsel auf …“ (keine eigene 0-Minuten-Zeile, sondern ein Hinweis am nächsten Schritt; die Programmstruktur bleibt unverändert).
- **Programm für heute** (Karte auf der Startseite): Länge = zuletzt genutzte freie Länge, gedeckelt durch das Tageslimit des nächsten Probespiels minus heute schon geübte Zeit, auf 5 Min. gerundet (mind. 10). Anzeige: heute gespielt, Rest bis zum Limit. Ist das Limit erreicht, fragt die App vor dem Erstellen nach (keine Sperre).
- **Taper-Tag** (Vortag): höchstens 45 Min., keine Technik, nur „sichere“ und „probespielreife“ Stellen, nur ein Pflichtstück, Hinweis „Taper-Tag – bewusst wenig spielen“. **Probespieltag:** nur Einblasen und Technik, 20 Min.
- Noch nicht enthalten (Schritt 5): Länge aus dem Kalender und der Vorschlag mit zwei Einheiten.

**Prüfungen**
- 271 Unit-Tests, darunter `tests/rotation.test.ts` (Plan/Modi, Gewichte, Repertoire nur aus dem Probespielprogramm, Summe exakt, Anteil wächst mit Nähe, Pflichtanteil, Instrumentbündelung, Taper-Tag, Probespieltag, Reroll/Tauschen, Simulation über 27 Tage mit festen Seeds: jede Stelle mindestens 3-mal, „neu“ und „unsicher“ deutlich öfter als „probespielreif“) und E2E `rotation.spec.ts` (Programm für heute, Taper-Tag).

## v1.2 Schritt 4: Probespiel-Simulation (fertig, lokal; nicht veröffentlicht)

**Umfang**
- Im Probespiel der Button **„Simulation starten“** (Route `#/simulation/<id>`). Einrichten: Einspielzeit (0–30, Standard 10), Wartezeit „vor der Tür“ (0–10), Vorbereitung vor jeder Stelle (Standard 10 Sek.), Auswahl **zufällig („Kommission wählt“) / schwächste zuerst / alle**, Anzahl Stellen (Standard 6), zufällige Reihenfolge (an), Pflichtstück(e) zur Auswahl (kommen zuerst). Das Metronom ist in der Simulation aus (keine Einstellung dafür).
- Ablauf: Einspielen (Countdown), Wartezeit ohne Noten, dann je Stelle eine **Ansage-Karte** (Werk, Abschnitt, Stimme, Instrument groß, „Wechsel auf …“ bei Instrumentwechsel, Vorbereitungs-Countdown) und die Noten. **Nur „Weiter“**, kein Zurück, kein Wiederholen; Gesamtzeit läuft sichtbar. Die Zeit ist zeitstempelbasiert (stimmt nach Bildschirmsperre), der Lauf überlebt ein Neuladen (localStorage).
- **Auswertung:** pro Stelle sauber / wackelig / daneben plus Notiz. **Vorschlag für den Stand** (sauber = eine Stufe hoch, „probespielreif“ nur, wenn die letzte Simulation dieser Stelle auch sauber war; wackelig = bleibt, „neu“ wird „unsicher“; daneben = „unsicher“). Die Vorschläge sind einzeln abwählbar und werden erst mit „Speichern“ übernommen. Speichern geht erst, wenn jede Stelle bewertet ist.
- Gespeichert als `Session` mit `kind: "simulation"` und `auditionId` (zählt zur Spielzeit des Tages, Wartezeit nicht), Einträge mit `result`. Sie erscheint im Verlauf („Simulation“, Ergebnis je Stelle) und im Probespiel in der Karte „Simulationen“.

**Prüfungen**
- 283 Unit-Tests (`tests/simulation.test.ts`: Auswahl, Ablauf mit Nachholen langer Sperren, kein Zurück, Standvorschläge, letzte Simulation) und E2E `simulation.spec.ts` (Durchlauf, Neuladen mitten im Lauf, Bewerten, Vorschläge, Speichern, Verlauf).
- Nicht geprüft: Verhalten auf dem iPad (Vollbild-Noten, Signalton am Ende von Einspielen/Warten).

## v1.2 Schritt 5: Kalender-Import (.ics) und Tagesvorschlag aus dem Kalender (fertig, lokal; nicht veröffentlicht)

**Umfang**
- **Schema 5:** Tabellen `calendars` (Name, Dateiname, Importzeit, Zeitraum, Anzahl, Einstellung für ganztägige Termine) und `calendarBlocks` (nur Beginn, Ende, Titel, ganztägig). Backup enthält beides (Migration 4 zu 5); der Teilen-Export nie.
- **Parser** `src/calendar/ics.ts` (rein): VEVENT mit DTSTART/DTEND/DURATION, ganztägige Termine (Ende exklusiv), Zeitzonen (UTC, TZID über Intl, Windows-Namen für Mitteleuropa, schwebend = Gerätezeit), RRULE (täglich und wöchentlich mit INTERVAL, BYDAY, UNTIL, COUNT), EXDATE, geänderte Einzeltermine (RECURRENCE-ID), STATUS:CANCELLED; VALARM, Teilnehmer, Orte und Beschreibungen werden verworfen. Wiederholungen laufen in der Wanduhrzeit der Zone (bleiben über den Sommer-/Winterzeitwechsel bei 10:00). Monatlich/jährlich wird nicht unterstützt: nur der erste Termin, mit Hinweis.
- **Import** unter Einstellungen → „Kalender und Übezeit“: eine oder mehrere .ics-Dateien. Erneuter Import mit demselben Kalendernamen (`X-WR-CALNAME`) oder Dateinamen **ersetzt** die alten Termine, die Einstellung für ganztägige Termine bleibt. Termine vor mehr als 7 Tagen werden nicht übernommen, endlose Serien für ein Jahr aufgelöst. Liste der Kalender mit Zeitraum, Anzahl, Importdatum, Löschen und Auswahl für ganztägige Termine (ignorieren / Tag blockieren / Tag als frei markieren).
- **Verfügbare Zeit** `src/calendar/availability.ts` (rein): Übefenster (08:00–22:00), Puffer 60 Min. davor und 30 danach, Dienstzeit des Tages mal Faktor 0,5 wird vom Spiel-Limit abgezogen, Titel-Filter (Standard „Übezeit“), Fenster unter 15 Min. entfallen. Ergebnis je Tag: freie Fenster, freie Zeit, Dienst, Puffer, empfohlene Spielzeit. Alle Werte in den Einstellungen.
- **Wochenansicht** „Die nächsten 7 Tage“ oben im Bereich Probespiele (Balken frei/Puffer/Dienst, nur Information).
- **Tagesvorschlag:** Länge = freie Zeit ab jetzt, gedeckelt durch Limit minus Dienstlast minus heute Gespieltes, auf 5 Min. abgerundet. Über 90 Min. **zwei Einheiten** (etwa 45 % / 55 %, z. B. „Vormittag 60 Min. / Nachmittag 75 Min.“); die zweite wird erst beim Antippen erzeugt, sieht also den Stand nach der ersten. Bleibt keine Zeit, wird eine kurze Einheit (10 Min.) mit Hinweis angeboten. Taper-Tag und Probespieltag behalten ihre Kürze. Ohne Kalenderdaten gilt wie vorher die zuletzt genutzte Länge. Die Karte nennt Herkunft der Länge, freie Zeit und Dienst.
- Startseite erinnert nach 7 Tagen an einen neuen Import.

**Prüfungen**
- 311 Unit-Tests (`tests/ics.test.ts`: Zeitzonen und Zeitwechsel, Einzel-/Ganztagstermine, RRULE/EXDATE/COUNT/UNTIL/INTERVAL, Zeitwechsel in Serien, Überschreibungen, Horizont; `tests/calendar.test.ts`: freie Fenster, Puffer, Überlappungen, Mitternacht, Filter, ganztägig, „jetzt“, Tagesvorschlag, Import-Ersetzen, Backup und Teilen-Export, Altbackup) und E2E `kalender.spec.ts` (Import, Wochenansicht, Vorschlag aus dem Kalender, erneuter Import ersetzt).
- Nicht geprüft: echte Dienstplan-Dateien (z. B. aus dem Kalender-Export des Orchesters), iPad-Dateiauswahl. Echte .ics-Dateien wären der wichtigste Test für den Parser.

## v1.2 Schritt 6: Arbeit ohne Instrument (fertig, lokal; nicht veröffentlicht)

**Umfang**
- Neue Seite **„Ohne Instrument“** (`#/ohne-instrument`), erreichbar über den Button im Probespiel, über das Kopfhörer-Symbol an jeder Stelle und über die Übungsansicht. **Tätigkeit:** Partitur studieren, Aufnahmen hören, mentales Durchspielen, Visualisierung, Sonstiges. **Zeit:** Stoppuhr oder Countdown 10/15/20/30 Min. mit Signal am Ende; Pause/Weiter, „Fertig“, kurze Notiz, Speichern. Der Lauf überlebt ein Neuladen (Zeit bis zum letzten Herzschlag bleibt erhalten, Timer pausiert).
- **Stellenvorschlag** (nur mit Probespiel): bevorzugt Stellen, die heute oder gestern gespielt wurden und „unsicher“ oder „sicher“ sind; ist das Spiel-Limit erreicht, zusätzlich schwache Stellen, die heute nicht mehr drankommen. Vorbelegt, abwählbar. Aus einer Stelle gestartet ist genau diese gewählt.
- Während des Laufs: Auswahl der Stelle, **Noten mit Markierungen** (Vollbild-Viewer wie im Übe-Modus) und ihre **Hör-Links**.
- **Hör-Links** pro Übung (Übungsansicht, „Aufnahmen und ohne Instrument“): Titel und Adresse, **nur https://**, öffnen extern in neuem Tab, keine Wiedergabe in der App.
- **Eigenes Budget:** Die Zeit zählt gegen das Tageslimit „ohne Instrument“ des Probespiels, getrennt von der Spielzeit (Spielzeit = Üben und Simulationen). Beide Budgets stehen in der Bereitschafts-Karte des Probespiels und auf der Startkarte.
- Gespeichert als `Session` mit `kind: "offInstrument"` und `activity`. Sie **verändert keine Übungsstatistik** (kein „zuletzt geübt“, kein Zähler; auch beim Löschen einer Einheit werden solche Einheiten nicht mitgerechnet).
- **Verlauf:** Wochensumme und Tagesbalken zählen nur Spielzeit, „ohne Instrument“ erscheint als eigene Farbe (lila) im Tagesbalken und als eigene Zeile; in der Liste mit Tätigkeit. Kategorie-Statistik ohne diese Einheiten.
- **Teilen-Export:** enthält Einheiten ohne Instrument und Simulationen nie (auch nicht mit „Einheiten mitgeben“). Das Backup enthält alles.

**Prüfungen**
- 324 Unit-Tests (`tests/offinstrument.test.ts`: Timer, Neuladen, Budgets getrennt je Tag, Statistik, Vorschlag, https-Links, Löschen ohne Statistikänderung, Teilen-Export) und E2E `ohne-instrument.spec.ts` (Link nur mit https, Lauf mit Neuladen, Speichern, Budgets, Verlauf).
- Nicht geprüft: iPad (Signal am Ende, Noten im Vollbild, Links in neuem Tab).

## v1.2 Schritt 7: Archiv nach dem Probespiel (fertig, lokal; nicht veröffentlicht)

**Umfang**
- **Nach dem Termin** fragt die Startseite („… ist vorbei. Wie ist es gelaufen?“, mit „Später“ für diese App-Sitzung), in der Probespiel-Liste steht „Ergebnis fehlt“. Im Probespiel gibt es den Abschnitt **Ergebnis** (sobald der Termin vorbei ist): Ausgang (Weiter zur 2. Runde / Finale / Gewonnen / Ausgeschieden / Abgesagt), **welche Stellen verlangt wurden**, Notizen (Rückmeldung der Kommission, eigene Eindrücke). Bearbeiten und Entfernen jederzeit möglich.
- Speichern setzt den Status auf **abgeschlossen** („Abgesagt“ setzt abgesagt). Das Probespiel bleibt im Archiv der Liste lesbar, mit Ausgang.
- **Bereitschaftsstände bleiben erhalten** und gelten für das nächste Probespiel. Beim Speichern wird eine **Momentaufnahme der Stände am Termin** im Ergebnis abgelegt; später geänderte Stände ändern sie nicht. In der Programmliste steht je Stelle „verlangt / nicht verlangt · am Termin: …“.
- **Karte „Vorbereitung“:** Spielzeit gesamt (Üben und Simulationen von der Anlage bis zum Termin), davon an den Stellen des Programms, Anzahl Simulationen, Zeit ohne Instrument, Stand am Termin.
- **„Wie oft verlangt“** (Probespiele-Seite): einfache Liste über alle Probespiele mit Ergebnis (abgesagte zählen nicht), häufigste zuerst, mit „n× von m“.
- Backup enthält Ergebnis und Momentaufnahme (optionale Felder, keine Migration nötig), der Teilen-Export nie.

**Prüfungen**
- 331 Unit-Tests (`tests/archive.test.ts`: wann gefragt wird, Status, Momentaufnahme, Vorbereitungsstatistik, „wie oft verlangt“, Datenbank) und E2E `archiv.spec.ts` (Frage nach dem Termin, Später, Ergebnis eintragen, Momentaufnahme bleibt bei späteren Änderungen, Archiv und Liste).

## v1.2 insgesamt
Alle sieben Schritte sind umgesetzt (Schritt 1 bis 3 sind veröffentlicht, 4 bis 7 liegen lokal bzw. werden mit dem nächsten Push veröffentlicht). Auf dem iPad ungeprüft: Simulation (Noten im Vollbild, Signale), Kalender-Import mit echten Dienstplan-Dateien, Ohne-Instrument-Lauf, Ergebnisabfrage.
