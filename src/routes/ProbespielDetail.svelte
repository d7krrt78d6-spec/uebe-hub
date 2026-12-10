<script lang="ts">
  import { db } from "../db/db";
  import {
    activeAudition, addItems, applyPastedRows, clearResult, daysUntil, deleteAudition, saveResult, duplicateAudition, itemFromExercise, moveInList, setActiveAudition,
    setReadiness, updateAudition, type PasteRow,
  } from "../db/auditions";
  import type { Audition, AuditionItem, Category, Exercise, Session } from "../db/types";
  import AddExerciseDialog from "../components/AddExerciseDialog.svelte";
  import PasteListDialog from "../components/PasteListDialog.svelte";
  import { parseLine } from "../auditions/parse";
  import { LEVELS, LEVEL_COLOR, levelName, levelOf, progress, sortedIndices, summaryText, warningText, warnings, type SortKey } from "../auditions/readiness";
  import ReadinessPicker from "../components/ReadinessPicker.svelte";
  import { startSingle } from "../practice/start";
  import { dayBudgets } from "../offinstrument/logic";
  import { OUTCOMES, OUTCOME_LABEL, makeResult, prepStats, type Outcome } from "../auditions/archive";
  import { daysSince } from "../lib/exerciseQuery";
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
  let sort = $state<SortKey>("order");

  const sessions = live<Session[]>(() => db.sessions.toArray(), []);
  const budgets = $derived(dayBudgets(sessions.value, new Date()));

  // result of the audition (after the date) and archive statistics
  const past = $derived(!!a && (a.status !== "planned" || days < 0));
  const stats = $derived(a && past ? prepStats(a, sessions.value, exById) : undefined);
  let editingResult = $state(false);
  let outcome = $state<Outcome>("round2");
  let asked = $state<string[]>([]);
  let resultNotes = $state("");
  function openResult() {
    outcome = a?.result?.outcome ?? "round2";
    asked = [...(a?.result?.playedItemIds ?? [])];
    resultNotes = a?.result?.notes ?? "";
    editingResult = true;
  }
  const toggleAsked = (id: string) => (asked = asked.includes(id) ? asked.filter((x) => x !== id) : [...asked, id]);
  async function submitResult() {
    if (!a) return;
    await saveResult(db, a.id, makeResult(a, exById, { outcome, playedItemIds: asked, notes: resultNotes }, new Date()));
    editingResult = false;
  }
  const askedSet = $derived(new Set(a?.result?.playedItemIds ?? []));
  const snapshotName = (id: string) => (a?.result?.readinessAtDate?.[id] ? levelName(a.result.readinessAtDate[id], names) : undefined);
  const sims = $derived(sessions.value.filter((s) => s.kind === "simulation" && s.auditionId === id).sort((x, y) => y.startedAt.localeCompare(x.startedAt)));
  const resultCount = (s: Session) => ({
    clean: s.entries.filter((e) => e.result === "clean").length, shaky: s.entries.filter((e) => e.result === "shaky").length, miss: s.entries.filter((e) => e.result === "miss").length,
  });
  const names = $derived(app.settings?.readinessNames ?? ["Neu", "Unsicher", "Sicher", "Probespielreif"]);
  const prog = $derived(a ? progress(a.items, exById) : undefined);
  const order = $derived(a ? sortedIndices(a.items, exById, sort, new Date()) : []);
  const warnByItem = $derived(a ? a.items.map((it) => warnings(exById.get(it.exerciseId), days, new Date())) : []);
  const warnTotals = $derived.by(() => {
    const t = { noMusic: 0, notPlayed: 0, stillNew: 0 };
    for (const ws of warnByItem) for (const w of ws) if (w.kind in t) t[w.kind as keyof typeof t]++;
    return t;
  });
  const lastText = (e: Exercise | undefined) => {
    if (!e?.lastPracticedAt) return "noch nie gespielt";
    const d = Math.floor(daysSince(e.lastPracticedAt, new Date()));
    return d <= 0 ? "heute gespielt" : d === 1 ? "gestern gespielt" : `vor ${d} Tagen gespielt`;
  };
  async function practice(e: Exercise) {
    if (await startSingle(e)) navigate("/ueben");
  }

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
    {#if a.items.length}<a class="btn" href={`#/simulation/${a.id}`}>Simulation starten</a>{/if}
    <a class="btn" href={`#/ohne-instrument?audition=${a.id}`}>Ohne Instrument</a>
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

  {#if prog && a.items.length}
    <section class="card overview" aria-label="Bereitschaft">
      <div class="ohead">
        <strong class="big">{summaryText(a, prog)}</strong>
        {#if a.status === "planned"}<span class="muted">{days >= 0 ? `noch ${days} ${days === 1 ? "Tag" : "Tage"}` : "Termin vorbei"}</span>{/if}
      </div>
      <p class="muted small budgets">Heute: gespielt {budgets.playedMin} von {a.dailyPlayLimitMin} Min. · ohne Instrument {budgets.offMin} von {a.dailyOffInstrumentLimitMin} Min.</p>
      <div class="stack" role="img" aria-label={LEVELS.map((l) => `${levelName(l, names)}: ${prog.counts[l]}`).join(", ")}>
        {#each [...LEVELS].reverse() as l (l)}
          {#if prog.counts[l]}<span style:flex={prog.counts[l]} style:background={LEVEL_COLOR[l]}></span>{/if}
        {/each}
      </div>
      <div class="legend">
        {#each [...LEVELS].reverse() as l (l)}
          <span><i style:background={LEVEL_COLOR[l]}></i>{levelName(l, names)} {prog.counts[l]}</span>
        {/each}
      </div>
      {#if warnTotals.noMusic || warnTotals.notPlayed || warnTotals.stillNew}
        <ul class="warns" role="status">
          {#if warnTotals.noMusic}<li>{warnTotals.noMusic} {warnTotals.noMusic === 1 ? "Stelle" : "Stellen"} ohne Noten</li>{/if}
          {#if warnTotals.notPlayed}<li>{warnTotals.notPlayed} {warnTotals.notPlayed === 1 ? "Stelle" : "Stellen"} seit mehr als 7 Tagen nicht gespielt</li>{/if}
          {#if warnTotals.stillNew}<li>{warnTotals.stillNew} {warnTotals.stillNew === 1 ? "Stelle ist" : "Stellen sind"} bei weniger als 14 Tagen Restzeit noch „{levelName("new", names)}“</li>{/if}
        </ul>
      {/if}
    </section>
  {/if}

  {#if past}
    <section class="card result" aria-label="Ergebnis">
      <strong>Ergebnis</strong>
      {#if a.result && !editingResult}
        <p><span class="badge">{OUTCOME_LABEL[a.result.outcome]}</span></p>
        {#if a.result.playedItemIds.length}
          <p class="muted small">Verlangt wurden: {a.result.playedItemIds.map((id) => exById.get(id)?.title ?? "(gelöscht)").join(", ")}</p>
        {/if}
        {#if a.result.notes}<p class="pre">{a.result.notes}</p>{/if}
        <div class="actions">
          <button onclick={openResult}>Bearbeiten</button>
          <button class="danger" onclick={() => clearResult(db, a.id)}>Ergebnis entfernen</button>
        </div>
      {:else if editingResult || !a.result}
        {#if !editingResult}
          <p class="muted">Der Termin ist vorbei. Wie ist es gelaufen?</p>
          <button class="primary" onclick={openResult}>Ergebnis eintragen</button>
        {:else}
          <form class="resform" onsubmit={(e) => { e.preventDefault(); void submitResult(); }}>
            <div class="chips" role="group" aria-label="Ausgang">
              {#each OUTCOMES as o (o)}
                <button type="button" class="chip" class:on={outcome === o} aria-pressed={outcome === o} onclick={() => (outcome = o)}>{OUTCOME_LABEL[o]}</button>
              {/each}
            </div>
            {#if a.items.length}
              <fieldset>
                <legend>Welche Stellen wurden verlangt?</legend>
                {#each a.items as it (it.exerciseId)}
                  <label class="check"><input type="checkbox" checked={asked.includes(it.exerciseId)} onchange={() => toggleAsked(it.exerciseId)} /> {exById.get(it.exerciseId)?.title ?? "(gelöscht)"}{it.passage ? ` · ${it.passage}` : ""}</label>
                {/each}
              </fieldset>
            {/if}
            <label class="notebox">Notizen (Rückmeldung der Kommission, eigene Eindrücke)
              <textarea rows="4" bind:value={resultNotes}></textarea>
            </label>
            <div class="actions">
              <button class="primary" type="submit">Speichern</button>
              <button type="button" onclick={() => (editingResult = false)}>Abbrechen</button>
            </div>
          </form>
        {/if}
      {/if}
    </section>
  {/if}

  {#if stats}
    <section class="card" aria-label="Vorbereitung">
      <strong>Vorbereitung</strong>
      <ul class="prep">
        <li><span>Spielzeit gesamt</span><strong>{stats.playedMin} Min.</strong></li>
        <li><span>davon an den Stellen des Programms</span><strong>{stats.piecesMin} Min.</strong></li>
        <li><span>Simulationen</span><strong>{stats.simulations}</strong></li>
        <li><span>Ohne Instrument</span><strong>{stats.offInstrumentMin} Min.</strong></li>
      </ul>
      <p class="muted small">{stats.levelsFromSnapshot ? "Stand am Termin" : "Aktueller Stand"}:
        {LEVELS.map((l) => `${levelName(l, names)} ${stats.levels[l]}`).join(" · ")}</p>
    </section>
  {/if}

  {#if sims.length}
    <section class="card" aria-label="Simulationen">
      <strong>Simulationen ({sims.length})</strong>
      <ul class="simlist">
        {#each sims as s (s.id)}
          {@const r = resultCount(s)}
          <li><a href={`#/verlauf/${s.id}`}>{new Date(s.startedAt).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" })}</a>
            <span class="muted">{s.actualMin} Min. · {r.clean} sauber, {r.shaky} wackelig, {r.miss} daneben</span></li>
        {/each}
      </ul>
    </section>
  {/if}

  <h2>Programm ({a.items.length})</h2>
  {#if a.items.length > 1}
    <label class="sortrow">Sortierung
      <select bind:value={sort}>
        <option value="order">Reihenfolge der Einladung</option><option value="level">Schwächste zuerst</option><option value="lastPlayed">Am längsten nicht gespielt zuerst</option>
      </select>
    </label>
  {/if}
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
    {#each order as i (a.items[i].exerciseId)}
      {@const it = a.items[i]}
      {@const e = exById.get(it.exerciseId)}
      <li class="card">
        <div class="line">
          <span class="lamp" style:background={LEVEL_COLOR[levelOf(e)]} title={levelName(levelOf(e), names)}></span>
          <span class="num">{i + 1}</span>
          <span class="info">
            {#if e}<a href={`#/uebungen/${e.id}`}><strong>{e.title}</strong></a>{:else}<strong class="muted">(Übung gelöscht)</strong>{/if}
            <span class="muted small">
              {it.kind === "required" ? "Pflichtstück" : "Orchesterstelle"}{it.voice ? ` · ${it.voice}` : ""}{it.instrument ? ` · ${it.instrument}` : ""}
              · {lastText(e)}{e?.tempoCurrent ? ` · ${e.tempoCurrent} BPM` : ""}
            </span>
            {#if a.result}
              <span class="small">{askedSet.has(it.exerciseId) ? "verlangt" : "nicht verlangt"}{snapshotName(it.exerciseId) ? ` · am Termin: ${snapshotName(it.exerciseId)}` : ""}</span>
            {/if}
            {#if warnByItem[i]?.length}
              <span class="small warn">{warnByItem[i].map(warningText).join(" · ")}</span>
            {/if}
          </span>
          <span class="btns">
            {#if e}<button onclick={() => practice(e)} aria-label="Jetzt üben" title="Jetzt üben">▶</button>
              <a class="btn mini" href={`#/ohne-instrument?audition=${a.id}&ex=${e.id}`} aria-label="Ohne Instrument arbeiten" title="Ohne Instrument arbeiten">🎧</a>{/if}
            {#if sort === "order"}
              <button onclick={() => setItems(moveInList(a.items, i, i - 1))} disabled={i === 0} aria-label="Nach oben">↑</button>
              <button onclick={() => setItems(moveInList(a.items, i, i + 1))} disabled={i === a.items.length - 1} aria-label="Nach unten">↓</button>
            {/if}
            <button onclick={() => (open = open === i ? null : i)} aria-expanded={open === i} aria-label="Angaben">⋯</button>
            <button class="danger" onclick={() => setItems(a.items.filter((_, k) => k !== i))} aria-label="Entfernen">×</button>
          </span>
        </div>
        {#if e}
          <div class="rrow"><ReadinessPicker value={e.readiness} {names} compact onpick={(l) => setReadiness(db, e.id, l)} label={`Stand von ${e.title}`} /></div>
        {/if}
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
  .btn { display: inline-flex; align-items: center; min-height: var(--tap); padding: 0 1rem; border-radius: 12px; text-decoration: none; border: 1px solid var(--accent); background: var(--surface); color: inherit; }
  .result .chips { display: flex; flex-wrap: wrap; gap: .5rem; margin: .5rem 0; }
  .chip { border-radius: 999px; border: 2px solid var(--accent); background: transparent; }
  .chip.on { background: var(--accent); color: var(--accent-text); }
  .badge { background: var(--accent); color: var(--accent-text); border-radius: 999px; padding: .1rem .7rem; font-weight: 600; }
  .resform { display: grid; gap: .7rem; }
  .resform fieldset { border: 1px solid var(--border); border-radius: 10px; }
  .check { display: flex; align-items: center; gap: .6rem; min-height: var(--tap); }
  .notebox { display: grid; gap: .3rem; }
  .pre { white-space: pre-wrap; }
  .prep { list-style: none; margin: .4rem 0; padding: 0; display: grid; gap: .2rem; }
  .prep li { display: flex; justify-content: space-between; gap: 1rem; }
  .mini { min-width: 44px; padding: 0; justify-content: center; }
  .budgets { margin: .2rem 0 .5rem; }
  .simlist { list-style: none; margin: .4rem 0 0; padding: 0; display: grid; gap: .3rem; }
  .simlist li { display: flex; gap: .8rem; flex-wrap: wrap; }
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
  .num { width: 1.6rem; text-align: right; color: var(--text-muted); font-variant-numeric: tabular-nums; }
  .info { flex: 1; display: grid; min-width: 0; }
  .info a { color: inherit; text-decoration: none; }
  .small { font-size: .85rem; }
  .warn { color: var(--danger); }
  .btns { display: flex; gap: .3rem; }
  .lamp { width: 14px; height: 14px; border-radius: 50%; flex: none; }
  .rrow { margin-top: .5rem; padding-left: 2.6rem; }
  .sortrow { display: flex; gap: .6rem; align-items: center; margin: .3rem 0; }
  .sortrow select { width: auto; flex: 1; max-width: 22rem; }
  .overview { display: grid; gap: .6rem; margin: 1rem 0; }
  .ohead { display: flex; justify-content: space-between; align-items: baseline; gap: 1rem; flex-wrap: wrap; }
  .big { font-size: 1.3rem; }
  .stack { display: flex; height: 16px; border-radius: 8px; overflow: hidden; background: var(--surface-2); }
  .legend { display: flex; gap: .9rem; flex-wrap: wrap; font-size: .88rem; color: var(--text-muted); }
  .legend i { display: inline-block; width: 11px; height: 11px; border-radius: 50%; margin-right: .3rem; }
  .warns { margin: 0; padding: .5rem .8rem .5rem 1.4rem; background: var(--warn-bg); color: var(--warn-text); border-radius: 10px; font-size: .92rem; }
  .btns button { padding: 0; }
  .sub { margin-top: .6rem; padding-top: .6rem; border-top: 1px solid var(--border); }
</style>
