<script lang="ts">
  import { db } from "../db/db";
  import { deleteExercise, setFlag, setLinks } from "../db/exercises";
  import { cleanLink } from "../offinstrument/logic";
  import type { Category, Exercise, Session, Source } from "../db/types";
  import ReadinessPicker from "../components/ReadinessPicker.svelte";
  import ScoreViewer from "../components/ScoreViewer.svelte";
  import { app } from "../lib/app.svelte";
  import { setReadiness } from "../db/auditions";
  import { live } from "../lib/live.svelte";
  import { navigate } from "../lib/router.svelte";
  import { startSingle } from "../practice/start";

  let { id }: { id: string } = $props();
  let linkTitle = $state("");
  let linkUrl = $state("");
  let linkError = $state("");

  const phaseLabel = { warmup: "Einblasen", technique: "Technik", repertoire: "Repertoire", cooldown: "Cool-down" } as const;

  // svelte-ignore state_referenced_locally
  const exercise = live<Exercise | undefined>(() => db.exercises.get(id), undefined);
  const categories = live<Category[]>(() => db.categories.toArray(), []);
  const sources = live<Source[]>(() => db.sources.toArray(), []);
  // svelte-ignore state_referenced_locally
  const history = live<{ session: Session; entry: Session["entries"][number] }[]>(async () => {
    const out: { session: Session; entry: Session["entries"][number] }[] = [];
    const all = await db.sessions.orderBy("startedAt").reverse().toArray();
    for (const s of all) for (const entry of s.entries) if (entry.exerciseId === id) out.push({ session: s, entry });
    return out.slice(0, 10);
  }, []);

  // tempo development from all sessions, oldest first
  // svelte-ignore state_referenced_locally
  const tempos = live<{ at: string; bpm: number }[]>(async () => {
    const out: { at: string; bpm: number }[] = [];
    for (const s of await db.sessions.orderBy("startedAt").toArray()) for (const en of s.entries) if (en.exerciseId === id && en.tempo) out.push({ at: s.startedAt, bpm: en.tempo });
    return out;
  }, []);
  const spark = $derived.by(() => {
    const t = tempos.value;
    if (t.length < 2) return "";
    const lo = Math.min(...t.map((x) => x.bpm)), hi = Math.max(...t.map((x) => x.bpm));
    return t.map((x, i) => `${(i / (t.length - 1)) * 200},${30 - ((x.bpm - lo) / Math.max(1, hi - lo)) * 26}`).join(" ");
  });

  const e = $derived(exercise.value);
  const cats = $derived(e ? e.categoryIds.map((cid) => categories.value.find((c) => c.id === cid)).filter((c): c is Category => !!c) : []);
  const source = $derived(e?.sourceId ? sources.value.find((s) => s.id === e.sourceId) : undefined);

  async function practiceNow() {
    if (e && (await startSingle(e))) navigate("/ueben");
  }

  async function remove() {
    if (!e || !confirm(`„${e.title}“ löschen? Der Verlauf bleibt erhalten.`)) return;
    await deleteExercise(db, id);
    navigate("/uebungen");
  }

  const fmt = (iso: string) => new Date(iso).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
</script>

<p><a href="#/uebungen">‹ Übungen</a></p>

{#if exercise.loaded && !e}
  <h1>Übung nicht gefunden</h1>
{:else if e}
  <div class="head">
    <h1>{e.title}</h1>
    <button class="star" class:on={e.favorite} aria-pressed={e.favorite} aria-label="Favorit" onclick={() => setFlag(db, id, "favorite", !e.favorite)}>{e.favorite ? "★" : "☆"}</button>
  </div>
  <div class="chips">
    {#each cats as c, i (c.id)}<span class="chip" style:--c={c.color}>{i === 0 ? "★ " : ""}{c.name}</span>{/each}
    {#if cats[0]}<span class="muted">Abschnitt: {phaseLabel[cats[0].phase]}</span>{/if}
    {#if !e.active}<span class="muted">· inaktiv</span>{/if}
  </div>

  <div class="actions">
    <button class="primary" onclick={practiceNow}>Jetzt üben</button>
    <button disabled title="Programme folgen in Meilenstein 4">Zum Programm hinzufügen</button>
    <a class="btn" href={`#/uebungen/${id}/bearbeiten`}>Bearbeiten</a>
    <button onclick={() => setFlag(db, id, "active", !e.active)}>{e.active ? "Deaktivieren" : "Aktivieren"}</button>
    <button class="danger" onclick={remove}>Löschen</button>
  </div>

  <div class="viewer">
    {#if e.pageRefs.length}
      <ScoreViewer refs={e.pageRefs} title={e.title} layers={e.visibleLayers} />
    {:else}
      <p class="muted pad">Keine Noten verknüpft. Unter „Bearbeiten“ lässt sich eine Seite oder ein Ausschnitt wählen.</p>
    {/if}
  </div>

  <h2>Probespiel-Stand</h2>
  <div class="card">
    <ReadinessPicker value={e.readiness} names={app.settings?.readinessNames ?? []} onpick={(l) => setReadiness(db, id, l)} label="Probespiel-Stand" />
    {#if e.readinessUpdatedAt}<p class="muted small">Zuletzt gesetzt am {fmt(e.readinessUpdatedAt)}. Gilt für alle Probespiele.</p>{/if}
  </div>

  <h2>Aufnahmen und ohne Instrument</h2>
  <div class="card">
    {#if e.links?.length}
      <ul class="linklist">
        {#each e.links as l, i (l.url)}
          <li>
            <a href={l.url} target="_blank" rel="noopener noreferrer">♪ {l.title}</a>
            <button class="danger" aria-label={`${l.title} entfernen`} onclick={() => setLinks(db, id, e.links!.filter((_, k) => k !== i))}>×</button>
          </li>
        {/each}
      </ul>
    {:else}<p class="muted small">Noch keine Links zu Aufnahmen. Sie öffnen sich außerhalb der App (Spotify, YouTube, Naxos …).</p>{/if}
    <form class="linkform" onsubmit={(ev) => { ev.preventDefault(); const l = cleanLink(linkTitle, linkUrl); if (!l) { linkError = "Bitte einen Link mit https:// angeben."; return; } linkError = ""; void setLinks(db, id, [...(e.links ?? []), l]); linkTitle = ""; linkUrl = ""; }}>
      <input bind:value={linkTitle} placeholder="Titel (z. B. Berliner Philharmoniker)" aria-label="Titel des Links" />
      <input bind:value={linkUrl} placeholder="https://…" inputmode="url" aria-label="Adresse des Links" />
      <button type="submit">Link speichern</button>
    </form>
    {#if linkError}<p class="notice small" role="alert">{linkError}</p>{/if}
    <p><a class="btn" href={`#/ohne-instrument?ex=${id}`}>Ohne Instrument arbeiten</a></p>
  </div>

  <h2>Angaben</h2>
  <dl class="card facts">
    <div><dt>Quelle</dt><dd>{source ? source.title : "–"}</dd></div>
    {#if e.composer || e.work}<div><dt>Werk</dt><dd>{[e.composer, e.work].filter(Boolean).join(": ")}</dd></div>{/if}
    {#if e.passage}<div><dt>Abschnitt</dt><dd>{e.passage}</dd></div>{/if}
    {#if e.defaultVoice || e.defaultInstrument}<div><dt>Stimme und Instrument</dt><dd>{[e.defaultVoice, e.defaultInstrument ? `in ${e.defaultInstrument}` : ""].filter(Boolean).join(" ")}</dd></div>{/if}
    <div><dt>Schwierigkeit</dt><dd>{"●".repeat(e.difficulty)}{"○".repeat(5 - e.difficulty)}</dd></div>
    <div><dt>Richtdauer</dt><dd>{e.durationMin} Min.{e.minDurationMin ? ` (mind. ${e.minDurationMin})` : ""}</dd></div>
    <div><dt>Tempo</dt><dd>{e.tempoCurrent ?? "–"} / {e.tempoTarget ?? "–"} BPM</dd></div>
    <div><dt>Geübt</dt><dd>{e.practiceCount}×{e.lastPracticedAt ? `, zuletzt ${fmt(e.lastPracticedAt)}` : ""}</dd></div>
    {#if e.tags.length}<div><dt>Tags</dt><dd>{e.tags.join(", ")}</dd></div>{/if}
  </dl>
  {#if e.instructions}
    <h2>Übehinweise</h2>
    <p class="card pre">{e.instructions}</p>
  {/if}

  {#if tempos.value.length}
    <h2>Tempoentwicklung</h2>
    <div class="card tempo">
      {#if spark}
        <svg viewBox="0 0 200 34" class="spark" role="img" aria-label={`Tempo von ${tempos.value[0].bpm} auf ${tempos.value.at(-1)?.bpm} BPM`}>
          <polyline points={spark} fill="none" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke" />
        </svg>
      {/if}
      <ol class="tlist">
        {#each [...tempos.value].reverse().slice(0, 8) as t (t.at)}<li><span>{fmt(t.at)}</span><strong>{t.bpm} BPM</strong></li>{/each}
      </ol>
    </div>
  {/if}

  <h2>Verlauf</h2>
  {#if history.value.length}
    <ul class="hist card">
      {#each history.value as h (h.session.id)}
        <li>
          <span>{fmt(h.session.startedAt)}</span>
          <span>{h.entry.actualMin} Min.{h.entry.done ? "" : " (nicht fertig)"}</span>
          <span class="muted">{h.entry.tempo ? `${h.entry.tempo} BPM` : ""}</span>
        </li>
      {/each}
    </ul>
  {:else}
    <p class="muted">Noch nicht geübt.</p>
  {/if}
{/if}

<style>
  .linklist { list-style: none; margin: 0 0 .6rem; padding: 0; display: grid; gap: .3rem; }
  .linklist li { display: flex; justify-content: space-between; align-items: center; gap: .6rem; }
  .linkform { display: flex; gap: .5rem; flex-wrap: wrap; }
  .linkform input { flex: 1 1 200px; min-height: var(--tap); padding: 0 .7rem; border-radius: 10px; border: 1px solid var(--border); background: var(--bg); }
  .btn { display: inline-flex; align-items: center; min-height: var(--tap); padding: 0 1rem; border-radius: 12px; text-decoration: none; border: 1px solid var(--accent); color: inherit; }
  .head { display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
  .star { font-size: 1.5rem; background: transparent; border: none; }
  .star.on { color: #d9a321; }
  .chips { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; }
  .chip { border: 2px solid var(--c); border-radius: 999px; padding: .1rem .8rem; }
  .actions { display: flex; gap: .6rem; flex-wrap: wrap; margin: 1rem 0; }
  .btn { display: inline-flex; align-items: center; min-height: var(--tap); padding: 0 1rem; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); color: inherit; text-decoration: none; }
  .viewer { height: min(72vh, 760px); border: 1px solid var(--border); border-radius: var(--radius); overflow: hidden; }
  .pad { padding: 1rem; }
  .facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: .8rem 1.5rem; margin: 0; }
  .facts div { display: grid; }
  dt { color: var(--text-muted); font-size: .85rem; }
  dd { margin: 0; }
  .pre { white-space: pre-wrap; }
  .small { font-size: .85rem; margin: .4rem 0 0; }
  .spark { width: 100%; height: 70px; }
  .tlist { list-style: none; margin: .4rem 0 0; padding: 0; display: grid; }
  .tlist li { display: flex; justify-content: space-between; min-height: 32px; align-items: center; }
  .hist { list-style: none; margin: 0; padding: .4rem 1rem; display: grid; }
  .hist li { display: flex; justify-content: space-between; gap: 1rem; min-height: 40px; align-items: center; }
</style>
