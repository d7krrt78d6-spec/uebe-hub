<script lang="ts">
  import { db } from "../db/db";
  import { activeAudition, createAudition, daysUntil, isoDate, sortByDate } from "../db/auditions";
  import type { Audition } from "../db/types";
  import { app } from "../lib/app.svelte";
  import { live } from "../lib/live.svelte";
  import { navigate, router, segments } from "../lib/router.svelte";
  import ProbespielDetail from "./ProbespielDetail.svelte";
  import WeekView from "../components/WeekView.svelte";
  import { OUTCOME_LABEL, awaitingResult, requestedStats } from "../auditions/archive";
  import type { Exercise } from "../db/types";

  const id = $derived(segments(router.path)[1]);
  const auditions = live<Audition[]>(() => db.auditions.toArray(), []);

  let creating = $state(false);
  let orchestra = $state("");
  let position = $state("");
  let date = $state(isoDate(new Date(Date.now() + 28 * 86_400_000)));
  let time = $state("");

  const exercises = live<Exercise[]>(() => db.exercises.toArray(), []);
  const titleOf = (id: string) => exercises.value.find((e) => e.id === id)?.title ?? "(gelöscht)";
  const requested = $derived(requestedStats(auditions.value));
  const now = new Date();
  const upcoming = $derived(sortByDate(auditions.value.filter((a) => a.status === "planned")));
  const archive = $derived(sortByDate(auditions.value.filter((a) => a.status !== "planned")).reverse());
  const active = $derived(activeAudition(auditions.value, app.settings?.activeAuditionId, now));

  async function create() {
    if (!orchestra.trim() || !date) return;
    const a = await createAudition(db, { orchestra, date, position: position.trim() || undefined, time: time || undefined });
    orchestra = ""; position = ""; time = ""; creating = false;
    navigate(`/probespiele/${a.id}`);
  }

  function countdown(a: Audition): string {
    const d = daysUntil(a.date, now);
    return d === 0 ? "heute" : d === 1 ? "morgen" : d > 1 ? `noch ${d} Tage` : d === -1 ? "gestern" : `vor ${-d} Tagen`;
  }
  const fmt = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" });
  const statusLabel = { planned: "geplant", done: "abgeschlossen", cancelled: "abgesagt" } as const;
</script>

{#if id}
  {#key id}<ProbespielDetail {id} />{/key}
{:else}
  <h1>Probespiele</h1>
  <p class="muted">Programm und Vorbereitung für anstehende Probespiele. Stellen sind normale Übungen und gelten für alle Termine.</p>

  <div class="actions"><button class="primary" onclick={() => (creating = !creating)}>+ Probespiel</button></div>

  {#if creating}
    <form class="card create" onsubmit={(e) => { e.preventDefault(); void create(); }}>
      <input bind:value={orchestra} placeholder="Orchester" aria-label="Orchester" />
      <input bind:value={position} placeholder="Position (z. B. 2. Trompete)" aria-label="Position" />
      <input type="date" bind:value={date} aria-label="Datum" />
      <input type="time" bind:value={time} aria-label="Uhrzeit" />
      <button class="primary" type="submit" disabled={!orchestra.trim() || !date}>Anlegen</button>
    </form>
  {/if}

  <WeekView limitMin={active?.dailyPlayLimitMin ?? 180} />

  <h2>Anstehend</h2>
  {#if auditions.loaded && !upcoming.length}
    <p class="muted">Noch kein Probespiel geplant.</p>
  {/if}
  <ul class="list">
    {#each upcoming as a (a.id)}
      <li>
        <a class="card item" href={`#/probespiele/${a.id}`}>
          <span class="info">
            <strong>{a.orchestra}{a.position ? ` · ${a.position}` : ""}</strong>
            <span class="muted">{fmt(a.date)}{a.time ? `, ${a.time} Uhr` : ""}{a.location ? ` · ${a.location}` : ""}</span>
          </span>
          <span class="right">
            {#if active?.id === a.id}<span class="badge">aktiv</span>{/if}
            <strong>{countdown(a)}</strong>
            {#if awaitingResult([a], now).length}<span class="badge warn">Ergebnis fehlt</span>{/if}
            <span class="muted small">{a.items.length} {a.items.length === 1 ? "Stelle" : "Stellen"}</span>
          </span>
        </a>
      </li>
    {/each}
  </ul>

  {#if archive.length}
    <h2>Archiv</h2>
    <ul class="list">
      {#each archive as a (a.id)}
        <li>
          <a class="card item" href={`#/probespiele/${a.id}`}>
            <span class="info"><strong>{a.orchestra}{a.position ? ` · ${a.position}` : ""}</strong><span class="muted">{fmt(a.date)}</span></span>
            <span class="right"><span class="muted">{a.result ? OUTCOME_LABEL[a.result.outcome] : statusLabel[a.status]}</span><span class="muted small">{a.items.length} Stellen</span></span>
          </a>
        </li>
      {/each}
    </ul>
  {/if}

  {#if requested.rows.length}
    <h2>Wie oft verlangt</h2>
    <div class="card" aria-label="Wie oft verlangt">
      <p class="muted small">Über {requested.auditions} {requested.auditions === 1 ? "Probespiel" : "Probespiele"} mit Ergebnis. Hilft beim Gewichten der nächsten Vorbereitung.</p>
      <ul class="req">
        {#each requested.rows as r (r.exerciseId)}
          <li><a href={`#/uebungen/${r.exerciseId}`}>{titleOf(r.exerciseId)}</a><span class="muted">{r.count}× von {r.of}</span></li>
        {/each}
      </ul>
    </div>
  {/if}
{/if}

<style>
  .req { list-style: none; margin: .3rem 0 0; padding: 0; display: grid; gap: .3rem; }
  .req li { display: flex; justify-content: space-between; gap: 1rem; }
  .badge.warn { background: var(--danger); }
  .actions { margin: 1rem 0; }
  .create { display: flex; gap: .6rem; flex-wrap: wrap; margin-bottom: 1rem; }
  .create input { flex: 1 1 160px; min-height: var(--tap); padding: 0 .7rem; border-radius: 10px; border: 1px solid var(--border); background: var(--bg); }
  .list { list-style: none; margin: 0; padding: 0; display: grid; gap: .5rem; }
  .item { display: flex; justify-content: space-between; align-items: center; gap: 1rem; text-decoration: none; color: inherit; min-height: 64px; }
  .info { display: grid; min-width: 0; }
  .right { display: grid; justify-items: end; }
  .small { font-size: .85rem; }
  .badge { background: var(--accent); color: var(--accent-text); border-radius: 999px; padding: 0 .6rem; font-size: .8rem; }
</style>
