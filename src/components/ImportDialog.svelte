<script lang="ts">
  import { db } from "../db/db";
  import { createSource } from "../db/pages";
  import { createExercisesFromImport } from "../db/exercises";
  import type { Category, Source } from "../db/types";
  import { planExercises } from "../import/filename";
  import { importFiles, isImage, isPdf, type ImportProgress, type ImportResult } from "../import/run";
  import { sortFilesNaturally } from "../import/natsort";
  import { live } from "../lib/live.svelte";

  let {
    sourceId,
    onclose,
    ondone,
  }: { sourceId?: string; onclose: () => void; ondone: (sourceId: string) => void } = $props();

  const NEW = "__new__";
  const sources = live<Source[]>(() => db.sources.toArray(), []);
  const categories = live<Category[]>(() => db.categories.orderBy("order").filter((c) => !c.archived).toArray(), []);

  // svelte-ignore state_referenced_locally
  let target = $state(sourceId ?? NEW);
  let newTitle = $state("");
  let newKind = $state<Source["kind"]>("book");
  let files = $state<File[]>([]);
  let dragging = $state(false);
  let running = $state(false);
  let progress = $state<ImportProgress>();
  let result = $state<ImportResult>();
  let doneSourceId = $state<string>();
  let exercisesCreated = $state(0);

  // Batch import of own exercises: one exercise per file, planned from "Kategorie - Titel.pdf"
  interface Row { fileName: string; title: string; categoryId: string; include: boolean }
  let makeExercises = $state(true);
  let rows = $state<Row[]>([]);
  const targetKind = $derived(target === NEW ? newKind : sources.value.find((s) => s.id === target)?.kind);
  const batch = $derived(targetKind === "own" && makeExercises && files.length > 0);
  const ready = $derived(rows.filter((r) => r.include && r.categoryId && r.title.trim()));

  function rebuildRows() {
    const old = new Map(rows.map((r) => [r.fileName, r]));
    rows = planExercises(files, categories.value).map((p) => {
      const prev = old.get(p.fileName);
      return prev ?? { fileName: p.fileName, title: p.title, categoryId: p.categoryId ?? "", include: !!p.categoryId };
    });
  }
  // Category names arrive asynchronously; fill in categories that could not be matched before.
  $effect(() => {
    if (categories.value.length && files.length) {
      const fresh = planExercises(files, categories.value);
      rows = rows.map((r) => {
        const f = fresh.find((x) => x.fileName === r.fileName);
        return !r.categoryId && f?.categoryId ? { ...r, categoryId: f.categoryId, title: f.title, include: true } : r;
      });
    }
  });
  let abort: AbortController | undefined;

  const sorted = $derived(sortFilesNaturally(files));
  const canStart = $derived(files.length > 0 && !running && (target !== NEW || newTitle.trim().length > 0));

  function addFiles(list: FileList | File[] | null) {
    if (!list) return;
    const ok = [...list].filter((f) => isPdf(f) || isImage(f));
    files = [...files, ...ok];
    rebuildRows();
  }

  function drop(e: DragEvent) {
    e.preventDefault();
    dragging = false;
    addFiles(e.dataTransfer?.files ?? null);
  }

  async function start() {
    running = true;
    abort = new AbortController();
    try {
      let id = target;
      if (id === NEW) {
        id = (await createSource(db, { title: newTitle.trim(), kind: newKind })).id;
      }
      doneSourceId = id;
      result = await importFiles(id, files, (p) => (progress = p), abort.signal);
      if (batch && !result.cancelled) {
        // result.files has the same (natural) order as the rows
        const byName = new Map(result.files.map((f) => [f.name, f.pageIds]));
        exercisesCreated = await createExercisesFromImport(
          db, id,
          ready.map((r) => ({ title: r.title, categoryId: r.categoryId, pageIds: byName.get(r.fileName) ?? [] })),
        );
      }
    } catch (e) {
      result = { added: 0, warnings: [], files: [], errors: [{ file: "", message: e instanceof Error ? e.message : String(e) }], cancelled: false };
    } finally {
      running = false;
    }
  }

  const progressText = $derived.by(() => {
    if (!progress) return "";
    const f = `Datei ${progress.fileIndex} / ${progress.fileCount}: ${progress.fileName}`;
    return progress.pageTotal ? `${f} (Seite ${progress.page ?? 0} / ${progress.pageTotal})` : f;
  });
  const pct = $derived(
    progress?.pageTotal
      ? Math.round((((progress.fileIndex - 1) + (progress.page ?? 0) / progress.pageTotal) / progress.fileCount) * 100)
      : progress ? Math.round(((progress.fileIndex - 1) / progress.fileCount) * 100) : 0,
  );
</script>

<div class="backdrop" role="presentation">
  <div class="dialog card" role="dialog" aria-modal="true" aria-label="Noten importieren">
    <h1>Noten importieren</h1>

    {#if result}
      <p>
        <strong>{result.added} {result.added === 1 ? "Seite" : "Seiten"}</strong> importiert{result.cancelled ? " (abgebrochen)" : ""}{exercisesCreated ? `, ${exercisesCreated} ${exercisesCreated === 1 ? "Übung" : "Übungen"} angelegt` : ""}.
      </p>
      {#if result.warnings.length}
        <div class="notice" role="status">
          <strong>Bitte prüfen:</strong>
          <ul>{#each result.warnings.slice(0, 12) as w}<li>{w.file}: {w.message}</li>{/each}</ul>
          {#if result.warnings.length > 12}<p>… und {result.warnings.length - 12} weitere.</p>{/if}
          <p class="small">Leere Seiten können echt leer sein. Sonst die Seite in der Quelle löschen und die Datei erneut importieren.</p>
        </div>
      {/if}
      {#if result.errors.length}
        <div class="notice" role="alert">
          <strong>Probleme:</strong>
          <ul>{#each result.errors as e}<li>{e.file ? `${e.file}: ` : ""}{e.message}</li>{/each}</ul>
        </div>
      {/if}
      <div class="actions">
        <button onclick={onclose}>Schließen</button>
        <button class="primary" onclick={() => doneSourceId && ondone(doneSourceId)}>Seiten ansehen und bearbeiten</button>
      </div>
    {:else if running}
      <p>{progressText || "Starte …"}</p>
      <progress max="100" value={pct}></progress>
      <p class="muted">{progress?.added ?? 0} Seiten gespeichert. Du kannst die App währenddessen nicht verlassen.</p>
      <div class="actions"><button onclick={() => abort?.abort()}>Abbrechen</button></div>
    {:else}
      <label class="field">
        <span>Ziel</span>
        <select bind:value={target}>
          <option value={NEW}>Neue Quelle …</option>
          {#each sources.value as s (s.id)}<option value={s.id}>{s.title}</option>{/each}
        </select>
      </label>
      {#if target === NEW}
        <label class="field"><span>Titel</span><input bind:value={newTitle} placeholder="z. B. Arban – Complete Conservatory Method" /></label>
        <label class="field">
          <span>Typ</span>
          <select bind:value={newKind}>
            <option value="book">Buch</option>
            <option value="collection">Lose Blätter</option>
            <option value="own">Eigene Übungen</option>
          </select>
        </label>
      {/if}

      <div
        class="drop" class:dragging
        role="group" aria-label="Dateien ablegen"
        ondragover={(e) => { e.preventDefault(); dragging = true; }}
        ondragleave={() => (dragging = false)}
        ondrop={drop}
      >
        <p>PDF oder Bilder hierher ziehen</p>
        <label class="pick">
          <input type="file" multiple accept="application/pdf,image/*" onchange={(e) => { addFiles(e.currentTarget.files); e.currentTarget.value = ""; }} />
          <span class="btn">Dateien auswählen …</span>
        </label>
      </div>

      {#if files.length}
        <p class="muted">{files.length} {files.length === 1 ? "Datei" : "Dateien"}, in dieser Reihenfolge (nach Dateiname):</p>
        {#if !batch}<ol class="files">{#each sorted as f}<li>{f.name}</li>{/each}</ol>{/if}
      {/if}

      {#if targetKind === "own" && files.length}
        <label class="check"><input type="checkbox" bind:checked={makeExercises} /> Pro Datei automatisch eine Übung anlegen</label>
        {#if batch}
          <p class="muted small">Dateien heißen idealerweise „Kategorie - Titel.pdf“. Prüfe die Vorschau, bevor du importierst.</p>
          <ul class="plan">
            {#each rows as r (r.fileName)}
              <li class:off={!r.include}>
                <label class="inc"><input type="checkbox" bind:checked={r.include} disabled={!r.categoryId} aria-label={`${r.fileName} als Übung anlegen`} /></label>
                <div class="cols">
                  <span class="fn muted">{r.fileName}</span>
                  <input class="title" bind:value={r.title} aria-label="Titel" />
                  <select bind:value={r.categoryId} aria-label="Kategorie" onchange={() => { if (r.categoryId) r.include = true; else r.include = false; }}>
                    <option value="">– Kategorie wählen –</option>
                    {#each categories.value as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
                  </select>
                </div>
              </li>
            {/each}
          </ul>
          <p class="muted small">{ready.length} von {rows.length} Dateien werden zu Übungen. Dateien ohne Kategorie werden nur als Seiten importiert.</p>
        {/if}
      {/if}

      <div class="actions">
        <button onclick={onclose}>Abbrechen</button>
        <button class="primary" disabled={!canStart} onclick={start}>Importieren</button>
      </div>
    {/if}
  </div>
</div>

<style>
  .backdrop {
    position: fixed; inset: 0; z-index: 70; background: rgba(0, 0, 0, .45);
    display: flex; align-items: center; justify-content: center;
    padding: calc(1rem + var(--sai-top)) 1rem calc(1rem + var(--sai-bottom));
  }
  .dialog { width: min(560px, 100%); max-height: 100%; overflow-y: auto; }
  .field { display: grid; gap: .25rem; margin: .7rem 0; }
  .field span { color: var(--text-muted); font-size: .9rem; }
  input:not([type="file"]), select { min-height: var(--tap); padding: 0 .7rem; border-radius: 10px; border: 1px solid var(--border); background: var(--surface); width: 100%; }
  .drop { border: 2px dashed var(--border); border-radius: var(--radius); padding: 1rem; text-align: center; margin: 1rem 0; }
  .drop.dragging { border-color: var(--accent); background: var(--surface-2); }
  .pick input { position: absolute; width: 1px; height: 1px; opacity: 0; }
  .btn { display: inline-flex; align-items: center; min-height: var(--tap); padding: 0 1rem; border: 1px solid var(--border); border-radius: 12px; background: var(--surface-2); cursor: pointer; }
  .pick:focus-within .btn { outline: 3px solid var(--accent); outline-offset: 2px; }
  .check { display: flex; align-items: center; gap: .6rem; min-height: var(--tap); }
  .check input { width: 24px; height: 24px; accent-color: var(--accent); }
  .small { font-size: .85rem; margin: .3rem 0; }
  .plan { list-style: none; margin: .5rem 0; padding: 0; display: grid; gap: .5rem; max-height: 280px; overflow-y: auto; }
  .plan li { display: flex; gap: .6rem; align-items: flex-start; padding: .5rem; border: 1px solid var(--border); border-radius: 10px; }
  .plan li.off { opacity: .6; }
  .inc input { width: 24px; height: 24px; margin-top: .5rem; accent-color: var(--accent); }
  .cols { flex: 1; display: grid; gap: .3rem; min-width: 0; }
  .fn { font-size: .78rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .files { max-height: 160px; overflow-y: auto; margin: .3rem 0; padding-left: 1.4rem; font-size: .9rem; }
  progress { width: 100%; height: 14px; }
  .actions { display: flex; justify-content: flex-end; gap: .7rem; margin-top: 1rem; flex-wrap: wrap; }
</style>
