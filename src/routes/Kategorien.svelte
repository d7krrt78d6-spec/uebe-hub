<script lang="ts">
  import { db } from "../db/db";
  import { createCategory, deleteCategory, moveCategory, soleCategoryExercises, updateCategory } from "../db/categories";
  import type { Category, Exercise, Phase } from "../db/types";
  import { live } from "../lib/live.svelte";

  const phases: [Phase, string][] = [["warmup", "Einblasen"], ["technique", "Technik"], ["repertoire", "Repertoire"], ["cooldown", "Cool-down"]];

  const categories = live<Category[]>(() => db.categories.orderBy("order").toArray(), []);
  const exercises = live<Exercise[]>(() => db.exercises.toArray(), []);
  const counts = $derived.by(() => {
    const m = new Map<string, number>();
    for (const e of exercises.value) for (const id of new Set(e.categoryIds)) m.set(id, (m.get(id) ?? 0) + 1);
    return m;
  });

  let newName = $state("");
  let newPhase = $state<Phase>("technique");
  let newColor = $state("#3a7fc1");
  let deleting = $state<{ cat: Category; needsTarget: boolean; target: string } | null>(null);
  let error = $state("");

  async function add() {
    if (!newName.trim()) return;
    await createCategory(db, { name: newName, phase: newPhase, color: newColor });
    newName = "";
  }

  async function askDelete(c: Category) {
    error = "";
    const sole = await soleCategoryExercises(db, c.id);
    if (!sole.length && !(counts.get(c.id) ?? 0)) {
      if (confirm(`Kategorie „${c.name}“ löschen?`)) await deleteCategory(db, c.id);
      return;
    }
    const first = categories.value.find((x) => x.id !== c.id && !x.archived);
    deleting = { cat: c, needsTarget: sole.length > 0, target: first?.id ?? "" };
  }

  async function confirmDelete() {
    if (!deleting) return;
    try {
      await deleteCategory(db, deleting.cat.id, deleting.needsTarget ? deleting.target : undefined);
      deleting = null;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }
</script>

<p><a href="#/uebungen">‹ Übungen</a></p>
<h1>Kategorien</h1>
<p class="muted">Die Phase bestimmt, in welchem Programmabschnitt eine Kategorie landet. Archivierte Kategorien erscheinen nicht mehr in Auswahl und Kacheln.</p>

<form class="card add" onsubmit={(e) => { e.preventDefault(); void add(); }}>
  <input type="color" bind:value={newColor} aria-label="Farbe" />
  <input class="grow" bind:value={newName} placeholder="Neue Kategorie" aria-label="Name" />
  <select bind:value={newPhase} aria-label="Phase">{#each phases as [k, l] (k)}<option value={k}>{l}</option>{/each}</select>
  <button class="primary" type="submit" disabled={!newName.trim()}>Hinzufügen</button>
</form>

<ul class="list">
  {#each categories.value as c, i (c.id)}
    <li class="card row" class:archived={c.archived}>
      <input type="color" value={c.color} onchange={(e) => updateCategory(db, c.id, { color: e.currentTarget.value })} aria-label={`Farbe ${c.name}`} />
      <input class="grow" value={c.name} onchange={(e) => e.currentTarget.value.trim() ? updateCategory(db, c.id, { name: e.currentTarget.value }) : (e.currentTarget.value = c.name)} aria-label="Name" />
      <select value={c.phase} onchange={(e) => updateCategory(db, c.id, { phase: e.currentTarget.value as Phase })} aria-label="Phase">
        {#each phases as [k, l] (k)}<option value={k}>{l}</option>{/each}
      </select>
      <span class="muted n" title="Übungen">{counts.get(c.id) ?? 0}</span>
      <button onclick={() => moveCategory(db, c.id, -1)} disabled={i === 0} aria-label="Nach oben">↑</button>
      <button onclick={() => moveCategory(db, c.id, 1)} disabled={i === categories.value.length - 1} aria-label="Nach unten">↓</button>
      <button onclick={() => updateCategory(db, c.id, { archived: !c.archived })}>{c.archived ? "Wiederherstellen" : "Archivieren"}</button>
      <button class="danger" onclick={() => askDelete(c)} aria-label={`${c.name} löschen`}>Löschen</button>
    </li>
  {/each}
</ul>

{#if deleting}
  <div class="backdrop">
    <div class="dialog card" role="dialog" aria-modal="true" aria-label="Kategorie löschen">
      <h2>„{deleting.cat.name}“ löschen</h2>
      {#if deleting.needsTarget}
        <p>Einige Übungen haben nur diese Kategorie. Sie werden in diese Kategorie verschoben:</p>
        <select bind:value={deleting.target}>
          {#each categories.value.filter((x) => x.id !== deleting!.cat.id && !x.archived) as x (x.id)}<option value={x.id}>{x.name}</option>{/each}
        </select>
      {:else}
        <p>Die Kategorie wird bei den betroffenen Übungen entfernt, sie behalten ihre anderen Kategorien.</p>
      {/if}
      {#if error}<div class="notice" role="alert">{error}</div>{/if}
      <div class="actions">
        <button onclick={() => (deleting = null)}>Abbrechen</button>
        <button class="danger" disabled={deleting.needsTarget && !deleting.target} onclick={confirmDelete}>Löschen</button>
      </div>
    </div>
  </div>
{/if}

<style>
  .add, .row { display: flex; gap: .6rem; align-items: center; flex-wrap: wrap; }
  .add { margin: 1rem 0; }
  .grow { flex: 1; min-width: 160px; }
  input:not([type="color"]), select { min-height: var(--tap); padding: 0 .7rem; border-radius: 10px; border: 1px solid var(--border); background: var(--bg); }
  input[type="color"] { width: var(--tap); height: var(--tap); padding: 2px; border-radius: 10px; border: 1px solid var(--border); background: var(--bg); }
  .list { list-style: none; margin: 0; padding: 0; display: grid; gap: .5rem; }
  .archived { opacity: .6; }
  .n { min-width: 1.6rem; text-align: right; }
  .backdrop { position: fixed; inset: 0; z-index: 70; background: rgba(0, 0, 0, .45); display: flex; align-items: center; justify-content: center; padding: 1rem; }
  .dialog { width: min(480px, 100%); display: grid; gap: .7rem; }
  .dialog h2 { margin: 0; }
  .actions { display: flex; justify-content: flex-end; gap: .7rem; }
</style>
