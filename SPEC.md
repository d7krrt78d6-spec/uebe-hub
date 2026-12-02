# Übe-Hub – Spezifikation (v1)

Persönliche Trompeten-Übe-App als **Progressive Web App (PWA)**, primär für das **iPad**, später auch fürs iPhone.
Ausschließlich privater Gebrauch durch einen Nutzer. Keine Accounts, kein Server-Backend, alle Daten lokal auf dem Gerät.

Sprache der Oberfläche: **Deutsch**.

---

## 1. Ziele

1. **Übungsdatenbank:** Alle Übungen, Schulen und Etüden verwalten, nach Kategorien geordnet, durchsuch- und filterbar.
2. **Notentext in der App:** Zu jeder Übung werden die Noten direkt in der App angezeigt (aus importierten Scans, Fotos oder Sibelius-Exporten). Keine andere App nötig.
3. **Übeprogramm-Generator:** Programme mit **30, 45, 60 oder 90 Minuten**, die Übungen aus allen Kategorien kombinieren. Optional mit Fokus-Kategorien und mit eingeplanten Pausen.
4. **Übe-Modus:** Ein Programm Schritt für Schritt durchgehen, mit Noten, Timer und Abhaken. Danach wird ein Eintrag im Verlauf gespeichert.
5. **Backup:** Vollständiger Export und Import aller Daten inklusive Noten.

## 2. Nicht im Umfang von v1 (spätere Ausbaustufen)

- Probespiel-Funktionen (Programme rückwärts vom Termin planen, Stellen-Rotation)
- Tagesform oder Ausdauer-Level im Generator
- Synchronisation zwischen Geräten (iPad ↔ iPhone). Der Weg in v1 ist die Backup-Datei.
- MusicXML-Darstellung oder Transposition
- Annotationen mit dem Apple Pencil
- Metronom, Stimmgerät, Aufnahme
- Native App (SwiftUI)

Architektur und Datenmodell sollen diese Erweiterungen nicht verbauen (siehe Abschnitt 13).

---

## 3. Technik

| Bereich | Vorgabe |
|---|---|
| Build | **Vite + TypeScript** |
| UI | **Svelte 5** (alternativ Preact, falls begründet). Keine schweren UI-Frameworks. |
| Speicher | **IndexedDB** über **Dexie.js**. Noten werden als Blobs gespeichert. |
| PDF | **pdf.js** (`pdfjs-dist`) zum Rendern von PDF-Seiten |
| PWA | `vite-plugin-pwa` (Workbox): Manifest, Service Worker, vollständig offline-fähig |
| Backup | **JSZip** für die Export- und Importdatei |
| Tests | Vitest für Logik (vor allem Generator und Backup), Playwright für einen Smoke-Test |
| Styling | Plain CSS mit CSS-Variablen (Theme). Keine externen Fonts nötig (Systemschrift). |

### Hosting / Installation
- Eine PWA lässt sich auf dem iPad nur über **HTTPS** installieren ("Teilen → Zum Home-Bildschirm").
- Vorgesehen ist statisches Hosting, z. B. **GitHub Pages**, Netlify oder Cloudflare Pages. Die App enthält keinerlei Noten oder persönliche Daten. Diese liegen ausschließlich im IndexedDB des Geräts.
- Ein Deploy-Skript oder GitHub-Action für das gewählte Hosting gehört zum Lieferumfang, ebenso eine kurze Anleitung in der README.
- Für die Entwicklung: `npm run dev` mit `--host`, damit die App im lokalen WLAN auf dem iPad testbar ist (Hinweis: Installation als PWA erst über HTTPS).

### Wichtige Safari/iPadOS-Punkte
- Beim ersten Start `navigator.storage.persist()` anfordern und das Ergebnis in den Einstellungen anzeigen. Ohne dauerhaften Speicher kann Safari Daten nach längerer Inaktivität löschen.
- Belegten Speicher anzeigen (`navigator.storage.estimate()`).
- Erinnerung an ein Backup, wenn das letzte Backup älter als 14 Tage ist (dezenter Hinweis auf der Startseite).
- Im Übe-Modus **Screen Wake Lock** nutzen (`navigator.wakeLock`), wenn verfügbar, damit das Display nicht ausgeht. Fallback: Hinweis in den Einstellungen.
- Bildformate: JPG, PNG, HEIC (Safari kann HEIC darstellen; beim Import möglichst in JPEG umwandeln, um im Backup portabel zu bleiben).
- Touch-Bedienung: große Trefferflächen (mindestens 44 × 44 pt), keine Hover-Abhängigkeiten.
- `viewport-fit=cover` mit `env(safe-area-inset-*)`.

---

## 4. Datenmodell

Alle IDs sind UUIDs (`crypto.randomUUID()`). Alle Datensätze haben `createdAt` und `updatedAt` (ISO-String). Das Schema bekommt eine Versionsnummer, Dexie-Migrationen sind von Anfang an vorzusehen.

### 4.1 `Category`
```ts
interface Category {
  id: string;
  name: string;            // z. B. "Lippenbindungen"
  phase: Phase;            // in welchem Programmabschnitt die Kategorie landet
  color: string;           // Farbmarkierung in Listen
  order: number;           // Sortierung
  archived: boolean;
}
type Phase = "warmup" | "technique" | "repertoire" | "cooldown";
```

### 4.2 `Source` (Quelle, z. B. ein Buch)
```ts
interface Source {
  id: string;
  title: string;           // "Arban – Complete Conservatory Method"
  author?: string;
  kind: "book" | "collection" | "own";   // Buch | Lose Blätter | Eigene Übungen
  notes?: string;
  pageCount: number;       // abgeleitet aus den Seiten
  coverPageId?: string;
}
```

### 4.3 `Page` (eine Notenseite einer Quelle)
```ts
interface Page {
  id: string;
  sourceId: string;
  index: number;           // 0-basiert, Reihenfolge innerhalb der Quelle
  label?: string;          // gedruckte Seitenzahl, z. B. "54"
  blobId: string;          // Verweis auf PageImage
  width: number; height: number;   // Pixelmaße des gerenderten Bildes
  originFile?: string;     // ursprünglicher Dateiname
}
interface PageImage { id: string; blob: Blob; mime: string; }   // eigene Tabelle
interface PageThumb { id: string; pageId: string; blob: Blob; } // kleine Vorschau
```
**PDFs werden beim Import mit pdf.js in Bilder gerendert** (JPEG, Qualität ca. 0.85, lange Kante ca. 2400 px) und als einzelne `Page`s gespeichert. Damit ist die Anzeige einheitlich und schnell, und Ausschnitte funktionieren für alle Quellen gleich. Thumbnails (ca. 300 px) werden separat erzeugt.

### 4.4 `Exercise`
```ts
interface Exercise {
  id: string;
  title: string;                 // "Clarke Studie 2"
  categoryIds: string[];         // erste ID = Hauptkategorie (bestimmt die Phase)
  sourceId?: string;
  pageRefs: PageRef[];           // eine oder mehrere Seiten bzw. Ausschnitte
  difficulty: 1 | 2 | 3 | 4 | 5;
  durationMin: number;           // Richtdauer in Minuten (Standard 5)
  minDurationMin?: number;       // darf im Programm bis hierhin gekürzt werden
  tempoTarget?: number;          // Ziel-BPM
  tempoCurrent?: number;         // aktuelles Tempo
  instructions?: string;         // Übehinweise, z. B. "in allen Tonarten, pp"
  tags: string[];
  favorite: boolean;
  active: boolean;               // inaktive Übungen ignoriert der Generator
  lastPracticedAt?: string;      // wird aus dem Verlauf aktualisiert
  practiceCount: number;
}
interface PageRef {
  pageId: string;
  crop?: { x: number; y: number; w: number; h: number }; // normiert 0..1 relativ zur Seite
}
```

### 4.5 `Program` (generiertes oder gespeichertes Übeprogramm)
```ts
interface Program {
  id: string;
  name?: string;                 // nur bei gespeicherten Vorlagen
  lengthMin: 30 | 45 | 60 | 90;
  focusCategoryIds: string[];
  items: ProgramItem[];
  saved: boolean;                // true = als Vorlage gespeichert
}
type ProgramItem =
  | { type: "exercise"; exerciseId: string; durationMin: number; phase: Phase; locked: boolean; note?: string }
  | { type: "pause"; durationMin: number };
```

### 4.6 `Session` (Verlauf)
```ts
interface Session {
  id: string;
  startedAt: string; endedAt: string;
  programId?: string;
  plannedMin: number; actualMin: number;
  entries: { exerciseId: string; plannedMin: number; actualMin: number; done: boolean; tempo?: number; note?: string }[];
  rating?: 1 | 2 | 3 | 4 | 5;    // optionales Gefühl zur Einheit
  note?: string;
}
```

### 4.7 `Settings` (einzelner Datensatz)
Theme (`"system" | "light" | "dark"`), Standard-Programmlänge, Pausen an/aus, Länge des Übergangs zwischen Übungen, Ton- und Vibrationssignal am Ende eines Schritts, Datum des letzten Backups, Status von `storage.persist`.

---

## 5. Startgerüst (Seed-Daten)

Beim allerersten Start anlegen (nur wenn die DB leer ist). Alles ist danach frei bearbeitbar oder löschbar. **Kein Notentext wird mitgeliefert.**

### Kategorien (Name → Phase)
| Kategorie | Phase |
|---|---|
| Einblasen | warmup |
| Ansatz / Lippenbindungen | technique |
| Klang / Töne halten | technique |
| Flexibilität | technique |
| Legato | technique |
| Artikulation / Zungenstoß | technique |
| Doppel- / Tripelzunge | technique |
| Skalen / Arpeggien | technique |
| Intervalle | technique |
| Höhe | technique |
| Tiefe / Pedaltöne | technique |
| Ausdauer | technique |
| Dynamik | technique |
| Transposition | technique |
| Etüden | repertoire |
| Orchesterstellen | repertoire |
| Solo-Literatur | repertoire |
| Cool-down | cooldown |

### Quellen (leer, ohne Seiten)
- Arban – Complete Conservatory Method
- H. L. Clarke – Technical Studies
- M. Schlossberg – Daily Drills and Technical Studies
- E. Irons – 27 Groups of Exercises
- J. Stamp – Warm-ups + Studies
- C. Colin – Advanced Lip Flexibilities
- Bai Lin – Lip Flexibilities
- O. Kopprasch – 60 Etüden
- G. Concone – Lyrical Studies
- T. Charlier – 36 Études transcendantes
- Orchesterstellen (Sammlung)
- Lose Blätter (`kind: "collection"`)
- Eigene Übungen (`kind: "own"`)

---

## 6. Import von Noten

Ein Import-Dialog, erreichbar über die Quelle oder global ("+ Noten importieren"). Dateiauswahl über `<input type="file" multiple accept="application/pdf,image/*">`, damit die iPadOS-Dateien-App und die Fotomediathek erreichbar sind. Drag & Drop wird ebenfalls unterstützt.

1. **Ziel wählen:** bestehende Quelle oder neue Quelle (Titel, Typ).
2. **Dateien verarbeiten:**
   - PDF → jede Seite rendern → `Page`s anhängen. Fortschrittsanzeige ("Seite 37 / 212"). Die Verarbeitung soll das UI nicht blockieren (in Schritten mit `await`, möglichst in einem Worker).
   - Bilder → ggf. verkleinern und nach JPEG umwandeln → je eine `Page`.
   - Mehrere Dateien → in Reihenfolge der Dateinamen (natürliche Sortierung).
3. **Nachbearbeiten:** Seitenübersicht als Raster. Seiten umsortieren, löschen, um 90° drehen, gedruckte Seitenzahl (`label`) setzen. Optional: "Seitenzahl-Versatz" (Seite 1 im Scan = gedruckte Seite 7).

### Stapel-Import für eigene Sibelius-Übungen
Optionales Dateinamensschema: `Kategorie - Titel.pdf` oder `Kategorie - Titel.png`.
Beim Import in eine Quelle vom Typ `own` bietet die App an, **pro Datei automatisch eine Übung** anzulegen. Titel und Kategorie werden aus dem Namen vorbelegt, wenn die Kategorie existiert (Groß/Kleinschreibung ignorieren). Die Vorschau zeigt das Ergebnis vor dem Anlegen.

---

## 7. Notenansicht

Eine zentrale Komponente `ScoreViewer`, genutzt in der Übungsdetailansicht und im Übe-Modus.

- Zeigt die `pageRefs` einer Übung nacheinander. Bei Ausschnitten (`crop`) nur den markierten Bereich, auf Breite skaliert.
- **Zoom:** Pinch und Doppeltipp. **Blättern:** Wischen oder Tippen am rechten/linken Rand. Es gibt Buttons für Weiter/Zurück, und Pfeiltasten werden für Tastatur oder Bluetooth-Blätterpedale unterstützt (diese senden meist Pfeil- oder Bild-Tasten).
- **Vollbild-Modus** (UI-Elemente ausblenden).
- Im dunklen Theme bleibt das Notenbild standardmäßig hell. Optional gibt es einen Schalter "Noten invertieren" (CSS-Filter), gespeichert in den Einstellungen.
- Große Bilder lazy laden, Seiten vorladen (aktuelle ±1).

### Ausschnitt-Editor
Beim Verknüpfen einer Übung mit einer Seite kann ein Rechteck aufgezogen werden (Touch und Pencil). Gespeichert wird normiert (0..1). Mehrere Ausschnitte pro Übung sind möglich, auch über mehrere Seiten. Die Vorschau zeigt sofort das Ergebnis.

---

## 8. Übungsdatenbank (UI)

- **Liste** mit Suchfeld (Volltext über Titel, Quelle, Tags, Hinweise).
- **Filter:** Kategorie (mehrfach), Quelle, Schwierigkeit, Favoriten, aktiv/inaktiv, "lange nicht geübt".
- **Sortierung:** Titel, Quelle und Seite, zuletzt geübt, Schwierigkeit.
- **Ansicht nach Kategorien:** Kategorien als Kacheln oder Seitenleiste. Ein Tipp darauf zeigt deren Übungen. (Das ist der Haupteinstieg: "woran will ich gerade arbeiten?")
- **Übungsdetail:** Noten (ScoreViewer), alle Felder, Verlauf dieser Übung (letzte Einheiten, Tempo-Entwicklung als einfache Liste), Buttons "Jetzt üben" (Einzel-Übe-Modus mit Timer) und "Zum Programm hinzufügen".
- **Übung anlegen/bearbeiten:** Formular. Seitenwahl über die Thumbnails der Quelle, dann optional ein Ausschnitt.
- **Schnell anlegen aus der Quellenansicht:** Beim Durchblättern einer Quelle eine Seite (oder einen Ausschnitt) markieren, dann "Übung daraus erstellen".
- **Quellenverwaltung:** Liste der Quellen mit Cover, Seitenzahl und Anzahl verknüpfter Übungen. Die Quelle kann wie ein Buch durchblättert werden.
- **Kategorienverwaltung:** anlegen, umbenennen, Phase und Farbe setzen, sortieren, archivieren. Löschen nur, wenn keine Übung sie als einzige Kategorie hat. Sonst vorher Zielkategorie wählen.

---

## 9. Übeprogramm-Generator

### 9.1 Eingaben
- Länge: **30 / 45 / 60 / 90** Minuten
- Fokus: keine, eine oder mehrere Kategorien (optional)
- Pausen: an/aus (Standard an)

### 9.2 Zeitbudget pro Phase (Minuten)

| Länge | Einblasen | Technik | Repertoire (Etüde/Stellen) | Cool-down | Pausen |
|---|---|---|---|---|---|
| 30 | 5 | 13 | 7 | 2 | 3 |
| 45 | 6 | 20 | 11 | 3 | 5 |
| 60 | 8 | 26 | 15 | 3 | 8 |
| 90 | 10 | 40 | 24 | 4 | 12 |

- Wenn Pausen aus sind, wird die Pausenzeit anteilig auf Technik und Repertoire verteilt.
- Die Tabelle als Konstante in einer eigenen Datei (`generator/budget.ts`), damit sie später leicht änderbar ist. Später ggf. in den Einstellungen editierbar.

### 9.3 Pausen
- Faustregel: nach ca. **10–15 Minuten** Spielzeit eine Pause. Pausen nie direkt nach dem Einblasen-Block und nie am Ende.
- Die Pausenzeit des Budgets wird auf die gesetzten Pausen verteilt (je 1–3 Min., ganzzahlig).
- Pausen erscheinen im Programm als eigene Schritte ("Pause – Ansatz entspannen").

### 9.4 Auswahl der Übungen
Pro Phase werden Übungen aus Kategorien mit dieser Phase gezogen (Hauptkategorie zählt), bis das Budget gefüllt ist.

**Gewichtung** (gewichteter Zufall, kein striktes Ranking):
```
gewicht = 1
        × (Fokus-Kategorie getroffen ? 4 : 1)
        × staleness          // 1 + min(TageSeitZuletztGeübt, 14) / 7  → 1 … 3; nie geübt = 3
        × (favorite ? 1.3 : 1)
```
- In der Technik-Phase: **Vielfalt** sicherstellen. Keine Kategorie doppelt, solange noch andere verfügbar sind. **Ausnahme Fokus:** Fokus-Kategorien dürfen ca. 50–70 % der Technik-Zeit einnehmen.
- Fokus auf eine Repertoire-Kategorie (z. B. Orchesterstellen) wirkt entsprechend in der Repertoire-Phase.
- Nur `active` Übungen. Keine Übung doppelt im Programm.

**Dauer anpassen:**
- Jede Übung startet mit `durationMin`.
- Passt die letzte Übung nicht mehr ins Budget, wird sie bis `minDurationMin` (Standard: 60 % der Richtdauer, mind. 2 Min.) gekürzt, oder es wird eine kürzere Übung gesucht.
- Restminuten (< 2) werden auf die vorhandenen Übungen der Phase verteilt.
- **Invariante:** Summe aller Schritte = gewählte Länge (exakt, ganzzahlige Minuten).

**Zu wenige Übungen:** Wenn eine Phase nicht gefüllt werden kann (z. B. noch keine Cool-down-Übung angelegt), wird die Zeit auf die anderen Phasen verteilt, und das Programm zeigt einen Hinweis ("Keine Übungen für Cool-down vorhanden").

**Reproduzierbarkeit:** Der Zufall läuft über einen Seed-basierten PRNG, damit der Generator testbar ist.

### 9.5 Programm-Vorschau (bearbeitbar)
- Zeitstrahl oder Liste der Schritte mit Phase, Kategorie-Farbe, Quelle und Seite sowie Dauer. Gesamtzeit wird live angezeigt.
- Pro Schritt: **Tauschen** (neue Übung aus derselben Phase bzw. Kategorie ziehen), **Sperren** (bleibt beim Neu-Würfeln erhalten), **Dauer ändern** (±1 Min.), **Entfernen**, **Reihenfolge ändern** (Ziehen).
- Übungen manuell hinzufügen (Suche).
- **"Neu würfeln"** ersetzt alle nicht gesperrten Schritte.
- Weicht die Gesamtzeit durch manuelle Änderungen von der Ziellänge ab, wird das angezeigt, aber nicht erzwungen.
- **Als Vorlage speichern** (mit Namen). Vorlagen erscheinen auf der Startseite.
- **"Starten"** öffnet den Übe-Modus.

---

## 10. Übe-Modus

Bildschirmaufteilung auf dem iPad quer: **Noten groß** (ca. 70 %), daneben ein schmales Panel. Hochformat und iPhone: Noten oben, Panel unten (einklappbar).

Panel-Inhalt:
- Aktueller Schritt: Titel, Quelle und Seite, Übehinweise, Ziel- und aktuelles Tempo
- **Timer** für den Schritt (Countdown) und Gesamtfortschritt (z. B. "23 / 60 Min.", Fortschrittsbalken)
- Buttons: Pause/Weiter, **Fertig** (nächster Schritt), Überspringen, +1 Min.
- Optional nach jeder Übung: erreichtes Tempo und Notiz eintragen (ein Tipp, nicht verpflichtend)
- Liste der kommenden Schritte (einklappbar)

Verhalten:
- Am Ende eines Schritts: dezentes Tonsignal und/oder Vibration (wenn verfügbar), **kein** automatischer Wechsel. Der Timer läuft sichtbar ins Minus weiter, bis "Fertig" getippt wird.
- **Pausen-Schritte** zeigen einen großen Countdown statt Noten.
- Wake Lock aktiv, solange der Übe-Modus offen ist.
- Der Timer basiert auf Zeitstempeln (nicht auf `setInterval`-Zählern), damit er nach Hintergrund oder Sperre stimmt.
- Der Zustand der laufenden Einheit wird laufend gespeichert. Beim Neuladen oder nach einem App-Neustart wird angeboten, die Einheit fortzusetzen.
- Am Ende: **Zusammenfassung** (Zeit, erledigte Übungen) mit optionaler Bewertung und Notiz → `Session` speichern, `lastPracticedAt` und `practiceCount` der Übungen aktualisieren.
- Abbruch mittendrin: fragen, ob der bisherige Stand gespeichert werden soll.
- Pfeiltasten und Blätterpedal: Noten blättern; Leertaste: Timer Pause/Weiter.

Einzel-Übe-Modus (aus der Übungsdetailansicht): derselbe Modus mit nur einer Übung und einem frei laufenden Timer (Stoppuhr).

---

## 11. Weitere Ansichten

### Startseite
- Große Buttons **30 / 45 / 60 / 90 Min.** (sofort generieren → Vorschau). Dazu eine Fokus-Auswahl als Chips (Kategorien).
- Gespeicherte Vorlagen
- "Lange nicht geübt": 5 Übungen mit dem ältesten `lastPracticedAt`
- Kurzstatistik: Übezeit diese Woche, letzte Einheit
- Hinweise: Backup fällig, Speicher nicht dauerhaft

### Verlauf
- Liste der Einheiten (Datum, Dauer, Programm), Detailansicht mit Einträgen
- Einfache Wochenübersicht: Minuten pro Tag und Minuten pro Kategorie (schlichte Balken, keine Chart-Library nötig)
- Einheiten löschen

### Einstellungen
- Theme: System / Hell / Dunkel
- Noten im Dunkelmodus invertieren
- Standardlänge, Pausen an/aus, Signalton/Vibration
- Speicherstatus (dauerhaft ja/nein, belegter Platz), Button "Dauerhaften Speicher anfordern"
- **Backup exportieren / importieren**
- Daten zurücksetzen (mit doppelter Bestätigung)
- App-Version

---

## 12. Backup

### Export
- Eine ZIP-Datei `uebe-hub-backup-YYYY-MM-DD.zip`:
  - `data.json`: alle Tabellen außer Bildern, mit `schemaVersion` und `exportedAt`
  - `pages/<pageId>.jpg`: alle Notenbilder (Thumbnails werden nicht exportiert, sondern beim Import neu erzeugt)
- Auf iPadOS: Download auslösen bzw. Teilen-Sheet (`navigator.share` mit Datei, wenn verfügbar, sonst Download-Link), damit die Datei in der Dateien-App oder iCloud Drive landet.
- Fortschrittsanzeige bei großen Backups. ZIP ohne Kompression für Bilder (JPEG ist bereits komprimiert), damit der Export schnell bleibt.

### Import
- Vor dem Import: Zusammenfassung (Anzahl Quellen, Seiten, Übungen, Einheiten, Exportdatum).
- Modus **Ersetzen** (alles löschen, dann einspielen). In v1 reicht das. **Zusammenführen** ist eine spätere Erweiterung, das Datenformat soll das aber zulassen (stabile UUIDs, `updatedAt`).
- Ältere `schemaVersion` beim Import migrieren.
- Nach erfolgreichem Import `lastBackupAt` nicht ändern, aber Thumbnails neu erzeugen.

---

## 13. Architektur

```
src/
  db/            Dexie-Schema, Migrationen, Seed-Daten, Repositories
  import/        PDF-Rendering, Bild-Verarbeitung, Dateinamen-Parser
  generator/     budget.ts, select.ts, pauses.ts, prng.ts  (reine Funktionen, ohne DB-Zugriff)
  backup/        export.ts, import.ts
  practice/      Übe-Modus-Zustand, Timer-Logik
  components/    ScoreViewer, CropEditor, ExerciseForm, ProgramEditor, …
  routes/        Start, Übungen, Quellen, Programm, Üben, Verlauf, Einstellungen
  styles/        Theme-Variablen
```

- **Generator als reine Funktion:** `generateProgram(input, exercises, categories, now, seed) → Program`. Er ist komplett ohne UI und DB testbar.
- Routing über Hash-Routen (einfach, funktioniert offline und auf statischem Hosting).
- Kein globaler State-Wildwuchs: Svelte-Stores bzw. Runes pro Bereich, DB als Wahrheit.
- Responsive Layout mit Breakpoints für iPad quer, iPad hoch und iPhone. iPhone ist in v1 **benutzbar**, aber nicht feinpoliert.
- Erweiterbarkeit: Felder für spätere Features nicht vorwegnehmen. Die Struktur (Phasen, Gewichtungsfaktoren als Liste von Funktionen) soll aber ermöglichen, später Probespiel-Termine oder Tagesform als zusätzlichen Gewichtungsfaktor einzuhängen.

---

## 14. Design

- Theme **automatisch nach Systemeinstellung**, manuell umschaltbar.
- Ruhig und funktional: viel Weißraum, klare Typografie (Systemschrift), Kategorie-Farben als einziger kräftiger Akzent.
- Dunkles Theme so gestalten, dass es im abgedunkelten Raum nicht blendet (kein reines Weiß für Flächen außer der Notenseite).
- Navigation: Auf dem iPad eine Seitenleiste, auf dem iPhone eine Tab-Leiste unten (Start, Übungen, Quellen, Verlauf, Einstellungen).
- Große Bedienelemente im Übe-Modus, die auch mit Trompete in der Hand mit einem Finger treffbar sind.

---

## 15. Meilensteine

1. **Grundgerüst:** Vite + Svelte + PWA, Routing, Theme, Dexie-Schema, Seed-Daten, Navigation. Lauffähig offline.
2. **Quellen & Import:** PDF- und Bild-Import, Seitenverwaltung, Quelle durchblättern, ScoreViewer.
3. **Übungen:** CRUD, Seiten- und Ausschnitt-Verknüpfung, Liste, Suche, Filter, Kategorien-Ansicht, Kategorienverwaltung.
4. **Generator:** reine Logik mit Tests, dann Programm-Vorschau mit Tauschen, Sperren, Dauer und Vorlagen.
5. **Übe-Modus:** Timer, Schritte, Pausen, Wake Lock, Fortsetzen, Session speichern.
6. **Verlauf & Startseite:** Statistik, "lange nicht geübt".
7. **Backup:** Export und Import mit Tests (Roundtrip).
8. **Feinschliff:** iPhone-Layout, Stapel-Import für eigene Übungen, Deploy und README.

Nach jedem Meilenstein: Build ohne Fehler, Tests grün, kurzer Stand in `PROGRESS.md`.

---

## 16. Abnahmekriterien

- [ ] App ist über HTTPS auf dem iPad als PWA installierbar und startet im **Flugmodus** vollständig.
- [ ] Ein PDF mit 200+ Seiten lässt sich importieren, ohne dass die App einfriert. Die Seiten sind danach durchblätterbar.
- [ ] Einzelne Fotos (JPG/HEIC) lassen sich in "Lose Blätter" importieren.
- [ ] Eine Übung kann auf einen Seitenausschnitt zeigen, und im Übe-Modus erscheint nur dieser Ausschnitt.
- [ ] Generator liefert für 30/45/60/90 Min. Programme, deren Summe **exakt** der Länge entspricht (Unit-Tests über viele Seeds und auch mit sehr wenigen Übungen).
- [ ] Fokus-Kategorien sind im Programm deutlich stärker vertreten. Ohne Fokus sind mehrere Kategorien gemischt, und lange nicht geübte Übungen werden bevorzugt (statistischer Test).
- [ ] Gesperrte Schritte bleiben beim Neu-Würfeln erhalten.
- [ ] Übe-Modus: Timer stimmt nach 5 Minuten Bildschirmsperre. Eine abgebrochene App kann die Einheit fortsetzen.
- [ ] Nach einer Einheit sind `lastPracticedAt` und der Verlauf aktualisiert.
- [ ] Backup-Export → Daten zurücksetzen → Import ergibt identische Daten inklusive Notenbildern (Roundtrip-Test).
- [ ] Hell-/Dunkel-Theme folgen dem System und sind manuell umschaltbar.
- [ ] Auf dem iPhone sind alle Funktionen erreichbar und bedienbar.

---

## 17. Hinweise für Claude Code

- Vor dem Start die Spezifikation lesen, Unklarheiten **gesammelt** nachfragen, danach meilensteinweise arbeiten.
- Keine Notentexte, Scans oder urheberrechtlich geschützten Inhalte ins Repository aufnehmen, auch nicht als Testdaten. Für Tests synthetische PDFs und Bilder erzeugen (z. B. Seiten mit Linien und Text "Testseite 1").
- `.gitignore` so setzen, dass versehentlich abgelegte PDFs und Bilder außerhalb von `public/icons` nicht eingecheckt werden.
- App-Icons: schlichtes, eigenes Symbol (z. B. stilisierte Ventile oder Notenlinie), in allen nötigen Größen inkl. `apple-touch-icon`.
- UI-Texte auf Deutsch, Code und Kommentare auf Englisch.
