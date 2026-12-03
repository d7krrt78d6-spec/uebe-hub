# Übe-Hub

Persönliche Trompeten-Übe-App als Progressive Web App, gebaut für das iPad (iPhone ist benutzbar). Alle Daten liegen lokal im IndexedDB des Geräts, es gibt kein Backend und keine Accounts. Die Oberfläche ist deutsch.

Die vollständige Spezifikation steht in [SPEC.md](SPEC.md), der Stand der Umsetzung in [PROGRESS.md](PROGRESS.md).

## Funktionen

- **Quellen und Noten:** PDF- und Bild-Import (JPG, PNG, HEIC), Seiten umsortieren, drehen, nummerieren, durchblättern. Ein PDF mit 200+ Seiten ist kein Problem.
- **Übungen:** Datenbank mit Kategorien, Suche, Filtern und Sortierung. Eine Übung zeigt auf Seiten oder Seitenausschnitte (Ausschnitt-Editor mit Finger oder Pencil).
- **Stapel-Import eigener Übungen:** Dateien wie `Legato - Studie 1.pdf` in der Quelle „Eigene Übungen“ werden mit Vorschau zu Übungen.
- **Generator:** Programme mit 30, 45, 60 oder 90 Minuten, optional mit Fokus-Kategorien und Pausen. Schritte tauschen, sperren, verschieben, Dauer ändern, als Vorlage speichern.
- **Übe-Modus:** Noten, Timer, Pausen, Display bleibt an, Fortsetzen nach App-Neustart, danach Eintrag im Verlauf.
- **Markieren mit dem Pencil:** Stift, Textmarker, Radierer, Lasso, Text, drei Ebenen; die Markierungen hängen an der Notenseite.
- **Metronom** im Übe-Modus: Taktarten, Unterteilungen, verschiebbare Akzente, stille Takte, Tempo-Treppe, Blinken. Einstellungen merkt sich die App pro Übung.
- **Verlauf und Statistik:** Einheiten, Wochenübersicht, „lange nicht geübt“.
- **Backup:** ZIP mit allen Daten und Notenbildern, Export und Import.
- Läuft nach dem ersten Laden vollständig offline.

## Entwicklung

Voraussetzung: Node.js 22 oder neuer.

```bash
npm install
npm run dev      # mit --host, im WLAN auf dem iPad erreichbar
npm run check    # svelte-check / TypeScript
npm test         # Vitest (Generator, Backup, Datenbank, Import-Logik)
npm run e2e      # Playwright: Smoke-Test (Chromium) und Großtest Backup mit 800 Seiten (WebKit)
npm run build    # Produktions-Build nach dist/
```

Für die End-to-End-Tests einmalig die Browser laden: `npx playwright install chromium webkit`.

Über `http://<Mac-IP>:5173` im lokalen WLAN lässt sich die App auf dem iPad ausprobieren. Installieren als PWA (Teilen → Zum Home-Bildschirm) und der Service Worker (Offline) funktionieren erst über HTTPS, also nach dem Deploy.

Die App-Icons erzeugt `npm run icons` (`scripts/make-icons.mjs`, keine Zusatzwerkzeuge nötig). Die Zeittabelle des Generators steht in `src/generator/budget.ts`.

## Deploy (GitHub Pages)

1. Repository auf GitHub anlegen und den Code auf `main` pushen.
2. Im Repository unter *Settings → Pages* als Quelle **GitHub Actions** wählen.
3. Der Workflow `.github/workflows/deploy.yml` prüft, testet (Unit-Tests und Smoke-Test) und baut bei jedem Push auf `main` und veröffentlicht `dist/`. Der Basispfad `/<repo-name>/` wird automatisch über `VITE_BASE` gesetzt. Bei Pull Requests laufen nur die Prüfungen.
4. Die App unter `https://<user>.github.io/<repo-name>/` auf dem iPad in Safari öffnen, dann *Teilen → Zum Home-Bildschirm*.
5. Einmal online öffnen, damit der Service Worker alles lädt. Danach startet die App auch im Flugmodus.

Andere Anbieter (Netlify, Cloudflare Pages) gehen genauso: `npm run build` ausführen und `dist/` veröffentlichen. Dort ist `VITE_BASE` nicht nötig (Basispfad `/`).

Die veröffentlichte App enthält keine Noten und keine persönlichen Daten. Diese liegen ausschließlich auf dem Gerät.

## Erste Schritte auf dem iPad

1. Unter *Einstellungen* „Dauerhaften Speicher anfordern“ tippen. Ohne dauerhaften Speicher kann Safari Daten nach längerer Inaktivität löschen. Die App zum Home-Bildschirm hinzuzufügen hilft ebenfalls.
2. Unter *Quellen* Noten importieren (PDF aus der Dateien-App, Fotos aus der Mediathek).
3. Unter *Übungen* Übungen anlegen, am schnellsten direkt aus einer Notenseite: Quelle öffnen, „Durchblättern“, „+ Übung daraus erstellen“.
4. Auf der Startseite eine Länge wählen, Programm prüfen und starten.
5. Regelmäßig ein Backup machen (*Einstellungen → Backup*). Die App erinnert nach 14 Tagen.

## Hinweis zu Noten

Keine Notentexte, Scans oder Fotos ins Repository legen. Die `.gitignore` blockiert PDFs und Bilder außer unter `public/icons`. Testdaten werden synthetisch erzeugt (`tests/fixtures/pdf.ts`, `e2e/png.ts`).
