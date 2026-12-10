<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { db } from "../db/db";
  import { clearPractice, finishPractice, loadPractice, savePractice } from "../db/practice";
  import type { Category, Exercise, Page, Source } from "../db/types";
  import MetronomePanel from "../components/MetronomePanel.svelte";
  import ReadinessPicker from "../components/ReadinessPicker.svelte";
  import { exercisesInAuditions, setReadiness } from "../db/auditions";
  import type { Readiness } from "../auditions/readiness";
  import ScoreViewer from "../components/ScoreViewer.svelte";
  import { defaultMetronome } from "../metronome/schedule";
  import type { MetronomeSettings } from "../db/types";
  import { app } from "../lib/app.svelte";
  import { live } from "../lib/live.svelte";
  import { navigate } from "../lib/router.svelte";
  import { PHASE_LABEL } from "../generator/budget";
  import {
    addMinute, advance, currentStep, elapsedMs, finishEarly, formatClock, inTransition, isPaused, isRunning, isStopwatch,
    markAlerted, plannedMs, remainingMs, restore, shouldAlert, skipTransition, summary, tick, togglePause, totalElapsedMs,
    totalPlannedMin, touch, type PracticeState,
  } from "../practice/engine";
  import { signal, unlockAudio } from "../practice/signal";
  import { RUN_ID } from "../practice/start";
  import { keepAwake } from "../practice/wakelock";

  const exercises = live<Exercise[]>(() => db.exercises.toArray(), []);
  const categories = live<Category[]>(() => db.categories.toArray(), []);
  const sources = live<Source[]>(() => db.sources.toArray(), []);
  const pageIndex = live<Map<string, number>>(async () => {
    const m = new Map<string, number>();
    await db.pages.each((p: Page) => m.set(p.id, p.index));
    return m;
  }, new Map());

  // raw: the state is written to IndexedDB, which cannot clone Svelte proxies; every change replaces the object.
  let st = $state.raw<PracticeState | null>(null);
  let loaded = $state(false);
  let now = $state(Date.now());
  let panelOpen = $state(true);
  let upcomingOpen = $state(false);
  let tempoInput = $state<number | undefined>();
  let noteInput = $state("");
  let confirmEnd = $state(false);
  let rating = $state<1 | 2 | 3 | 4 | 5 | 0>(0);
  let sessionNote = $state("");
  let saving = $state(false);
  let resumed = $state(false);
  let metro: MetronomePanel | undefined = $state();
  let reachedBpm = $state<number | undefined>();
  let readinessInput = $state<Readiness | undefined>();
  const inAuditions = live<Set<string>>(() => exercisesInAuditions(db), new Set());

  function persist(next: PracticeState) {
    st = touch(next, Date.now());
    void savePractice(db, st);
  }

  onMount(() => {
    void (async () => {
      const stored = await loadPractice(db);
      if (stored) {
        const r = restore(stored, RUN_ID);
        resumed = r !== stored && !r.finished;
        st = r;
        if (r !== stored) await savePractice(db, r);
      }
      loaded = true;
    })();

    const clock = setInterval(() => {
      now = Date.now();
      if (st) {
        const t = tick(st, now);
        if (t !== st) persist(t);
      }
    }, 250);
    // Heartbeat so a killed app can be resumed with (almost) the right time.
    const beat = setInterval(() => { if (st && isRunning(st)) persist(st); }, 10_000);
    const onVisible = () => { now = Date.now(); };
    document.addEventListener("visibilitychange", onVisible);
    const release = keepAwake();
    return () => {
      clearInterval(clock); clearInterval(beat);
      document.removeEventListener("visibilitychange", onVisible);
      release();
    };
  });
  onDestroy(() => { if (st && !st.finished) void savePractice(db, touch(st, Date.now())); });

  // --- derived view data ------------------------------------------------------
  const exById = $derived(new Map(exercises.value.map((e) => [e.id, e])));
  const catById = $derived(new Map(categories.value.map((c) => [c.id, c])));
  const step = $derived(st ? currentStep(st) : undefined);
  /** The instrument differs from the previous piece with an instrument (or this is the first one). */
  const instrumentChange = $derived.by(() => {
    if (!st || !step?.instrument) return false;
    const before = st.steps.slice(0, st.index).reverse().find((s) => s.kind === "exercise" && s.instrument);
    return !!before && before.instrument !== step.instrument;
  });
  const ex = $derived(step?.exerciseId ? exById.get(step.exerciseId) : undefined);
  const stopwatch = $derived(st ? isStopwatch(st) : false);
  const elapsed = $derived(st ? elapsedMs(st, now) : 0);
  const remaining = $derived(st ? remainingMs(st, now) : 0);
  const overtime = $derived(!stopwatch && remaining < 0);
  const clockMs = $derived(stopwatch ? elapsed : remaining);
  const stepPct = $derived(st && !stopwatch && plannedMs(st) > 0 ? Math.min(100, (elapsed / plannedMs(st)) * 100) : 0);
  const planned = $derived(st ? totalPlannedMin(st) : 0);
  const doneMin = $derived(st ? totalElapsedMs(st, now) / 60_000 : 0);
  const totalPct = $derived(planned > 0 ? Math.min(100, (doneMin / planned) * 100) : 0);
  const paused = $derived(st ? isPaused(st) : false);
  const transition = $derived(st ? inTransition(st) : false);
  const transLeft = $derived(st?.transitionUntil ? Math.max(0, Math.ceil((st.transitionUntil - now) / 1000)) : 0);
  const upcoming = $derived(st ? st.steps.slice(st.index + 1) : []);
  const nextExercise = $derived.by(() => {
    const n = st?.steps[st.index + 1];
    return n?.exerciseId ? exById.get(n.exerciseId) : undefined;
  });
  const isLast = $derived(st ? st.index >= st.steps.length - 1 : false);
  const sum = $derived(st?.finished ? summary(st) : undefined);

  function exTitle(id?: string) { return (id && exById.get(id)?.title) ?? "(Übung gelöscht)"; }
  function exSub(e?: Exercise): string {
    if (!e) return "";
    const src = e.sourceId ? sources.value.find((s) => s.id === e.sourceId)?.title : undefined;
    const ref = e.pageRefs[0];
    const idx = ref ? pageIndex.value.get(ref.pageId) : undefined;
    return [catById.get(e.categoryIds[0])?.name, src, idx !== undefined ? `S. ${idx + 1}` : undefined].filter(Boolean).join(" · ");
  }

  // New step: reset the optional tempo/note fields.
  let lastIndex = -1;
  $effect(() => {
    const i = st?.index;
    if (i !== undefined && i !== lastIndex) {
      lastIndex = i;
      tempoInput = undefined;
      noteInput = "";
      reachedBpm = undefined;
      readinessInput = undefined;
    }
  });

  // End-of-step signal, once per step; the timer then keeps running into the minus.
  $effect(() => {
    if (st && shouldAlert(st, now)) {
      signal({ sound: app.settings?.soundEnabled ?? true, vibration: app.settings?.vibrationEnabled ?? true });
      persist(markAlerted(st));
    }
  });

  // --- actions -----------------------------------------------------------------
  function finishStep(done: boolean) {
    if (!st) return;
    // optional: the readiness chosen for an audition piece is stored with "Fertig" (not when skipping)
    if (done && ex && readinessInput && readinessInput !== ex.readiness) void setReadiness(db, ex.id, readinessInput);
    persist(advance(st, Date.now(), { done, tempo: tempoInput, note: noteInput }));
  }
  const showReadiness = $derived(!!ex && (inAuditions.value.has(ex.id) || !!ex.readiness || !!ex.composer || !!ex.work));
  const toggle = () => { resumed = false; if (st) persist(togglePause(st, Date.now())); };
  const plusMinute = () => st && persist(addMinute(st, Date.now()));
  const startNow = () => st && persist(skipTransition(st, Date.now()));

  const metroInitial = $derived<MetronomeSettings>(
    ex?.metronome ?? { ...defaultMetronome(ex?.tempoCurrent ?? ex?.tempoTarget ?? 80), sound: app.settings?.metronomeSound ?? "click" },
  );
  async function saveMetronome(sets: MetronomeSettings) {
    if (ex) await db.exercises.update(ex.id, { metronome: sets });
  }

  function bumpTempo(delta: number) {
    const base = tempoInput ?? ex?.tempoCurrent ?? ex?.tempoTarget ?? 60;
    tempoInput = Math.max(20, base + delta);
  }

  async function saveAndLeave() {
    if (!st) return;
    saving = true;
    try {
      await finishPractice(db, st, { rating: rating || undefined, note: sessionNote });
      navigate("/");
    } finally { saving = false; }
  }

  async function discard() {
    if (!confirm("Diese Einheit wirklich verwerfen? Der bisherige Stand geht verloren.")) return;
    await clearPractice(db);
    navigate("/");
  }

  function endEarly(save: boolean) {
    confirmEnd = false;
    if (!st) return;
    if (save) persist(finishEarly(st, Date.now()));
    else void discard();
  }

  function onKey(e: KeyboardEvent) {
    const t = e.target as HTMLElement | null;
    if (t && /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(t.tagName)) return;
    if (!st || st.finished || transition) return;
    if (e.key === "m" || e.key === "M") {
      if (step?.kind === "exercise") { e.preventDefault(); void metro?.toggle(); }
    } else if (e.key === " ") {
      e.preventDefault();
      if (app.settings?.metronomeSpaceKey === "metronome" && step?.kind === "exercise") void metro?.toggle();
      else toggle();
    }
  }
</script>

<svelte:window onkeydown={onKey} />

<div class="practice" onpointerdown={unlockAudio} role="presentation">
  {#if !loaded}
    <p class="muted pad">Lade …</p>

  {:else if !st}
    <div class="center">
      <h1>Keine laufende Einheit</h1>
      <p class="muted">Starte ein Programm oder eine einzelne Übung.</p>
      <a class="btn" href="#/">Zur Startseite</a>
    </div>

  {:else if st.finished && sum}
    <div class="center summary">
      <h1>Einheit beendet</h1>
      <div class="card stats">
        <div><strong>{Math.round(sum.actualMs / 60_000)}</strong><span>Min. geübt{sum.plannedMin ? ` (geplant ${sum.plannedMin})` : ""}</span></div>
        <div><strong>{sum.exercisesDone} / {sum.exercisesTotal}</strong><span>Übungen erledigt</span></div>
      </div>
      <ul class="results">
        {#each st.steps as s, i (i)}
          {#if s.kind === "exercise"}
            {@const r = st.results[i]}
            <li class:skipped={!r?.done}>
              <span>{r?.done ? "✓" : "–"} {exTitle(s.exerciseId)}</span>
              <span class="muted">{r ? Math.round(r.actualMs / 60_000) : 0} Min.{r?.tempo ? ` · ${r.tempo} BPM` : ""}</span>
            </li>
          {/if}
        {/each}
      </ul>
      <div class="stars" role="group" aria-label="Wie fühlte sich die Einheit an?">
        {#each [1, 2, 3, 4, 5] as n (n)}
          <button class:on={rating >= n} aria-pressed={rating >= n} aria-label={`${n} von 5`} onclick={() => (rating = rating === n ? 0 : (n as 1 | 2 | 3 | 4 | 5))}>★</button>
        {/each}
      </div>
      <textarea rows="3" placeholder="Notiz zur Einheit (optional)" bind:value={sessionNote}></textarea>
      <div class="row">
        <button class="danger" onclick={discard}>Verwerfen</button>
        <button class="primary big" disabled={saving} onclick={saveAndLeave}>Speichern</button>
      </div>
    </div>

  {:else}
    <section class="notes">
      {#if resumed}
        <div class="banner">Einheit fortgesetzt. Der Timer steht, tippe auf „Weiter“, wenn du bereit bist.</div>
      {/if}

      {#if step?.kind === "pause"}
        <div class="pausebox">
          <p class="label">Pause – Ansatz entspannen</p>
          <p class="bigclock" class:over={overtime} aria-live="off">{formatClock(clockMs)}</p>
          {#if nextExercise}<p class="muted">Danach: {nextExercise.title}</p>{/if}
        </div>
      {:else if ex && ex.pageRefs.length}
        {#key st.index}<ScoreViewer refs={ex.pageRefs} title={ex.title} allowFill={false} layers={ex.visibleLayers} />{/key}
      {:else}
        <div class="pausebox">
          <p class="label">{step?.exerciseId ? exTitle(step.exerciseId) : ""}</p>
          <p class="muted">Keine Noten verknüpft.</p>
          {#if ex?.instructions}<p class="instr">{ex.instructions}</p>{/if}
        </div>
      {/if}

      {#if transition}
        <div class="transition" role="status">
          <p class="muted">Nächste Übung in</p>
          <p class="bigclock">{transLeft}</p>
          <p><strong>{exTitle(step?.exerciseId)}</strong></p>
          <button class="primary big" onclick={startNow}>Jetzt starten</button>
        </div>
      {/if}
    </section>

    <aside class="panel" class:collapsed={!panelOpen}>
      <div class="compact">
        <span class="ctitle">{step?.kind === "pause" ? "Pause" : exTitle(step?.exerciseId)}</span>
        <span class="cclock" class:over={overtime}>{formatClock(clockMs)}</span>
        <button class="primary" onclick={() => finishStep(true)} disabled={transition}>Fertig</button>
        <button onclick={() => (panelOpen = true)} aria-label="Panel ausklappen">▲</button>
      </div>

      <div class="full">
        <div class="top">
          <span class="muted">{stopwatch ? "Stoppuhr" : `Schritt ${st.index + 1} / ${st.steps.length}`}</span>
          <span class="topbtns">
            <button class="fold" onclick={() => (panelOpen = false)} aria-label="Panel einklappen">▼</button>
            <button onclick={() => (confirmEnd = true)}>Beenden</button>
          </span>
        </div>

        <h2 class="title">{step?.kind === "pause" ? "Pause – Ansatz entspannen" : exTitle(step?.exerciseId)}</h2>
        {#if ex}
          <p class="muted sub">{exSub(ex)}{step?.phase ? ` · ${PHASE_LABEL[step.phase]}` : ""}</p>
          {#if step?.instrument}
            <p class="instr" class:change={instrumentChange}>{instrumentChange ? "Wechsel auf " : "Instrument: "}{step.instrument}</p>
          {/if}
          {#if ex.tempoTarget || ex.tempoCurrent}
            <p class="tempo">Tempo: aktuell <strong>{ex.tempoCurrent ?? "–"}</strong> · Ziel <strong>{ex.tempoTarget ?? "–"}</strong> BPM</p>
          {/if}
          {#if ex.instructions && ex.pageRefs.length}<p class="instr">{ex.instructions}</p>{/if}
        {/if}

        <div class="timer">
          <div class="clock" class:over={overtime} class:paused>{formatClock(clockMs)}</div>
          {#if overtime}<p class="over-note">Zeit ist um. Tippe auf „Fertig“, wenn du weitermachen willst.</p>{/if}
          {#if paused}<p class="muted">Pausiert</p>{/if}
          {#if !stopwatch}
            <div class="bar" aria-hidden="true"><span style:width={`${stepPct}%`}></span></div>
          {/if}
        </div>

        <div class="controls">
          <button class="big" onclick={toggle} disabled={transition}>{paused ? "Weiter" : "Pause"}</button>
          <button class="big primary" onclick={() => finishStep(true)} disabled={transition}>{isLast ? "Fertig & Ende" : "Fertig"}</button>
          {#if !stopwatch}
            <button onclick={() => finishStep(false)} disabled={transition || isLast}>Überspringen</button>
            <button onclick={plusMinute} disabled={transition}>+1 Min.</button>
          {/if}
        </div>

        {#if step?.kind === "exercise"}
          <div class="quick">
            <div class="tempoctl" role="group" aria-label="Erreichtes Tempo">
              <span class="muted">Tempo</span>
              <button onclick={() => bumpTempo(-4)} aria-label="Tempo −4">−</button>
              <span class="tval">{tempoInput ?? "–"}</span>
              <button onclick={() => bumpTempo(4)} aria-label="Tempo +4">+</button>
            </div>
            <input type="text" placeholder="Notiz (optional)" aria-label="Notiz zur Übung" bind:value={noteInput} />
            {#if showReadiness && ex}
              <div class="rd"><span class="muted">Stand</span>
                <ReadinessPicker value={readinessInput ?? ex.readiness} names={app.settings?.readinessNames ?? []} compact onpick={(l) => (readinessInput = l)} label="Probespiel-Stand" />
              </div>
            {/if}
          </div>
        {/if}

        {#if step?.kind === "exercise" && exercises.loaded}
          {#key st.index}
            <MetronomePanel bind:this={metro} initial={metroInitial} onsave={saveMetronome} onreached={(b) => (reachedBpm = b)} accentColor={catById.get(ex?.categoryIds[0] ?? "")?.color} />
          {/key}
          {#if reachedBpm && reachedBpm !== tempoInput}
            <button class="reach" onclick={() => (tempoInput = reachedBpm)}>Metronom-Tempo {reachedBpm} BPM als erreicht übernehmen</button>
          {/if}
        {/if}

        {#if !stopwatch}
          <div class="overall">
            <div class="orow"><span>{Math.floor(doneMin)} / {planned} Min.</span></div>
            <div class="bar"><span style:width={`${totalPct}%`}></span></div>
          </div>
          {#if upcoming.length}
            <button class="link" onclick={() => (upcomingOpen = !upcomingOpen)} aria-expanded={upcomingOpen}>
              {upcomingOpen ? "▾" : "▸"} Kommende Schritte ({upcoming.length})
            </button>
            {#if upcomingOpen}
              <ol class="up">
                {#each upcoming as u, k (k)}
                  <li><span>{u.kind === "pause" ? "Pause" : exTitle(u.exerciseId)}</span><span class="muted">{u.plannedMin} Min.</span></li>
                {/each}
              </ol>
            {/if}
          {/if}
        {/if}
      </div>
    </aside>

    {#if confirmEnd}
      <div class="backdrop">
        <div class="dialog card" role="dialog" aria-modal="true" aria-label="Einheit beenden">
          <h2>Einheit beenden?</h2>
          <p>Soll der bisherige Stand im Verlauf gespeichert werden?</p>
          <div class="dlgbtns">
            <button class="primary big" onclick={() => endEarly(true)}>Stand speichern</button>
            <button class="danger" onclick={() => endEarly(false)}>Verwerfen</button>
            <button onclick={() => (confirmEnd = false)}>Weiter üben</button>
          </div>
        </div>
      </div>
    {/if}
  {/if}
</div>

<style>
  .practice {
    position: fixed; inset: 0; z-index: 40; background: var(--bg);
    display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto;
    padding: var(--sai-top) var(--sai-right) var(--sai-bottom) var(--sai-left);
  }
  .pad { padding: 1rem; }
  .notes { position: relative; min-height: 0; min-width: 0; display: flex; flex-direction: column; }
  .notes > :global(.viewer) { flex: 1; }
  .banner { background: var(--warn-bg); color: var(--warn-text); padding: .5rem 1rem; }

  .pausebox { flex: 1; display: grid; place-content: center; text-align: center; gap: .6rem; padding: 1rem; }
  .pausebox .label { font-size: 1.6rem; font-weight: 600; margin: 0; }
  .bigclock { font-size: clamp(4rem, 16vw, 9rem); font-weight: 700; margin: 0; font-variant-numeric: tabular-nums; line-height: 1; }
  .over { color: var(--danger); }
  .instr { white-space: pre-wrap; font-size: 1.15rem; max-width: 40rem; margin: .5rem auto; }
  .transition {
    position: absolute; inset: 0; background: color-mix(in srgb, var(--bg) 92%, transparent);
    display: grid; place-content: center; text-align: center; gap: .4rem; z-index: 5;
  }

  .panel { background: var(--surface); border-top: 1px solid var(--border); min-height: 0; overflow-y: auto; max-height: 52vh; }
  .compact { display: none; align-items: center; gap: .6rem; padding: .5rem .8rem; }
  .ctitle { flex: 1; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .cclock { font-size: 1.5rem; font-weight: 700; font-variant-numeric: tabular-nums; }
  .compact button { min-height: 52px; }
  .full { padding: .6rem 1rem 1rem; display: grid; gap: .6rem; }
  .top { display: flex; justify-content: space-between; align-items: center; }
  .topbtns { display: flex; gap: .5rem; }
  .title { margin: 0; font-size: 1.3rem; }
  .sub, .tempo { margin: 0; font-size: .92rem; }
  .timer { text-align: center; }
  .clock { font-size: clamp(3.2rem, 11vw, 5rem); font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1.1; }
  .clock.paused { opacity: .55; }
  .over-note { color: var(--danger); margin: .2rem 0; }
  .bar { height: 10px; border-radius: 6px; background: var(--surface-2); overflow: hidden; }
  .bar span { display: block; height: 100%; background: var(--accent); }
  .controls { display: grid; grid-template-columns: 1fr 1fr; gap: .6rem; }
  .controls button { min-height: 56px; }
  button.big { min-height: 68px; font-size: 1.2rem; }
  .quick { display: grid; gap: .5rem; }
  .tempoctl { display: flex; align-items: center; gap: .6rem; }
  .tval { min-width: 3rem; text-align: center; font-size: 1.2rem; font-weight: 600; font-variant-numeric: tabular-nums; }
  .quick input { min-height: var(--tap); padding: 0 .7rem; border-radius: 10px; border: 1px solid var(--border); background: var(--bg); }
  .reach { justify-self: start; }
  .rd { display: grid; gap: .25rem; }
  .overall { display: grid; gap: .3rem; }
  .link { border: none; background: transparent; justify-self: start; padding: 0; color: var(--accent); }
  .up { margin: 0; padding: 0; list-style: none; display: grid; gap: .2rem; }
  .up li { display: flex; justify-content: space-between; gap: 1rem; }

  /* iPad landscape: notes ~70 %, panel on the right */
  @media (min-width: 700px) and (orientation: landscape) {
    .practice { grid-template-columns: minmax(0, 7fr) minmax(330px, 3fr); grid-template-rows: minmax(0, 1fr); }
    .panel { border-top: none; border-left: 1px solid var(--border); max-height: none; }
    .fold { display: none; }
  }
  /* portrait / phone: collapsible panel under the notes */
  @media not ((min-width: 700px) and (orientation: landscape)) {
    .panel.collapsed .full { display: none; }
    .panel.collapsed .compact { display: flex; }
  }

  .center { grid-column: 1 / -1; grid-row: 1 / -1; display: grid; place-content: center; justify-items: center; gap: .8rem; text-align: center; padding: 1.5rem; overflow-y: auto; }
  .summary { place-content: start center; width: min(560px, 100%); margin: 0 auto; }
  .stats { display: flex; gap: 2.5rem; }
  .stats div { display: grid; }
  .stats strong { font-size: 2rem; }
  .stats span { color: var(--text-muted); font-size: .9rem; }
  .results { list-style: none; padding: 0; margin: 0; width: 100%; display: grid; gap: .3rem; text-align: left; }
  .results li { display: flex; justify-content: space-between; gap: 1rem; }
  .results li.skipped { opacity: .65; }
  .stars { display: flex; gap: .4rem; }
  .stars button { font-size: 1.8rem; padding: 0; min-width: 52px; color: var(--text-muted); }
  .stars button.on { color: #d9a321; }
  .summary textarea { width: 100%; padding: .6rem .7rem; border-radius: 10px; border: 1px solid var(--border); background: var(--surface); }
  .row { display: flex; gap: .8rem; width: 100%; justify-content: space-between; }
  .btn { display: inline-flex; align-items: center; min-height: var(--tap); padding: 0 1rem; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); color: inherit; text-decoration: none; }

  .backdrop { position: fixed; inset: 0; z-index: 70; background: rgba(0, 0, 0, .45); display: flex; align-items: center; justify-content: center; padding: 1rem; }
  .dialog { width: min(420px, 100%); display: grid; gap: .6rem; }
  .dialog h2 { margin: 0; }
  .dlgbtns { display: grid; gap: .6rem; }
  .instr { margin: .1rem 0 0; font-weight: 600; }
  .instr.change { color: var(--accent); }
</style>
