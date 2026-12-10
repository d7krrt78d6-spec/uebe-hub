<script lang="ts">
  import { db } from "../db/db";
  import type { Category, Exercise, Session } from "../db/types";
  import { live } from "../lib/live.svelte";
  import { router, segments } from "../lib/router.svelte";
  import { addDays, isoWeek, minutesPerCategory, minutesPerDay, sessionsInWeek, startOfWeek, weekMinutes, weekOffMinutes } from "../lib/stats";
  import VerlaufDetail from "./VerlaufDetail.svelte";
  import { ACTIVITY_LABEL } from "../offinstrument/logic";

  const id = $derived(segments(router.path)[1]);

  const sessions = live<Session[]>(() => db.sessions.orderBy("startedAt").reverse().toArray(), []);
  const exercises = live<Exercise[]>(() => db.exercises.toArray(), []);
  const categories = live<Category[]>(() => db.categories.toArray(), []);

  let weekOffset = $state(0);
  const weekStart = $derived(addDays(startOfWeek(new Date()), weekOffset * 7));
  const days = $derived(minutesPerDay(sessions.value, weekStart));
  const cats = $derived(minutesPerCategory(sessions.value, exercises.value, categories.value, weekStart));
  const total = $derived(weekMinutes(sessions.value, weekStart));
  const count = $derived(sessionsInWeek(sessions.value, weekStart).length);
  const offDays = $derived(minutesPerDay(sessions.value, weekStart, true));
  const offTotal = $derived(weekOffMinutes(sessions.value, weekStart));
  const maxDay = $derived(Math.max(1, ...days.map((d, i) => d.minutes + offDays[i].minutes)));
  const maxCat = $derived(Math.max(1, ...cats.map((c) => c.minutes)));

  const dayName = (d: Date) => d.toLocaleDateString("de-DE", { weekday: "short" });
  const range = $derived(`${weekStart.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" })} – ${addDays(weekStart, 6).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" })}`);
  const fmtDate = (iso: string) =>
    new Date(iso).toLocaleString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const kind = (s: Session) => (s.kind === "simulation" ? "Simulation" : s.kind === "offInstrument" ? `Ohne Instrument${s.activity ? `: ${ACTIVITY_LABEL[s.activity]}` : ""}` : s.plannedMin === 0 ? "Einzelübung" : "Programm");
</script>

{#if id}
  {#key id}<VerlaufDetail {id} />{/key}
{:else}
  <h1>Verlauf</h1>

  <div class="weekhead">
    <button onclick={() => weekOffset--} aria-label="Vorherige Woche">‹</button>
    <div class="wk">
      <strong>KW {isoWeek(weekStart)}</strong>
      <span class="muted">{range}{weekOffset === 0 ? " · diese Woche" : ""}</span>
    </div>
    <button onclick={() => weekOffset++} disabled={weekOffset >= 0} aria-label="Nächste Woche">›</button>
  </div>

  <div class="card overview">
    <div class="sum"><strong>{total}</strong> Min. in {count} {count === 1 ? "Einheit" : "Einheiten"}</div>

    <h2>Minuten pro Tag</h2>
    <div class="days" role="list">
      {#each days as d, i (d.date.getTime())}
        <div class="day" role="listitem" aria-label={`${dayName(d.date)}: ${d.minutes} Minuten, ohne Instrument ${offDays[i].minutes}`}>
          <span class="val">{d.minutes + offDays[i].minutes || ""}</span>
          <span class="col">
            <span class="fill" style:height={`${(d.minutes / maxDay) * 100}%`}></span>
            <span class="fill off" style:height={`${(offDays[i].minutes / maxDay) * 100}%`}></span>
          </span>
          <span class="lbl">{dayName(d.date)}</span>
        </div>
      {/each}
    </div>

    {#if offTotal}<p class="muted small"><i class="swatch"></i>Ohne Instrument: {offTotal} Min. diese Woche (in der Summe oben nicht enthalten)</p>{/if}

    <h2>Minuten pro Kategorie</h2>
    {#if cats.length}
      <ul class="cats">
        {#each cats as c (c.id ?? "none")}
          <li>
            <span class="name">{c.name}</span>
            <span class="track"><span class="fill" style:width={`${(c.minutes / maxCat) * 100}%`} style:background={c.color}></span></span>
            <span class="min">{c.minutes}</span>
          </li>
        {/each}
      </ul>
      <p class="muted small">Nur Übungszeit, Pausen sind nicht eingerechnet. Zählt nach der Hauptkategorie.</p>
    {:else}
      <p class="muted">In dieser Woche gibt es keine Einheit.</p>
    {/if}
  </div>

  <h2>Einheiten</h2>
  {#if sessions.loaded && !sessions.value.length}
    <p class="muted">Noch keine Einheiten. Sobald du ein Programm geübt hast, erscheint es hier.</p>
  {:else}
    <ul class="list">
      {#each sessions.value as s (s.id)}
        <li>
          <a class="card row" href={`#/verlauf/${s.id}`}>
            <span class="info">
              <strong>{fmtDate(s.startedAt)}</strong>
              <span class="muted">{kind(s)} · {s.entries.filter((e) => e.done).length} von {s.entries.length} Übungen erledigt</span>
            </span>
            <span class="right">
              {#if s.rating}<span class="stars" aria-label={`${s.rating} von 5`}>{"★".repeat(s.rating)}</span>{/if}
              <strong>{s.actualMin} Min.</strong>
              {#if s.plannedMin}<span class="muted small">von {s.plannedMin}</span>{/if}
            </span>
          </a>
        </li>
      {/each}
    </ul>
  {/if}
{/if}

<style>
  .weekhead { display: flex; align-items: center; justify-content: space-between; gap: 1rem; margin: .8rem 0; }
  .wk { display: grid; text-align: center; }
  .overview { display: grid; gap: .2rem; }
  .overview h2 { margin: 1rem 0 .4rem; font-size: 1rem; color: var(--text-muted); font-weight: 600; }
  .sum { font-size: 1.1rem; }
  .sum strong { font-size: 2rem; }
  .days { display: grid; grid-template-columns: repeat(7, 1fr); gap: .5rem; height: 150px; }
  .day { display: grid; grid-template-rows: 1.2rem 1fr 1.2rem; text-align: center; font-size: .85rem; min-width: 0; }
  .col { display: flex; flex-direction: column-reverse; align-items: stretch; background: var(--surface-2); border-radius: 6px; overflow: hidden; }
  .col .fill.off { background: #8e6bd8; }
  .swatch { display: inline-block; width: 10px; height: 10px; border-radius: 50%; background: #8e6bd8; margin-right: .4rem; }
  .col .fill { display: block; width: 100%; background: var(--accent); min-height: 0; }
  .val { font-variant-numeric: tabular-nums; }
  .lbl { color: var(--text-muted); }
  .cats { list-style: none; margin: 0; padding: 0; display: grid; gap: .5rem; }
  .cats li { display: grid; grid-template-columns: minmax(90px, 30%) 1fr 2.5rem; align-items: center; gap: .6rem; }
  .cats .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .track { height: 14px; background: var(--surface-2); border-radius: 7px; overflow: hidden; }
  .track .fill { display: block; height: 100%; border-radius: 7px; }
  .min { text-align: right; font-variant-numeric: tabular-nums; }
  .small { font-size: .85rem; }
  .list { list-style: none; margin: 0; padding: 0; display: grid; gap: .5rem; }
  .row { display: flex; justify-content: space-between; align-items: center; gap: 1rem; text-decoration: none; color: inherit; min-height: 60px; }
  .info { display: grid; }
  .right { display: grid; justify-items: end; }
  .stars { color: #d9a321; letter-spacing: .1em; font-size: .9rem; }
</style>
