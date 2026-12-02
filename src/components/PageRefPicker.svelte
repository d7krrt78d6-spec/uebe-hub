<script lang="ts">
  import { db } from "../db/db";
  import { listPages } from "../db/pages";
  import type { Page } from "../db/types";
  import { live } from "../lib/live.svelte";
  import PageThumb from "./PageThumb.svelte";

  let { sourceId, onpick, oncancel }: { sourceId: string; onpick: (pageId: string) => void; oncancel: () => void } = $props();

  // svelte-ignore state_referenced_locally
  const pages = live<Page[]>(() => listPages(db, sourceId), []);
</script>

<div class="backdrop">
  <div class="dialog card" role="dialog" aria-modal="true" aria-label="Seite wählen">
    <header>
      <strong>Seite wählen</strong>
      <button onclick={oncancel}>Abbrechen</button>
    </header>
    {#if pages.loaded && !pages.value.length}
      <p class="muted">Diese Quelle hat noch keine Seiten. Importiere zuerst Noten unter „Quellen“.</p>
    {:else}
      <ul class="grid">
        {#each pages.value as p, i (p.id)}
          <li>
            <button class="cell" onclick={() => onpick(p.id)} aria-label={`Seite ${i + 1}`}>
              <PageThumb pageId={p.id} />
              <span class="cap">{i + 1}{p.label ? ` · S. ${p.label}` : ""}</span>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  </div>
</div>

<style>
  .backdrop { position: fixed; inset: 0; z-index: 75; background: rgba(0, 0, 0, .45); display: flex; align-items: center; justify-content: center; padding: calc(1rem + var(--sai-top)) 1rem calc(1rem + var(--sai-bottom)); }
  .dialog { width: min(820px, 100%); max-height: 100%; overflow-y: auto; }
  header { display: flex; justify-content: space-between; align-items: center; margin-bottom: .8rem; }
  .grid { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(100px, 1fr)); gap: .6rem; }
  .cell { display: grid; gap: .25rem; width: 100%; height: auto; padding: .35rem; text-align: center; background: var(--surface); }
  .cap { font-size: .78rem; color: var(--text-muted); }
</style>
