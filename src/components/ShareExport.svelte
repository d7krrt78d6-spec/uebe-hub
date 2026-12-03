<script lang="ts">
  import { planBackup, type ShareOptions } from "../backup/export";
  import { db } from "../db/db";
  import type { Annotation, Exercise, Page, Source } from "../db/types";
  import { app } from "../lib/app.svelte";
  import { live } from "../lib/live.svelte";
  import PartsExporter from "./PartsExporter.svelte";

  let { busy = $bindable(false), disabled = false }: { busy?: boolean; disabled?: boolean } = $props();

  const sources = live<Source[]>(() => db.sources.toArray(), []);
  const pages = live<Page[]>(() => db.pages.toArray(), []);
  const exercises = live<Exercise[]>(() => db.exercises.toArray(), []);
  const annotations = live<Annotation[]>(() => db.annotations.toArray(), []);

  let open = $state(false);
  let exporter: PartsExporter | undefined = $state();
  let chosen = $state<Record<string, boolean>>({});
  let touched = $state(false);
  let includeSessions = $state(false);
  let resetStats = $state(true);
  let includeTemplates = $state(true);
  let withAnnotations = $state(false);
  let layers = $state<[boolean, boolean, boolean]>([true, true, true]);

  // Sources marked as shareable are preselected until the user changes the selection.
  const isChosen = (s: Source) => s.shareable && (touched ? chosen[s.id] === true : true);
  const withNotes = $derived(sources.value.filter(isChosen));
  const pageCount = (id: string) => pages.value.filter((p) => p.sourceId === id).length;
  const notesPages = $derived(withNotes.reduce((a, s) => a + pageCount(s.id), 0));
  const structureOnly = $derived(sources.value.length - withNotes.length);
  const layerNames = $derived(app.settings?.layerNames ?? ["Übe-Notizen", "Orchester", "Probespiel"]);
  const annotationCounts = $derived.by(() => {
    const ids = new Set(pages.value.filter((p) => withNotes.some((s) => s.id === p.sourceId)).map((p) => p.id));
    const c = [0, 0, 0];
    for (const a of annotations.value) if (ids.has(a.pageId)) c[a.layer]++;
    return c;
  });

  function toggle(s: Source) {
    if (!s.shareable) return;
    if (!touched) {
      chosen = Object.fromEntries(sources.value.map((x) => [x.id, x.shareable]));
      touched = true;
    }
    chosen = { ...chosen, [s.id]: !chosen[s.id] };
  }

  const options = (): ShareOptions => ({
    sourceIdsWithImages: withNotes.map((s) => s.id),
    includeSessions, resetStats, includeTemplates,
    annotationLayers: withAnnotations ? ([0, 1, 2] as const).filter((l) => layers[l]) : [],
  });
</script>

<h3>Zum Teilen exportieren</h3>
<p class="muted hint">
  Für Kolleginnen und Kollegen: Übungen und Struktur gehen mit, Noten nur von Quellen, die du als „Noten dürfen weitergegeben werden“
  markiert hast. Dein normales Backup bleibt davon unberührt.
</p>
<div class="actions">
  <button onclick={() => (open = !open)} aria-expanded={open}>{open ? "Schließen" : "Teilen-Datei vorbereiten …"}</button>
</div>

{#if open}
  <div class="card dlg">
    <strong>Noten mitgeben</strong>
    <ul class="src">
      {#each sources.value as s (s.id)}
        <li>
          <label class:off={!s.shareable}>
            <input type="checkbox" checked={isChosen(s)} disabled={!s.shareable} onchange={() => toggle(s)} />
            <span>{s.title} <span class="muted">({pageCount(s.id)} Seiten)</span></span>
          </label>
          {#if !s.shareable}<a class="small" href={`#/quellen/${s.id}`}>Nicht freigegeben. In der Quelle freigeben</a>{/if}
        </li>
      {/each}
    </ul>

    <strong>Optionen</strong>
    <label class="opt"><input type="checkbox" bind:checked={includeSessions} /> Verlauf mitgeben (persönlich, Standard: aus)</label>
    <label class="opt"><input type="checkbox" bind:checked={resetStats} /> Übungsstatistik zurücksetzen (zuletzt geübt, Anzahl, aktuelles Tempo)</label>
    <label class="opt"><input type="checkbox" bind:checked={includeTemplates} /> Programmvorlagen mitgeben</label>
    <label class="opt"><input type="checkbox" bind:checked={withAnnotations} /> Markierungen mitgeben (nur bei Quellen mit Noten)</label>
    {#if withAnnotations}
      <div class="layers">
        {#each [0, 1, 2] as l (l)}
          <label class="opt"><input type="checkbox" bind:checked={layers[l]} /> {layerNames[l]} ({annotationCounts[l]})</label>
        {/each}
        <p class="muted small">Text-Notizen können persönliche Inhalte enthalten. Die Zahlen zeigen, was mitgeht.</p>
      </div>
    {/if}

    <p class="sum">
      <strong>{withNotes.length}</strong> {withNotes.length === 1 ? "Quelle" : "Quellen"} mit Noten ({notesPages} Seiten),
      <strong>{structureOnly}</strong> {structureOnly === 1 ? "Quelle" : "Quellen"} nur als Struktur, <strong>{exercises.value.length}</strong> Übungen.
    </p>
    <div class="actions">
      <button class="primary" onclick={() => exporter?.start()} disabled={disabled || busy}>Teilen-Datei erstellen</button>
    </div>
    <PartsExporter
      bind:this={exporter} bind:busy
      makePlan={(onProgress) => planBackup(db, { onProgress, share: options() })}
      doneText={(n) => (n === 1 ? "Teilen-Datei gesichert." : `Alle ${n} Teile gesichert. Gib sie zusammen weiter.`)}
    />
  </div>
{/if}

<style>
  h3 { margin: .8rem 0 0; font-size: 1rem; }
  .hint { margin: 0; font-size: .9rem; }
  .actions { display: flex; gap: .7rem; flex-wrap: wrap; }
  .dlg { background: var(--bg); display: grid; gap: .5rem; }
  .src { list-style: none; margin: 0; padding: 0; display: grid; gap: .2rem; max-height: 260px; overflow-y: auto; }
  .src label, .opt { display: flex; align-items: center; gap: .6rem; min-height: var(--tap); }
  .src label.off { opacity: .6; }
  input[type="checkbox"] { width: 24px; height: 24px; accent-color: var(--accent); }
  .small { font-size: .85rem; margin-left: 2.2rem; }
  .layers { padding-left: 1.6rem; }
  .sum { margin: .3rem 0; }
</style>
