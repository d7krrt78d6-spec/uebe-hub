<script lang="ts">
  import { checkImages, describeProblems, type ImageCheck } from "../backup/check";
  import { planBackup } from "../backup/export";
  import PartsExporter from "./PartsExporter.svelte";
  import ShareExport from "./ShareExport.svelte";
  import { BackupError } from "../backup/format";
  import { importBackup, inspectBackup, type ImportProgress, type InspectedBackup } from "../backup/import";
  import { db } from "../db/db";
  import { thumbnailFromBlob } from "../import/imaging";
  import { app, reloadSettings, updateSettings } from "../lib/app.svelte";
  import { agoLabel } from "../lib/stats";

  // --- shared helpers ---------------------------------------------------------------
  const fmtDate = (iso: string) => new Date(iso).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" });
  const fmtSize = (n: number) => (n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
  const errText = (e: unknown) =>
    e instanceof BackupError ? e.message : `Es ist ein Fehler aufgetreten: ${e instanceof Error ? e.message : String(e)}`;

  let busy = $state<"" | "import" | "check">("");
  let exportBusy = $state(false);
  let shareBusy = $state(false);
  const blocked = $derived(busy !== "" || exportBusy || shareBusy);
  const lastBackup = $derived(app.settings?.lastBackupAt);

  // --- export in parts ----------------------------------------------------------------
  let exporter: PartsExporter | undefined = $state();

  // --- data check ---------------------------------------------------------------------
  let checkError = $state("");
  let check = $state.raw<ImageCheck>();
  let checkProgress = $state<{ done: number; total: number }>();

  async function runCheck() {
    busy = "check"; check = undefined;
    try {
      check = await checkImages(db, (done, total) => (checkProgress = { done, total }));
    } catch (e) {
      checkError = errText(e);
    } finally {
      busy = "";
      checkProgress = undefined;
    }
  }

  // --- import ---------------------------------------------------------------------------
  let inspected = $state.raw<InspectedBackup>();
  let importProgress = $state<ImportProgress>();
  let importError = $state("");
  let imported = $state<InspectedBackup["summary"]>();

  async function pick(e: Event & { currentTarget: HTMLInputElement }) {
    const files = [...(e.currentTarget.files ?? [])];
    e.currentTarget.value = "";
    if (!files.length) return;
    importError = ""; imported = undefined; inspected = undefined;
    busy = "import";
    try {
      inspected = await inspectBackup(files);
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
  <p class="muted hint">
    Alle Daten und Notenbilder. Große Bestände werden in mehrere Dateien zu je etwa 100 MB aufgeteilt und nacheinander
    gesichert. Lege sie in der Dateien-App oder iCloud Drive ab.
  </p>
  <div class="actions">
    <button class="primary" onclick={() => exporter?.start()} disabled={blocked}>Backup erstellen</button>
  </div>
  <PartsExporter
    bind:this={exporter} bind:busy={exportBusy}
    makePlan={(onProgress) => planBackup(db, { onProgress })}
    onFinished={() => updateSettings({ lastBackupAt: new Date().toISOString() })}
    doneText={(n) => (n === 1 ? "Backup gesichert." : `Alle ${n} Teile gesichert. Lege sie zusammen in einen Ordner.`)}
  />

  <ShareExport bind:busy={shareBusy} disabled={busy !== "" || exportBusy} />

  <h3>Daten prüfen</h3>
  <p class="muted hint">Liest jedes gespeicherte Notenbild einmal tatsächlich aus. Das Backup macht diese Prüfung ohnehin vorab.</p>
  <div class="actions">
    <button onclick={runCheck} disabled={blocked}>Daten prüfen</button>
  </div>
  {#if busy === "check" && checkProgress}
    <progress max={checkProgress.total || 1} value={checkProgress.done}></progress>
  {/if}
  {#if checkError}<div class="notice err" role="alert"><pre>{checkError}</pre></div>{/if}
  {#if check}
    {#if check.problems.length === 0}
      <div class="notice ok" role="status">{check.readable} von {check.total} Seiten lesbar.</div>
    {:else}
      <div class="notice err" role="alert">
        <strong>{check.readable} von {check.total} Seiten lesbar.</strong>
        <pre>{describeProblems(check, 20)}</pre>
      </div>
    {/if}
  {/if}

  <h3>Importieren</h3>
  <p class="muted hint">
    Ersetzt alle Daten auf diesem Gerät durch den Inhalt eines Backups. Bei mehreren Teilen alle Dateien auf einmal wählen.
  </p>
  <label class="filebtn">
    <input type="file" accept=".zip,application/zip" multiple onchange={pick} disabled={blocked} />
    <span class="btn" aria-disabled={blocked}>Backup-Dateien wählen …</span>
  </label>

  {#if busy === "import" && !importProgress && !inspected}<p class="muted">Prüfe Dateien …</p>{/if}

  {#if inspected}
    {@const s = inspected.summary}
    <div class="preview card">
      <strong>Backup vom {fmtDate(s.exportedAt)}{s.parts > 1 ? ` (${s.parts} Teile, alle vorhanden)` : ""}</strong>
      <ul>
        <li>{s.sources} Quellen mit {s.pages} Seiten</li>
        <li>{s.exercises} Übungen in {s.categories} Kategorien</li>
        <li>{s.templates} Vorlagen, {s.sessions} Einheiten</li>
      </ul>
      {#if s.placeholderPages > 0}
        <p class="muted">
          Diese Datei enthält bei {s.sourcesWithoutImages} {s.sourcesWithoutImages === 1 ? "Quelle" : "Quellen"} keine Noten ({s.placeholderPages} Seiten).
          Die Übungen sind angelegt, die Noten importierst du aus deiner eigenen Ausgabe.
        </p>
      {/if}
      {#if s.kind === "share"}<p class="muted">Teilen-Datei: Deine Einstellungen bleiben erhalten.</p>{/if}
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
  {#if importError}<div class="notice err" role="alert"><pre>{importError}</pre></div>{/if}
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
  .err { background: color-mix(in srgb, var(--danger) 18%, var(--surface)); color: var(--text); }
  .ok { background: color-mix(in srgb, var(--ok) 20%, var(--surface)); color: var(--text); }
  pre { margin: .3rem 0 0; white-space: pre-wrap; font: inherit; }
</style>
