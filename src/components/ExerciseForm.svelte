<script lang="ts">
  import { db } from "../db/db";
  import { validateDraft, type ExerciseDraft } from "../db/exercises";
  import type { Category, Page, PageRef, Source } from "../db/types";
  import type { Rect } from "../lib/crop";
  import { app } from "../lib/app.svelte";
  import { live } from "../lib/live.svelte";
  import CropEditor from "./CropEditor.svelte";
  import PageRefPicker from "./PageRefPicker.svelte";
  import PageThumb from "./PageThumb.svelte";
  import ScoreViewer from "./ScoreViewer.svelte";

  let {
    initial,
    submitLabel = "Speichern",
    autoCropFirst = false,
    onsubmit,
    oncancel,
  }: {
    initial: ExerciseDraft;
    submitLabel?: string;
    autoCropFirst?: boolean;
    onsubmit: (d: ExerciseDraft) => void | Promise<void>;
    oncancel: () => void;
  } = $props();

  // svelte-ignore state_referenced_locally
  let d = $state<ExerciseDraft>(structuredClone($state.snapshot(initial)));
  // svelte-ignore state_referenced_locally
  let tagsText = $state(initial.tags.join(", "));
  let error = $state("");
  let saving = $state(false);

  const categories = live<Category[]>(() => db.categories.orderBy("order").toArray(), []);
  const sources = live<Source[]>(() => db.sources.toArray(), []);
  const chosen = $derived(d.categoryIds.map((id) => categories.value.find((c) => c.id === id)).filter((c): c is Category => !!c));
  const available = $derived(categories.value.filter((c) => !c.archived && !d.categoryIds.includes(c.id)));

  // Page info for the reference list
  let pageInfo = $state<Record<string, Page>>({});
  $effect(() => {
    const ids = d.pageRefs.map((r) => r.pageId);
    let cancelled = false;
    void db.pages.bulkGet(ids).then((ps) => {
      if (cancelled) return;
      pageInfo = Object.fromEntries(ps.filter((p): p is Page => !!p).map((p) => [p.id, p]));
    });
    return () => { cancelled = true; };
  });

  // Picker / crop flow: pick page -> crop -> add or replace a reference
  let picking = $state(false);
  let cropTarget = $state<{ pageId: string; index: number | null; crop?: Rect } | null>(null);

  $effect(() => {
    if (autoCropFirst && initial.pageRefs.length) {
      const r = initial.pageRefs[0];
      cropTarget = { pageId: r.pageId, index: 0, crop: r.crop };
    }
  });

  function confirmCrop(crop: Rect | undefined) {
    const t = cropTarget;
    if (!t) return;
    const ref: PageRef = crop ? { pageId: t.pageId, crop } : { pageId: t.pageId };
    if (t.index === null) d.pageRefs = [...d.pageRefs, ref];
    else d.pageRefs = d.pageRefs.map((r, i) => (i === t.index ? ref : r));
    cropTarget = null;
  }

  function moveRef(i: number, dir: -1 | 1) {
    const j = i + dir;
    if (j < 0 || j >= d.pageRefs.length) return;
    const next = [...d.pageRefs];
    [next[i], next[j]] = [next[j], next[i]];
    d.pageRefs = next;
  }

  function addCategory(id: string) { d.categoryIds = [...d.categoryIds, id]; }
  function removeCategory(id: string) { d.categoryIds = d.categoryIds.filter((c) => c !== id); }
  function makeMain(id: string) { d.categoryIds = [id, ...d.categoryIds.filter((c) => c !== id)]; }

  async function submit(e: Event) {
    e.preventDefault();
    d.tags = tagsText.split(",");
    error = validateDraft(d) ?? "";
    if (error) return;
    saving = true;
    try { await onsubmit($state.snapshot(d) as ExerciseDraft); } finally { saving = false; }
  }

  const num = (v: string): number | undefined => (v.trim() === "" ? undefined : Number(v));
</script>

<form onsubmit={submit} class="form">
  <label class="field">
    <span>Titel</span>
    <input bind:value={d.title} placeholder="z. B. Clarke Studie 2" />
  </label>

  <fieldset>
    <legend>Kategorien</legend>
    <p class="muted hint">Die erste (★) ist die Hauptkategorie und bestimmt den Programmabschnitt.</p>
    {#if chosen.length}
      <div class="chips">
        {#each chosen as c, i (c.id)}
          <span class="chip on" style:--c={c.color}>
            <button type="button" class="chipmain" onclick={() => makeMain(c.id)} title="Als Hauptkategorie setzen">
              {i === 0 ? "★" : "☆"} {c.name}
            </button>
            <button type="button" class="chipx" onclick={() => removeCategory(c.id)} aria-label={`${c.name} entfernen`}>×</button>
          </span>
        {/each}
      </div>
    {/if}
    <div class="chips">
      {#each available as c (c.id)}
        <button type="button" class="chip" style:--c={c.color} onclick={() => addCategory(c.id)}>+ {c.name}</button>
      {/each}
    </div>
  </fieldset>

  <fieldset>
    <legend>Noten</legend>
    <label class="field">
      <span>Quelle</span>
      <select value={d.sourceId ?? ""} onchange={(e) => (d.sourceId = e.currentTarget.value || undefined)}>
        <option value="">– keine –</option>
        {#each sources.value as s (s.id)}<option value={s.id}>{s.title}</option>{/each}
      </select>
    </label>

    {#if d.pageRefs.length}
      <ul class="refs">
        {#each d.pageRefs as r, i (i + r.pageId)}
          {@const p = pageInfo[r.pageId]}
          <li class="ref">
            <span class="rthumb"><PageThumb pageId={r.pageId} /></span>
            <span class="rinfo">
              <strong>{p ? `Seite ${p.index + 1}${p.label ? ` (gedruckt ${p.label})` : ""}` : "Seite"}</strong>
              <span class="muted">{r.crop ? "Ausschnitt" : "ganze Seite"}</span>
            </span>
            <span class="ractions">
              <button type="button" onclick={() => (cropTarget = { pageId: r.pageId, index: i, crop: r.crop })}>Ausschnitt</button>
              <button type="button" onclick={() => moveRef(i, -1)} disabled={i === 0} aria-label="Nach oben">↑</button>
              <button type="button" onclick={() => moveRef(i, 1)} disabled={i === d.pageRefs.length - 1} aria-label="Nach unten">↓</button>
              <button type="button" class="danger" onclick={() => (d.pageRefs = d.pageRefs.filter((_, k) => k !== i))} aria-label="Entfernen">×</button>
            </span>
          </li>
        {/each}
      </ul>
    {/if}
    <button type="button" onclick={() => (picking = true)} disabled={!d.sourceId}>+ Seite oder Ausschnitt hinzufügen</button>
    {#if !d.sourceId}<p class="muted hint">Wähle zuerst eine Quelle.</p>{/if}

    {#if d.pageRefs.length}
      <p class="muted hint">Vorschau</p>
      <div class="preview">
        {#key JSON.stringify(d.pageRefs)}<ScoreViewer refs={d.pageRefs} title={d.title || "Vorschau"} />{/key}
      </div>
    {/if}
  </fieldset>

  <fieldset>
    <legend>Details</legend>
    <div class="field">
      <span>Schwierigkeit</span>
      <div class="seg" role="group" aria-label="Schwierigkeit">
        {#each [1, 2, 3, 4, 5] as n (n)}
          <button type="button" class:on={d.difficulty === n} aria-pressed={d.difficulty === n} onclick={() => (d.difficulty = n as 1 | 2 | 3 | 4 | 5)}>{n}</button>
        {/each}
      </div>
    </div>
    <div class="row3">
      <label class="field"><span>Richtdauer (Min.)</span><input type="number" inputmode="numeric" min="1" bind:value={d.durationMin} /></label>
      <label class="field"><span>Mindestdauer (Min.)</span><input type="number" inputmode="numeric" min="1" value={d.minDurationMin ?? ""} oninput={(e) => (d.minDurationMin = num(e.currentTarget.value))} placeholder="auto" /></label>
    </div>
    <div class="row3">
      <label class="field"><span>Ziel-Tempo (BPM)</span><input type="number" inputmode="numeric" min="1" value={d.tempoTarget ?? ""} oninput={(e) => (d.tempoTarget = num(e.currentTarget.value))} /></label>
      <label class="field"><span>Aktuelles Tempo (BPM)</span><input type="number" inputmode="numeric" min="1" value={d.tempoCurrent ?? ""} oninput={(e) => (d.tempoCurrent = num(e.currentTarget.value))} /></label>
    </div>
    <details class="field">
      <summary>Stelle, Werk oder Pflichtstück (für Probespiele)</summary>
      <div class="row3">
        <label class="field"><span>Komponist</span><input bind:value={d.composer} /></label>
        <label class="field"><span>Werk</span><input bind:value={d.work} /></label>
      </div>
      <label class="field"><span>Abschnitt</span><input bind:value={d.passage} placeholder="z. B. 4 T. vor 59 bis 6 T. nach 74" /></label>
      <div class="row3">
        <label class="field"><span>Stimme</span><input bind:value={d.defaultVoice} placeholder="z. B. 2. Trp" /></label>
        <label class="field"><span>Instrument</span><input bind:value={d.defaultInstrument} placeholder="z. B. B, C, Es" /></label>
      </div>
    </details>
    <label class="field"><span>Übehinweise</span><textarea rows="3" bind:value={d.instructions} placeholder="z. B. in allen Tonarten, pp"></textarea></label>
    <label class="field"><span>Tags (mit Komma getrennt)</span><input bind:value={tagsText} placeholder="staccato, B-Dur" /></label>
    <div class="field">
      <span>Markierungen beim Üben</span>
      <label class="check"><input type="radio" name="layers" checked={d.visibleLayers === undefined} onchange={() => (d.visibleLayers = undefined)} /> wie in den Einstellungen</label>
      <label class="check"><input type="radio" name="layers" checked={d.visibleLayers !== undefined} onchange={() => (d.visibleLayers = d.visibleLayers ?? [0, 1, 2])} /> nur diese Ebenen:</label>
      {#if d.visibleLayers !== undefined}
        <div class="chips">
          {#each [0, 1, 2] as l (l)}
            <label class="check"><input type="checkbox" checked={d.visibleLayers.includes(l as 0 | 1 | 2)} onchange={(e) => { const cur = d.visibleLayers ?? []; d.visibleLayers = e.currentTarget.checked ? [...cur, l as 0 | 1 | 2].sort() : cur.filter((x) => x !== l); }} /> {app.settings?.layerNames[l] ?? `Ebene ${l + 1}`}</label>
          {/each}
        </div>
      {/if}
    </div>
    <label class="check"><input type="checkbox" bind:checked={d.favorite} /> Favorit</label>
    <label class="check"><input type="checkbox" bind:checked={d.active} /> Aktiv (inaktive Übungen ignoriert der Generator)</label>
  </fieldset>

  {#if error}<div class="notice" role="alert">{error}</div>{/if}
  <div class="actions">
    <button type="button" onclick={oncancel}>Abbrechen</button>
    <button type="submit" class="primary" disabled={saving}>{submitLabel}</button>
  </div>
</form>

{#if picking && d.sourceId}
  <PageRefPicker sourceId={d.sourceId} oncancel={() => (picking = false)} onpick={(pageId) => { picking = false; cropTarget = { pageId, index: null }; }} />
{/if}
{#if cropTarget}
  <CropEditor pageId={cropTarget.pageId} crop={cropTarget.crop} oncancel={() => (cropTarget = null)} onconfirm={confirmCrop} />
{/if}

<style>
  .form { display: grid; gap: 1rem; }
  fieldset { border: 1px solid var(--border); border-radius: var(--radius); padding: .8rem 1rem 1rem; display: grid; gap: .7rem; background: var(--surface); margin: 0; min-width: 0; }
  legend { font-weight: 600; padding: 0 .4rem; }
  .field { display: grid; gap: .25rem; }
  .field > span { color: var(--text-muted); font-size: .9rem; }
  input:not([type="checkbox"]), select, textarea { min-height: var(--tap); padding: .4rem .7rem; border-radius: 10px; border: 1px solid var(--border); background: var(--bg); width: 100%; }
  .check { display: flex; align-items: center; gap: .6rem; min-height: var(--tap); }
  .check input { width: 26px; height: 26px; accent-color: var(--accent); }
  .row3 { display: grid; grid-template-columns: 1fr 1fr; gap: .8rem; }
  .hint { margin: 0; font-size: .9rem; }
  .chips { display: flex; flex-wrap: wrap; gap: .5rem; }
  .chip { display: inline-flex; align-items: center; min-height: var(--tap); border-radius: 999px; border: 2px solid var(--c); background: transparent; padding: 0 .9rem; }
  .chip.on { background: color-mix(in srgb, var(--c) 22%, var(--surface)); padding: 0; gap: 0; }
  .chip.on button { border: none; background: transparent; min-height: calc(var(--tap) - 4px); }
  .chipmain { padding: 0 .3rem 0 .9rem; } .chipx { padding: 0 .8rem 0 .3rem; font-size: 1.2rem; }
  .refs { list-style: none; padding: 0; margin: 0; display: grid; gap: .5rem; }
  .ref { display: flex; align-items: center; gap: .8rem; flex-wrap: wrap; }
  .rthumb { width: 44px; flex: none; }
  .rinfo { flex: 1; display: grid; min-width: 120px; }
  .ractions { display: flex; gap: .4rem; }
  .preview { height: 340px; border: 1px solid var(--border); border-radius: var(--radius); overflow: hidden; }
  .seg { display: flex; gap: .4rem; }
  .seg button { flex: 1; }
  .seg button.on { background: var(--accent); color: var(--accent-text); border-color: transparent; }
  .actions { display: flex; justify-content: flex-end; gap: .7rem; }
</style>
