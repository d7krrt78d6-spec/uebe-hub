<script lang="ts">
  import { db } from "../db/db";
  import { addDaysIso, dayAvailability, rulesFromSettings } from "../calendar/availability";
  import type { CalendarBlock, CalendarSource } from "../db/types";
  import { isoDate } from "../db/auditions";
  import { app } from "../lib/app.svelte";
  import { live } from "../lib/live.svelte";

  let { limitMin = 180 }: { limitMin?: number } = $props();

  const calendars = live<CalendarSource[]>(() => db.calendars.toArray(), []);
  const blocks = live<CalendarBlock[]>(() => db.calendarBlocks.toArray(), []);
  const rules = $derived(rulesFromSettings(app.settings));
  const today = isoDate(new Date());
  const days = $derived(
    Array.from({ length: 7 }, (_, i) => {
      const date = addDaysIso(today, i);
      const a = dayAvailability(date, blocks.value, calendars.value, rules, limitMin, i === 0 ? Date.now() : undefined);
      return { date, a };
    }),
  );
  const name = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" });
  // minutes -> percentage of the practice window
  const pct = (min: number, a: { windowMin: number }) => (a.windowMin ? Math.min(100, (min / a.windowMin) * 100) : 0);
</script>

{#if calendars.value.length}
  <section class="card" aria-label="Wochenübersicht">
    <strong>Die nächsten 7 Tage</strong>
    <span class="muted small">Information, keine Planung. Frei = Übefenster ohne Termine und Puffer.</span>
    <ul>
      {#each days as { date, a } (date)}
        <li aria-label={`${name(date)}: ${a.freeMin} Minuten frei, empfohlen ${a.recommendedMin}`}>
          <span class="d">{name(date)}</span>
          <span class="bar" role="img" aria-label="Balken: frei, Puffer, Dienst">
            <span class="free" style:width={`${pct(a.freeMin, a)}%`}></span>
            <span class="buf" style:width={`${pct(a.bufferMin, a)}%`}></span>
            <span class="duty" style:width={`${pct(Math.max(0, a.windowMin - a.freeMin - a.bufferMin), a)}%`}></span>
          </span>
          <span class="t">{a.blocked ? "gesperrt" : `${a.freeMin} Min. frei`}{a.dutyMin ? ` · Dienst ${a.dutyMin}` : ""} · empf. {a.recommendedMin}</span>
        </li>
      {/each}
    </ul>
    <span class="legend small"><i class="free"></i>frei <i class="buf"></i>Puffer <i class="duty"></i>Dienst</span>
  </section>
{/if}

<style>
  ul { list-style: none; margin: .5rem 0; padding: 0; display: grid; gap: .35rem; }
  li { display: grid; grid-template-columns: 6.5rem 1fr; gap: .2rem .6rem; align-items: center; }
  .d { font-variant-numeric: tabular-nums; }
  .bar { display: flex; height: 14px; border-radius: 7px; overflow: hidden; background: var(--surface-2); }
  .t { grid-column: 2; font-size: .85rem; color: var(--text-muted); }
  .free { background: #2e9d57; }
  .buf { background: #e0a21f; }
  .duty { background: #d84a3c; }
  .small { font-size: .85rem; display: block; }
  .legend i { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin: 0 .25rem 0 .6rem; }
</style>
