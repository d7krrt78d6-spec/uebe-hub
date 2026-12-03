<script lang="ts">
  import { db } from "../db/db";
  import {
    applyLabelOffset, deletePages, deleteSource, listPages, missingPageIds, moveSelected, reorderPages, replacePageImage, setLabel,
  } from "../db/pages";
  import type { Page, Source } from "../db/types";
  import FillMissingDialog from "../components/FillMissingDialog.svelte";
  import ImportDialog from "../components/ImportDialog.svelte";
  import PageThumb from "../components/PageThumb.svelte";
  import ScoreViewer from "../components/ScoreViewer.svelte";
  import { rotateImage } from "../import/imaging";
  import { pagesWithAnnotations, rotatePageAnnotations } from "../db/annotations";
  import { kindLabel } from "../lib/labels";
  import { live } from "../lib/live.svelte";
  import { nowIso } from "../lib/id";
  import { navigate, router } from "../lib/router.svelte";

  let { id }: { id: string } = $props();

  // svelte-ignore state_referenced_locally
  const source = live<Source | undefined>(() => db.sources.get(id), undefined);
  // svelte-ignore state_referenced_locally
  const pages = live<Page[]>(() => listPages(db, id), []);

  // svelte-ignore state_referenced_locally
  const missing = live<Set<string>>(() => missingPageIds(db, id), new Set());
  let filling = $state<{ pageId?: string } | null>(null);
  const annotated = live<Set<string>>(() => pagesWithAnnotations(db), new Set());
  let eShareable = $state(false);
  let importing = $state(false);

  // "?fill=<pageId>" (link from a placeholder page in the viewer) opens the single-page dialog
  $effect(() => {
    const f = router.query.get("fill");
    if (f) { viewerAt = null; filling = { pageId: f }; }
  });
  function closeFill() {
    filling = null;
    if (router.query.get("fill")) navigate(`/quellen/${id}`);
  }
  let editing = $state(false);
  let manage = $state(false);
  let viewerAt = $state<number | null>(null);
  let selected = $state<Set<string>>(new Set());
  let busy = $state("");
  let labelInput = $state("");

  let eTitle = $state(""), eAuthor = $state(""), eNotes = $state(""), eKind = $state<Source["kind"]>("book");

  const refs = $derived(pages.value.map((p) => ({ pageId: p.id })));
  const only = $derived(selected.size === 1 ? pages.value.find((p) => selected.has(p.id)) : undefined);

  function startEdit() {
    const s = source.value;
    if (!s) return;
    [eTitle, eAuthor, eNotes, eKind, eShareable] = [s.title, s.author ?? "", s.notes ?? "", s.kind, s.shareable === true];
    editing = true;
  }

  async function saveEdit() {
    await db.sources.update(id, {
      title: eTitle.trim() || source.value?.title,
      author: eAuthor.trim() || undefined,
      notes: eNotes.trim() || undefined,
      kind: eKind,
      shareable: eShareable,
      updatedAt: nowIso(),
    });
    editing = false;
  }

  async function removeSource() {
    const n = source.value?.pageCount ?? 0;
    if (!confirm(`„${source.value?.title}“ mit ${n} Seiten löschen? Das lässt sich nicht rückgängig machen.`)) return;
    await deleteSource(db, id);
    navigate("/quellen");
  }

  function toggle(pageId: string) {
    const next = new Set(selected);
    if (!next.delete(pageId)) next.add(pageId);
    selected = next;
    labelInput = pages.value.find((p) => next.size === 1 && next.has(p.id))?.label ?? "";
  }

  function tapPage(i: number, pageId: string) {
    if (manage) toggle(pageId);
    else viewerAt = i;
  }

  async function run(label: string, fn: () => Promise<void>) {
    busy = label;
    try { await fn(); } finally { busy = ""; }
  }

  const rotate = (dir: 1 | -1) => run("Drehe Seiten …", async () => {
    for (const pageId of selected) {
      const page = await db.pages.get(pageId);
      const img = page && (await db.pageImages.get(page.blobId));
      if (img) {
        await replacePageImage(db, pageId, await rotateImage(img.blob, dir));
        await rotatePageAnnotations(db, pageId, dir, page!.height / page!.width); // marks turn with the page
      }
    }
  });

  const remove = () => {
    if (!confirm(`${selected.size} Seite(n) löschen?`)) return Promise.resolve();
    return run("Lösche …", async () => {
      await deletePages(db, id, [...selected]);
      selected = new Set();
    });
  };

  const move = (to: "start" | "end" | -1 | 1) => run("Verschiebe …", async () => {
    await reorderPages(db, id, moveSelected(pages.value.map((p) => p.id), selected, to));
  });

  const saveLabel = () => only && run("Speichere …", () => setLabel(db, only.id, labelInput));
  const numberFrom = () => {
    const n = parseInt(labelInput, 10);
    if (!only || !Number.isFinite(n)) return;
    return run("Nummeriere …", () => applyLabelOffset(db, id, only.id, n));
  };

  function leaveManage() {
    manage = false;
    selected = new Set();
  }
</script>

<p><a href="#/quellen">‹ Quellen</a></p>

{#if source.loaded && !source.value}
  <h1>Quelle nicht gefunden</h1>
{:else if source.value}
  {@const s = source.value}
  <h1>{s.title}</h1>
  <p class="muted">
    {kindLabel[s.kind]}{s.author ? ` · ${s.author}` : ""} ·
    {#if missing.value.size > 0}{s.pageCount - missing.value.size} / {s.pageCount} Seiten vorhanden{:else}{s.pageCount} {s.pageCount === 1 ? "Seite" : "Seiten"}{/if}
    {#if s.shareable} · Noten weitergebbar{/if}
  </p>
  {#if s.notes}<p>{s.notes}</p>{/if}

  <div class="actions">
    <button class="primary" onclick={() => (importing = true)}>+ Noten importieren</button>
    {#if missing.value.size > 0}
      <button class="primary" onclick={() => (filling = {})}>Fehlende Seiten auffüllen ({missing.value.size})</button>
    {/if}
    {#if pages.value.length}
      <button onclick={() => (viewerAt = 0)}>Durchblättern</button>
      <button class:primary={manage} onclick={() => (manage ? leaveManage() : (manage = true))}>
        {manage ? "Fertig" : "Seiten bearbeiten"}
      </button>
    {/if}
    <button onclick={() => (editing ? (editing = false) : startEdit())}>Quelle bearbeiten</button>
  </div>

  {#if editing}
    <form class="card edit" onsubmit={(e) => { e.preventDefault(); void saveEdit(); }}>
      <label>Titel<input bind:value={eTitle} /></label>
      <label>Autor<input bind:value={eAuthor} /></label>
      <label>Typ
        <select bind:value={eKind}>
          <option value="book">Buch</option><option value="collection">Lose Blätter</option><option value="own">Eigene Übungen</option>
        </select>
      </label>
      <label>Notizen<textarea bind:value={eNotes} rows="2"></textarea></label>
      <label class="switch">
        <input type="checkbox" bind:checked={eShareable} />
        <span>
          Noten dürfen weitergegeben werden (gemeinfrei oder eigenes Werk)
          <small>Nur solche Quellen können beim „Zum Teilen exportieren“ mit Noten mitgegeben werden. Alle anderen gehen nur als Struktur mit, ohne Notenbilder.</small>
        </span>
      </label>
      <div class="actions">
        <button type="button" class="danger" onclick={removeSource}>Quelle löschen</button>
        <button type="button" onclick={() => (editing = false)}>Abbrechen</button>
        <button type="submit" class="primary">Speichern</button>
      </div>
    </form>
  {/if}

  {#if manage}
    <div class="toolbar card" role="toolbar" aria-label="Seiten bearbeiten">
      <span class="muted">{selected.size} ausgewählt</span>
      <button onclick={() => (selected = new Set(pages.value.map((p) => p.id)))}>Alle</button>
      <button onclick={() => (selected = new Set())} disabled={!selected.size}>Keine</button>
      <button onclick={() => rotate(-1)} disabled={!selected.size || !!busy} aria-label="Links drehen">↺</button>
      <button onclick={() => rotate(1)} disabled={!selected.size || !!busy} aria-label="Rechts drehen">↻</button>
      <button onclick={() => move("start")} disabled={!selected.size || !!busy}>⇤</button>
      <button onclick={() => move(-1)} disabled={!selected.size || !!busy} aria-label="Nach vorn">←</button>
      <button onclick={() => move(1)} disabled={!selected.size || !!busy} aria-label="Nach hinten">→</button>
      <button onclick={() => move("end")} disabled={!selected.size || !!busy}>⇥</button>
      <button class="danger" onclick={remove} disabled={!selected.size || !!busy}>Löschen</button>
      {#if only}
        <span class="labelrow">
          <input bind:value={labelInput} inputmode="numeric" placeholder="gedruckte Seite" aria-label="Gedruckte Seitenzahl" />
          <button onclick={saveLabel} disabled={!!busy}>Setzen</button>
          <button onclick={numberFrom} disabled={!!busy || !Number.isFinite(parseInt(labelInput, 10))} title="Alle Seiten fortlaufend nummerieren, ausgehend von dieser">Fortlaufend</button>
        </span>
      {/if}
      {#if busy}<span class="muted">{busy}</span>{/if}
    </div>
  {/if}

  {#if !pages.value.length}
    <p class="muted">Noch keine Seiten. Importiere ein PDF oder Fotos.</p>
  {:else}
    <ul class="grid">
      {#each pages.value as p, i (p.id)}
        <li>
          <button
            class="cell" class:sel={selected.has(p.id)}
            onclick={() => tapPage(i, p.id)}
            aria-pressed={manage ? selected.has(p.id) : undefined}
            aria-label={`Seite ${i + 1}${p.label ? `, gedruckt ${p.label}` : ""}`}
          >
            <PageThumb pageId={p.id} />
            {#if annotated.value.has(p.id)}<span class="pen" title="Mit Markierungen" aria-label="Mit Markierungen">✎</span>{/if}
            <span class="cap">{i + 1}{p.label ? ` · S. ${p.label}` : ""}</span>
            {#if manage && selected.has(p.id)}<span class="check">✓</span>{/if}
          </button>
        </li>
      {/each}
    </ul>
  {/if}

  {#if filling}
    <FillMissingDialog sourceId={id} pageId={filling.pageId} onclose={closeFill} />
  {/if}

  {#if importing}
    <ImportDialog sourceId={id} onclose={() => (importing = false)} ondone={() => { importing = false; manage = true; }} />
  {/if}

  {#if viewerAt !== null}
    <ScoreViewer
      overlay {refs} start={viewerAt} title={s.title} onclose={() => (viewerAt = null)}
      markLabel="+ Übung daraus erstellen"
      onmark={(i) => { const pid = pages.value[i]?.id; viewerAt = null; navigate(`/uebungen/neu?source=${id}&page=${pid}&crop=1`); }}
    />
  {/if}
{/if}

<style>
  .actions { display: flex; gap: .7rem; flex-wrap: wrap; margin: 1rem 0; }
  .edit { display: grid; gap: .6rem; margin-bottom: 1rem; }
  .edit label { display: grid; gap: .2rem; color: var(--text-muted); font-size: .9rem; }
  .edit label.switch { grid-template-columns: auto 1fr; align-items: start; gap: .7rem; color: var(--text); }
  .edit label.switch input { width: 26px; height: 26px; min-height: 0; accent-color: var(--accent); margin-top: .2rem; }
  .edit label.switch small { display: block; color: var(--text-muted); font-size: .82rem; margin-top: .15rem; }
  input, select, textarea { min-height: var(--tap); padding: .4rem .7rem; border-radius: 10px; border: 1px solid var(--border); background: var(--surface); }
  .toolbar { position: sticky; top: -1px; z-index: 5; display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; margin-bottom: 1rem; }
  .labelrow { display: inline-flex; gap: .4rem; align-items: center; }
  .labelrow input { width: 9.5rem; }
  .grid { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: .8rem; }
  .cell { position: relative; display: grid; gap: .3rem; width: 100%; height: auto; padding: .4rem; text-align: center; background: var(--surface); }
  .cell.sel { outline: 3px solid var(--accent); }
  .cap { font-size: .8rem; color: var(--text-muted); }
  .pen { position: absolute; left: .4rem; top: .4rem; background: var(--surface); border: 1px solid var(--border); border-radius: 50%; width: 22px; height: 22px; line-height: 20px; font-size: .8rem; }
  .check { position: absolute; top: .3rem; right: .3rem; background: var(--accent); color: var(--accent-text); border-radius: 50%; width: 24px; height: 24px; line-height: 24px; font-size: .9rem; }
</style>
