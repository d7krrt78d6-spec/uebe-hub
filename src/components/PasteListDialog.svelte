<script lang="ts">
  import { bestAutoMatch, matchExercises, parseList, makeTitle, type Match, type ParsedLine } from "../auditions/parse";
  import type { PasteRow } from "../db/auditions";
  import type { Exercise } from "../db/types";

  let { exercises, onapply, oncancel }: { exercises: Exercise[]; onapply: (rows: PasteRow[]) => void | Promise<void>; oncancel: () => void } = $props();

  interface Row { parsed: ParsedLine; include: boolean; choice: string; matches: Match[] }

  let text = $state("");
  let rows = $state<Row[]>([]);
  let analysed = $state(false);
  let busy = $state(false);

  function analyse() {
    rows = parseList(text).map((parsed) => {
      const matches = matchExercises(parsed, exercises);
      return { parsed, include: true, choice: bestAutoMatch(matches)?.exercise.id ?? "new", matches };
    });
    analysed = true;
  }

  /** After a correction the candidates are searched again; the choice is only changed if it was an automatic one. */
  function refresh(r: Row) {
    r.matches = matchExercises(r.parsed, exercises);
    if (r.choice !== "new" && !r.matches.some((m) => m.exercise.id === r.choice)) r.choice = bestAutoMatch(r.matches)?.exercise.id ?? "new";
  }

  const included = $derived(rows.filter((r) => r.include));
  const fresh = $derived(included.filter((r) => r.choice === "new").length);

  async function apply() {
    busy = true;
    try {
      await onapply(rows.map((r) => ({ parsed: r.parsed, include: r.include, useExerciseId: r.choice === "new" ? undefined : r.choice })));
    } finally { busy = false; }
  }
</script>

<div class="backdrop">
  <div class="dialog card" role="dialog" aria-modal="true" aria-label="Liste einfügen">
    <h1>Liste einfügen</h1>
    {#if !analysed}
      <p class="muted">Kopiere die Stellenliste aus der Einladung hierher (eine Stelle pro Zeile oder durch Semikolon getrennt). Es wird nichts angelegt, bevor du die Vorschau bestätigt hast.</p>
      <!-- svelte-ignore a11y_autofocus -->
      <textarea rows="8" bind:value={text} placeholder="Strauss Heldenleben 4 T. vor 59 bis 6 T. nach 74 (2. Trp)&#10;Mahler 5. Sinfonie, 1. Satz, Beginn bis Ziffer 3 (1. Trp in B)" aria-label="Stellenliste" autofocus></textarea>
      <div class="actions">
        <button onclick={oncancel}>Abbrechen</button>
        <button class="primary" disabled={!text.trim()} onclick={analyse}>Analysieren</button>
      </div>
    {:else}
      <p class="muted small">Prüfe und korrigiere die Erkennung. Gibt es die Stelle schon, wird sie verwendet. Bei anderer Stimme oder anderem Instrument bietet die App eine eigene Übung an.</p>
      {#if !rows.length}<p>Keine Zeilen erkannt.</p>{/if}
      <ul class="rows">
        {#each rows as r, i (i)}
          <li class:off={!r.include}>
            <label class="inc"><input type="checkbox" bind:checked={r.include} aria-label={`Zeile ${i + 1} übernehmen`} /></label>
            <div class="fields">
              <span class="raw muted">{r.parsed.raw}</span>
              <div class="grid">
                <input placeholder="Komponist" bind:value={r.parsed.composer} oninput={() => refresh(r)} aria-label="Komponist" />
                <input placeholder="Werk" bind:value={r.parsed.work} oninput={() => refresh(r)} aria-label="Werk" />
                <input placeholder="Abschnitt" bind:value={r.parsed.passage} oninput={() => refresh(r)} aria-label="Abschnitt" />
                <input placeholder="Stimme" bind:value={r.parsed.voice} oninput={() => refresh(r)} aria-label="Stimme" />
                <input placeholder="Instrument" bind:value={r.parsed.instrument} oninput={() => refresh(r)} aria-label="Instrument" />
                <select bind:value={r.parsed.kind} aria-label="Art"><option value="excerpt">Orchesterstelle</option><option value="required">Pflichtstück</option></select>
              </div>
              <select bind:value={r.choice} aria-label="Zuordnung">
                <option value="new">Neu anlegen: {makeTitle(r.parsed)}</option>
                {#each r.matches as m (m.exercise.id)}
                  <option value={m.exercise.id}>
                    Vorhanden: {m.exercise.title} ({Math.round(m.score * 100)} %){!m.sameVoice ? ", andere Stimme" : ""}{!m.sameInstrument ? ", anderes Instrument" : ""}
                  </option>
                {/each}
              </select>
            </div>
          </li>
        {/each}
      </ul>
      <p class="muted small">{included.length} von {rows.length} Zeilen werden übernommen, {fresh} davon als neue Übung (ohne Noten).</p>
      <div class="actions">
        <button onclick={() => (analysed = false)}>Zurück</button>
        <button onclick={oncancel}>Abbrechen</button>
        <button class="primary" disabled={!included.length || busy} onclick={apply}>Übernehmen</button>
      </div>
    {/if}
  </div>
</div>

<style>
  .backdrop { position: fixed; inset: 0; z-index: 70; background: rgba(0, 0, 0, .45); display: flex; align-items: center; justify-content: center; padding: calc(1rem + var(--sai-top)) 1rem calc(1rem + var(--sai-bottom)); }
  .dialog { width: min(900px, 100%); max-height: 100%; overflow-y: auto; display: grid; gap: .6rem; }
  .dialog h1 { margin: 0; font-size: 1.4rem; }
  textarea { width: 100%; padding: .6rem; border-radius: 10px; border: 1px solid var(--border); background: var(--bg); }
  .rows { list-style: none; margin: 0; padding: 0; display: grid; gap: .6rem; }
  .rows li { display: flex; gap: .6rem; align-items: flex-start; padding: .5rem; border: 1px solid var(--border); border-radius: 10px; }
  .rows li.off { opacity: .5; }
  .inc input { width: 24px; height: 24px; margin-top: .4rem; accent-color: var(--accent); }
  .fields { flex: 1; display: grid; gap: .35rem; min-width: 0; }
  .raw { font-size: .82rem; overflow-wrap: anywhere; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: .35rem; }
  input, select { min-height: var(--tap); padding: 0 .6rem; border-radius: 10px; border: 1px solid var(--border); background: var(--bg); min-width: 0; width: 100%; }
  .small { font-size: .88rem; margin: 0; }
  .actions { display: flex; justify-content: flex-end; gap: .7rem; flex-wrap: wrap; }
</style>
