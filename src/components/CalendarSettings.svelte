<script lang="ts">
  import { db } from "../db/db";
  import { deleteCalendar, importCalendar, setAllDayMode } from "../db/calendars";
  import type { CalendarSource } from "../db/types";
  import { app, updateSettings } from "../lib/app.svelte";
  import { live } from "../lib/live.svelte";

  const calendars = live<CalendarSource[]>(() => db.calendars.toArray(), []);
  const s = $derived(app.settings!);
  let busy = $state(false);
  let messages = $state<string[]>([]);

  async function pick(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const files = [...(input.files ?? [])];
    if (!files.length) return;
    busy = true;
    messages = [];
    for (const f of files) {
      try {
        const r = await importCalendar(db, await f.text(), f.name);
        messages.push(`${f.name}: ${r.source.blockCount} Termine übernommen${r.warnings.length ? ` – ${r.warnings.join(" ")}` : ""}`);
        if (!r.source.blockCount) messages.push(`${f.name}: Keine Termine ab heute gefunden. Ist es eine .ics-Datei?`);
      } catch (err) {
        messages.push(`${f.name}: Konnte nicht gelesen werden (${err instanceof Error ? err.message : "Fehler"}).`);
      }
    }
    input.value = "";
    busy = false;
  }

  async function remove(c: CalendarSource) {
    if (confirm(`Kalender „${c.name}“ mit seinen ${c.blockCount} Terminen löschen?`)) await deleteCalendar(db, c.id);
  }

  const fmt = (iso: string) => new Date(iso).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
  const num = (v: string, lo: number, hi: number, fallback: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback; };
</script>

<h2>Kalender und Übezeit</h2>
<div class="card rows">
  <label>
    <span>Dienstplan importieren (.ics)</span>
    <input type="file" accept=".ics,text/calendar" multiple onchange={pick} disabled={busy} aria-label="Kalender importieren" />
  </label>
  <p class="muted hint">Der Import ist eine Momentaufnahme: Nach Änderungen im Dienstplan die Datei erneut importieren, dabei werden die alten Termine desselben Kalenders ersetzt. Gespeichert werden nur Zeiten und Titel, keine Teilnehmer, Orte oder Beschreibungen.</p>
  {#each messages as m}<p class="notice small" role="status">{m}</p>{/each}

  {#if calendars.value.length}
    <ul class="cals">
      {#each calendars.value as c (c.id)}
        <li>
          <span>
            <strong>{c.name}</strong>
            <span class="muted">{fmt(c.from)} – {fmt(c.to)} · {c.blockCount} Termine · importiert am {fmt(c.importedAt)}</span>
          </span>
          <label class="inline">
            Ganztägige Termine
            <select value={c.allDay} onchange={(e) => setAllDayMode(db, c.id, e.currentTarget.value as CalendarSource["allDay"])} aria-label={`Ganztägige Termine in ${c.name}`}>
              <option value="ignore">ignorieren (z. B. Feiertage)</option><option value="block">Tag blockieren</option><option value="free">Tag als frei markieren</option>
            </select>
          </label>
          <button class="danger" onclick={() => remove(c)} aria-label={`${c.name} löschen`}>Löschen</button>
        </li>
      {/each}
    </ul>
  {/if}

  <label><span>Übefenster ab</span><input type="time" value={s.practiceFrom} onchange={(e) => e.currentTarget.value && updateSettings({ practiceFrom: e.currentTarget.value })} /></label>
  <label><span>Übefenster bis</span><input type="time" value={s.practiceTo} onchange={(e) => e.currentTarget.value && updateSettings({ practiceTo: e.currentTarget.value })} /></label>
  <label><span>Puffer vor einem Termin (Min.)</span><input type="number" min="0" max="240" value={s.bufferBeforeMin} onchange={(e) => updateSettings({ bufferBeforeMin: num(e.currentTarget.value, 0, 240, s.bufferBeforeMin) })} /></label>
  <label><span>Puffer nach einem Termin (Min.)</span><input type="number" min="0" max="240" value={s.bufferAfterMin} onchange={(e) => updateSettings({ bufferAfterMin: num(e.currentTarget.value, 0, 240, s.bufferAfterMin) })} /></label>
  <label><span>Anteil der Dienstzeit, der als Spielzeit zählt (0–1)</span><input type="number" min="0" max="1" step="0.1" value={s.dutyFactor} onchange={(e) => updateSettings({ dutyFactor: num(e.currentTarget.value, 0, 1, s.dutyFactor) })} /></label>
  <label><span>Termine mit diesen Wörtern ignorieren (Komma getrennt)</span><input value={s.ignoreWords.join(", ")} onchange={(e) => updateSettings({ ignoreWords: e.currentTarget.value.split(",").map((w) => w.trim()).filter(Boolean) })} /></label>
  <p class="muted hint">Die freie Zeit eines Tages ist das Übefenster ohne Termine und Puffer. Vom täglichen Spiel-Limit des Probespiels wird die halbe Dienstzeit abgezogen (Faktor oben), weil du im Dienst auch spielst.</p>
</div>

<style>
  .rows { display: grid; gap: .2rem; }
  label { display: flex; justify-content: space-between; align-items: center; gap: 1rem; min-height: var(--tap); flex-wrap: wrap; }
  label input[type="number"], label input[type="time"] { min-height: var(--tap); padding: 0 .6rem; border-radius: 10px; border: 1px solid var(--border); background: var(--bg); }
  label input:not([type]) { min-height: var(--tap); padding: 0 .6rem; border-radius: 10px; border: 1px solid var(--border); background: var(--bg); min-width: 220px; }
  .hint { margin: .2rem 0 .4rem; font-size: .9rem; }
  .small { font-size: .9rem; margin: .2rem 0; }
  .cals { list-style: none; margin: .4rem 0; padding: 0; display: grid; gap: .6rem; }
  .cals li { display: flex; gap: .8rem; flex-wrap: wrap; align-items: center; justify-content: space-between; border-top: 1px solid var(--border); padding-top: .5rem; }
  .cals li > span { display: grid; flex: 1 1 220px; }
  .inline { min-height: 0; }
  select { min-height: var(--tap); border-radius: 10px; border: 1px solid var(--border); background: var(--bg); padding: 0 .5rem; }
</style>
