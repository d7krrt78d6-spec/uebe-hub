<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { db } from "../db/db";
  import { setReadiness } from "../db/auditions";
  import type { Audition, Exercise, Session } from "../db/types";
  import ScoreViewer from "../components/ScoreViewer.svelte";
  import { LEVEL_COLOR, levelName, levelOf, type Readiness } from "../auditions/readiness";
  import { Rng } from "../generator/prng";
  import { nowIso, uuid } from "../lib/id";
  import { app } from "../lib/app.svelte";
  import { live } from "../lib/live.svelte";
  import { navigate } from "../lib/router.svelte";
  import { formatClock } from "../practice/engine";
  import { signal, unlockAudio } from "../practice/signal";
  import { keepAwake } from "../practice/wakelock";
  import {
    DEFAULT_SIM, allRated, buildSimSession, clearSim, createSim, lastSimResult, loadSim, nextPiece, normalizeSettings, phaseRemainingMs,
    saveSim, selectSteps, setNote, setResult, skipPhase, suggestLevel, tickSim, totalMs, type SimResult, type SimSelection, type SimSettings, type SimState,
  } from "../simulation/engine";

  let { id }: { id: string } = $props();

  // svelte-ignore state_referenced_locally
  const audition = live<Audition | undefined>(() => db.auditions.get(id), undefined);
  const exercises = live<Exercise[]>(() => db.exercises.toArray(), []);
  const sessions = live<Session[]>(() => db.sessions.toArray(), []);
  const a = $derived(audition.value);
  const exById = $derived(new Map(exercises.value.map((e) => [e.id, e])));
  const names = $derived(app.settings?.readinessNames ?? ["Neu", "Unsicher", "Sicher", "Probespielreif"]);

  // raw: stored in localStorage and compared by identity, all updates replace the object
  const stored = (): SimState | undefined => { const s = loadSim(); return s && s.auditionId === id ? s : undefined; }; // another audition's run is not shown here
  let sim = $state.raw<SimState | undefined>(stored());
  let now = $state(Date.now());
  let setup = $state<SimSettings>({ ...DEFAULT_SIM });
  let setupDone = false;
  let accept = $state<Record<number, boolean>>({});
  let saving = $state(false);

  // default: all required pieces take part
  $effect(() => {
    if (a && !setupDone) {
      setupDone = true;
      setup.requiredIdx = a.items.flatMap((it, i) => (it.kind === "required" ? [i] : []));
      setup.count = Math.min(6, a.items.filter((it) => it.kind === "excerpt").length) || 6;
    }
  });

  const set = (s: SimState) => { sim = s; saveSim(s); };

  let timer: ReturnType<typeof setInterval> | undefined;
  let release = () => {};
  onMount(() => {
    release = keepAwake();
    timer = setInterval(() => {
      now = Date.now();
      if (!sim) return;
      const next = tickSim(sim, now);
      if (next !== sim) {
        // end of warm-up / wait / preparation: short signal
        signal({ sound: app.settings?.soundEnabled ?? true, vibration: app.settings?.vibrationEnabled ?? true });
        set(next);
      }
    }, 250);
  });
  onDestroy(() => { clearInterval(timer); release(); });

  const step = $derived(sim && sim.phase !== "review" ? sim.steps[sim.index] : undefined);
  const ex = $derived(step ? exById.get(step.exerciseId) : undefined);
  const prevInstrument = $derived.by(() => {
    if (!sim || !step) return undefined;
    for (let k = sim.index - 1; k >= 0; k--) if (sim.steps[k].instrument) return sim.steps[k].instrument;
    return undefined;
  });
  const remaining = $derived(sim ? phaseRemainingMs(sim, now) : 0);

  function start() {
    if (!a) return;
    unlockAudio();
    const settings = normalizeSettings(setup);
    const steps = selectSteps(a, exById, settings, new Rng((Math.random() * 2 ** 32) >>> 0));
    set(createSim({ id: uuid(), auditionId: a.id, settings, steps, now: Date.now() }));
  }

  function cancel() {
    if (!confirm("Simulation abbrechen? Nichts wird gespeichert.")) return;
    clearSim();
    sim = undefined;
  }

  const rate = (i: number, r: SimResult) => set(setResult(sim!, i, r));
  const RESULTS: { key: SimResult; label: string; color: string }[] = [
    { key: "clean", label: "sauber", color: "#2e9d57" }, { key: "shaky", label: "wackelig", color: "#e0a21f" }, { key: "miss", label: "daneben", color: "#d84a3c" },
  ];

  /** Suggestions per step, computed from the ratings (only meaningful once everything is rated). */
  const suggestions = $derived.by(() => {
    if (!sim || sim.phase !== "review") return [];
    return sim.steps.map((st, i) => {
      const e = exById.get(st.exerciseId);
      const r = sim!.results[i]?.result;
      const cur = levelOf(e);
      const prev = lastSimResult(sessions.value, st.exerciseId) === "clean";
      return { i, cur, next: r ? suggestLevel(cur, r, prev) : cur };
    });
  });
  $effect(() => { for (const s of suggestions) if (accept[s.i] === undefined) accept[s.i] = s.next !== s.cur; });

  async function save() {
    if (!sim || !allRated(sim) || saving) return;
    saving = true;
    const session = buildSimSession(sim, { id: uuid(), nowIso: nowIso() });
    await db.transaction("rw", db.sessions, db.exercises, async () => {
      await db.sessions.add(session);
      for (const st of sim!.steps) {
        const e = await db.exercises.get(st.exerciseId);
        if (e) await db.exercises.update(e.id, { lastPracticedAt: session.endedAt, practiceCount: e.practiceCount + 1, updatedAt: nowIso() });
      }
    });
    for (const s of suggestions) if (accept[s.i] && s.next !== s.cur) await setReadiness(db, sim.steps[s.i].exerciseId, s.next);
    clearSim();
    sim = undefined;
    navigate(`/probespiele/${id}`);
  }

  const toggleReq = (i: number) => (setup.requiredIdx = setup.requiredIdx.includes(i) ? setup.requiredIdx.filter((x) => x !== i) : [...setup.requiredIdx, i]);
  const label = (i: number) => {
    const it = a!.items[i], e = exById.get(it.exerciseId);
    return `${e?.title ?? "(gelöscht)"}${it.passage ? ` · ${it.passage}` : ""}`;
  };
</script>

{#if !a}
  {#if audition.loaded}<p class="muted">Probespiel nicht gefunden. <a href="#/probespiele">Zurück</a></p>{/if}
{:else if !sim}
  <p><a href={`#/probespiele/${id}`}>‹ {a.orchestra}</a></p>
  <h1>Simulation</h1>
  <p class="muted">Ein Durchlauf wie im Probespiel: Einspielen, Warten, dann Stelle für Stelle – ohne Zurück und ohne Wiederholen.</p>

  <form class="card setup" onsubmit={(e) => { e.preventDefault(); start(); }}>
    <label>Einspielzeit (Min., 0–30)<input type="number" min="0" max="30" bind:value={setup.warmupMin} /></label>
    <label>Wartezeit „vor der Tür“ (Min., 0–10)<input type="number" min="0" max="10" bind:value={setup.waitMin} /></label>
    <label>Vorbereitung vor jeder Stelle (Sek.)<input type="number" min="0" max="60" bind:value={setup.prepSec} /></label>
    <label>Auswahl der Stellen
      <select bind:value={setup.selection}>
        <option value="random">Zufällig („Kommission wählt“)</option><option value="weakest">Schwächste zuerst</option><option value="all">Alle</option>
      </select>
    </label>
    {#if setup.selection !== "all"}
      <label>Anzahl Stellen<input type="number" min="0" bind:value={setup.count} /></label>
    {/if}
    <label class="check"><input type="checkbox" bind:checked={setup.shuffle} /> Zufällige Reihenfolge</label>

    {#if a.items.some((it) => it.kind === "required")}
      <fieldset>
        <legend>Pflichtstück (kommt zuerst)</legend>
        {#each a.items as it, i (i)}
          {#if it.kind === "required"}
            <label class="check"><input type="checkbox" checked={setup.requiredIdx.includes(i)} onchange={() => toggleReq(i)} /> {label(i)}</label>
          {/if}
        {/each}
      </fieldset>
    {/if}
    <p class="muted small">Das Metronom ist in der Simulation aus.</p>
    <button class="primary" type="submit" disabled={!a.items.length}>Simulation starten</button>
  </form>
  {#if !a.items.length}<p class="muted">Das Probespiel hat noch kein Programm.</p>{/if}

{:else if sim.phase === "warmup" || sim.phase === "wait"}
  <div class="center">
    <p class="label">{sim.phase === "warmup" ? "Einspielen" : "Vor der Tür"}</p>
    <p class="clock" aria-live="off">{formatClock(Math.max(0, remaining))}</p>
    <p class="muted">{sim.phase === "warmup" ? "Spiel dich ein. Danach folgt " + (sim.settings.waitMin ? "die Wartezeit." : "die erste Stelle.") : "Gleich wirst du hereingerufen."}</p>
    <p class="muted small">Gesamtzeit {formatClock(totalMs(sim, now))}</p>
    <div class="row">
      <button class="primary" onclick={() => set(skipPhase(sim!, Date.now()))}>{sim.phase === "warmup" ? "Einspielen beenden" : "Hereingerufen"}</button>
      <button onclick={cancel}>Abbrechen</button>
    </div>
  </div>

{:else if sim.phase === "prep" && step}
  <div class="center announce">
    <p class="label">Stelle {sim.index + 1} von {sim.steps.length}{step.kind === "required" ? " · Pflichtstück" : ""}</p>
    <h1 class="big">{ex?.title ?? "(gelöscht)"}</h1>
    {#if step.passage}<p class="passage">{step.passage}</p>{/if}
    {#if step.voice}<p class="voice">{step.voice}</p>{/if}
    {#if step.instrument}
      <p class="instrument" class:change={!!prevInstrument && prevInstrument !== step.instrument}>
        {prevInstrument && prevInstrument !== step.instrument ? "Wechsel auf " : ""}{step.instrument}
      </p>
    {/if}
    {#if step.note}<p class="muted">{step.note}</p>{/if}
    <p class="clock">{formatClock(Math.max(0, remaining))}</p>
    <div class="row">
      <button class="primary" onclick={() => set(skipPhase(sim!, Date.now()))}>Los</button>
      <button onclick={cancel}>Abbrechen</button>
    </div>
  </div>

{:else if sim.phase === "play" && step}
  <div class="play">
    <header>
      <span><strong>{ex?.title ?? "(gelöscht)"}</strong>{step.passage ? ` · ${step.passage}` : ""}{step.instrument ? ` · ${step.instrument}` : ""}</span>
      <span class="muted">{sim.index + 1}/{sim.steps.length} · {formatClock(totalMs(sim, now))}</span>
      <button class="primary" onclick={() => set(nextPiece(sim!, Date.now()))}>Weiter</button>
    </header>
    <div class="score">
      {#if ex?.pageRefs.length}
        {#key sim.index}<ScoreViewer refs={ex.pageRefs} title={ex.title} allowFill={false} layers={ex.visibleLayers} />{/key}
      {:else}
        <p class="muted center">Keine Noten verknüpft.</p>
      {/if}
    </div>
    <p class="muted small"><button class="link" onclick={cancel}>Simulation abbrechen</button></p>
  </div>

{:else if sim.phase === "review"}
  <h1>Auswertung</h1>
  <p class="muted">Gesamtzeit {formatClock(totalMs(sim, now))} · {sim.steps.length} {sim.steps.length === 1 ? "Stelle" : "Stellen"}. Wie lief jede Stelle?</p>
  <ul class="rev">
    {#each sim.steps as st, i (i)}
      <li class="card">
        <strong>{exById.get(st.exerciseId)?.title ?? "(gelöscht)"}{st.passage ? ` · ${st.passage}` : ""}</strong>
        <div class="res" role="group" aria-label={`Ergebnis ${i + 1}`}>
          {#each RESULTS as r (r.key)}
            <button class:on={sim.results[i]?.result === r.key} aria-pressed={sim.results[i]?.result === r.key} style:--c={r.color} onclick={() => rate(i, r.key)}>{r.label}</button>
          {/each}
        </div>
        <input placeholder="Notiz (optional)" aria-label={`Notiz ${i + 1}`} value={sim.results[i]?.note ?? ""} onchange={(e) => set(setNote(sim!, i, e.currentTarget.value))} />
        {#if sim.results[i]?.result}
          {@const s = suggestions[i]}
          <label class="sugg">
            <input type="checkbox" bind:checked={accept[i]} disabled={s.next === s.cur} />
            {#if s.next === s.cur}Stand bleibt „{levelName(s.cur, names)}“
            {:else}Stand: <i style:background={LEVEL_COLOR[s.cur as Readiness]}></i>{levelName(s.cur, names)} → <i style:background={LEVEL_COLOR[s.next as Readiness]}></i><strong>{levelName(s.next, names)}</strong> übernehmen{/if}
          </label>
        {/if}
      </li>
    {/each}
  </ul>
  <div class="row">
    <button class="primary" disabled={!allRated(sim) || saving} onclick={save}>Speichern und Stände übernehmen</button>
    <button onclick={cancel}>Verwerfen</button>
  </div>
  {#if !allRated(sim)}<p class="muted small">Bewerte zuerst jede Stelle.</p>{/if}
{/if}

<style>
  .setup { display: grid; gap: .8rem; max-width: 520px; }
  .setup label { display: grid; gap: .25rem; }
  .setup .check { display: flex; align-items: center; gap: .6rem; min-height: var(--tap); }
  .setup input[type="number"], .setup select { min-height: var(--tap); padding: 0 .7rem; border-radius: 10px; border: 1px solid var(--border); background: var(--bg); }
  fieldset { border: 1px solid var(--border); border-radius: 10px; display: grid; gap: .2rem; }
  .small { font-size: .85rem; margin: 0; }
  .center { display: grid; justify-items: center; text-align: center; gap: .6rem; padding: 2rem 0; }
  .label { text-transform: uppercase; letter-spacing: .08em; font-size: .85rem; color: var(--text-muted); margin: 0; }
  .clock { font-size: 4.5rem; font-variant-numeric: tabular-nums; font-weight: 700; margin: 0; }
  .big { font-size: 2.4rem; margin: 0; }
  .passage { font-size: 1.5rem; margin: 0; }
  .voice { font-size: 1.3rem; margin: 0; }
  .instrument { font-size: 2.2rem; font-weight: 700; margin: .4rem 0; }
  .instrument.change { color: var(--accent); }
  .row { display: flex; gap: .6rem; flex-wrap: wrap; justify-content: center; margin: .8rem 0; }
  .play { display: grid; grid-template-rows: auto 1fr auto; gap: .5rem; height: calc(100vh - 3rem); }
  .play header { display: flex; align-items: center; gap: .8rem; flex-wrap: wrap; justify-content: space-between; }
  .score { min-height: 0; overflow: hidden; }
  .link { border: none; background: transparent; color: var(--accent); padding: 0; min-height: 0; }
  .rev { list-style: none; margin: 0 0 1rem; padding: 0; display: grid; gap: .6rem; }
  .rev li { display: grid; gap: .5rem; }
  .rev input[placeholder] { min-height: var(--tap); padding: 0 .7rem; border-radius: 10px; border: 1px solid var(--border); background: var(--bg); }
  .res { display: flex; gap: .5rem; flex-wrap: wrap; }
  .res button { border: 2px solid var(--c); background: transparent; border-radius: 999px; padding: 0 1rem; }
  .res button.on { background: color-mix(in srgb, var(--c) 28%, var(--surface)); font-weight: 600; }
  .sugg { display: flex; align-items: center; gap: .5rem; flex-wrap: wrap; }
  .sugg i { display: inline-block; width: 12px; height: 12px; border-radius: 50%; }
</style>
