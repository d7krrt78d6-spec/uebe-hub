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
