<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { db } from "../db/db";
  import type { Audition, Exercise, Session } from "../db/types";
  import ScoreViewer from "../components/ScoreViewer.svelte";
  import { nowIso, uuid } from "../lib/id";
  import { app } from "../lib/app.svelte";
  import { live } from "../lib/live.svelte";
  import { navigate, router } from "../lib/router.svelte";
  import { formatClock } from "../practice/engine";
  import { signal, unlockAudio } from "../practice/signal";
  import { keepAwake } from "../practice/wakelock";
  import {
    ACTIVITIES, ACTIVITY_LABEL, COUNTDOWNS, buildOffSession, createOff, dayBudgets, elapsedMs, finishOff, isRunning, limitsOf, pauseOff, remainingMs,
    restoreOff, resumeOff, shouldAlertOff, suggestPieces, type OffActivity, type OffState,
  } from "../offinstrument/logic";

  const KEY = "uebe-hub.offinstrument";
  const auditionId = $derived(router.query.get("audition") ?? undefined);
  const startEx = $derived(router.query.get("ex") ?? undefined);

  const exercises = live<Exercise[]>(() => db.exercises.toArray(), []);
  const sessions = live<Session[]>(() => db.sessions.toArray(), []);
  const auditions = live<Audition[]>(() => db.auditions.toArray(), []);
  const audition = $derived(auditions.value.find((a) => a.id === auditionId));
  const exById = $derived(new Map(exercises.value.map((e) => [e.id, e])));
  const limits = $derived(limitsOf(audition ?? auditions.value.filter((a) => a.status === "planned").sort((x, y) => x.date.localeCompare(y.date))[0]));
  const budgets = $derived(dayBudgets(sessions.value, new Date()));

  function load(): OffState | undefined {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as { state: OffState; seen: number } | null;
      return raw?.state?.v === 1 ? restoreOff(raw.state, raw.seen) : undefined;
    } catch { return undefined; }
  }
  // raw: stored as JSON, all updates replace the object
  let st = $state.raw<OffState | undefined>(load());
  let now = $state(Date.now());
  let note = $state("");
  let saving = $state(false);
  let activity = $state<OffActivity>("study");
  let mode = $state<"stopwatch" | "countdown">("countdown");
  let targetMin = $state(15);
  let chosen = $state<string[]>([]);
  let initDone = false;
  let viewing = $state<string | undefined>(undefined);

  const set = (s: OffState | undefined) => {
    st = s;
    if (s) localStorage.setItem(KEY, JSON.stringify({ state: s, seen: Date.now() }));
    else localStorage.removeItem(KEY);
  };

  const suggestion = $derived(
    audition ? suggestPieces(audition.items, exById, new Date(), budgets.playedMin >= limits.play) : [],
  );
  // preselect: the piece we came from, otherwise the suggestion
  $effect(() => {
    if (initDone || !exercises.loaded || !sessions.loaded) return;
    initDone = true;
    chosen = startEx ? [startEx] : [...suggestion];
  });

  /** Pieces to choose from: the programme of the audition, otherwise the piece we came from. */
  const choices = $derived(
    audition ? audition.items.map((it) => exById.get(it.exerciseId)).filter((e): e is Exercise => !!e)
      : startEx && exById.get(startEx) ? [exById.get(startEx)!] : [],
  );
  const toggle = (id: string) => (chosen = chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);

  let timer: ReturnType<typeof setInterval> | undefined;
  let release = () => {};
  onMount(() => {
    release = keepAwake();
    timer = setInterval(() => {
      now = Date.now();
      if (!st) return;
      if (shouldAlertOff(st, now)) {
        signal({ sound: app.settings?.soundEnabled ?? true, vibration: app.settings?.vibrationEnabled ?? true });
        set({ ...st, alerted: true });
      } else if (isRunning(st)) localStorage.setItem(KEY, JSON.stringify({ state: st, seen: now }));
    }, 500);
  });
  onDestroy(() => { clearInterval(timer); release(); });

  function start() {
    unlockAudio();
    set(createOff({ id: uuid(), auditionId: audition?.id, activity, exerciseIds: chosen, mode, targetMin, now: Date.now() }));
    viewing = chosen[0];
  }
  const finish = () => set(finishOff(st!, Date.now()));
  function discard() {
    if (!confirm("Nichts speichern und abbrechen?")) return;
    set(undefined);
    note = "";
  }
  async function save() {
    if (!st || saving) return;
    saving = true;
    await db.sessions.add(buildOffSession(st, note, { id: uuid(), nowIso: nowIso() }));
    const back = st.auditionId ? `/probespiele/${st.auditionId}` : "/";
    set(undefined);
    note = "";
    navigate(back);
  }

  const elapsed = $derived(st ? elapsedMs(st, now) : 0);
  const clockMs = $derived(st ? (st.mode === "countdown" ? remainingMs(st, now) : elapsed) : 0);
  const ended = $derived(st?.endedAt !== undefined);
  const view = $derived(viewing ? exById.get(viewing) : undefined);
  const budgetText = $derived(`Ohne Instrument heute: ${budgets.offMin} von ${limits.off} Min. · Gespielt: ${budgets.playedMin} von ${limits.play} Min.`);
</script>

{#if !st}
  <p><a href={audition ? `#/probespiele/${audition.id}` : "#/"}>‹ Zurück</a></p>
  <h1>Ohne Instrument</h1>
  <p class="muted">Partitur studieren, Aufnahmen hören, im Kopf durchspielen. Die Zeit zählt zu einem eigenen Tagesbudget.</p>
  <p class="budget" role="status">{budgetText}</p>

  <form class="card setup" onsubmit={(e) => { e.preventDefault(); start(); }}>
    <fieldset>
      <legend>Tätigkeit</legend>
      <div class="chips">
        {#each ACTIVITIES as a (a)}
          <button type="button" class="chip" class:on={activity === a} aria-pressed={activity === a} onclick={() => (activity = a)}>{ACTIVITY_LABEL[a]}</button>
        {/each}
      </div>
    </fieldset>

    <fieldset>
      <legend>Zeit</legend>
      <div class="chips">
        <button type="button" class="chip" class:on={mode === "stopwatch"} aria-pressed={mode === "stopwatch"} onclick={() => (mode = "stopwatch")}>Stoppuhr</button>
        {#each COUNTDOWNS as m (m)}
          <button type="button" class="chip" class:on={mode === "countdown" && targetMin === m} aria-pressed={mode === "countdown" && targetMin === m} onclick={() => { mode = "countdown"; targetMin = m; }}>{m} Min.</button>
        {/each}
      </div>
    </fieldset>

    {#if choices.length}
      <fieldset>
        <legend>Stellen{audition ? "" : ""}</legend>
        {#if audition && suggestion.length}<p class="muted small">Vorschlag: zuletzt gespielte Stellen mit Stand „unsicher“ oder „sicher“{budgets.playedMin >= limits.play ? " und Stellen, die heute wegen des Limits nicht mehr drankommen" : ""}.</p>{/if}
        {#each choices as e (e.id)}
          <label class="check">
            <input type="checkbox" checked={chosen.includes(e.id)} onchange={() => toggle(e.id)} />
            {e.title}{suggestion.includes(e.id) ? " · Vorschlag" : ""}
          </label>
        {/each}
      </fieldset>
    {:else}
      <p class="muted small">Ohne Probespiel gibt es keine Stellenauswahl. Starte aus einem Probespiel oder aus einer Stelle heraus, wenn du Noten und Links sehen möchtest.</p>
    {/if}
    <button class="primary" type="submit">Starten</button>
  </form>

{:else}
  <div class="run">
    <p class="label">{ACTIVITY_LABEL[st.activity]}{ended ? " · beendet" : ""}</p>
    <p class="clock" class:over={st.mode === "countdown" && clockMs < 0} aria-live="off">{formatClock(clockMs)}</p>
    {#if st.mode === "countdown" && clockMs < 0 && !ended}<p class="muted">Zeit ist um. Du kannst weitermachen oder beenden.</p>{/if}
    <p class="muted small">{budgetText}</p>

    {#if !ended}
      <div class="row">
        {#if isRunning(st)}<button onclick={() => set(pauseOff(st!, Date.now()))}>Pause</button>
        {:else}<button class="primary" onclick={() => set(resumeOff(st!, Date.now()))}>Weiter</button>{/if}
        <button class="primary" onclick={finish}>Fertig</button>
        <button onclick={discard}>Abbrechen</button>
      </div>
    {/if}

    {#if st.exerciseIds.length}
      <div class="chips" role="tablist" aria-label="Stellen">
        {#each st.exerciseIds as id (id)}
          <button class="chip" class:on={viewing === id} aria-pressed={viewing === id} onclick={() => (viewing = viewing === id ? undefined : id)}>{exById.get(id)?.title ?? "(gelöscht)"}</button>
        {/each}
      </div>
    {/if}

    {#if view}
      {#if view.links?.length}
        <ul class="links" aria-label="Aufnahmen">
          {#each view.links as l (l.url)}
            <li><a href={l.url} target="_blank" rel="noopener noreferrer">♪ {l.title}</a></li>
          {/each}
        </ul>
      {/if}
      {#if view.pageRefs.length}
        <div class="score">{#key view.id}<ScoreViewer refs={view.pageRefs} title={view.title} allowFill={false} layers={view.visibleLayers} />{/key}</div>
      {:else}<p class="muted">Keine Noten verknüpft.</p>{/if}
    {/if}

    {#if ended}
      <label class="notebox">Kurze Notiz (optional)
        <textarea rows="3" bind:value={note} placeholder="Was ist dir aufgefallen?"></textarea>
      </label>
      <div class="row">
        <button class="primary" disabled={saving} onclick={save}>Speichern</button>
        <button onclick={discard}>Verwerfen</button>
      </div>
    {/if}
  </div>
{/if}

<style>
  .budget { margin: .4rem 0 1rem; font-weight: 600; }
  .setup { display: grid; gap: 1rem; max-width: 640px; }
  fieldset { border: 1px solid var(--border); border-radius: 10px; display: grid; gap: .3rem; }
  .chips { display: flex; flex-wrap: wrap; gap: .5rem; }
  .chip { border-radius: 999px; border: 2px solid var(--accent); background: transparent; }
  .chip.on { background: var(--accent); color: var(--accent-text); }
  .check { display: flex; align-items: center; gap: .6rem; min-height: var(--tap); }
  .small { font-size: .85rem; margin: 0; }
  .run { display: grid; gap: .6rem; justify-items: center; text-align: center; }
  .label { text-transform: uppercase; letter-spacing: .08em; font-size: .85rem; color: var(--text-muted); margin: 0; }
  .clock { font-size: 4.5rem; font-variant-numeric: tabular-nums; font-weight: 700; margin: 0; }
  .clock.over { color: var(--danger); }
  .row { display: flex; gap: .6rem; flex-wrap: wrap; justify-content: center; }
  .links { list-style: none; margin: 0; padding: 0; display: flex; gap: .8rem; flex-wrap: wrap; justify-content: center; }
  .score { width: 100%; text-align: left; }
  .notebox { display: grid; gap: .3rem; width: 100%; max-width: 520px; text-align: left; }
</style>
