<script lang="ts">
  import { db } from "../db/db";
  import type { Category, Exercise, Page, Source } from "../db/types";
  import { exFilters, resetFilters } from "../lib/exerciseFilters.svelte";
  import {
    filtersActive, matchesFilters, sortExercises, type QueryContext, type SortKey,
  } from "../lib/exerciseQuery";
  import { live } from "../lib/live.svelte";

  const phases = [
    { key: "warmup", label: "Einblasen" },
    { key: "technique", label: "Technik" },
    { key: "repertoire", label: "Repertoire" },
    { key: "cooldown", label: "Cool-down" },
  ] as const;

  const categories = live<Category[]>(() => db.categories.orderBy("order").filter((c) => !c.archived).toArray(), []);
  const allCategories = live<Category[]>(() => db.categories.toArray(), []);
  const sources = live<Source[]>(() => db.sources.toArray(), []);
  const exercises = live<Exercise[]>(() => db.exercises.toArray(), []);
  const pageIndex = live<Map<string, number>>(async () => {
    const m = new Map<string, number>();
    await db.pages.each((p: Page) => m.set(p.id, p.index));
    return m;
  }, new Map());

  const ctx = $derived<QueryContext>({
    sources: new Map(sources.value.map((s) => [s.id, s])),
    pageIndex: pageIndex.value,
    now: new Date(),
  });
  const catById = $derived(new Map(allCategories.value.map((c) => [c.id, c])));
  const visible = $derived(sortExercises(exercises.value.filter((e) => matchesFilters(e, exFilters.f, ctx)), exFilters.sort, ctx));
  const counts = $derived.by(() => {
    const m = new Map<string, number>();
    for (const e of exercises.value) for (const id of new Set(e.categoryIds)) m.set(id, (m.get(id) ?? 0) + 1);
    return m;
  });

  function toggleCat(id: string) {
    const ids = exFilters.f.categoryIds;
    exFilters.f.categoryIds = ids.includes(id) ? ids.filter((c) => c !== id) : [...ids, id];
  }

  function pageLabel(e: Exercise): string {
    const first = e.pageRefs[0];
    if (!first) return "";
    const idx = ctx.pageIndex.get(first.pageId);
    return idx === undefined ? "" : `S. ${idx + 1}`;
  }

  const newHref = $derived(
    exFilters.f.categoryIds.length === 1 ? `#/uebungen/neu?cat=${exFilters.f.categoryIds[0]}` : "#/uebungen/neu",
  );
  const sorts: [SortKey, string][] = [
    ["title", "Titel"], ["source", "Quelle und Seite"], ["lastPracticed", "Zuletzt geübt"], ["difficulty", "Schwierigkeit"],
  ];
</script>

<div class="head">
  <h1>Übungen</h1>
  <div class="actions">
    <a class="btn" href="#/uebungen/kategorien">Kategorien verwalten</a>
    <a class="btn primary" href={newHref}>+ Übung</a>
  </div>
</div>
<p class="muted">Woran willst du gerade arbeiten? Tippe auf eine Kategorie, um die Liste zu filtern.</p>

{#each phases as phase (phase.key)}
  {@const items = categories.value.filter((c) => c.phase === phase.key)}
  {#if items.length}
    <h2>{phase.label}</h2>
    <div class="tiles">
      {#each items as c (c.id)}
        <button class="tile" class:on={exFilters.f.categoryIds.includes(c.id)} style:--c={c.color} aria-pressed={exFilters.f.categoryIds.includes(c.id)} onclick={() => toggleCat(c.id)}>
          <span class="dot"></span>
          <span class="name">{c.name}</span>
          <span class="n">{counts.get(c.id) ?? 0}</span>
        </button>
      {/each}
    </div>
  {/if}
{/each}

<h2>Liste</h2>
<div class="filters card">
  <input type="search" placeholder="Suchen (Titel, Quelle, Tags, Hinweise)" aria-label="Suchen" bind:value={exFilters.f.search} />
  <div class="row">
    <select aria-label="Quelle" bind:value={exFilters.f.sourceId}>
      <option value="">Alle Quellen</option>
      {#each sources.value as s (s.id)}<option value={s.id}>{s.title}</option>{/each}
    </select>
    <select aria-label="Schwierigkeit" value={exFilters.f.difficulty} onchange={(e) => (exFilters.f.difficulty = Number(e.currentTarget.value))}>
      <option value={0}>Alle Stufen</option>
      {#each [1, 2, 3, 4, 5] as n (n)}<option value={n}>Stufe {n}</option>{/each}
    </select>
    <select aria-label="Aktiv" bind:value={exFilters.f.activeState}>
      <option value="all">Alle Status</option><option value="active">Nur aktive</option><option value="inactive">Nur inaktive</option>
    </select>
    <select aria-label="Sortierung" bind:value={exFilters.sort}>
      {#each sorts as [k, label] (k)}<option value={k}>↕ {label}</option>{/each}
    </select>
  </div>
  <div class="row">
    <button class="toggle" class:on={exFilters.f.favoritesOnly} aria-pressed={exFilters.f.favoritesOnly} onclick={() => (exFilters.f.favoritesOnly = !exFilters.f.favoritesOnly)}>★ Favoriten</button>
    <button class="toggle" class:on={exFilters.f.staleOnly} aria-pressed={exFilters.f.staleOnly} onclick={() => (exFilters.f.staleOnly = !exFilters.f.staleOnly)}>Lange nicht geübt</button>
    {#if filtersActive(exFilters.f)}<button onclick={resetFilters}>Filter zurücksetzen</button>{/if}
    <span class="muted count">{visible.length} von {exercises.value.length}</span>
  </div>
</div>

{#if exercises.loaded && !exercises.value.length}
  <p class="muted">Noch keine Übungen. Lege eine neue an oder erstelle sie direkt aus einer Notenseite in der Quelle.</p>
{:else if !visible.length}
  <p class="muted">Keine Übung passt zu den Filtern.</p>
{:else}
  <ul class="list">
    {#each visible as e (e.id)}
      {@const main = catById.get(e.categoryIds[0])}
      <li>
        <a class="card item" class:inactive={!e.active} href={`#/uebungen/${e.id}`} style:--c={main?.color ?? "var(--border)"}>
          <span class="dot"></span>
          <span class="info">
            <strong>{e.title}</strong>
            <span class="muted">
              {[main?.name, e.sourceId ? ctx.sources.get(e.sourceId)?.title : undefined, pageLabel(e)].filter(Boolean).join(" · ")}
            </span>
          </span>
          <span class="meta muted">
            {#if e.favorite}<span class="fav" aria-label="Favorit">★</span>{/if}
            {#if !e.active}<span>inaktiv</span>{/if}
            <span title="Schwierigkeit">{"●".repeat(e.difficulty)}{"○".repeat(5 - e.difficulty)}</span>
            <span>{e.durationMin} Min.</span>
          </span>
        </a>
      </li>
    {/each}
  </ul>
{/if}

<style>
  .head { display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap; }
  .actions { display: flex; gap: .6rem; flex-wrap: wrap; }
  .btn { display: inline-flex; align-items: center; min-height: var(--tap); padding: 0 1rem; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); color: inherit; text-decoration: none; }
  .btn.primary { background: var(--accent); color: var(--accent-text); border-color: transparent; font-weight: 600; }
  .tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: .6rem; }
  .tile { display: flex; align-items: center; gap: .7rem; min-height: 56px; padding: .5rem 1rem; text-align: left; border-radius: var(--radius); background: var(--surface); }
  .tile.on { border: 2px solid var(--c); background: color-mix(in srgb, var(--c) 18%, var(--surface)); }
  .dot { width: 14px; height: 14px; border-radius: 50%; background: var(--c); flex: none; }
  .name { flex: 1; }
  .n { color: var(--text-muted); font-variant-numeric: tabular-nums; }
  .filters { display: grid; grid-template-columns: minmax(0, 1fr); gap: .6rem; }
  .filters input[type="search"] { width: 100%; }
  .row { display: flex; gap: .6rem; flex-wrap: wrap; align-items: center; }
  .row select { flex: 1 1 140px; min-width: 0; }
  input, select { min-height: var(--tap); padding: 0 .7rem; border-radius: 10px; border: 1px solid var(--border); background: var(--bg); }
  .toggle.on { background: var(--accent); color: var(--accent-text); border-color: transparent; }
  .count { margin-left: auto; }
  .list { list-style: none; margin: 1rem 0 0; padding: 0; display: grid; gap: .5rem; }
  .item { display: flex; align-items: center; gap: .9rem; min-height: 60px; text-decoration: none; color: inherit; }
  .item.inactive { opacity: .55; }
  .info { flex: 1; display: grid; min-width: 0; }
  .info .muted { font-size: .88rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .meta { display: flex; gap: .8rem; font-size: .85rem; white-space: nowrap; align-items: center; }
  .fav { color: #d9a321; }
  @media (max-width: 520px) {
    .item { flex-wrap: wrap; }
    .info { flex-basis: calc(100% - 40px); }
    .meta { flex-basis: 100%; padding-left: 28px; }
  }
</style>
