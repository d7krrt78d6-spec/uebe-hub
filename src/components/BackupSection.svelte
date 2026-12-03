<script lang="ts">
  import { createBackup, type ExportProgress, type ExportResult } from "../backup/export";
  import { BackupError, type BackupSummary } from "../backup/format";
  import { importBackup, inspectBackup, type ImportProgress, type InspectedBackup } from "../backup/import";
  import { db } from "../db/db";
  import { thumbnailFromBlob } from "../import/imaging";
  import { app, reloadSettings, updateSettings } from "../lib/app.svelte";
  import { agoLabel } from "../lib/stats";

  let busy = $state<"" | "export" | "import">("");
  let exportProgress = $state<ExportProgress>();
  let ready = $state<ExportResult>();
  let exportError = $state("");
  let exportNote = $state("");

  let inspected = $state.raw<InspectedBackup>();
  let importProgress = $state<ImportProgress>();
  let importError = $state("");
  let imported = $state<BackupSummary>();

  const lastBackup = $derived(app.settings?.lastBackupAt);
  const canShare = $derived.by(() => {
    if (!ready || typeof navigator.share !== "function" || typeof navigator.canShare !== "function") return false;
    return navigator.canShare({ files: [new File([ready.blob], ready.fileName, { type: "application/zip" })] });
  });

  const fmtDate = (iso: string) => new Date(iso).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" });
  const fmtSize = (n: number) => (n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
  const errText = (e: unknown) => (e instanceof BackupError ? e.message : `Es ist ein Fehler aufgetreten: ${e instanceof Error ? e.message : String(e)}`);

  // --- export -------------------------------------------------------------------
  async function startExport() {
    busy = "export"; exportError = ""; exportNote = ""; ready = undefined; exportProgress = undefined;
    try {
      ready = await createBackup(db, (p) => (exportProgress = p));
      if (ready.missingImages) exportNote = `Achtung: Bei ${ready.missingImages} Seite(n) fehlte das Bild und wurde nicht gesichert.`;
    } catch (e) {
      exportError = errText(e);
    } finally {
      busy = "";
    }
  }

  async function markBackedUp() {
    await updateSettings({ lastBackupAt: new Date().toISOString() });
  }

  // Sharing/downloading needs a fresh tap (Safari rejects it after a long job), hence the separate buttons.
  async function share() {
    if (!ready) return;
    try {
      const file = new File([ready.blob], ready.fileName, { type: "application/zip" });
      // files only: with text or title iOS adds an extra text file
      await navigator.share({ files: [file] });
      await markBackedUp();
      exportNote = "Backup geteilt.";
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return; // user closed the sheet
      exportError = errText(e);
    }
  }

  async function download() {
    if (!ready) return;
    const url = URL.createObjectURL(ready.blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = ready.fileName;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    await markBackedUp();
    exportNote = "Backup heruntergeladen.";
  }

  // --- import -------------------------------------------------------------------
  async function pick(e: Event & { currentTarget: HTMLInputElement }) {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = "";
    if (!file) return;
    importError = ""; imported = undefined; inspected = undefined;
    busy = "import";
    try {
      inspected = await inspectBackup(file);
    } catch (err) {
      importError = errText(err);
    } finally {
      busy = "";
    }
  }

  async function runImport() {
    if (!inspected) return;
    busy = "import"; importError = "";
    try {
      imported = await importBackup(db, inspected, { makeThumb: thumbnailFromBlob, onProgress: (p) => (importProgress = p) });
      inspected = undefined;
      await reloadSettings();
    } catch (err) {
      importError = errText(err);
    } finally {
      busy = "";
      importProgress = undefined;
    }
  }

  const phaseLabel = { images: "Notenbilder", write: "Daten schreiben", thumbs: "Vorschaubilder" } as const;
</script>

<h2>Backup</h2>
<div class="card rows">
  <div class="row">
    <span>Letztes Backup</span>
    <strong>{lastBackup ? `${fmtDate(lastBackup)} (${agoLabel(lastBackup, new Date())})` : "noch keins"}</strong>
  </div>

  <h3>Exportieren</h3>
  <p class="muted hint">Eine ZIP-Datei mit allen Daten und Notenbildern. Lege sie in der Dateien-App oder iCloud Drive ab.</p>
  <div class="actions">
    <button class="primary" onclick={startExport} disabled={busy !== ""}>Backup erstellen</button>
  </div>

  {#if busy === "export"}
    <p>{exportProgress?.phase === "zip" ? "Archiv wird geschrieben …" : `Sammle Daten … ${exportProgress?.detail ?? ""}`}</p>
    <progress max="100" value={exportProgress?.percent ?? 0}></progress>
  {/if}

  {#if ready && busy === ""}
    <div class="ready">
      <p>
        <strong>{ready.fileName}</strong> ({fmtSize(ready.blob.size)}) ist bereit:
        {ready.summary.sources} Quellen, {ready.summary.pages} Seiten, {ready.summary.exercises} Übungen, {ready.summary.sessions} Einheiten.
      </p>
      <div class="actions">
        {#if canShare}<button class="primary" onclick={share}>Teilen / In Dateien sichern</button>{/if}
        <button class:primary={!canShare} onclick={download}>Herunterladen</button>
      </div>
    </div>
  {/if}
  {#if exportNote}<div class="notice" role="status">{exportNote}</div>{/if}
  {#if exportError}<div class="notice err" role="alert">{exportError}</div>{/if}

  <h3>Importieren</h3>
  <p class="muted hint">Ersetzt alle Daten auf diesem Gerät durch den Inhalt eines Backups.</p>
  <label class="filebtn">
    <input type="file" accept=".zip,application/zip" onchange={pick} disabled={busy !== ""} />
    <span class="btn" aria-disabled={busy !== ""}>Backup-Datei wählen …</span>
  </label>

  {#if busy === "import" && !importProgress && !inspected}<p class="muted">Prüfe Datei …</p>{/if}

  {#if inspected}
    {@const s = inspected.summary}
    <div class="preview card">
      <strong>Backup vom {fmtDate(s.exportedAt)}</strong>
      <ul>
        <li>{s.sources} Quellen mit {s.pages} Seiten</li>
        <li>{s.exercises} Übungen in {s.categories} Kategorien</li>
        <li>{s.templates} Vorlagen, {s.sessions} Einheiten</li>
      </ul>
      <p class="warn">Alle vorhandenen Daten auf diesem Gerät werden ersetzt.</p>
      <div class="actions">
        <button onclick={() => (inspected = undefined)} disabled={busy !== ""}>Abbrechen</button>
        <button class="danger" onclick={runImport} disabled={busy !== ""}>Ersetzen und importieren</button>
      </div>
    </div>
  {/if}

  {#if busy === "import" && importProgress}
    <p>{phaseLabel[importProgress.phase]}{importProgress.phase !== "write" ? ` … ${importProgress.done} / ${importProgress.total}` : " …"}</p>
    <progress max={importProgress.total} value={importProgress.done}></progress>
  {/if}

  {#if imported}
    <div class="notice ok" role="status">
      Backup eingespielt: {imported.sources} Quellen, {imported.pages} Seiten, {imported.exercises} Übungen, {imported.sessions} Einheiten.
    </div>
  {/if}
  {#if importError}<div class="notice err" role="alert">{importError}</div>{/if}
</div>

<style>
  .rows { display: grid; gap: .5rem; }
  .row { display: flex; justify-content: space-between; align-items: center; gap: 1rem; min-height: var(--tap); flex-wrap: wrap; }
  h3 { margin: .8rem 0 0; font-size: 1rem; }
  .hint { margin: 0; font-size: .9rem; }
  .actions { display: flex; gap: .7rem; flex-wrap: wrap; }
  progress { width: 100%; height: 14px; }
  .filebtn input { position: absolute; width: 1px; height: 1px; opacity: 0; }
  .btn { display: inline-flex; align-items: center; min-height: var(--tap); padding: 0 1rem; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); cursor: pointer; }
  .filebtn:focus-within .btn { outline: 3px solid var(--accent); outline-offset: 2px; }
  .preview { background: var(--bg); display: grid; gap: .4rem; }
  .preview ul { margin: 0; padding-left: 1.2rem; }
  .warn { color: var(--danger); margin: .2rem 0; }
  .ready p { margin: .2rem 0 .5rem; }
  .err { background: color-mix(in srgb, var(--danger) 18%, var(--surface)); color: var(--text); }
  .ok { background: color-mix(in srgb, var(--ok) 20%, var(--surface)); color: var(--text); }
</style>
