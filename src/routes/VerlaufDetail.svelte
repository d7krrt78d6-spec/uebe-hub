<script lang="ts">
  import { db } from "../db/db";
  import { deleteSession } from "../db/sessions";
  import type { Exercise, Program, Session } from "../db/types";
  import { live } from "../lib/live.svelte";
  import { navigate } from "../lib/router.svelte";
  import { ACTIVITY_LABEL } from "../offinstrument/logic";

  let { id }: { id: string } = $props();

  // svelte-ignore state_referenced_locally
  const session = live<Session | undefined>(() => db.sessions.get(id), undefined);
  const exercises = live<Exercise[]>(() => db.exercises.toArray(), []);
  const programs = live<Program[]>(() => db.programs.filter((p) => p.saved).toArray(), []);

  const s = $derived(session.value);
  const exById = $derived(new Map(exercises.value.map((e) => [e.id, e])));
  const template = $derived(s?.programId ? programs.value.find((p) => p.id === s.programId) : undefined);

  const fmt = (iso: string) =>
    new Date(iso).toLocaleString("de-DE", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

  async function remove() {
    if (!s || !confirm("Diese Einheit löschen? Zähler und „zuletzt geübt“ der Übungen werden neu berechnet.")) return;
    await deleteSession(db, id);
    navigate("/verlauf");
  }
</script>

<p><a href="#/verlauf">‹ Verlauf</a></p>

{#if session.loaded && !s}
  <h1>Einheit nicht gefunden</h1>
{:else if s}
  <h1>{fmt(s.startedAt)}</h1>
  <p class="muted">
    {s.kind === "simulation" ? "Probespiel-Simulation" : s.kind === "offInstrument" ? `Ohne Instrument${s.activity ? `: ${ACTIVITY_LABEL[s.activity]}` : ""}` : s.plannedMin === 0 ? "Einzelübung" : template?.name ? `Vorlage „${template.name}“` : "Programm"}
    · {s.actualMin} Min.{s.plannedMin ? ` (geplant ${s.plannedMin})` : ""}
  </p>
  {#if s.rating}<p class="stars" aria-label={`Bewertung ${s.rating} von 5`}>{"★".repeat(s.rating)}{"☆".repeat(5 - s.rating)}</p>{/if}
  {#if s.note}<p class="card pre">{s.note}</p>{/if}

  <h2>Übungen</h2>
  {#if s.entries.length}
    <ul class="entries">
      {#each s.entries as e, i (i)}
        {@const ex = exById.get(e.exerciseId)}
        <li class="card" class:notdone={!e.done}>
          <div class="head">
            <span>
              {e.done ? "✓" : "–"}
              {#if ex}<a href={`#/uebungen/${ex.id}`}>{ex.title}</a>{:else}<span class="muted">(Übung gelöscht)</span>{/if}
            </span>
            <span class="muted">
              {#if e.result}{e.result === "clean" ? "sauber" : e.result === "shaky" ? "wackelig" : "daneben"}{:else}{e.actualMin} von {e.plannedMin} Min.{/if}{e.tempo ? ` · ${e.tempo} BPM` : ""}
            </span>
          </div>
          {#if e.note}<p class="muted note">{e.note}</p>{/if}
        </li>
      {/each}
    </ul>
  {:else}
    <p class="muted">Diese Einheit enthält keine Übungen.</p>
  {/if}

  <div class="actions"><button class="danger" onclick={remove}>Einheit löschen</button></div>
{/if}

<style>
  .stars { color: #d9a321; font-size: 1.3rem; margin: .2rem 0; }
  .pre { white-space: pre-wrap; }
  .entries { list-style: none; margin: 0; padding: 0; display: grid; gap: .5rem; }
  .head { display: flex; justify-content: space-between; gap: 1rem; flex-wrap: wrap; }
  .notdone { opacity: .7; }
  .note { margin: .3rem 0 0; }
  .actions { margin-top: 1.5rem; }
</style>
