# Übe-Hub

Persönliche Trompeten-Übe-App als PWA (iPad zuerst). Alle Daten liegen lokal im IndexedDB des Geräts, es gibt kein Backend. Siehe [SPEC.md](SPEC.md), Stand in [PROGRESS.md](PROGRESS.md).

## Entwicklung

Voraussetzung: Node.js 22 oder neuer.

```bash
npm install
npm run dev      # mit --host, im WLAN auf dem iPad erreichbar
npm run check    # svelte-check / TypeScript
npm test         # Vitest
npm run build    # Produktions-Build nach dist/
```

Über `http://<Mac-IP>:5173` im lokalen WLAN lässt sich die App auf dem iPad testen. Als PWA installieren (Teilen → Zum Home-Bildschirm) und der Service Worker funktionieren erst über HTTPS.

Die App-Icons erzeugt `npm run icons` (`scripts/make-icons.mjs`, keine Zusatzwerkzeuge nötig).

## Deploy (GitHub Pages)

1. Repository auf GitHub anlegen und den Code auf `main` pushen.
2. Im Repository unter *Settings → Pages* als Quelle **GitHub Actions** wählen.
3. Der Workflow `.github/workflows/deploy.yml` prüft, testet und baut bei jedem Push auf `main` und veröffentlicht `dist/`. Der Basispfad `/<repo-name>/` wird automatisch über `VITE_BASE` gesetzt.
4. Die App unter `https://<user>.github.io/<repo-name>/` auf dem iPad in Safari öffnen und zum Home-Bildschirm hinzufügen.

Die veröffentlichte App enthält keine Noten und keine persönlichen Daten.

## Hinweis zu Noten

Keine Notentexte, Scans oder Fotos ins Repository legen. Die `.gitignore` blockiert PDFs und Bilder außer unter `public/icons`.
