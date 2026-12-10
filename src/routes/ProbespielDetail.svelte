<script lang="ts">
  import { db } from "../db/db";
  import {
    activeAudition, addItems, applyPastedRows, daysUntil, deleteAudition, duplicateAudition, itemFromExercise, moveInList, setActiveAudition,
    updateAudition, type PasteRow,
  } from "../db/auditions";
  import type { Audition, AuditionItem, Category, Exercise } from "../db/types";
  import AddExerciseDialog from "../components/AddExerciseDialog.svelte";
  import PasteListDialog from "../components/PasteListDialog.svelte";
  import { parseLine } from "../auditions/parse";
  import { app } from "../lib/app.svelte";
  import { live } from "../lib/live.svelte";
  import { navigate } from "../lib/router.svelte";

  let { id }: { id: string } = $props();

  // svelte-ignore state_referenced_locally
  const audition = live<Audition | undefined>(() => db.auditions.get(id), undefined);
  const all = live<Audition[]>(() => db.auditions.toArray(), []);
  const exercises = live<Exercise[]>(() => db.exercises.toArray(), []);
  const categories = live<Category[]>(() => db.categories.toArray(), []);

  const a = $derived(audition.value);
  const exById = $derived(new Map(exercises.value.map((e) => [e.id, e])));
  const isActive = $derived(a ? activeAudition(all.value, app.settings?.activeAuditionId, new Date())?.id === a.id : false);
  const days = $derived(a ? daysUntil(a.date, new Date()) : 0);

  let adding = $state(false);
  let pasting = $state(false);
  let quick = $state(false);
  let q = $state({ composer: "", work: "", passage: "", voice: "", instrument: "", kind: "excerpt" as AuditionItem["kind"] });
  let open = $state<number | null>(null);

  const setItems = (items: AuditionItem[]) => updateAudition(db, id, { items });
  const patch = (p: Partial<Audition>) => updateAudition(db, id, p);

  async function addExisting(e: Exercise) {
    adding = false;
    const cat = categories.value.find((c) => c.id === e.categoryIds[0]);
    const kind = cat?.name === "Solo-Literatur" ? "required" : "excerpt";
    await setItems(addItems(a!.items, [itemFromExercise(e, kind)]));
  }

  async function applyPaste(rows: PasteRow[]) {
    const { items } = await applyPastedRows(db, rows, categories.value);
    await setItems(addItems(a!.items, items));
    pasting = false;
  }

  async function createQuick() {
    const parsed = { raw: `${q.composer} ${q.work}`.trim(), composer: q.composer.trim() || undefined, work: q.work.trim() || undefined, passage: q.passage.trim() || undefined,
      voice: q.voice.trim() || undefined, instrument: q.instrument.trim() || undefined, kind: q.kind };
    if (!parsed.work && !parsed.composer) return;
    const { items } = await applyPastedRows(db, [{ parsed: { ...parseLine(parsed.raw), ...parsed }, include: true }], categories.value);
    await setItems(addItems(a!.items, items));
    q = { composer: "", work: "", passage: "", voice: "", instrument: "", kind: "excerpt" };
    quick = false;
  }

  const editItem = (i: number, p: Partial<AuditionItem>) => setItems(a!.items.map((it, k) => (k === i ? { ...it, ...p } : it)));

  async function remove() {
    if (!a || !confirm(`Probespiel „${a.orchestra}“ löschen? Die Stellen als Übungen bleiben erhalten.`)) return;
    await deleteAudition(db, id);
    navigate("/probespiele");
  }

  async function duplicate() {
    const copy = await duplicateAudition(db, id);
    if (copy) navigate(`/probespiele/${copy.id}`);
  }
</script>

<p><a href="#/probespiele">‹ Probespiele</a></p>

{#if audition.loaded && !a}
  <h1>Probespiel nicht gefunden</h1>
{:else if a}
  <h1>{a.orchestra}{a.position ? ` · ${a.position}` : ""}</h1>
  <p class="muted">
    {new Date(`${a.date}T12:00:00`).toLocaleDateString("de-DE", { weekday: "long", day: "2-digit", month: "long", year: "numeric" })}{a.time ? `, ${a.time} Uhr` : ""}
    {#if a.status === "planned"} · <strong>{days === 0 ? "heute" : days === 1 ? "morgen" : days > 0 ? `noch ${days} Tage` : `${-days} Tage her`}</strong>{/if}
  </p>

  <div class="actions">
    {#if a.status === "planned"}
      <button class:primary={!isActive} disabled={isActive} onclick={() => setActiveAudition(db, a.id)}>{isActive ? "Aktives Probespiel" : "Als aktiv verwenden"}</button>
    {/if}
    <button onclick={duplicate}>Duplizieren</button>
    <button class="danger" onclick={remove}>Löschen</button>
  </div>

  <details class="card edit">
    <summary>Angaben bearbeiten</summary>
    <div class="grid">
      <label>Orchester<input value={a.orchestra} onchange={(e) => patch({ orchestra: e.currentTarget.value.trim() || a.orchestra })} /></label>
      <label>Position<input value={a.position ?? ""} onchange={(e) => patch({ position: e.currentTarget.value.trim() || undefined })} /></label>
      <label>Datum<input type="date" value={a.date} onchange={(e) => e.currentTarget.value && patch({ date: e.currentTarget.value })} /></label>
      <label>Uhrzeit<input type="time" value={a.time ?? ""} onchange={(e) => patch({ time: e.currentTarget.value || undefined })} /></label>
      <label>Ort<input value={a.location ?? ""} onchange={(e) => patch({ location: e.currentTarget.value.trim() || undefined })} /></label>
      <label>Status
        <select value={a.status} onchange={(e) => patch({ status: e.currentTarget.value as Audition["status"] })}>
          <option value="planned">geplant</option><option value="done">abgeschlossen</option><option value="cancelled">abgesagt</option>
        </select>
      </label>
      <label>Spiel-Limit pro Tag (Min.)<input type="number" min="0" value={a.dailyPlayLimitMin} onchange={(e) => patch({ dailyPlayLimitMin: Math.max(0, Number(e.currentTarget.value)) })} /></label>
      <label>Limit ohne Instrument (Min.)<input type="number" min="0" value={a.dailyOffInstrumentLimitMin} onchange={(e) => patch({ dailyOffInstrumentLimitMin: Math.max(0, Number(e.currentTarget.value)) })} /></label>
    </div>
    <label class="wide">Notizen<textarea rows="3" value={a.notes ?? ""} onchange={(e) => patch({ notes: e.currentTarget.value.trim() || undefined })}></textarea></label>
  </details>

  <h2>Programm ({a.items.length})</h2>
  <div class="actions">
    <button class="primary" onclick={() => (pasting = true)}>Liste einfügen …</button>
    <button onclick={() => (adding = true)}>+ Stelle aus der Datenbank</button>
    <button onclick={() => (quick = !quick)}>+ Neu anlegen</button>
  </div>

  {#if quick}
    <form class="card quick" onsubmit={(e) => { e.preventDefault(); void createQuick(); }}>
      <input placeholder="Komponist" bind:value={q.composer} aria-label="Komponist" />
      <input placeholder="Werk" bind:value={q.work} aria-label="Werk" />
      <input placeholder="Abschnitt" bind:value={q.passage} aria-label="Abschnitt" />
      <input placeholder="Stimme (z. B. 2. Trp)" bind:value={q.voice} aria-label="Stimme" />
      <input placeholder="Instrument (z. B. Es)" bind:value={q.instrument} aria-label="Instrument" />
      <select bind:value={q.kind} aria-label="Art"><option value="excerpt">Orchesterstelle</option><option value="required">Pflichtstück</option></select>
      <button class="primary" type="submit" disabled={!q.work.trim() && !q.composer.trim()}>Anlegen</button>
    </form>
  {/if}

  {#if !a.items.length}
    <p class="muted">Noch keine Stellen. Füge die Liste aus der Einladung ein oder wähle Stellen aus der Datenbank.</p>
  {/if}

  <ol class="items">
    {#each a.items as it, i (it.exerciseId)}
      {@const e = exById.get(it.exerciseId)}
      <li class="card">
        <div class="line">
          <span class="num">{i + 1}</span>
          <span class="info">
            {#if e}<a href={`#/uebungen/${e.id}`}><strong>{e.title}</strong></a>{:else}<strong class="muted">(Übung gelöscht)</strong>{/if}
            <span class="muted small">
              {it.kind === "required" ? "Pflichtstück" : "Orchesterstelle"}{it.voice ? ` · ${it.voice}` : ""}{it.instrument ? ` · ${it.instrument}` : ""}
              {#if e && !e.pageRefs.length} · <span class="warn">Noten fehlen</span>{/if}
            </span>
          </span>
          <span class="btns">
            <button onclick={() => setItems(moveInList(a.items, i, i - 1))} disabled={i === 0} aria-label="Nach oben">↑</button>
            <button onclick={() => setItems(moveInList(a.items, i, i + 1))} disabled={i === a.items.length - 1} aria-label="Nach unten">↓</button>
            <button onclick={() => (open = open === i ? null : i)} aria-expanded={open === i} aria-label="Angaben">⋯</button>
            <button class="danger" onclick={() => setItems(a.items.filter((_, k) => k !== i))} aria-label="Entfernen">×</button>
          </span>
        </div>
        {#if open === i}
          <div class="grid sub">
            <label>Art<select value={it.kind} onchange={(ev) => editItem(i, { kind: ev.currentTarget.value as AuditionItem["kind"] })}><option value="excerpt">Orchesterstelle</option><option value="required">Pflichtstück</option></select></label>
            <label>Stimme<input value={it.voice ?? ""} onchange={(ev) => editItem(i, { voice: ev.currentTarget.value.trim() || undefined })} /></label>
            <label>Instrument<input value={it.instrument ?? ""} onchange={(ev) => editItem(i, { instrument: ev.currentTarget.value.trim() || undefined })} /></label>
            <label>Abschnitt<input value={it.passage ?? ""} onchange={(ev) => editItem(i, { passage: ev.currentTarget.value.trim() || undefined })} /></label>
            <label class="wide">Notiz für dieses Probespiel<input value={it.note ?? ""} onchange={(ev) => editItem(i, { note: ev.currentTarget.value.trim() || undefined })} /></label>
          </div>
        {/if}
      </li>
    {/each}
  </ol>

  {#if adding}
    <AddExerciseDialog exclude={new Set(a.items.map((i) => i.exerciseId))} oncancel={() => (adding = false)} onpick={addExisting} />
  {/if}
  {#if pasting}
    <PasteListDialog exercises={exercises.value} oncancel={() => (pasting = false)} onapply={applyPaste} />
  {/if}
{/if}

<style>
  .actions { display: flex; gap: .6rem; flex-wrap: wrap; margin: .8rem 0; }
  .edit { margin-bottom: 1rem; }
  .edit summary { min-height: var(--tap); display: flex; align-items: center; cursor: pointer; font-weight: 600; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: .6rem; margin-top: .5rem; }
  label { display: grid; gap: .15rem; font-size: .85rem; color: var(--text-muted); }
  label.wide { grid-column: 1 / -1; margin-top: .5rem; }
  input, select, textarea { min-height: var(--tap); padding: .3rem .6rem; border-radius: 10px; border: 1px solid var(--border); background: var(--bg); width: 100%; min-width: 0; }
  .quick { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: .5rem; margin-bottom: 1rem; }
  .items { list-style: none; margin: 0; padding: 0; display: grid; gap: .5rem; }
  .line { display: flex; align-items: center; gap: .7rem; }
  .num { width: 1.8rem; text-align: right; color: var(--text-muted); font-variant-numeric: tabular-nums; }
  .info { flex: 1; display: grid; min-width: 0; }
  .info a { color: inherit; text-decoration: none; }
  .small { font-size: .85rem; }
  .warn { color: var(--danger); }
  .btns { display: flex; gap: .3rem; }
  .btns button { padding: 0; }
  .sub { margin-top: .6rem; padding-top: .6rem; border-top: 1px solid var(--border); }
</style>
