# Übe-Hub – v1.2: Probespiel-Funktion

Stand: 10. Dezember 2026. Ergänzt `SPEC.md` (v1) und `ROADMAP-v1.1.md`. Alles Bestehende gilt weiter.

| # | Punkt | Status |
|---|---|---|
| 1 | Probespiele mit Programm und gemeinsamer Stellenbasis | **beschlossen** |
| 2 | Bereitschafts-Übersicht | **beschlossen** |
| 3 | Stellen-Rotation im Generator und Tagesvorschlag | **beschlossen** |
| 4 | Kalender-Import (.ics) für verfügbare Zeit | **beschlossen** |
| 5 | Probespiel-Simulation (ohne Aufnahme) | **beschlossen** |
| 6 | Arbeit ohne Instrument | **beschlossen** |
| 7 | Archiv nach dem Probespiel | **beschlossen** |
| – | Komplette Tagesplanung bis zum Termin | **bewusst nicht** – die App schlägt täglich ein gutes Programm vor |
| – | Aufnahme in der Simulation | **bewusst nicht** in v1.2 |

Navigation: neuer Hauptbereich **„Probespiele“** (Seitenleiste iPad, Tab-Leiste iPhone).

---

## 1. Probespiele und Stellenbasis

### Probespiel
```ts
interface Audition {
  id: string;
  orchestra: string;              // z. B. "Staatskapelle X"
  position?: string;              // z. B. "2. Trompete"
  date: string;                   // ISO-Datum
  time?: string;                  // "10:00"
  location?: string;
  status: "planned" | "done" | "cancelled";
  items: AuditionItem[];          // Programm in Reihenfolge der Einladung
  notes?: string;
  result?: AuditionResult;        // siehe Punkt 7
  dailyPlayLimitMin: number;      // Standard 180
  dailyOffInstrumentLimitMin: number; // Standard 120
}
interface AuditionItem {
  exerciseId: string;             // Stelle oder Pflichtstück = Übung in der Datenbank
  kind: "required" | "excerpt";   // Pflichtstück | Orchesterstelle
  voice?: string;                 // "2. Trp", "3. Trp", "1. Kornett" …
  instrument?: string;            // "B", "C", "Es", "Deutsche B" …
  passage?: string;               // "4 T. vor 59 bis 6 T. nach 74"
  note?: string;                  // nur für dieses Probespiel
}
```

### Stellen sind normale Übungen
- Jede Orchesterstelle und jedes Pflichtstück ist eine **Übung** (Kategorie „Orchesterstellen“ bzw. „Solo-Literatur“) mit Noten, Ausschnitten, Annotationen, Metronom-Einstellungen und Verlauf, alles wie bisher.
- `Exercise` bekommt optional: `composer?`, `work?`, `defaultVoice?`, `defaultInstrument?`, `passage?`. So lässt sich eine Stelle eindeutig wiederfinden.
- **Dieselbe Stelle in mehreren Probespielen** verweist auf dieselbe Übung. Übestand, Tempo, Markierungen und Bereitschaft gelten für alle Termine.
- Abweichende Stimme oder anderer Abschnitt im selben Werk (z. B. Heldenleben 2. Trp in Es statt in B) → eigene Übung. Beim Anlegen fragt die App, ob es dieselbe Stelle ist oder eine neue.

### Programm eingeben
- Von Hand: Stellen aus der Datenbank suchen und hinzufügen oder direkt neu anlegen.
- **Liste einfügen:** Textfeld, in das die Stellenliste aus der Einladung kopiert wird (eine Stelle pro Zeile oder durch Semikolon getrennt). Die App
  - zerlegt jede Zeile heuristisch in Komponist, Werk, Abschnitt, Stimme und Instrument (z. B. „Strauss Heldenleben 4 T. vor 59 bis 6 T. nach 74 (2. Trp)“),
  - schlägt pro Zeile **passende vorhandene Übungen** vor (unscharfe Suche über Komponist und Werk) oder „neu anlegen“,
  - zeigt eine Vorschau-Tabelle zum Korrigieren, bevor irgendetwas angelegt wird.
  - Der Parser muss nicht perfekt sein. Die Vorschau ist der Sicherheitsgurt. Parser als reine Funktion mit Tests aus realistischen Beispielzeilen.
- Neu angelegte Stellen ohne Noten sind gekennzeichnet („Noten fehlen“) und lassen sich später verknüpfen.
- Programm ist sortierbar (Reihenfolge der Einladung), Probespiel duplizierbar (als Startpunkt für das nächste).

### Mehrere Probespiele
- Mehrere aktive Probespiele gleichzeitig sind möglich.
- Ein Probespiel ist das **„aktive“** (Standard: das nächste anstehende), umschaltbar. Für Rotation und Tagesvorschlag zählt die **Vereinigung** aller anstehenden Probespiele in den nächsten 8 Wochen, gewichtet nach Nähe des Termins.

---

## 2. Bereitschafts-Übersicht

### Stand pro Stelle
Vier Stufen, global pro Übung (nicht pro Probespiel):

| Stufe | Bedeutung |
|---|---|
| neu | noch nicht oder kaum gespielt |
| unsicher | geht, aber mit Fehlern oder Unsicherheiten |
| sicher | läuft zuverlässig im Üben |
| probespielreif | auch kalt und unter Druck zuverlässig |

- `Exercise.readiness?: "new" | "shaky" | "solid" | "ready"` plus `readinessUpdatedAt`.
- Gesetzt wird der Stand per Tipp bei „Fertig“ im Übe-Modus (optional, vorbelegt mit dem bisherigen Stand), in der Simulation (Punkt 5) und manuell in der Übersicht.
- Die Namen der Stufen sind in den Einstellungen umbenennbar.

### Übersicht pro Probespiel
- Kopf: Orchester, Position, **Countdown** („noch 18 Tage“), Fortschritt („14 von 22 probespielreif“).
- Liste aller Programmpunkte mit Ampelfarbe, Stimme, Instrument, zuletzt geübt, letztes Tempo. Sortierbar nach Stand, zuletzt geübt und Reihenfolge.
- Warnhinweise: Stellen ohne Noten, Stellen seit mehr als 7 Tagen nicht gespielt, Stellen noch „neu“ bei weniger als 14 Tagen Restzeit.
- Tipp auf eine Stelle öffnet die Übung (Noten, Metronom, Verlauf) bzw. „Jetzt üben“.

### Startseite
Solange ein Probespiel ansteht: Karte mit Countdown, Fortschritt und Button **„Programm für heute“** (siehe Punkt 3).

---

## 3. Stellen-Rotation und Tagesvorschlag

### Probespiel-Modus im Generator
- Neuer Schalter im Generator: **„Probespiel-Vorbereitung“** (automatisch an, solange ein Probespiel in den nächsten 8 Wochen ansteht; abschaltbar).
- Wenn an: Die **Repertoire-Phase** zieht ausschließlich aus den Programmen der anstehenden Probespiele. Einblasen, Technik und Cool-down bleiben wie bisher.
- Der Repertoire-Anteil der Programmlänge steigt mit Nähe zum Termin (Konstanten in `budget.ts`):
  - mehr als 28 Tage: Standardanteil
  - 28–8 Tage: +30 % zulasten Technik
  - 7–2 Tage: +50 % zulasten Technik
  - Vortag („Taper“): siehe unten

### Gewichtung der Stellen (Spaced Repetition)
Zieltakt nach Stand:

| Stand | gewünschter Abstand |
|---|---|
| neu | täglich |
| unsicher | alle 1–2 Tage |
| sicher | alle 3–4 Tage |
| probespielreif | alle 5–7 Tage („wach halten“) |

```
fälligkeit = tageSeitZuletztGeübt / gewünschterAbstand   // ≥ 1 = fällig
gewicht    = max(0.2, fälligkeit) × standFaktor × nähe
standFaktor: neu 1.5, unsicher 1.4, sicher 1.0, probespielreif 0.7
nähe:       1 + (8 − min(8, wochenBisTermin)) × 0.1   // bei mehreren Probespielen: Maximum
```
- **Pflichtstücke** (`kind: "required"`) bekommen einen festen Anteil der Repertoire-Zeit (Standard 30 %, in den letzten 7 Tagen 40 %), unabhängig von der Rotation.
- **Instrumentenwechsel bündeln:** Innerhalb der Repertoire-Phase werden Stellen nach Instrument gruppiert. Die Reihenfolge der Gruppen beginnt mit dem Instrument des Pflichtstücks. Zwischen Gruppen gibt es einen Hinweis-Schritt „Wechsel auf C-Trompete“ (0 Min., nur Anzeige).
- Bestehende Regeln bleiben: keine Übung doppelt, Summe exakt, Sperren, Tauschen, Vorlagen.

### Tagesvorschlag „Programm für heute“
- Ein Tipp erzeugt ein Programm für den heutigen Tag:
  - **Länge** = verfügbare Übezeit heute laut Kalender-Import (Punkt 4), gedeckelt durch `dailyPlayLimitMin` minus bereits heute geübte Zeit, gerundet auf 5 Min. Ohne Kalenderdaten: zuletzt genutzte Länge.
  - Ist mehr Zeit verfügbar als für eine Einheit sinnvoll (Standard: über 90 Min.), schlägt die App **zwei Einheiten** vor („Vormittag 60 Min., Nachmittag 75 Min.“). Die zweite wird erst beim Antippen generiert, damit sie den Stand nach der ersten berücksichtigt.
- **Taper-Tag (Vortag des Probespiels):** Länge höchstens 45 Min. (Konstante), nur probespielreife und sichere Stellen, Pflichtstück einmal, keine neuen oder unsicheren Stellen, ein ruhiges Einblasen. Hinweis auf der Karte: „Taper-Tag – bewusst wenig spielen“.
- **Probespieltag:** nur ein Einspiel-Programm (Phasen Einblasen + Technik, Länge frei, Standard 20 Min.).
- Anzeige auf der Karte: heutige Spielzeit bisher, Rest bis zum Tageslimit, Zeit ohne Instrument bisher.
- Ist das Tageslimit erreicht, weist die App beim Starten darauf hin (keine Sperre).

---

## 4. Kalender-Import (.ics)

### Ziel
Aus dem Dienstplan erkennen, wie viel Zeit an einem Tag zum Üben bleibt. Keine Verbindung zu Online-Kalendern (App bleibt ohne Backend). Importiert wird eine **.ics-Datei**.

### Import
- Einstellungen → Probespiele → „Kalender importieren“: eine oder mehrere `.ics`-Dateien wählen (aus Dateien-App bzw. Mail-Anhang).
- Parser für VEVENT mit `DTSTART`, `DTEND`, `SUMMARY`, Ganztagesterminen, Zeitzonen (TZID, mindestens Europe/Berlin), `RRULE` (wöchentlich und täglich, mit `UNTIL`/`COUNT` und `EXDATE`). Reine Funktion mit Tests.
- Gespeichert werden nur **Zeitblöcke und Titel** (`CalendarBlock { start, end, title, allDay, sourceFile }`), keine Teilnehmer, Beschreibungen oder Orte.
- Erneuter Import derselben Datei ersetzt deren frühere Blöcke (Zuordnung über Dateiname bzw. Kalendername `X-WR-CALNAME`).
- Übersicht der importierten Kalender mit Zeitraum und Anzahl Termine, einzeln löschbar.
- Hinweis in der Oberfläche: Der Import ist eine Momentaufnahme; nach Dienstplanänderungen neu importieren. Die Karte auf der Startseite zeigt das Alter des letzten Imports und erinnert nach 7 Tagen.

### Verfügbare Zeit berechnen
- **Übefenster** in den Einstellungen: früheste und späteste Übezeit (Standard 8:00–22:00).
- **Puffer** vor und nach jedem Termin (Standard 60 Min. davor, 30 Min. danach – vor einem Dienst nicht schon müde spielen).
- **Belastung durch Dienste:** Die Dienstdauer des Tages wird mit einem Faktor (Standard 0,5) von `dailyPlayLimitMin` abgezogen, weil auch im Dienst gespielt wird. Konstante, in den Einstellungen änderbar.
- Ganztägige Termine: Auswahl pro Kalender, ob sie blockieren (Standard: nein, z. B. Feiertage) oder den Tag als „frei“ markieren.
- Titel-Filter: Termine, deren Titel bestimmte Wörter enthält, ignorieren (z. B. „Übezeit“), in den Einstellungen pflegbar.
- Ergebnis pro Tag: freie Zeitfenster, Summe der freien Zeit, daraus empfohlene Spielzeit. Eine **Wochenansicht** im Probespiel-Bereich zeigt das als einfache Balken (frei, Dienst, Puffer).
- Der Tagesvorschlag (Punkt 3) nutzt diese Werte. Die Wochenansicht ist nur Information, keine Planung.

---

## 5. Probespiel-Simulation

### Ablauf
1. **Einrichten:** Probespiel wählen, dann
   - Einspielzeit (Standard 10 Min., 0–30),
   - Pflichtstück (eins oder mehrere, Abschnitte wählbar, z. B. „Haydn 1. Satz ohne Kadenz“),
   - Anzahl Stellen (Standard 6) und Auswahl: **zufällig** („Kommission wählt“), **schwächste zuerst** oder **alle**,
   - optional „zufällige Reihenfolge“ (Standard an).
2. **Einspielen:** Countdown. Danach optional eine Wartezeit (0–10 Min., „vor der Tür“), ohne Noten, nur Countdown.
3. **Durchlauf:** Eine Stelle nach der anderen. Vor jeder Stelle eine Ansage-Karte: Werk, Abschnitt, Stimme, **Instrument** (groß, mit Wechselhinweis), 10 Sekunden Vorbereitung (einstellbar). Dann Noten im Vollbild.
   - Kein Zurück, kein Wiederholen. Nur „Weiter“.
   - Gesamttimer läuft sichtbar.
   - Metronom ist in der Simulation **aus** (kann in den Einstellungen der Simulation erlaubt werden, Standard aus).
4. **Auswertung:** Pro Stelle ein Tipp: **sauber / wackelig / daneben**, optional Notiz. Daraus Vorschlag für den Bereitschaftsstand (sauber → eine Stufe hoch, höchstens „probespielreif“ nach zwei sauberen Simulationen in Folge; wackelig → bleibt bzw. „unsicher“; daneben → „unsicher“). Der Vorschlag wird angezeigt und muss bestätigt werden.
5. Simulation wird als `Session` mit `kind: "simulation"` gespeichert (zählt zur Spielzeit des Tages) und erscheint im Verlauf und in der Probespiel-Übersicht.

### Datenmodell
- `Session` bekommt `kind?: "practice" | "simulation" | "offInstrument"` (Standard `practice`) und `auditionId?`.
- Einträge einer Simulation: `result?: "clean" | "shaky" | "miss"`.

---

## 6. Arbeit ohne Instrument

### Ziel
Partiturstudium, Hören, mentales Durchspielen und Visualisierung erfassen und anregen, mit eigenem Tagesbudget.

### Funktionen
- Neuer Session-Typ `offInstrument` mit Tätigkeit: **Partitur studieren · Aufnahmen hören · mentales Durchspielen · Visualisierung · Sonstiges**.
- Start über die Probespiel-Karte („Ohne Instrument“) oder aus einer Stelle heraus.
- Ablauf: Tätigkeit und Stellen wählen (Vorschlag siehe unten), Timer (Stoppuhr oder Countdown 10/15/20/30 Min.), Noten und Annotationen anzeigbar, kurze Notiz am Ende.
- **Vorschlag der Stellen:** bevorzugt Stellen, die heute oder gestern gespielt wurden und „unsicher“ oder „sicher“ sind, sowie Stellen, die wegen des Spiellimits heute nicht mehr drankommen.
- **Hör-Links:** Pro Stelle lassen sich Links zu Aufnahmen speichern (`Exercise.links?: { title: string; url: string }[]`, nur `https://`). Sie öffnen sich extern (Spotify, YouTube, Naxos usw.). Keine Wiedergabe in der App.
- Zeit zählt gegen `dailyOffInstrumentLimitMin`, getrennt von der Spielzeit. Die Probespiel-Karte zeigt beide Budgets.
- Verlauf und Wochenstatistik zeigen „ohne Instrument“ als eigene Farbe.

---

## 7. Archiv nach dem Probespiel

- Nach dem Termin fragt die App beim nächsten Öffnen nach dem Ergebnis: **eingeladen zur 2. Runde / weiter / Finale / gewonnen / ausgeschieden / abgesagt**, Runden-Notizen (welche Stellen verlangt wurden, Rückmeldung der Kommission, eigene Eindrücke).
```ts
interface AuditionResult {
  outcome: "won" | "final" | "round2" | "out" | "cancelled";
  playedItemIds: string[];        // tatsächlich verlangte Stellen
  notes?: string;
}
```
- Status wird `done`. Das Probespiel bleibt im Archiv lesbar (Programm, Ergebnis, Notizen, Statistik der Vorbereitung: Spielzeit gesamt, Anzahl Simulationen, Stand der Stellen am Termin).
- Bereitschaftsstände bleiben erhalten und gelten für das nächste Probespiel.
- Statistik über alle Probespiele: wie oft jede Stelle verlangt wurde (hilft beim Gewichten künftiger Vorbereitung; als einfache Liste).

---

## Backup und Teilen-Export
- Backup enthält alle neuen Tabellen (Probespiele, Kalenderblöcke, neue Session-Typen und Felder).
- **Teilen-Export:** Probespiele, Ergebnisse, Kalenderblöcke und `offInstrument`-Sessions gehen **nie** mit. Übungs-Felder wie Komponist, Werk, Abschnitt, Stimme, Instrument und Hör-Links gehen mit. `readiness` wird wie die übrige Übungsstatistik zurückgesetzt.
- Eine Schema-Version für v1.2, Migration von v1.1-Daten und -Backups.

---

## Abnahmekriterien
- [ ] Probespiel mit 25 Stellen anlegen; dieselbe Stelle in zwei Probespielen verweist auf eine Übung, Stand und Markierungen sind in beiden sichtbar.
- [ ] „Liste einfügen“ zerlegt realistische Einladungszeilen (Testfälle mit Stimme, Instrument, Ziffern, Taktangaben) und erkennt vorhandene Stellen. Nichts wird ohne Bestätigung angelegt.
- [ ] Bereitschafts-Übersicht zeigt Countdown, Fortschritt, Ampel und Warnhinweise korrekt.
- [ ] Rotation: In einer simulierten Vorbereitung über 28 Tage (Unit-Test mit festen Seeds) wird jede Stelle mindestens so oft gezogen, wie ihr Stand verlangt; „neu“ und „unsicher“ deutlich häufiger als „probespielreif“.
- [ ] Pflichtstück-Anteil und Instrument-Bündelung werden eingehalten; Summe exakt.
- [ ] Taper-Tag und Probespieltag erzeugen die beschriebenen kurzen Programme.
- [ ] .ics-Import: wiederkehrende Termine (RRULE, EXDATE), Zeitzonen, Ganztagestermine und Sommer-/Winterzeitwechsel werden korrekt berechnet (Unit-Tests). Erneuter Import ersetzt alte Blöcke.
- [ ] Verfügbare Zeit und Tagesvorschlag berücksichtigen Übefenster, Puffer, Dienstbelastung und bereits geübte Zeit.
- [ ] Simulation läuft ohne Zurück/Wiederholen, zeigt Instrumentenwechsel an, Auswertung schlägt Stände vor, die erst nach Bestätigung übernommen werden.
- [ ] Arbeit ohne Instrument zählt getrennt; beide Budgets werden korrekt angezeigt.
- [ ] Archiv: Ergebnis erfassbar, Statistik „wie oft verlangt“ stimmt.
- [ ] Teilen-Export enthält keine Probespiele, Kalenderblöcke oder Ergebnisse (automatisierter Test).
- [ ] v1.1-Backup lässt sich in v1.2 importieren.

## Reihenfolge der Umsetzung
1. Datenmodell + Migration, Probespiele und Programm (inkl. „Liste einfügen“) – Punkt 1
2. Bereitschaft und Übersicht – Punkt 2
3. Rotation im Generator – Punkt 3 (ohne Kalender, Länge manuell)
4. Simulation – Punkt 5
5. Kalender-Import und Tagesvorschlag – Punkt 4 + Rest von 3
6. Arbeit ohne Instrument – Punkt 6
7. Archiv – Punkt 7

Nach jedem Schritt: Tests grün, kurzer Stand in `PROGRESS.md`, auf GitHub Pages veröffentlichen.
