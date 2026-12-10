<script lang="ts">
  import { db } from "../db/db";
  import { deleteTemplate, listTemplates, openTemplateAsDraft, saveDraft } from "../db/programs";
  import { clearPractice } from "../db/practice";
  import type { PracticeState } from "../practice/engine";
  import type { Category, Exercise, Program, Session } from "../db/types";
  import { app, updateSettings } from "../lib/app.svelte";
  import { agoLabel, backupStatus, latestSession, staleExercises, startOfWeek, sessionsInWeek, weekMinutes } from "../lib/stats";
  import { generateProgram, LENGTHS, PHASE_LABEL, PHASE_ORDER } from "../generator";
  import { LENGTH_MAX, LENGTH_MIN, LENGTH_STEP } from "../generator/budget";
  import type { Phase } from "../db/types";
  import { live } from "../lib/live.svelte";
  import { navigate } from "../lib/router.svelte";
  import { activeAudition, daysUntil } from "../db/auditions";
  import { progress, summaryText } from "../auditions/readiness";
  import type { Audition } from "../db/types";
  import { isoDate } from "../db/auditions";
  import { dayBudgets } from "../offinstrument/logic";
  import { awaitingResult } from "../auditions/archive";
  import { nearestUpcoming, planFor, todaySuggestion as suggest } from "../generator/audition";
  import { dayAvailability, importAgeDays, rulesFromSettings } from "../calendar/availability";
  import type { CalendarBlock, CalendarSource } from "../db/types";

  const categories = live<Category[]>(() => db.categories.orderBy("order").filter((c) => !c.archived).toArray(), []);
  const exercises = live<Exercise[]>(() => db.exercises.toArray(), []);
  const templates = live<Program[]>(() => listTemplates(db), []);

  const open = live<PracticeState | undefined>(async () => (await db.practice.get("active"))?.state, undefined);

  async function discardOpen() {
    if (confirm("Die offene Einheit verwerfen?")) await clearPractice(db);
  }

  const sessions = live<Session[]>(() => db.sessions.toArray(), []);
  const auditions = live<Audition[]>(() => db.auditions.toArray(), []);
  const audition = $derived(activeAudition(auditions.value, app.settings?.activeAuditionId, new Date()));
  const auditionDays = $derived(audition ? daysUntil(audition.date, new Date()) : 0);
  const auditionProgress = $derived(audition ? progress(audition.items, new Map(exercises.value.map((e) => [e.id, e]))) : undefined);

  // Audition preparation: on automatically while an audition is within the next 8 weeks, can be switched off.
  const plan = $derived(planFor(auditions.value, new Date()));
  let prepOff = $state(false);
  const prepPlan = $derived(prepOff ? undefined : plan);
  const nearest = $derived(nearestUpcoming(auditions.value, new Date()));
  const today = $derived(isoDate(new Date()));
  const budgets = $derived(dayBudgets(sessions.value, new Date()));
  const playedToday = $derived(budgets.playedMin);
  const calendars = live<CalendarSource[]>(() => db.calendars.toArray(), []);
  const calBlocks = live<CalendarBlock[]>(() => db.calendarBlocks.toArray(), []);
  const importAge = $derived(importAgeDays(calendars.value, new Date()));
  const todayDay = $derived(
    nearest && calendars.value.length
      ? dayAvailability(today, calBlocks.value, calendars.value, rulesFromSettings(app.settings), nearest.dailyPlayLimitMin, Date.now())
      : undefined,
  );
  const todaySuggestion = $derived(
    plan && nearest
      ? suggest({ mode: plan.mode, lastLengthMin: app.settings?.lastCustomLengthMin ?? 45, limitMin: nearest.dailyPlayLimitMin, playedTodayMin: playedToday, day: todayDay })
      : undefined,
  );

  // after the date the app asks for the result (until it is entered; "Später" hides it for this app session)
  let laterIds = $state<string[]>(JSON.parse(sessionStorage.getItem("uebe-hub.resultLater") ?? "[]"));
  const asking = $derived(awaitingResult(auditions.value, new Date()).filter((a) => !laterIds.includes(a.id))[0]);
  function later(id: string) {
    laterIds = [...laterIds, id];
    sessionStorage.setItem("uebe-hub.resultLater", JSON.stringify(laterIds));
  }

  let focus = $state<string[]>([]);
  let phases = $state<Phase[]>([...PHASE_ORDER]);
  // svelte-ignore state_referenced_locally
  let freeLength = $state(app.settings?.lastCustomLengthMin ?? 20);
  let phasesOpen = $state(false);
  const quick = LENGTHS as readonly number[];
  const lastCustom = $derived(app.settings?.lastCustomLengthMin);
  const showPhases = $derived(phasesOpen || freeLength < 20 || phases.length < PHASE_ORDER.length);
  const isShort = $derived(freeLength < 20);

  function togglePhase(p: Phase) {
    if (phases.includes(p)) {
      if (phases.length > 1) phases = phases.filter((x) => x !== p); // at least one phase stays on
    } else phases = PHASE_ORDER.filter((x) => x === p || phases.includes(x));
  }
  const presetWarmup = () => (phases = ["warmup", "technique"]);
  const presetAll = () => (phases = [...PHASE_ORDER]);
  const categoryPhaseOff = (c: Category) => !phases.includes(c.phase);
  const bump = (d: number) => (freeLength = Math.min(LENGTH_MAX, Math.max(LENGTH_MIN, freeLength + d)));
  const pauses = $derived(app.settings?.pausesEnabled ?? true);
  const hasSources = live<boolean>(async () => (await db.pages.count()) > 0, false);
  const stale = $derived(staleExercises(exercises.value, 5));
  const weekStart = startOfWeek(new Date());
  const weekMin = $derived(weekMinutes(sessions.value, weekStart));
  const weekCount = $derived(sessionsInWeek(sessions.value, weekStart).length);
  const last = $derived(latestSession(sessions.value));
  const backup = $derived(
    backupStatus(app.settings?.lastBackupAt, new Date(), exercises.value.length > 0 || hasSources.value || sessions.value.length > 0),
  );

  function toggleFocus(id: string) {
    focus = focus.includes(id) ? focus.filter((f) => f !== id) : [...focus, id];
  }

  async function generate(len: number) {
    const program = generateProgram(
      { lengthMin: len, focusCategoryIds: focus.filter((id) => { const c = categories.value.find((x) => x.id === id); return !c || phases.includes(c.phase); }), pausesEnabled: pauses, phases, audition: prepPlan },
      exercises.value, categories.value, new Date(), (Math.random() * 2 ** 32) >>> 0,
    );
    if (!quick.includes(len)) await updateSettings({ lastCustomLengthMin: len });
    await saveDraft(db, program);
    navigate("/programm");
  }

  /** "Programm für heute": today's suggestion with all four phases (taper day / audition day set their own). */
  async function generateToday(unit = 0) {
    if (!plan || !todaySuggestion) return;
    const len = todaySuggestion.units[unit]?.lengthMin ?? todaySuggestion.units[0].lengthMin;
    if (todaySuggestion.limitReached && !confirm(`Das Tageslimit (${nearest?.dailyPlayLimitMin} Min.) ist schon erreicht. Trotzdem ein Programm erstellen?`)) return;
    const program = generateProgram(
      { lengthMin: len, focusCategoryIds: [], pausesEnabled: pauses, audition: plan },
      exercises.value, categories.value, new Date(), (Math.random() * 2 ** 32) >>> 0,
    );
    await saveDraft(db, program);
    navigate("/programm");
  }

  async function openTemplate(id: string) {
    if (await openTemplateAsDraft(db, id)) navigate("/programm");
  }

  async function removeTemplate(p: Program) {
    if (confirm(`Vorlage „${p.name}“ löschen?`)) await deleteTemplate(db, p.id);
  }

  const counts = $derived({ exercises: exercises.value.length, active: exercises.value.filter((e) => e.active).length });
</script>

<h1>Übe-Hub</h1>
<p class="muted">Dein Übeprogramm für heute.</p>

{#if app.settings?.persistStatus === "denied"}
  <div class="notice" role="status">
    Dauerhafter Speicher ist nicht aktiv. Safari könnte Daten bei längerer Inaktivität löschen.
    Mehr dazu unter <a href="#/einstellungen">Einstellungen</a>.
  </div>
{/if}

{#if open.value}
  <div class="notice resume" role="status">
    <span>
      {open.value.finished
        ? "Eine beendete Einheit wartet noch auf das Speichern."
        : `Eine Einheit ist noch offen (${open.value.mode === "single" ? "Einzelübung" : `Schritt ${open.value.index + 1} von ${open.value.steps.length}`}).`}
    </span>
    <span class="rbtns">
      <a class="btn primary" href="#/ueben">{open.value.finished ? "Ansehen" : "Fortsetzen"}</a>
      <button onclick={discardOpen}>Verwerfen</button>
    </span>
  </div>
{/if}

{#if backup.due}
  <div class="notice" role="status">
    {backup.days === undefined ? "Du hast noch kein Backup erstellt." : `Dein letztes Backup ist ${backup.days} Tage alt.`}
    Sichere deine Daten unter <a href="#/einstellungen">Einstellungen</a>.
  </div>
{/if}

{#if audition && auditionProgress}
  <a class="card aud" href={`#/probespiele/${audition.id}`}>
    <span>
      <strong>{audition.orchestra}{audition.position ? ` · ${audition.position}` : ""}</strong>
      <span class="muted">{auditionDays === 0 ? "heute" : auditionDays === 1 ? "morgen" : `noch ${auditionDays} Tage`} · {summaryText(audition, auditionProgress)}</span>
    </span>
    <span class="muted small">Heute: gespielt {budgets.playedMin} von {audition.dailyPlayLimitMin} Min. · ohne Instrument {budgets.offMin} von {audition.dailyOffInstrumentLimitMin} Min.</span>
    <span class="meter" aria-hidden="true"><span style:width={`${audition.items.length ? (auditionProgress.ready / audition.items.length) * 100 : 0}%`}></span></span>
  </a>
{/if}

{#if asking}
  <div class="notice resume" role="status">
    <span>Das Probespiel „{asking.orchestra}“ ({new Date(`${asking.date}T12:00:00`).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" })}) ist vorbei. Wie ist es gelaufen?</span>
    <span class="rbtns">
      <a class="btn primary" href={`#/probespiele/${asking.id}`}>Ergebnis eintragen</a>
      <button onclick={() => later(asking.id)}>Später</button>
    </span>
  </div>
{/if}

{#if importAge !== undefined && importAge >= 7}
  <div class="notice" role="status">
    Dein Dienstplan wurde vor {importAge} Tagen importiert. Importiere ihn unter <a href="#/einstellungen">Einstellungen</a> neu, falls er sich geändert hat.
  </div>
{/if}

{#if plan && todaySuggestion}
  <div class="card today">
    <div>
      <strong>Programm für heute</strong>
      <span class="muted">
        {#if plan.mode === "taper"}Taper-Tag – bewusst wenig spielen.
        {:else if plan.mode === "auditionDay"}Probespieltag – nur Einspielen.
        {:else}Probespiel-Vorbereitung.{/if}
        Heute gespielt: {playedToday} Min.
        {#if todaySuggestion.limitReached}· Tageslimit erreicht
        {:else}· Rest bis zum Limit: {todaySuggestion.remainingMin} Min.{/if}
        {#if todaySuggestion.fromCalendar}· Länge aus dem Kalender{#if todayDay} (frei {todayDay.freeMin} Min., Dienst {todayDay.dutyMin} Min.){/if}{/if}
        {#if todaySuggestion.noTime}· Laut Kalender bleibt heute kaum Zeit.{/if}
      </span>
    </div>
    <span class="units">
      {#each todaySuggestion.units as u, i (i)}
        <button class="primary" onclick={() => generateToday(i)}>
          {todaySuggestion.units.length > 1 ? `${u.label}: ` : ""}{u.lengthMin} Min. erstellen
        </button>
      {/each}
    </span>
  </div>
{/if}

<h2>Programm erstellen</h2>
{#if exercises.loaded && counts.active === 0}
  <div class="notice" role="status">
    Es gibt noch keine aktiven Übungen. Lege zuerst <a href="#/uebungen/neu">Übungen</a> an.
  </div>
{/if}
<div class="lengths">
  {#each LENGTHS as min (min)}
    <button class="primary" onclick={() => generate(min)}>{min} Min.</button>
  {/each}
  {#if lastCustom && !quick.includes(lastCustom)}
    <button class="primary" onclick={() => generate(lastCustom)} title="Zuletzt genutzte freie Länge">{lastCustom} Min.</button>
  {/if}
</div>

<div class="free card">
  <span class="muted">Freie Länge</span>
  <div class="freerow">
    <button onclick={() => bump(-LENGTH_STEP)} disabled={freeLength <= LENGTH_MIN} aria-label="5 Minuten weniger">−</button>
    <input type="range" min={LENGTH_MIN} max={LENGTH_MAX} step={LENGTH_STEP} bind:value={freeLength} aria-label="Länge in Minuten" />
    <button onclick={() => bump(LENGTH_STEP)} disabled={freeLength >= LENGTH_MAX} aria-label="5 Minuten mehr">+</button>
    <strong class="val">{freeLength} Min.</strong>
    <button class="primary" onclick={() => generate(freeLength)}>Erstellen</button>
  </div>
</div>

<div class="phases">
  <button class="link" onclick={() => (phasesOpen = !showPhases)} aria-expanded={showPhases}>{showPhases ? "▾" : "▸"} Phasen ({phases.length} von 4)</button>
  {#if showPhases}
    {#if isShort}<p class="hint">Kurzes Programm – Phasen anpassen? Die Standardauswahl bleibt „alle“.</p>{/if}
    <div class="chips">
      {#each PHASE_ORDER as p (p)}
        <button class="chip phase" class:on={phases.includes(p)} aria-pressed={phases.includes(p)} onclick={() => togglePhase(p)}>{PHASE_LABEL[p]}</button>
      {/each}
      <button class="chip preset" onclick={presetWarmup}>Einspielen</button>
      <button class="chip preset" onclick={presetAll}>Alle</button>
    </div>
  {/if}
</div>

<div class="opts">
  {#if plan}
    <label class="pauses">
      <input type="checkbox" checked={!prepOff} onchange={(e) => (prepOff = !e.currentTarget.checked)} />
      Probespiel-Vorbereitung (Repertoire aus den Probespielen)
    </label><br />
  {/if}
  <label class="pauses">
    <input type="checkbox" checked={pauses} onchange={(e) => updateSettings({ pausesEnabled: e.currentTarget.checked })} />
    Pausen einplanen
  </label>
</div>

<p class="muted small">Fokus (optional):</p>
<div class="chips">
  {#each categories.value as c (c.id)}
    <button
      class="chip" class:on={focus.includes(c.id) && !categoryPhaseOff(c)} class:off={categoryPhaseOff(c)} style:--c={c.color}
      aria-pressed={focus.includes(c.id)} disabled={categoryPhaseOff(c)}
      title={categoryPhaseOff(c) ? `Phase „${PHASE_LABEL[c.phase]}“ ist abgewählt` : undefined}
      onclick={() => toggleFocus(c.id)}>{c.name}</button>
  {/each}
</div>

{#if templates.value.length}
  <h2>Vorlagen</h2>
  <ul class="tpl">
    {#each templates.value as t (t.id)}
      <li class="card row">
        <button class="open" onclick={() => openTemplate(t.id)}>
          <strong>{t.name}</strong>
          <span class="muted">{t.lengthMin} Min. · {t.items.filter((i) => i.type === "exercise").length} Übungen</span>
        </button>
        <button class="danger" aria-label={`${t.name} löschen`} onclick={() => removeTemplate(t)}>×</button>
      </li>
    {/each}
  </ul>
{/if}

<h2>Statistik</h2>
<div class="card statrow">
  <div><strong>{weekMin}</strong><span>Min. diese Woche{weekCount ? ` (${weekCount} ${weekCount === 1 ? "Einheit" : "Einheiten"})` : ""}</span></div>
  <div>
    {#if last}
      <strong>{agoLabel(last.startedAt, new Date())}</strong>
      <span><a href={`#/verlauf/${last.id}`}>Letzte Einheit</a>: {last.actualMin} Min.</span>
    {:else}
      <strong>–</strong><span>Noch keine Einheit</span>
    {/if}
  </div>
</div>

{#if stale.length}
  <h2>Lange nicht geübt</h2>
  <ul class="tpl">
    {#each stale as e (e.id)}
      <li><a class="card row" href={`#/uebungen/${e.id}`}>
        <strong>{e.title}</strong>
        <span class="muted">{e.lastPracticedAt ? `zuletzt ${agoLabel(e.lastPracticedAt, new Date())}` : "noch nie"}</span>
      </a></li>
    {/each}
  </ul>
{/if}

<style>
  .today { display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap; margin: .6rem 0; }
  .today > div { display: grid; flex: 1 1 260px; }
  .units { display: flex; gap: .6rem; flex-wrap: wrap; }
  .aud { display: grid; gap: .5rem; text-decoration: none; color: inherit; margin: .6rem 0; }
  .aud > span:first-child { display: grid; }
  .meter { height: 10px; background: var(--surface-2); border-radius: 6px; overflow: hidden; }
  .meter span { display: block; height: 100%; background: #2e9d57; }
  .statrow { display: flex; gap: 2.5rem; flex-wrap: wrap; }
  .statrow div { display: grid; }
  .statrow strong { font-size: 1.8rem; }
  .statrow span { color: var(--text-muted); font-size: .9rem; }
  .resume { display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap; }
  .rbtns { display: flex; gap: .6rem; }
  .btn { display: inline-flex; align-items: center; min-height: var(--tap); padding: 0 1rem; border-radius: 12px; text-decoration: none; border: 1px solid var(--border); background: var(--surface); color: inherit; }
  .btn.primary { background: var(--accent); color: var(--accent-text); border-color: transparent; font-weight: 600; }
  .lengths { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: .8rem; }
  .lengths button { min-height: 72px; font-size: 1.3rem; }
  .free { display: grid; gap: .4rem; margin-top: .8rem; }
  .freerow { display: flex; align-items: center; gap: .6rem; flex-wrap: wrap; }
  .freerow input[type="range"] { flex: 1 1 140px; min-width: 120px; accent-color: var(--accent); height: var(--tap); }
  .val { min-width: 4.5rem; text-align: center; font-variant-numeric: tabular-nums; }
  .phases { margin: .6rem 0 0; }
  .link { border: none; background: transparent; padding: 0; color: var(--accent); min-height: var(--tap); }
  .hint { margin: .2rem 0 .5rem; color: var(--warn-text); background: var(--warn-bg); padding: .4rem .7rem; border-radius: 10px; font-size: .92rem; }
  .chip.phase { border-color: var(--accent); }
  .chip.phase.on { background: var(--accent); color: var(--accent-text); }
  .chip.preset { border-style: dashed; border-color: var(--border); }
  .chip.off { opacity: .4; }
  .opts { margin: .8rem 0 .2rem; }
  .pauses { display: inline-flex; align-items: center; gap: .6rem; min-height: var(--tap); }
  .pauses input { width: 26px; height: 26px; accent-color: var(--accent); }
  .small { margin: .4rem 0; font-size: .9rem; }
  .chips { display: flex; flex-wrap: wrap; gap: .5rem; }
  .chip { border-radius: 999px; border: 2px solid var(--c); background: transparent; }
  .chip.on { background: color-mix(in srgb, var(--c) 28%, var(--surface)); font-weight: 600; }
  .tpl { list-style: none; margin: 0; padding: 0; display: grid; gap: .5rem; }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 1rem; min-height: 56px; text-decoration: none; color: inherit; }
  .open { flex: 1; display: grid; text-align: left; border: none; background: transparent; padding: 0; }
</style>
