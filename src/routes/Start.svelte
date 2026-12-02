<script lang="ts">
  import { db } from "../db/db";
  import { deleteTemplate, listTemplates, openTemplateAsDraft, saveDraft } from "../db/programs";
  import { clearPractice } from "../db/practice";
  import type { PracticeState } from "../practice/engine";
  import type { Category, Exercise, Program, Session } from "../db/types";
  import { app, updateSettings } from "../lib/app.svelte";
  import { agoLabel, backupStatus, latestSession, staleExercises, startOfWeek, sessionsInWeek, weekMinutes } from "../lib/stats";
  import { generateProgram, LENGTHS, type ProgramLength } from "../generator";
  import { live } from "../lib/live.svelte";
  import { navigate } from "../lib/router.svelte";

  const categories = live<Category[]>(() => db.categories.orderBy("order").filter((c) => !c.archived).toArray(), []);
  const exercises = live<Exercise[]>(() => db.exercises.toArray(), []);
  const templates = live<Program[]>(() => listTemplates(db), []);

  const open = live<PracticeState | undefined>(async () => (await db.practice.get("active"))?.state, undefined);

  async function discardOpen() {
    if (confirm("Die offene Einheit verwerfen?")) await clearPractice(db);
  }

  let focus = $state<string[]>([]);
  const pauses = $derived(app.settings?.pausesEnabled ?? true);
  const sessions = live<Session[]>(() => db.sessions.toArray(), []);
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

  async function generate(len: ProgramLength) {
    const program = generateProgram(
      { lengthMin: len, focusCategoryIds: focus, pausesEnabled: pauses },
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
</div>

<div class="opts">
  <label class="pauses">
    <input type="checkbox" checked={pauses} onchange={(e) => updateSettings({ pausesEnabled: e.currentTarget.checked })} />
    Pausen einplanen
  </label>
</div>

<p class="muted small">Fokus (optional):</p>
<div class="chips">
  {#each categories.value as c (c.id)}
    <button class="chip" class:on={focus.includes(c.id)} style:--c={c.color} aria-pressed={focus.includes(c.id)} onclick={() => toggleFocus(c.id)}>{c.name}</button>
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
