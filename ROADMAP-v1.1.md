# Übe-Hub – Liste für v1.1

Stand: 2. Dezember 2026. Ergänzung zu `SPEC.md` (v1). Die v1-Spezifikation gilt weiter, hier stehen nur die Änderungen.

| # | Punkt | Status |
|---|---|---|
| 1 | Teilen-Export (Backup ohne geschützte Noten) | **beschlossen** |
| 2 | Metronom im Übe-Modus | **beschlossen** |
| 3 | Pencil-Annotationen auf Noten | **beschlossen** |
| 4 | Test großer Backups auf dem iPad | **Fehler gefunden** – Export bei 790 Seiten leer, siehe `BUGFIX-backup.md`, **vor v1.1 beheben** |
| 5 | Freie Programmlänge und Phasen-Auswahl | **beschlossen** |
| – | Weitere Punkte aus dem Übe-Alltag | werden nach 1–2 Wochen Nutzung ergänzt |

Claude Code: Nur Punkte mit Status **beschlossen** umsetzen. Vorgeschlagene Punkte erst, wenn sie hier auf „beschlossen“ stehen.

---

## 1. Teilen-Export – beschlossen

### Ziel
Die App soll sich gefüllt an Kollegen weitergeben lassen, **ohne urheberrechtlich geschützte Notenscans mitzugeben**. Das normale Backup (alles inklusive Noten, nur für den eigenen Gebrauch) bleibt unverändert.

### Datenmodell
- `Source` bekommt ein neues Feld:
  ```ts
  shareable: boolean;   // Noten dieser Quelle dürfen weitergegeben werden (z. B. gemeinfrei, eigene Werke)
  ```
  - Standard für neue und bestehende Quellen: `false`.
  - Bearbeitbar in der Quellenansicht als Schalter „Noten dürfen weitergegeben werden (gemeinfrei oder eigenes Werk)“ mit kurzem Erklärtext.
- Schema-Version erhöhen, Migration: `shareable = false` für alle bestehenden Quellen.
- Importierte Strukturen ohne Notenbilder müssen darstellbar sein (siehe unten). `Page` bleibt unverändert.

### Export-Dialog „Zum Teilen exportieren“ (Einstellungen → Backup)
1. Liste aller Quellen mit Checkbox „Noten mitgeben“. Vorausgewählt sind die Quellen mit `shareable = true`. Quellen mit `shareable = false` lassen sich nicht anhaken, sondern nur über den Schalter an der Quelle selbst freigeben. Damit ist die Entscheidung bewusst und dauerhaft.
2. Optionen:
   - Verlauf mitgeben: **aus** (Standard). Der Verlauf ist persönlich.
   - Übungsstatistik (`lastPracticedAt`, `practiceCount`, `tempoCurrent`) zurücksetzen: **an** (Standard).
   - Programmvorlagen mitgeben: **an** (Standard).
3. Zusammenfassung vor dem Export: „X Quellen mit Noten (Y Seiten), Z Quellen nur als Struktur, N Übungen“.
4. Dateiname: `uebe-hub-teilen-YYYY-MM-DD.zip`. Gleiches ZIP-Format wie das Backup, zusätzlich in `data.json`:
   ```json
   { "exportKind": "share", "pagesIncluded": ["<sourceId>", "..."] }
   ```

### Inhalt bei Quellen **ohne** Noten
- Mitgegeben werden: Quelle (Titel, Autor, Typ, Notizen), alle `Page`-Datensätze **ohne Bild** (Index, `label`, Maße) und alle Übungen inklusive `pageRefs` und Ausschnitten.
- Nicht mitgegeben werden: `PageImage` und `PageThumb` dieser Quellen.

### Import einer Teilen-Datei
- Der Import erkennt `exportKind: "share"` und zeigt im Hinweis: „Diese Datei enthält bei X Quellen keine Noten. Die Übungen sind angelegt, die Noten importierst du aus deiner eigenen Ausgabe.“
- In v1.1 bleibt es beim Modus **Ersetzen** (wie beim normalen Backup).
- `Page`-Datensätze ohne Bild sind „Platzhalterseiten“.

### Platzhalterseiten und Nachladen
- Der ScoreViewer zeigt an einer Platzhalterseite eine neutrale Fläche: „Noten fehlen – Seite 54 aus deiner eigenen Ausgabe importieren“ mit Button zum Import.
- Die Quellenansicht kennzeichnet Quellen mit fehlenden Seiten („0 / 212 Seiten vorhanden“).
- **Nachladen:** Neuer Import-Modus „Fehlende Seiten auffüllen“ für eine Quelle:
  - Der Nutzer wählt PDF oder Bilder seiner Ausgabe.
  - Die Seiten werden nach Reihenfolge den vorhandenen Platzhalterseiten zugeordnet (Seite 1 der Datei → Index 0 usw.). Ein **Versatz** ist einstellbar, etwa wenn der Scan ein Deckblatt mehr hat.
  - Die Vorschau zeigt nebeneinander „gedruckte Seitenzahl laut Struktur“ und das Thumbnail der neuen Seite, damit man die Zuordnung prüfen kann.
  - Nach dem Bestätigen erhalten die Platzhalter ihre Bilder. **IDs bleiben gleich**, daher funktionieren alle Übungen und Ausschnitte sofort.
  - Ausschnitte sind normiert (0..1). Weicht die eigene Ausgabe im Seitenformat ab, sitzen sie eventuell nicht exakt. Das ist hinnehmbar, denn Ausschnitte lassen sich nachbearbeiten.
- Auch Einzelseiten lassen sich gezielt nachladen (Button an der Platzhalterseite).

### Generator und Übe-Modus
- Übungen, deren Seiten fehlen, bleiben nutzbar. Der Generator berücksichtigt sie normal (die Übung kann ja aus dem echten Heft gespielt werden).
- Im Übe-Modus erscheint statt der Noten die Angabe „Quelle, Seite X“ groß, dazu der Hinweis „Noten fehlen“.

### Abnahmekriterien
- [ ] Ein Teilen-Export enthält **keine** Bilddateien von Quellen mit `shareable = false` (automatisierter Test, der die ZIP-Einträge prüft).
- [ ] Nach dem Import einer Teilen-Datei sind alle Übungen vorhanden. Fehlende Noten werden verständlich angezeigt, und die App stürzt an keiner Stelle ab.
- [ ] „Fehlende Seiten auffüllen“ mit Versatz ordnet die Seiten korrekt zu, und Übungen mit Ausschnitten zeigen danach die richtigen Bereiche (Test mit synthetischem PDF).
- [ ] Das normale Backup verhält sich unverändert (bestehender Roundtrip-Test bleibt grün).
- [ ] Migration: Ein v1-Backup lässt sich in v1.1 importieren.

---

## 2. Metronom im Übe-Modus – beschlossen

### Ziel
Ein vollwertiges Metronom direkt im Übe-Modus (auch im Einzel-Übe-Modus), damit beim Üben keine zweite App nötig ist. Ein eigener Menüpunkt außerhalb des Übe-Modus ist **nicht** vorgesehen.

### Bedienung und Grundfunktionen
- **Tempo: 30–300 BPM.** Einstellbar über −/+ (Tippen ±1, Halten beschleunigt), Schieberegler, direkte Zahleneingabe und **Tap-Tempo** (Mittelwert der letzten 4 Taps, Reset nach 2 s Pause).
- **Taktart:** frei wählbar, Zähler 1–16, Nenner 2/4/8/16. Voreinstellungen: 2/4, 3/4, 4/4, 5/4, 6/8, 7/8, 9/8, 12/8.
- **Bezugswert des Tempos:** Viertel, Achtel, punktierte Viertel, Halbe. Bei 6/8 usw. ist die punktierte Viertel vorgeschlagen.
- **Gruppierung** für ungerade Takte, z. B. 7/8 als 2+2+3, 3+2+2 oder 2+3+2. Die Gruppenanfänge bekommen automatisch einen Akzent.
- **Unterteilung (viel Auswahl):** keine, Achtel, Triolen, Sechzehntel, Quintolen, Sextolen, Septolen, Zweiunddreißigstel sowie „Swing-Achtel“ (Triolen ohne mittleren Schlag). Die Unterteilung hat einen eigenen, leiseren Klang und einen eigenen Lautstärkeregler.
- **Klang:** mindestens 3 Klänge (Klick, Holzblock, elektronischer Piepton). Getrennte Lautstärken für Akzent, normalen Schlag und Unterteilung. Die Klänge werden per Web Audio synthetisiert oder als kleine, selbst erzeugte Samples mitgeliefert (keine fremden Sample-Libraries).
- Start/Stopp über einen großen Button, die Taste **M** sowie die Leertaste, wenn der Timer nicht fokussiert ist. Die Belegung der Leertaste ist in den Einstellungen wählbar: Timer oder Metronom.

### Verschiebbare Akzente
- Der Takt wird als Reihe von Schlag-Kacheln angezeigt. **Jede Kachel lässt sich per Tippen durch drei Stufen schalten:** Akzent → normal → stumm.
- Optional auf **Unterteilungsebene:** Ein Aufklapp-Raster zeigt alle Unterteilungen des Takts, ebenfalls mit den drei Stufen. Damit lassen sich Akzente auf beliebige Achtel oder Sechzehntel legen (z. B. Akzent auf die „und“).
- Standard: Akzent auf der Eins und auf Gruppenanfängen.
- „Akzent verschieben“-Pfeile verschieben das ganze Muster um einen Schlag bzw. eine Unterteilung nach links oder rechts.

### Offbeat-Funktionen
Umgesetzt über die Akzentmuster, als Voreinstellungen per Knopfdruck:
- **2 und 4:** Schläge 1 und 3 stumm (Jazz-/Backbeat-Klick).
- **Nur Offbeats:** alle Schläge stumm, nur die „und“-Achtel klingen.
- **Nur die Eins:** nur der erste Schlag jedes Takts (bzw. halbe Takte).
- Eigene Muster lassen sich als Voreinstellung mit Namen speichern.

### Stille Takte
- Einstellung „**X Takte spielen, Y Takte stumm**“ (jeweils 1–16), z. B. 2 + 2 oder 4 + 4.
- Variante „**zufällig stumm**“ mit einstellbarer Wahrscheinlichkeit (10–50 %). Nie zwei stumme Takte mehr als Y hintereinander.
- Die optische Anzeige läuft in stummen Takten wahlweise weiter oder ist ebenfalls aus (Standard: aus). Ein dezenter Taktzähler zeigt, wann der Klick wieder einsetzt.

### Optische Anzeige
- Schlag-Kacheln leuchten im Takt, Akzente kräftiger. Die Unterteilung wird als kleiner Punkt angezeigt.
- **Großes Blinken:** Optionaler Rand-Blitz um den ganzen Bildschirm (Akzent in Kategoriefarbe, sonst neutral), damit der Takt aus 1–2 m Entfernung am Notenständer sichtbar ist. Helligkeit einstellbar, im Dunkel-Theme gedämpft.
- Die Anzeige ist an die **Audio-Uhr** gekoppelt (`AudioContext.currentTime` plus Ausgabelatenz), nicht an Timer. Klick und Blinken laufen deckungsgleich.
- Option „**nur Blinken**“ (Ton aus), z. B. für leises Üben oder Lesen der Noten.

### Tempo-Treppe
- Einstellungen: **Starttempo, Zieltempo, Schrittweite** (1–20 BPM), **Intervall** (Anzahl Takte oder Sekunden).
- Richtung: aufwärts oder abwärts (Start > Ziel = abwärts).
- **Am Ziel:** halten (Standard) oder stoppen.
- Optionaler **Pendelmodus** „2 vor, 1 zurück“: nach zwei Schritten hoch einen Schritt zurück, für sicheren Aufbau.
- Anzeige: aktuelles Tempo groß, Fortschritt bis zum Ziel als Balken, Countdown bis zum nächsten Schritt (Takte oder Sekunden).
- Während der Treppe: **„Halten“** friert das aktuelle Tempo ein, **„Zurück“** geht einen Schritt herunter, ohne die Treppe zu beenden.
- Tempowechsel erfolgen exakt auf einer Takt-Eins, nie mitten im Takt.
- Vorbelegung: Starttempo = aktuelles Tempo der Übung (bzw. 70 % des Zieltempos), Zieltempo = Zieltempo der Übung.
- Stille Takte und Akzentmuster funktionieren auch während der Treppe.

### Verzahnung mit Übungen und Übe-Modus
- Beim Öffnen eines Schritts ist das Metronom mit dem **aktuellen Tempo** der Übung vorbelegt, ersatzweise mit dem Zieltempo, sonst 80 BPM. Es startet **nicht** automatisch.
- **Pro Übung gespeichert** (beim Verlassen des Schritts automatisch): Tempo, Taktart, Bezugswert, Gruppierung, Unterteilung, Akzentmuster, Stille-Takte- und Treppen-Einstellungen. Beim nächsten Mal ist alles so wie zuletzt.
- Bei „Fertig“ schlägt die App das zuletzt gespielte Metronom-Tempo (bzw. das höchste erreichte Tempo der Treppe) als **erreichtes Tempo** vor. Ein Tipp übernimmt es nach `tempoCurrent` und in den Verlaufseintrag.
- Die Übungsdetailansicht zeigt die Tempoentwicklung aus dem Verlauf als einfache Linie bzw. Liste.
- Bei Pausen-Schritten und beim Wechsel zum nächsten Schritt stoppt das Metronom automatisch.
- Das Metronom ist im Übe-Modus als einklappbares Panel unter Timer und Hinweisen untergebracht. Auf dem iPhone ist es eine ausfahrbare Leiste. Die Noten bleiben die größte Fläche.

### Datenmodell
```ts
interface MetronomeSettings {
  bpm: number;                    // 30–300
  beatsPerBar: number;            // 1–16
  beatUnit: 2 | 4 | 8 | 16;
  tempoUnit: "quarter" | "eighth" | "dottedQuarter" | "half";
  grouping?: number[];            // z. B. [2,2,3]
  subdivision: "none" | "8" | "triplet" | "16" | "quintuplet" | "sextuplet" | "septuplet" | "32" | "swing";
  accents: AccentLevel[];         // pro Unterteilungsposition im Takt
  sound: "click" | "wood" | "beep";
  silentBars?: { mode: "fixed"; play: number; mute: number } | { mode: "random"; probability: number };
  ladder?: { from: number; to: number; step: number; every: { unit: "bars" | "seconds"; value: number }; atTarget: "hold" | "stop"; pendulum: boolean };
}
type AccentLevel = 0 | 1 | 2;     // stumm | normal | Akzent
```
- `Exercise` bekommt `metronome?: MetronomeSettings`.
- `Settings` bekommt Standardwerte (Klang, Lautstärken, Rand-Blitz an/aus und Helligkeit, Leertasten-Belegung) und gespeicherte Akzent-Voreinstellungen.
- Schema-Migration gemeinsam mit Punkt 1 (eine Versionserhöhung für v1.1). Backup und Teilen-Export enthalten die Metronom-Einstellungen.

### Technik
- **Web Audio API mit Lookahead-Scheduler:** Ein Timer (ca. alle 25 ms, möglichst in einem Worker) plant die Klicks ca. 100 ms im Voraus exakt auf `AudioContext.currentTime`. Kein `setInterval`-Klick.
- Bei Tempo-, Takt- oder Musteränderungen wird ab dem nächsten noch nicht geplanten Schlag umgestellt, ohne Stolpern.
- Der `AudioContext` wird erst beim ersten Tipp auf Start erzeugt bzw. fortgesetzt (iOS-Pflicht).
- **iPhone-Stummschalter:** Bekannten Workaround einbauen (Audio-Session als Wiedergabe, z. B. `navigator.audioSession.type = "playback"` wo verfügbar, sonst stilles HTML-Audio-Element parallel abspielen). Auf dem iPad und Surface testen, dass der Ton trotzdem korrekt kommt.
- Nach Bildschirmsperre oder App-Wechsel: Metronom stoppen (iOS pausiert Audio ohnehin) und beim Zurückkehren nicht automatisch weiterlaufen lassen.
- Die Scheduler-Logik (welcher Schlag, welche Stufe, wann stumm, wann Treppenschritt) als **reine Funktion** in `metronome/schedule.ts`, unabhängig von Audio testbar.

### Abnahmekriterien
- [ ] Tempo 30 und 300 BPM laufen stabil. Die geplanten Zeitpunkte weichen um weniger als 1 ms vom Soll ab (Unit-Test der Scheduler-Logik über 1000 Schläge).
- [ ] Alle Unterteilungen und ungeraden Taktarten mit Gruppierung erzeugen die richtige Abfolge von Schlägen (Unit-Tests).
- [ ] Akzente lassen sich pro Schlag und pro Unterteilung setzen, verschieben und als Voreinstellung speichern. 2-und-4 und Offbeat-Voreinstellungen klingen richtig.
- [ ] Stille Takte (fest und zufällig) halten das Tempo: Nach den stummen Takten setzt der Klick exakt im Raster wieder ein.
- [ ] Tempo-Treppe erreicht das Ziel in der erwarteten Zahl von Schritten, wechselt nur auf der Eins und funktioniert auf- und abwärts sowie im Pendelmodus.
- [ ] Klick und Blinken sind auf dem iPad sichtbar und hörbar synchron.
- [ ] Einstellungen pro Übung bleiben nach App-Neustart und nach Backup-Roundtrip erhalten.
- [ ] Erreichtes Tempo wird bei „Fertig“ vorgeschlagen und landet nach Bestätigung in `tempoCurrent` und im Verlauf.
- [ ] Auf dem iPhone ist der Klick auch bei eingeschaltetem Stummschalter hörbar (oder es erscheint ein klarer Hinweis, falls das technisch nicht geht).

## 3. Pencil-Annotationen – beschlossen

### Ziel
Mit Apple Pencil (bzw. Surface Pen) direkt auf die Noten schreiben, wie mit Bleistift im Heft: Atemzeichen, Fingersätze, Hervorhebungen, Notizen.

### Grundprinzipien
- **Markierungen hängen an der Seite** (`Page`), nicht an der Übung. Sie erscheinen überall, wo die Seite angezeigt wird: beim Durchblättern der Quelle, in jeder Übung, die auf die Seite verweist, und im Übe-Modus. Bei **Ausschnitten** wird nur der Teil der Markierungen gezeigt, der im Ausschnitt liegt.
- **Drei Ebenen**, siehe unten.
- **Zeichnen nur im Bearbeitungsmodus.** Er wird über ein Stift-Symbol in der Notenansicht aktiviert. Außerhalb des Modus erzeugt weder Finger noch Pencil Striche.
- **Keine Stempel** (Musikzeichen-Vorlagen) in v1.1. Das Datenmodell soll sie später ermöglichen (eigener Element-Typ neben Strichen).

### Ebenen
- Jede Seite hat **drei feste Ebenen**. Die Namen sind global in den Einstellungen umbenennbar, Standard: „Übe-Notizen“, „Orchester“, „Probespiel“.
- Jede Ebene hat eine eigene **Standardfarbe** (änderbar), damit sie auf einen Blick unterscheidbar sind.
- **Sichtbarkeit** pro Ebene schaltbar (Augen-Symbol), plus ein Schalter „alle Markierungen aus“ für die saubere Seite. Die Sichtbarkeit gilt global (nicht pro Seite) und wird gespeichert.
- Im Bearbeitungsmodus wird die **aktive Ebene** gewählt. Gezeichnet wird immer in die aktive Ebene. Andere sichtbare Ebenen werden dabei leicht abgeblendet dargestellt.
- Optional pro Übung: Die Übung kann sich merken, welche Ebenen beim Üben sichtbar sein sollen (z. B. nur „Probespiel“). Standard: globale Einstellung.

### Werkzeuge
- **Stift:** 4 Farben (Schwarz, Rot, Blau, Grün; Standard ist die Ebenenfarbe), 3 Strichstärken, druckempfindlich.
- **Textmarker:** halbtransparent, 3 Farben (Gelb, Grün, Rosa), breiter Strich, liegt optisch hinter dem Notenbild (Multiply-Blending).
- **Radierer:** Modus „ganzer Strich“ (Standard) und „punktgenau“. Wirkt nur auf die aktive Ebene.
- **Lasso:** Striche der aktiven Ebene auswählen, verschieben, löschen, in eine andere Ebene verschieben.
- **Text-Notiz:** kleines Textfeld, frei platzierbar, Schriftgröße in 3 Stufen, verschiebbar und bearbeitbar.
- **Rückgängig / Wiederholen:** pro Seite, mindestens 50 Schritte, solange der Bearbeitungsmodus offen ist.
- **Ebene leeren:** löscht alle Markierungen der aktiven Ebene auf dieser Seite (mit Bestätigung).

### Bedienung
- Im Bearbeitungsmodus erscheint eine kompakte Werkzeugleiste (Ebene, Werkzeug, Farbe, Stärke, Rückgängig/Wiederholen, Fertig).
- **Pencil zeichnet, Finger zoomt und verschiebt** (Unterscheidung über `pointerType === "pen"`). Ein Einstellungsschalter „Mit Finger zeichnen“ dient für Geräte ohne Stift. Ist er aktiv, wird mit zwei Fingern gezoomt und verschoben.
- Handballenauflage darf keine Striche erzeugen (Touch-Eingaben im Bearbeitungsmodus ignorieren, solange ein Stift aktiv ist).
- Blättern im Bearbeitungsmodus nur über Buttons bzw. Pfeiltasten, nicht per Wischen (Konfliktvermeidung).
- Im Übe-Modus ist der Bearbeitungsmodus ebenfalls verfügbar. Timer und Metronom laufen dabei weiter.
- Speichern geschieht automatisch, spätestens beim Verlassen des Bearbeitungsmodus und beim Seitenwechsel.

### Darstellung
- Striche werden als Vektoren gerendert (SVG oder Canvas über dem Notenbild), bleiben beim Zoom scharf und skalieren mit.
- Druck beeinflusst die Strichbreite. Linien werden geglättet (z. B. `perfect-freehand` oder ein gleichwertiger einfacher Algorithmus).
- Bei der Option „Noten invertieren“ im Dunkelmodus werden die Markierungsfarben so angepasst, dass sie lesbar bleiben.
- Seiten mit Markierungen bekommen in der Thumbnail-Übersicht ein kleines Stift-Symbol.

### Datenmodell
```ts
interface Annotation {
  id: string;
  pageId: string;
  layer: 0 | 1 | 2;
  kind: "stroke" | "highlight" | "text";      // später z. B. "stamp"
  color: string;
  width?: number;                             // normiert relativ zur Seitenbreite
  points?: [number, number, number][];        // x, y (0..1), Druck (0..1)
  text?: string; x?: number; y?: number; fontSize?: 1 | 2 | 3;
  createdAt: string; updatedAt: string;
}
```
- Neue Tabelle `annotations`, indiziert nach `pageId`.
- `Settings`: Ebenennamen, Ebenenfarben, globale Sichtbarkeit, „Mit Finger zeichnen“.
- `Exercise`: optional `visibleLayers?: (0 | 1 | 2)[]`.
- Wird eine Seite gelöscht, werden ihre Annotationen mitgelöscht. Beim Drehen einer Seite werden die Koordinaten mitgedreht.
- Schema-Migration gemeinsam mit Punkt 1 und 2 (eine Versionserhöhung für v1.1).

### Backup und Teilen-Export
- **Backup:** Annotationen sind vollständig enthalten.
- **Teilen-Export:** neuer Schalter „**Markierungen mitgeben**“ (Standard: aus). Ist er an, lässt sich zusätzlich wählen, **welche der drei Ebenen** mitgehen.
  - Markierungen gehen nur bei Quellen mit, deren Noten im Export enthalten sind.
  - Text-Notizen können persönliche Inhalte haben: Die Zusammenfassung vor dem Export zeigt die Anzahl der mitgegebenen Markierungen pro Ebene.
- Bei „Fehlende Seiten auffüllen“ bleiben vorhandene Annotationen an den Platzhalterseiten erhalten und erscheinen auf den nachgeladenen Bildern.

### Abnahmekriterien
- [ ] Außerhalb des Bearbeitungsmodus entstehen keine Striche, weder mit Finger noch mit Pencil.
- [ ] Im Bearbeitungsmodus zeichnet nur der Pencil. Der Finger zoomt und verschiebt, und Handballen erzeugen keine Striche (auf dem iPad geprüft).
- [ ] Eine Markierung auf einer Seite erscheint in allen Übungen, die diese Seite nutzen, und wird bei Ausschnitten passend beschnitten.
- [ ] Drei Ebenen lassen sich getrennt bezeichnen, ein-/ausblenden und gezielt bearbeiten. Der Radierer wirkt nur auf die aktive Ebene.
- [ ] Striche bleiben bei maximalem Zoom scharf und an der richtigen Position, auch nach Drehen der Seite.
- [ ] Rückgängig/Wiederholen funktioniert für Stift, Textmarker, Radierer, Lasso und Text.
- [ ] Backup-Roundtrip erhält alle Annotationen exakt.
- [ ] Teilen-Export: Mit Schalter aus sind keine Annotationen in der Datei. Mit Schalter an nur die gewählten Ebenen und nur bei freigegebenen Quellen (automatisierter Test).
- [ ] Eine Seite mit 500 Strichen lässt sich auf dem iPad flüssig zoomen und blättern.

## 4. Test großer Backups – Prüfaufgabe

Vor dem Bau von v1.1: Die App mit mehreren vollständigen Büchern füllen (Ziel: Backup von mehreren hundert MB) und auf dem iPad prüfen, ob Export, Teilen-Menü und Import zuverlässig funktionieren und wie lange das dauert. Wenn es Probleme gibt, kommt die Behebung als beschlossener Punkt in diese Liste.

---

## 5. Freie Programmlänge und Phasen-Auswahl – beschlossen

### Ziel
Programme nicht nur mit 30/45/60/90 Minuten, sondern mit frei wählbarer Länge erstellen, inklusive kurzer Einheiten (z. B. Einspielen vor einem Dienst), bei denen nur bestimmte Phasen vorkommen.

### Bedienung (Startseite und Programm-Erstellung)
- Die Schnellwahl-Buttons **30 / 45 / 60 / 90** bleiben unverändert.
- Neu: **freie Länge** über −/+ und Schieberegler, **10–180 Minuten in 5-Minuten-Schritten**.
- Die zuletzt genutzte freie Länge erscheint, wenn sie keiner Schnellwahl entspricht, als zusätzlicher Button.
- **Phasen-Auswahl:** vier Schalter (Chips) **Einblasen · Technik · Repertoire · Cool-down**, standardmäßig alle an. Verfügbar bei jeder Länge, aufgeklappt unter der Längenwahl.
  - Mindestens eine Phase muss aktiv sein.
  - Die Auswahl wird mit Vorlagen gespeichert.
  - Bei Längen **unter 20 Minuten** ist die Phasen-Auswahl automatisch aufgeklappt und mit einem Hinweis versehen („Kurzes Programm – Phasen anpassen?“). Die Standard-Auswahl bleibt trotzdem „alle an“.
  - Optional: Eine Voreinstellung „**Einspielen**“ (nur Einblasen + Technik) als Ein-Tipp-Auswahl.
- Fokus-Kategorien funktionieren wie bisher. Gehört eine Fokus-Kategorie zu einer abgewählten Phase, wird sie ausgegraut und ignoriert, mit Hinweis.

### Zeitbudget (ersetzt die feste Tabelle aus SPEC 9.2)
`generator/budget.ts` berechnet das Budget als Funktion `budget(lengthMin, phases, pausesEnabled)`:

1. **Stützstellen** sind die bisherigen Tabellenwerte für 30/45/60/90. Für Längen dazwischen werden die Phasenanteile **linear interpoliert**. 30/45/60/90 liefern exakt dieselben Werte wie bisher (Regressionstest).
2. **Unter 30 Minuten:** Anteile wie bei 30, aber Einblasen mindestens 3 Min., Cool-down mindestens 1 Min. **Unter 20 Minuten keine Pausen.**
3. **Über 90 Minuten:** Einblasen höchstens 15 Min., Cool-down höchstens 5 Min. Die übrige Zeit wird im Verhältnis der 90-Minuten-Anteile auf Technik und Repertoire verteilt. Pausen weiterhin etwa alle 10–15 Min. Spielzeit; ab 120 Minuten zusätzlich **eine längere Pause (5 Min.)** etwa zur Hälfte der Einheit.
4. **Abgewählte Phasen:** Ihre Zeit wird im Verhältnis auf die aktiven Phasen verteilt. Die Mindest- und Höchstwerte für Einblasen und Cool-down gelten weiter. Was darüber hinausgeht, geht an Technik bzw. Repertoire, sofern aktiv, sonst an die verbleibende Phase.
5. Rundung auf ganze Minuten, Restminuten an die größte aktive Phase. **Invariante bleibt: Summe aller Schritte = gewählte Länge.**

Die Werte (Stützstellen, Grenzen, Pausenregeln) liegen als Konstanten zentral in `budget.ts`, damit sie leicht angepasst werden können.

### Datenmodell
- `Program.lengthMin`: `30 | 45 | 60 | 90` → `number` (10–180, Vielfaches von 5).
- `Program` bekommt `phases: Phase[]` (Standard: alle vier).
- `Settings`: `lastCustomLengthMin?: number`.
- Bestehende Programme und Vorlagen bleiben gültig. Fehlt `phases`, gelten alle vier. Keine Datenmigration nötig, wird aber mit der v1.1-Schemaversion zusammengelegt.

### Abnahmekriterien
- [ ] Für jede Länge von 10 bis 180 Min. (5er-Schritte) und jede Kombination aktiver Phasen ergibt die Summe exakt die gewählte Länge (Unit-Test über alle Kombinationen und viele Seeds).
- [ ] 30/45/60/90 mit allen Phasen liefern dieselben Budgets wie v1 (Regressionstest).
- [ ] Unter 20 Min. enthält das Programm keine Pausen. Ab 120 Min. gibt es eine längere Pause ungefähr in der Mitte.
- [ ] Abgewählte Phasen kommen im Programm nicht vor. Ihre Zeit verteilt sich auf die aktiven Phasen.
- [ ] Die Voreinstellung „Einspielen“ erzeugt ein Programm nur aus Einblasen und Technik.
- [ ] Vorlagen speichern und laden Länge und Phasen korrekt. v1-Vorlagen funktionieren unverändert.
