<script lang="ts">
  import { buildPart, type BackupPlan, type BuiltPart, type ExportProgress } from "../backup/export";
  import { BackupError } from "../backup/format";
  import { db } from "../db/db";

  /**
   * Delivers a planned export part by part: builds one part, waits until the user has shared/downloaded it,
   * frees it and builds the next. Used for the normal backup and the share export.
   */
  let {
    makePlan,
    onFinished,
    busy = $bindable(false),
    doneText = (n: number) => (n === 1 ? "Gesichert." : `Alle ${n} Teile gesichert. Lege sie zusammen in einen Ordner.`),
  }: {
    makePlan: (onProgress: (p: ExportProgress) => void) => Promise<BackupPlan>;
    onFinished?: (plan: BackupPlan) => void | Promise<void>;
    busy?: boolean;
    doneText?: (partCount: number) => string;
  } = $props();

  let plan = $state.raw<BackupPlan>();
  let current = $state.raw<BuiltPart>();
  let delivered = $state<number[]>([]);
  let progress = $state<ExportProgress>();
  let error = $state("");
  let note = $state("");

  const fmtSize = (n: number) => (n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
  const errText = (e: unknown) => (e instanceof BackupError ? e.message : `Es ist ein Fehler aufgetreten: ${e instanceof Error ? e.message : String(e)}`);

  const canShare = $derived.by(() => {
    if (!current || typeof navigator.share !== "function" || typeof navigator.canShare !== "function") return false;
    try {
      return navigator.canShare({ files: [new File([current.blob], current.fileName, { type: "application/zip" })] });
    } catch {
      return false;
    }
  });

  export async function start() {
    plan = undefined; current = undefined; delivered = []; progress = undefined; error = ""; note = "";
    busy = true;
    try {
      plan = await makePlan((p) => (progress = p));
      await buildNext(0);
    } catch (e) {
      error = errText(e);
      current = undefined;
    } finally {
      busy = false;
    }
  }

  async function buildNext(index: number) {
    if (!plan) return;
    current = undefined; // free the previous part before building the next
    current = await buildPart(db, plan, index, (p) => (progress = p));
  }

  /** Only called after one part really went out. The next part is built now, to keep memory low. */
  async function afterDelivered() {
    if (!plan || !current) return;
    delivered = [...delivered, current.index];
    const next = current.index + 1;
    current = undefined;
    if (next < plan.partCount) {
      busy = true;
      try {
        await buildNext(next);
      } catch (e) {
        error = errText(e);
      } finally {
        busy = false;
      }
    } else {
      note = doneText(plan.partCount);
      await onFinished?.(plan);
    }
  }

  async function share() {
    if (!current) return;
    error = "";
    try {
      // files only: with text or title iOS adds an extra text file
      await navigator.share({ files: [new File([current.blob], current.fileName, { type: "application/zip" })] });
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return; // user closed the sheet
      error = errText(e);
      return;
    }
    await afterDelivered();
  }

  async function download() {
    if (!current) return;
    error = "";
    try {
      const url = URL.createObjectURL(current.blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = current.fileName;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 120_000);
    } catch (e) {
      error = errText(e);
      return;
    }
    await afterDelivered();
  }
</script>

{#if busy && !plan}
  <p>{progress?.phase === "check" ? `Prüfe Notenbilder … ${progress.done} / ${progress.total}` : "Bereite vor …"}</p>
  <progress max={progress?.total || 1} value={progress?.done ?? 0}></progress>
{/if}

{#if plan}
  <div class="parts">
    <p class="muted">
      {plan.summary.sources} Quellen, {plan.summary.pages} Seiten ({fmtSize(plan.totalImageBytes)}), {plan.summary.exercises} Übungen,
      {plan.summary.sessions} Einheiten · {plan.partCount} {plan.partCount === 1 ? "Datei" : "Dateien"}
      {#if plan.placeholderPages}· {plan.placeholderPages} Seiten ohne Noten{/if}
    </p>
    <ol class="partlist">
      {#each plan.fileNames as name, i (name)}
        <li class:ok={delivered.includes(i)} class:now={current?.index === i}>
          <span>{delivered.includes(i) ? "✓" : current?.index === i ? "▶" : "·"} {name}</span>
          <span class="muted">{delivered.includes(i) ? "gesichert" : current?.index === i ? "bereit" : "wartet"}</span>
        </li>
      {/each}
    </ol>
  </div>
{/if}

{#if busy && plan}
  <p>
    {progress?.phase === "build"
      ? `Teil ${progress.part} von ${progress.partCount} wird erstellt … ${progress.done} / ${progress.total} Seiten`
      : "Erstelle Datei …"}
  </p>
  <progress max={progress?.total || 1} value={progress?.done ?? 0}></progress>
{/if}

{#if current && plan && !busy}
  <div class="ready">
    <p>
      <strong>Teil {current.index + 1} von {plan.partCount} – bereit, jetzt sichern</strong><br />
      {current.fileName} ({fmtSize(current.blob.size)}, {current.imageCount} Seiten)
    </p>
    <div class="actions">
      {#if canShare}<button class="primary" onclick={share}>Teilen / In Dateien sichern</button>{/if}
      <button class:primary={!canShare} onclick={download}>Herunterladen</button>
    </div>
    {#if plan.partCount > 1}<p class="muted hint">Nach dem Sichern wird der nächste Teil erstellt.</p>{/if}
  </div>
{/if}
{#if note}<div class="notice ok" role="status">{note}</div>{/if}
{#if error}<div class="notice err" role="alert"><pre>{error}</pre></div>{/if}

<style>
  .actions { display: flex; gap: .7rem; flex-wrap: wrap; }
  progress { width: 100%; height: 14px; }
  .ready p { margin: .2rem 0 .5rem; }
  .hint { margin: 0; font-size: .9rem; }
  .partlist { list-style: none; margin: .3rem 0; padding: 0; display: grid; gap: .2rem; font-size: .9rem; }
  .partlist li { display: flex; justify-content: space-between; gap: 1rem; padding: .2rem .4rem; border-radius: 6px; }
  .partlist li.now { background: var(--surface-2); font-weight: 600; }
  .partlist li.ok { color: var(--ok); }
  .err { background: color-mix(in srgb, var(--danger) 18%, var(--surface)); color: var(--text); }
  .ok { background: color-mix(in srgb, var(--ok) 20%, var(--surface)); color: var(--text); }
  pre { margin: .3rem 0 0; white-space: pre-wrap; font: inherit; }
</style>
