<script lang="ts">
  import { onDestroy } from "svelte";
  import { db } from "../db/db";
  import { listPages, missingPageIds, replacePageImage } from "../db/pages";
  import type { Page } from "../db/types";
  import { planFill, planSingle, type FillRow } from "../import/fill";
  import { MAX_EDGE, processImage } from "../import/imaging";
  import { sortFilesNaturally } from "../import/natsort";
  import { openPdf } from "../import/pdf";
  import { isImage, isPdf } from "../import/run";
  import FillThumb, { type FillItem } from "./FillThumb.svelte";

  let { sourceId, pageId, onclose }: { sourceId: string; pageId?: string; onclose: () => void } = $props();

  let placeholders = $state.raw<Page[]>([]);
  let items = $state.raw<FillItem[]>([]);
  let offset = $state(0);
  let itemNumber = $state(1);
  let loading = $state(false);
  let running = $state(false);
  let progress = $state({ done: 0, total: 0 });
  let result = $state<{ filled: number; errors: string[] } | undefined>();
  let abort = false;
  const opened: { close: () => void }[] = [];

  // svelte-ignore state_referenced_locally
  void (async () => {
    const missing = await missingPageIds(db, sourceId);
    const pages = (await listPages(db, sourceId)).filter((p) => missing.has(p.id));
    placeholders = pageId ? pages.filter((p) => p.id === pageId) : pages;
  })();

  onDestroy(() => opened.forEach((o) => o.close()));

  const rows = $derived<FillRow[]>(
    pageId && placeholders[0] ? planSingle(placeholders[0], items.length, itemNumber) : planFill(placeholders, items.length, offset),
  );
  const assigned = $derived(rows.filter((r) => r.itemIndex !== null).length);

  async function pick(e: Event & { currentTarget: HTMLInputElement }) {
    const files = sortFilesNaturally([...(e.currentTarget.files ?? [])].filter((f) => isPdf(f) || isImage(f)));
    e.currentTarget.value = "";
    if (!files.length) return;
    loading = true;
    opened.forEach((o) => o.close());
    opened.length = 0;
    const out: FillItem[] = [];
    try {
      for (const file of files) {
        if (isPdf(file)) {
          const pdf = await openPdf(file);
          opened.push(pdf);
          for (let n = 1; n <= pdf.numPages; n++) out.push({ file, pdf, pdfPage: n });
        } else out.push({ file });
      }
    } catch (err) {
      result = { filled: 0, errors: [err instanceof Error ? err.message : String(err)] };
    }
    items = out;
    loading = false;
  }

  async function run() {
    running = true; abort = false;
    const todo = rows.filter((r) => r.itemIndex !== null);
    progress = { done: 0, total: todo.length };
    let filled = 0;
    const errors: string[] = [];
    for (const r of todo) {
      if (abort) break;
      const item = items[r.itemIndex!];
      try {
        const img = item.pdf && item.pdfPage ? await item.pdf.render(item.pdfPage, MAX_EDGE) : await processImage(item.file);
        await replacePageImage(db, r.pageId, img);
        filled++;
      } catch (err) {
        errors.push(`Seite ${r.pageIndex + 1}: ${err instanceof Error ? err.message : String(err)}`);
      }
      progress = { done: progress.done + 1, total: todo.length };
      await new Promise((res) => setTimeout(res, 0));
    }
    result = { filled, errors };
    running = false;
  }

  const itemLabel = (i: number | null) => (i === null ? "–" : items[i].pdfPage ? `${items[i].file.name}, Seite ${items[i].pdfPage}` : items[i].file.name);
</script>

<div class="backdrop">
  <div class="dialog card" role="dialog" aria-modal="true" aria-label="Fehlende Seiten auffüllen">
    <h1>{pageId ? "Seite nachladen" : "Fehlende Seiten auffüllen"}</h1>

    {#if result}
      <p><strong>{result.filled}</strong> {result.filled === 1 ? "Seite" : "Seiten"} aufgefüllt.</p>
      {#if result.errors.length}<div class="notice" role="alert"><ul>{#each result.errors.slice(0, 8) as e}<li>{e}</li>{/each}</ul></div>{/if}
      <div class="actions"><button class="primary" onclick={onclose}>Fertig</button></div>

    {:else if running}
      <p>Seite {progress.done} / {progress.total} …</p>
      <progress max={progress.total || 1} value={progress.done}></progress>
      <div class="actions"><button onclick={() => (abort = true)}>Abbrechen</button></div>

    {:else}
      {#if !placeholders.length}
        <p class="muted">Hier fehlen keine Noten.</p>
      {:else}
        <p class="muted">
          {pageId ? "Wähle die Datei mit dieser Seite aus deiner eigenen Ausgabe." : `${placeholders.length} Seiten ohne Noten. Wähle PDF oder Bilder deiner eigenen Ausgabe (Seite 1 der Datei wird der ersten fehlenden Seite zugeordnet).`}
        </p>
        <label class="pick">
          <input type="file" accept="application/pdf,image/*" multiple onchange={pick} />
          <span class="btn">Datei wählen …</span>
        </label>
        {#if loading}<p class="muted">Lese Datei …</p>{/if}

        {#if items.length}
          {#if pageId}
            <div class="ctl">
              <span>Seite der Datei:</span>
              <button onclick={() => (itemNumber = Math.max(1, itemNumber - 1))} aria-label="Vorherige">−</button>
              <strong>{itemNumber} / {items.length}</strong>
              <button onclick={() => (itemNumber = Math.min(items.length, itemNumber + 1))} aria-label="Nächste">+</button>
            </div>
          {:else}
            <div class="ctl" title="Hat der Scan zum Beispiel ein Deckblatt mehr, hier 1 eintragen">
              <span>Versatz (zusätzliche Seiten am Dateianfang):</span>
              <button onclick={() => offset--} aria-label="Versatz verringern">−</button>
              <strong>{offset}</strong>
              <button onclick={() => offset++} aria-label="Versatz erhöhen">+</button>
            </div>
          {/if}
          <p class="muted small">{items.length} Seiten in der Datei. {assigned} von {rows.length} fehlenden Seiten werden zugeordnet. Prüfe die Vorschau:</p>
          <ul class="rows">
            {#each rows as r (r.pageId)}
              <li class:none={r.itemIndex === null}>
                <span class="target">
                  <strong>Seite {r.pageIndex + 1}</strong>
                  <span class="muted">{r.label ? `gedruckt ${r.label}` : ""}</span>
                </span>
                <span class="arrow">→</span>
                {#if r.itemIndex !== null}
                  {#key r.itemIndex}<FillThumb item={items[r.itemIndex]} />{/key}
                  <span class="muted small src">{itemLabel(r.itemIndex)}</span>
                {:else}
                  <span class="muted">keine Seite in der Datei</span>
                {/if}
              </li>
            {/each}
          </ul>
        {/if}
      {/if}
      <div class="actions">
        <button onclick={onclose}>Abbrechen</button>
        <button class="primary" disabled={!assigned} onclick={run}>{assigned} {assigned === 1 ? "Seite" : "Seiten"} auffüllen</button>
      </div>
    {/if}
  </div>
</div>

<style>
  .backdrop { position: fixed; inset: 0; z-index: 70; background: rgba(0, 0, 0, .45); display: flex; align-items: center; justify-content: center; padding: calc(1rem + var(--sai-top)) 1rem calc(1rem + var(--sai-bottom)); }
  .dialog { width: min(640px, 100%); max-height: 100%; overflow-y: auto; display: grid; gap: .6rem; }
  .dialog h1 { margin: 0; font-size: 1.4rem; }
  .pick input { position: absolute; width: 1px; height: 1px; opacity: 0; }
  .btn { display: inline-flex; align-items: center; min-height: var(--tap); padding: 0 1rem; border: 1px solid var(--border); border-radius: 12px; background: var(--surface-2); cursor: pointer; }
  .pick:focus-within .btn { outline: 3px solid var(--accent); outline-offset: 2px; }
  .ctl { display: flex; align-items: center; gap: .6rem; flex-wrap: wrap; }
  .small { font-size: .85rem; margin: 0; }
  .rows { list-style: none; margin: 0; padding: 0; display: grid; gap: .4rem; max-height: 320px; overflow-y: auto; }
  .rows li { display: flex; align-items: center; gap: .7rem; padding: .3rem .5rem; border: 1px solid var(--border); border-radius: 10px; }
  .rows li.none { opacity: .55; }
  .target { display: grid; min-width: 6.5rem; }
  .src { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .actions { display: flex; justify-content: flex-end; gap: .7rem; flex-wrap: wrap; }
  progress { width: 100%; height: 14px; }
</style>
