<script lang="ts">
  import { db } from "../db/db";
  import { app } from "../lib/app.svelte";
  import { live } from "../lib/live.svelte";

  const lengths = [30, 45, 60, 90] as const;
  const counts = live(async () => ({
    categories: await db.categories.filter((c) => !c.archived).count(),
    sources: await db.sources.count(),
    exercises: await db.exercises.count(),
  }), { categories: 0, sources: 0, exercises: 0 });
</script>

<h1>Übe-Hub</h1>
<p class="muted">Dein Übeprogramm für heute.</p>

{#if app.settings?.persistStatus === "denied"}
  <div class="notice" role="status">
    Dauerhafter Speicher ist nicht aktiv. Safari könnte Daten bei längerer Inaktivität löschen.
    Mehr dazu unter <a href="#/einstellungen">Einstellungen</a>.
  </div>
{/if}

<h2>Programm erstellen</h2>
<div class="lengths">
  {#each lengths as min (min)}
    <button class="primary" disabled title="Der Generator folgt in Meilenstein 4">{min} Min.</button>
  {/each}
</div>
<p class="muted">Der Generator ist noch nicht freigeschaltet.</p>

<h2>Bestand</h2>
<div class="card stats">
  <div><strong>{counts.value.categories}</strong><span>Kategorien</span></div>
  <div><strong>{counts.value.sources}</strong><span>Quellen</span></div>
  <div><strong>{counts.value.exercises}</strong><span>Übungen</span></div>
</div>

<style>
  .lengths { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: .8rem; }
  .lengths button { min-height: 72px; font-size: 1.3rem; }
  .stats { display: flex; gap: 2rem; flex-wrap: wrap; }
  .stats div { display: flex; flex-direction: column; }
  .stats strong { font-size: 1.8rem; }
  .stats span { color: var(--text-muted); font-size: .9rem; }
</style>
