<script lang="ts">
  import { db } from "../db/db";
  import type { Category, Phase } from "../db/types";
  import { live } from "../lib/live.svelte";

  const phases: { key: Phase; label: string }[] = [
    { key: "warmup", label: "Einblasen" },
    { key: "technique", label: "Technik" },
    { key: "repertoire", label: "Repertoire" },
    { key: "cooldown", label: "Cool-down" },
  ];

  const categories = live<Category[]>(
    () => db.categories.orderBy("order").filter((c) => !c.archived).toArray(),
    [],
  );
</script>

<h1>Übungen</h1>
<p class="muted">Woran willst du gerade arbeiten? Übungen und Notenansicht folgen in den nächsten Meilensteinen.</p>

{#each phases as phase (phase.key)}
  {@const items = categories.value.filter((c) => c.phase === phase.key)}
  {#if items.length}
    <h2>{phase.label}</h2>
    <div class="tiles">
      {#each items as c (c.id)}
        <div class="tile" style:--c={c.color}>
          <span class="dot"></span>
          <span>{c.name}</span>
        </div>
      {/each}
    </div>
  {/if}
{/each}

<style>
  .tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: .7rem; }
  .tile {
    display: flex; align-items: center; gap: .7rem;
    min-height: 56px; padding: .6rem 1rem;
    background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius);
  }
  .dot { width: 14px; height: 14px; border-radius: 50%; background: var(--c); flex: none; }
</style>
