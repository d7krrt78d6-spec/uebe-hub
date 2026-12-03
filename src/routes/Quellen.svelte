<script lang="ts">
  import { db } from "../db/db";
  import { createSource, sourcePresence } from "../db/pages";
  import type { Source } from "../db/types";
  import ImportDialog from "../components/ImportDialog.svelte";
  import PageThumb from "../components/PageThumb.svelte";
  import { kindLabel } from "../lib/labels";
  import { live } from "../lib/live.svelte";
  import { navigate, router, segments } from "../lib/router.svelte";
  import QuelleDetail from "./QuelleDetail.svelte";

  const id = $derived(segments(router.path)[1]);

  const sources = live<Source[]>(() => db.sources.toArray(), []);
  const exerciseCounts = live<Record<string, number>>(async () => {
    const out: Record<string, number> = {};
    await db.exercises.each((e) => { if (e.sourceId) out[e.sourceId] = (out[e.sourceId] ?? 0) + 1; });
    return out;
  }, {});

  const presence = live<Record<string, { present: number; total: number }>>(() => sourcePresence(db), {});
  let importing = $state(false);
  let creating = $state(false);
  let title = $state("");
  let kind = $state<Source["kind"]>("book");

  async function create() {
    if (!title.trim()) return;
    const s = await createSource(db, { title: title.trim(), kind });
    title = "";
    creating = false;
    navigate(`/quellen/${s.id}`);
  }
</script>

{#if id}
  {#key id}<QuelleDetail {id} />{/key}
{:else}
  <h1>Quellen</h1>
  <p class="muted">Bücher, Sammlungen und eigene Übungen.</p>

  <div class="actions">
    <button class="primary" onclick={() => (importing = true)}>+ Noten importieren</button>
    <button onclick={() => (creating = !creating)}>Quelle anlegen</button>
  </div>

  {#if creating}
    <form class="card create" onsubmit={(e) => { e.preventDefault(); void create(); }}>
      <input bind:value={title} placeholder="Titel" aria-label="Titel" />
      <select bind:value={kind} aria-label="Typ">
        <option value="book">Buch</option>
        <option value="collection">Lose Blätter</option>
        <option value="own">Eigene Übungen</option>
      </select>
      <button class="primary" type="submit" disabled={!title.trim()}>Anlegen</button>
    </form>
  {/if}

  <ul class="list">
    {#each sources.value as s (s.id)}
      <li>
        <a class="card row" href={`#/quellen/${s.id}`}>
          <span class="cover">{#if s.coverPageId}<PageThumb pageId={s.coverPageId} />{/if}</span>
          <span class="info">
            <strong>{s.title}</strong>
            <span class="muted">{kindLabel[s.kind]}</span>
          </span>
          <span class="muted nums">
            {#if presence.value[s.id] && presence.value[s.id].present < presence.value[s.id].total}
              {presence.value[s.id].present} / {presence.value[s.id].total} Seiten vorhanden<br />
            {:else}
              {s.pageCount} {s.pageCount === 1 ? "Seite" : "Seiten"}<br />
            {/if}
            {exerciseCounts.value[s.id] ?? 0} Übungen
          </span>
        </a>
      </li>
    {/each}
  </ul>

  {#if importing}
    <ImportDialog
      onclose={() => (importing = false)}
      ondone={(sid) => { importing = false; navigate(`/quellen/${sid}`); }}
    />
  {/if}
{/if}

<style>
  .actions { display: flex; gap: .7rem; flex-wrap: wrap; margin: 1rem 0; }
  .create { display: flex; gap: .6rem; flex-wrap: wrap; margin-bottom: 1rem; }
  .create input { flex: 1; min-width: 200px; }
  input, select { min-height: var(--tap); padding: 0 .7rem; border-radius: 10px; border: 1px solid var(--border); background: var(--surface); }
  .list { list-style: none; margin: 0; padding: 0; display: grid; gap: .6rem; }
  .row { display: flex; align-items: center; gap: 1rem; text-decoration: none; color: inherit; min-height: 64px; }
  .cover { width: 48px; flex: none; }
  .info { flex: 1; display: grid; }
  .nums { text-align: right; font-size: .9rem; }
</style>
