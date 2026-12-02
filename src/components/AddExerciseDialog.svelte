<script lang="ts">
  import { db } from "../db/db";
  import type { Category, Exercise } from "../db/types";
  import { normalizeText } from "../lib/exerciseQuery";
  import { live } from "../lib/live.svelte";

  let { exclude, onpick, oncancel }: { exclude: ReadonlySet<string>; onpick: (e: Exercise) => void; oncancel: () => void } = $props();

  const exercises = live<Exercise[]>(() => db.exercises.filter((e) => e.active).toArray(), []);
  const categories = live<Category[]>(() => db.categories.toArray(), []);
  let q = $state("");

  const results = $derived.by(() => {
    const words = normalizeText(q.trim()).split(/\s+/).filter(Boolean);
    return exercises.value
      .filter((e) => !exclude.has(e.id))
      .filter((e) => {
        const hay = normalizeText([e.title, ...e.tags, categories.value.find((c) => c.id === e.categoryIds[0])?.name ?? ""].join(" "));
        return words.every((w) => hay.includes(w));
      })
      .sort((a, b) => a.title.localeCompare(b.title, "de", { numeric: true }))
      .slice(0, 60);
  });
</script>

<div class="backdrop">
  <div class="dialog card" role="dialog" aria-modal="true" aria-label="Übung hinzufügen">
    <header>
      <strong>Übung hinzufügen</strong>
      <button onclick={oncancel}>Abbrechen</button>
    </header>
    <!-- svelte-ignore a11y_autofocus -->
    <input type="search" bind:value={q} placeholder="Suchen …" aria-label="Suchen" autofocus />
    <ul>
      {#each results as e (e.id)}
        {@const c = categories.value.find((x) => x.id === e.categoryIds[0])}
        <li>
          <button class="row" onclick={() => onpick(e)}>
            <span class="dot" style:background={c?.color ?? "var(--border)"}></span>
            <span class="t"><strong>{e.title}</strong><span class="muted">{c?.name ?? ""} · {e.durationMin} Min.</span></span>
          </button>
        </li>
      {:else}
        <li class="muted">Keine passende Übung.</li>
      {/each}
    </ul>
  </div>
</div>

<style>
  .backdrop { position: fixed; inset: 0; z-index: 70; background: rgba(0, 0, 0, .45); display: flex; align-items: center; justify-content: center; padding: calc(1rem + var(--sai-top)) 1rem calc(1rem + var(--sai-bottom)); }
  .dialog { width: min(560px, 100%); max-height: 100%; display: grid; grid-template-rows: auto auto 1fr; gap: .7rem; overflow: hidden; }
  header { display: flex; justify-content: space-between; align-items: center; }
  input { min-height: var(--tap); padding: 0 .7rem; border-radius: 10px; border: 1px solid var(--border); background: var(--bg); }
  ul { list-style: none; margin: 0; padding: 0; overflow-y: auto; display: grid; gap: .3rem; }
  .row { display: flex; align-items: center; gap: .8rem; width: 100%; text-align: left; padding: .4rem .8rem; height: auto; }
  .dot { width: 12px; height: 12px; border-radius: 50%; flex: none; }
  .t { display: grid; }
  .t .muted { font-size: .85rem; }
</style>
