<script lang="ts">
  import { db } from "../db/db";
  import { loadDraft, saveAsTemplate, saveDraft } from "../db/programs";
  import type { Category, Exercise, Page, Program, ProgramItem, Source } from "../db/types";
  import AddExerciseDialog from "../components/AddExerciseDialog.svelte";
  import { app } from "../lib/app.svelte";
  import { live } from "../lib/live.svelte";
  import { navigate } from "../lib/router.svelte";
  import { PHASE_LABEL } from "../generator/budget";
  import { changeDuration, insertExercise, moveItem, removeItem, toggleLock, totalMinutes, replaceExercise } from "../generator/edit";
  import { rerollProgram, swapCandidate } from "../generator";
  import { startProgram } from "../practice/start";
  import { planFor } from "../generator/audition";
  import type { Audition } from "../db/types";

  const categories = live<Category[]>(() => db.categories.toArray(), []);
  const exercises = live<Exercise[]>(() => db.exercises.toArray(), []);
  const auditions = live<Audition[]>(() => db.auditions.toArray(), []);
  const plan = $derived(planFor(auditions.value, new Date()));
  const sources = live<Source[]>(() => db.sources.toArray(), []);
  const pageIndex = live<Map<string, number>>(async () => {
    const m = new Map<string, number>();
    await db.pages.each((p: Page) => m.set(p.id, p.index));
    return m;
  }, new Map());

  // raw: the program is stored in IndexedDB, which cannot clone Svelte state proxies; all updates replace the object.
  let program = $state.raw<Program | null>(null);
  let loaded = $state(false);
  let adding = $state(false);
  let naming = $state(false);
  let name = $state("");
  let flash = $state("");
  let dragIndex = $state<number | null>(null);
  let listEl: HTMLElement | undefined = $state();

  void loadDraft(db).then((d) => { program = d ?? null; loaded = true; });

  const exById = $derived(new Map(exercises.value.map((e) => [e.id, e])));
  const catById = $derived(new Map(categories.value.map((c) => [c.id, c])));
  const total = $derived(program ? totalMinutes(program.items) : 0);
  const diff = $derived(program ? total - program.lengthMin : 0);
  const inProgram = $derived(new Set((program?.items ?? []).flatMap((i) => (i.type === "exercise" ? [i.exerciseId] : []))));

  async function commit(items: ProgramItem[]) {
    if (!program) return;
    program = await saveDraft(db, { ...program, items });
  }

  const seed = () => (Math.random() * 2 ** 32) >>> 0;

  async function reroll() {
    if (!program) return;
    const next = rerollProgram(program, exercises.value, categories.value, new Date(), seed(), app.settings?.pausesEnabled ?? true, plan);
    program = await saveDraft(db, next);
  }

  async function swap(i: number) {
    if (!program) return;
    const cand = swapCandidate(program, i, exercises.value, categories.value, new Date(), seed(), plan);
    if (!cand) { notify("Keine weitere passende Übung vorhanden."); return; }
    await commit(replaceExercise(program.items, i, cand));
  }

  async function addExercise(e: Exercise) {
    adding = false;
    if (program) await commit(insertExercise(program.items, e, categories.value));
  }

  async function saveTemplate() {
    if (!program || !name.trim()) return;
    await saveAsTemplate(db, program, name);
    naming = false;
    notify(`Als Vorlage „${name.trim()}“ gespeichert.`);
    name = "";
  }

  async function start() {
    if (program && (await startProgram(program, app.settings?.transitionSec ?? 10))) navigate("/ueben");
  }

  function notify(msg: string) {
    flash = msg;
    setTimeout(() => (flash = ""), 3500);
  }

  /** Instrument of the previous exercise item that has one (for the change hint). */
  function lastInstrument(i: number): string | undefined {
    if (!program) return undefined;
    for (let k = i - 1; k >= 0; k--) {
      const x = program.items[k];
      if (x.type === "exercise" && x.instrument) return x.instrument;
    }
    return undefined;
  }

  function describe(it: ProgramItem) {
    if (it.type !== "exercise") return null;
    const e = exById.get(it.exerciseId);
    const c = e ? catById.get(e.categoryIds[0]) : undefined;
    const src = e?.sourceId ? sources.value.find((s) => s.id === e.sourceId)?.title : undefined;
    const ref = e?.pageRefs[0];
    const first = ref ? pageIndex.value.get(ref.pageId) : undefined;
    return { e, c, sub: [c?.name, src, first !== undefined ? `S. ${first + 1}` : undefined].filter(Boolean).join(" · ") };
  }

  // Drag to reorder via the handle (pointer events, works with touch and Pencil).
  function dragStart(e: PointerEvent, i: number) {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragIndex = i;
  }
  function dragMove(e: PointerEvent) {
    if (dragIndex === null || !program || !listEl) return;
    const rows = [...listEl.querySelectorAll<HTMLElement>("[data-row]")];
    let target = rows.length - 1;
    for (let k = 0; k < rows.length; k++) {
      const r = rows[k].getBoundingClientRect();
      if (e.clientY < r.top + r.height / 2) { target = k; break; }
    }
    if (target !== dragIndex) {
      program = { ...program, items: moveItem(program.items, dragIndex, target) };
      dragIndex = target;
    }
  }
  async function dragEnd() {
    if (dragIndex === null || !program) return;
    dragIndex = null;
    program = await saveDraft(db, program);
  }
  function handleKey(e: KeyboardEvent, i: number) {
    if (!program) return;
    const to = e.key === "ArrowUp" ? i - 1 : e.key === "ArrowDown" ? i + 1 : -1;
    if (to < 0 || to >= program.items.length) return;
    e.preventDefault();
    void commit(moveItem(program.items, i, to));
  }
</script>

<p><a href="#/">‹ Start</a></p>

{#if loaded && !program}
  <h1>Programm</h1>
  <p class="muted">Noch kein Programm. Wähle auf der Startseite eine Länge.</p>
  <p><a href="#/">Zur Startseite</a></p>
{:else if program}
  <h1>Übeprogramm</h1>
  <p class="muted">
    {program.name ? `${program.name} · ` : ""}Ziel {program.lengthMin} Min.
    {#if program.phases && program.phases.length < 4}
      · Nur: {program.phases.map((p) => PHASE_LABEL[p]).join(", ")}
    {/if}
    {#if program.focusCategoryIds.length}
      · Fokus: {program.focusCategoryIds.map((id) => catById.get(id)?.name).filter(Boolean).join(", ")}
    {/if}
  </p>

  {#if program.auditionPrep}
    <div class="notice" role="status">
      {program.dayMode === "taper" ? "Taper-Tag – bewusst wenig spielen." : program.dayMode === "auditionDay" ? "Probespieltag – nur Einspielen." : "Probespiel-Vorbereitung: Das Repertoire kommt aus deinen Probespielen."}
    </div>
  {/if}
  {#each program.warnings ?? [] as w}
    <div class="notice" role="status">{w}</div>
  {/each}

  <div class="totalbar card" class:off={diff !== 0}>
    <strong>{total} Min.</strong>
    <span class="muted">von {program.lengthMin}</span>
    {#if diff !== 0}<span class="diff">{diff > 0 ? `+${diff}` : diff} Min. gegenüber dem Ziel</span>{/if}
  </div>

  <div class="actions">
    <button onclick={reroll}>Neu würfeln</button>
    <button onclick={() => (adding = true)}>+ Übung</button>
    <button onclick={() => (naming = !naming)}>Als Vorlage speichern</button>
    <button class="primary" disabled={!inProgram.size} onclick={start}>Starten</button>
  </div>
  {#if naming}
    <form class="card nameform" onsubmit={(e) => { e.preventDefault(); void saveTemplate(); }}>
      <!-- svelte-ignore a11y_autofocus -->
      <input bind:value={name} placeholder="Name der Vorlage" aria-label="Name der Vorlage" autofocus />
      <button class="primary" type="submit" disabled={!name.trim()}>Speichern</button>
    </form>
  {/if}
  {#if flash}<div class="notice" role="status">{flash}</div>{/if}

  {#if !program.items.length}
    <p class="muted">Das Programm ist leer.</p>
  {/if}

  <ol class="list" bind:this={listEl}>
    {#each program.items as it, i (i)}
      {@const d = describe(it)}
      {#if it.type === "exercise" && it.instrument && lastInstrument(i) && it.instrument !== lastInstrument(i)}
        <li class="switch" aria-label="Instrumentenwechsel">Wechsel auf {it.instrument}</li>
      {/if}
      <li class="row card" class:dragging={dragIndex === i} data-row>
        <button
          class="handle" aria-label="Verschieben (Ziehen oder Pfeiltasten)"
          onpointerdown={(e) => dragStart(e, i)} onpointermove={dragMove} onpointerup={dragEnd} onpointercancel={dragEnd}
          onkeydown={(e) => handleKey(e, i)}
        >⋮⋮</button>

        {#if it.type === "pause"}
          <span class="dot pause"></span>
          <span class="info"><strong>Pause – Ansatz entspannen</strong><span class="muted">Pause</span></span>
        {:else}
          <span class="dot" style:background={d?.c?.color ?? "var(--border)"}></span>
          <span class="info">
            {#if d?.e}
              <a href={`#/uebungen/${d.e.id}`}><strong>{d.e.title}</strong></a>
            {:else}
              <strong class="muted">(Übung gelöscht)</strong>
            {/if}
            <span class="muted">{PHASE_LABEL[it.phase]}{d?.sub ? ` · ${d.sub}` : ""}</span>
          </span>
        {/if}

        <span class="dur">
          <button onclick={() => commit(changeDuration(program!.items, i, -1))} disabled={it.durationMin <= 1} aria-label="Eine Minute weniger">−</button>
          <span class="min">{it.durationMin}<small> Min.</small></span>
          <button onclick={() => commit(changeDuration(program!.items, i, 1))} aria-label="Eine Minute mehr">+</button>
        </span>

        {#if it.type === "exercise"}
          <button class="icon" class:on={it.locked} aria-pressed={it.locked} aria-label={it.locked ? "Entsperren" : "Sperren"} title="Gesperrte Schritte bleiben beim Neu-Würfeln" onclick={() => commit(toggleLock(program!.items, i))}>{it.locked ? "🔒" : "🔓"}</button>
          <button class="icon" aria-label="Tauschen" title="Andere Übung aus derselben Kategorie" onclick={() => swap(i)}>⇄</button>
        {/if}
        <button class="icon danger" aria-label="Entfernen" onclick={() => commit(removeItem(program!.items, i))}>×</button>
      </li>
    {/each}
  </ol>

  {#if adding}
    <AddExerciseDialog exclude={inProgram} oncancel={() => (adding = false)} onpick={addExercise} />
  {/if}
{/if}

<style>
  .totalbar { display: flex; gap: .8rem; align-items: baseline; flex-wrap: wrap; margin: .8rem 0; }
  .totalbar strong { font-size: 1.4rem; }
  .totalbar.off { border-color: var(--danger); }
  .diff { color: var(--danger); }
  .actions { display: flex; gap: .6rem; flex-wrap: wrap; margin-bottom: 1rem; }
  .nameform { display: flex; gap: .6rem; margin-bottom: 1rem; }
  .nameform input { flex: 1; min-height: var(--tap); padding: 0 .7rem; border-radius: 10px; border: 1px solid var(--border); background: var(--bg); }
  .list { list-style: none; margin: 0; padding: 0; display: grid; gap: .5rem; }
  .row { display: flex; align-items: center; gap: .6rem; padding: .5rem .6rem; }
  .row.dragging { box-shadow: 0 4px 16px rgba(0, 0, 0, .25); border-color: var(--accent); }
  .handle { touch-action: none; cursor: grab; border: none; background: transparent; color: var(--text-muted); padding: 0 .3rem; min-width: 32px; }
  .switch { font-size: .85rem; color: var(--accent); font-weight: 600; padding: 0 .6rem; }
  .dot { width: 14px; height: 14px; border-radius: 50%; flex: none; }
  .dot.pause { background: transparent; border: 2px dashed var(--text-muted); }
  .info { flex: 1; display: grid; min-width: 0; }
  .info a { color: inherit; text-decoration: none; }
  .info .muted { font-size: .85rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .dur { display: flex; align-items: center; gap: .3rem; }
  .dur button { padding: 0; }
  .min { min-width: 3.6rem; text-align: center; font-variant-numeric: tabular-nums; font-weight: 600; }
  .min small { font-weight: 400; color: var(--text-muted); }
  .icon { padding: 0; font-size: 1.1rem; }
  .icon.on { background: var(--surface-2); border-color: var(--accent); }
  @media (max-width: 699px) {
    .row { flex-wrap: wrap; }
    .info { flex-basis: calc(100% - 80px); }
  }
</style>
