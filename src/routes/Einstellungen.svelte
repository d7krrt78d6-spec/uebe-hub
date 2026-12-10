<script lang="ts">
  import { onMount } from "svelte";
  import { db, SCHEMA_VERSION } from "../db/db";
  import { resetAllData } from "../db/seed";
  import { formatBytes, readStorageInfo, requestPersistence, type StorageInfo } from "../db/storage";
  import type { Settings, ThemeSetting } from "../db/types";
  import BackupSection from "../components/BackupSection.svelte";
  import CalendarSettings from "../components/CalendarSettings.svelte";
  import { app, reloadSettings, updateSettings } from "../lib/app.svelte";

  let storage = $state<StorageInfo>({ persisted: "unsupported" });
  let wakeLockSupported = $state(false);
  let resetStep = $state(0);

  const s = $derived(app.settings!);

  onMount(async () => {
    storage = await readStorageInfo();
    wakeLockSupported = "wakeLock" in navigator;
  });

  const set = (patch: Partial<Settings>) => void updateSettings(patch);

  async function askPersist() {
    const result = await requestPersistence();
    await updateSettings({ persistStatus: result });
    storage = await readStorageInfo();
  }

  async function doReset() {
    await resetAllData(db);
    await reloadSettings();
    storage = await readStorageInfo();
    resetStep = 0;
  }

  const persistLabel = {
    granted: "Dauerhaft",
    denied: "Nicht dauerhaft",
    unsupported: "Nicht unterstützt",
    unknown: "Unbekannt",
  } as const;
</script>

<h1>Einstellungen</h1>

<h2>Darstellung</h2>
<div class="card rows">
  <label>
    <span>Theme</span>
    <select value={s.theme} onchange={(e) => set({ theme: e.currentTarget.value as ThemeSetting })}>
      <option value="system">System</option>
      <option value="light">Hell</option>
      <option value="dark">Dunkel</option>
    </select>
  </label>
  <label>
    <span>Noten im Dunkelmodus invertieren</span>
    <input type="checkbox" checked={s.invertScores} onchange={(e) => set({ invertScores: e.currentTarget.checked })} />
  </label>
</div>

<h2>Üben</h2>
<div class="card rows">
  <label>
    <span>Standardlänge</span>
    <select value={s.defaultLengthMin} onchange={(e) => set({ defaultLengthMin: Number(e.currentTarget.value) as Settings["defaultLengthMin"] })}>
      {#each [30, 45, 60, 90] as m (m)}<option value={m}>{m} Min.</option>{/each}
    </select>
  </label>
  <label>
    <span>Pausen einplanen</span>
    <input type="checkbox" checked={s.pausesEnabled} onchange={(e) => set({ pausesEnabled: e.currentTarget.checked })} />
  </label>
  <label>
    <span>Übergang zwischen Übungen</span>
    <select value={s.transitionSec} onchange={(e) => set({ transitionSec: Number(e.currentTarget.value) })}>
      {#each [0, 5, 10, 15, 30] as sec (sec)}<option value={sec}>{sec} Sek.</option>{/each}
    </select>
  </label>
  <label>
    <span>Signalton am Ende eines Schritts</span>
    <input type="checkbox" checked={s.soundEnabled} onchange={(e) => set({ soundEnabled: e.currentTarget.checked })} />
  </label>
  <label>
    <span>Vibration am Ende eines Schritts</span>
    <input type="checkbox" checked={s.vibrationEnabled} onchange={(e) => set({ vibrationEnabled: e.currentTarget.checked })} />
  </label>
  {#if !wakeLockSupported}
    <p class="muted hint">Dieses Gerät unterstützt „Display anlassen“ nicht. Stelle die Auto-Sperre in iPadOS auf „Nie“, wenn du übst.</p>
  {/if}
</div>

<h2>Metronom</h2>
<div class="card rows">
  <label>
    <span>Standard-Klang</span>
    <select value={s.metronomeSound} onchange={(e) => set({ metronomeSound: e.currentTarget.value as Settings["metronomeSound"] })}>
      <option value="click">Klick</option><option value="wood">Holzblock</option><option value="beep">Piepton</option>
    </select>
  </label>
  <label>
    <span>Leertaste im Übe-Modus</span>
    <select value={s.metronomeSpaceKey} onchange={(e) => set({ metronomeSpaceKey: e.currentTarget.value as Settings["metronomeSpaceKey"] })}>
      <option value="timer">Timer pausieren und fortsetzen</option><option value="metronome">Metronom starten und stoppen</option>
    </select>
  </label>
  <label>
    <span>Rand-Blitz im Takt</span>
    <input type="checkbox" checked={s.metronomeFlash} onchange={(e) => set({ metronomeFlash: e.currentTarget.checked })} />
  </label>
  {#if s.metronomeFlash}
    <label>
      <span>Helligkeit des Blitzes</span>
      <input type="range" min="0.1" max="1" step="0.05" value={s.metronomeFlashBrightness} oninput={(e) => set({ metronomeFlashBrightness: Number(e.currentTarget.value) })} />
    </label>
  {/if}
  {#if s.accentPresets.length}
    <div class="row"><span>Eigene Akzent-Voreinstellungen</span></div>
    {#each s.accentPresets as p (p.name)}
      <div class="row">
        <span>{p.name} <span class="muted">({p.beatsPerBar} Schläge)</span></span>
        <button class="danger" onclick={() => set({ accentPresets: s.accentPresets.filter((x) => x.name !== p.name) })}>Löschen</button>
      </div>
    {/each}
  {/if}
  <p class="muted hint">Taste „M“ startet und stoppt das Metronom im Übe-Modus. Tempo, Taktart, Akzente und Treppe merkt sich die App pro Übung.</p>
</div>

<h2>Probespiel-Stand</h2>
<div class="card rows">
  {#each [0, 1, 2, 3] as l (l)}
    <label>
      <span>Stufe {l + 1}</span>
      <input class="lname" value={s.readinessNames[l]} aria-label={`Name Stufe ${l + 1}`} onchange={(e) => { const n = [...s.readinessNames] as Settings["readinessNames"]; n[l] = e.currentTarget.value.trim() || s.readinessNames[l]; set({ readinessNames: n }); }} />
    </label>
  {/each}
  <p class="muted hint">Der Stand einer Stelle gilt für alle Probespiele. Du setzt ihn in der Probespiel-Übersicht, in der Übungsansicht und im Übe-Modus bei „Fertig“.</p>
</div>

<CalendarSettings />

<h2>Markierungen (Pencil)</h2>
<div class="card rows">
  {#each [0, 1, 2] as l (l)}
    <div class="row">
      <input type="color" value={s.layerColors[l]} aria-label={`Farbe Ebene ${l + 1}`} onchange={(e) => { const c = [...s.layerColors] as Settings["layerColors"]; c[l] = e.currentTarget.value; set({ layerColors: c }); }} />
      <input class="lname" value={s.layerNames[l]} aria-label={`Name Ebene ${l + 1}`} onchange={(e) => { const n = [...s.layerNames] as Settings["layerNames"]; n[l] = e.currentTarget.value.trim() || s.layerNames[l]; set({ layerNames: n }); }} />
    </div>
  {/each}
  <label>
    <span>Alle Markierungen anzeigen</span>
    <input type="checkbox" checked={s.annotationsVisible} onchange={(e) => set({ annotationsVisible: e.currentTarget.checked })} />
  </label>
  <label>
    <span>Mit dem Finger zeichnen (für Geräte ohne Stift)</span>
    <input type="checkbox" checked={s.fingerDrawing} onchange={(e) => set({ fingerDrawing: e.currentTarget.checked })} />
  </label>
  <p class="muted hint">Markierungen gehören zur Notenseite und erscheinen überall, wo die Seite angezeigt wird. Mit dem Stift-Symbol in der Notenansicht beginnt das Markieren. Der Stift zeichnet, der Finger zoomt und verschiebt.</p>
</div>

<h2>Speicher</h2>
<div class="card rows">
  <div class="row"><span>Dauerhafter Speicher</span><strong>{persistLabel[storage.persisted]}</strong></div>
  <div class="row"><span>Belegt</span><strong>{formatBytes(storage.usage)} von {formatBytes(storage.quota)}</strong></div>
  {#if storage.persisted !== "granted"}
    <button onclick={askPersist}>Dauerhaften Speicher anfordern</button>
    <p class="muted hint">Ohne dauerhaften Speicher kann Safari die Daten nach längerer Inaktivität löschen. Auf dem iPad hilft es, die App zum Home-Bildschirm hinzuzufügen.</p>
  {/if}
</div>

<BackupSection />

<h2>Daten</h2>
<div class="card rows">
  {#if resetStep === 0}
    <button class="danger" onclick={() => (resetStep = 1)}>Daten zurücksetzen …</button>
  {:else if resetStep === 1}
    <p>Alle Übungen, Quellen, Noten und Verläufe werden gelöscht. Wirklich fortfahren?</p>
    <div class="actions">
      <button onclick={() => (resetStep = 0)}>Abbrechen</button>
      <button class="danger" onclick={() => (resetStep = 2)}>Ja, weiter</button>
    </div>
  {:else}
    <p><strong>Letzte Rückfrage:</strong> Das lässt sich nicht rückgängig machen.</p>
    <div class="actions">
      <button onclick={() => (resetStep = 0)}>Abbrechen</button>
      <button class="danger" onclick={doReset}>Endgültig löschen</button>
    </div>
  {/if}
</div>

<h2>Über</h2>
<div class="card rows">
  <div class="row"><span>Version</span><strong>{__APP_VERSION__}</strong></div>
  <div class="row"><span>Datenbank-Schema</span><strong>{SCHEMA_VERSION}</strong></div>
  <div class="row"><span>Offline</span><strong>{app.offlineReady ? "Bereit" : "Noch nicht bestätigt"}</strong></div>
</div>

<style>
  .rows { display: grid; gap: .2rem; }
  label, .row { display: flex; justify-content: space-between; align-items: center; gap: 1rem; min-height: var(--tap); }
  select { min-height: var(--tap); padding: 0 .6rem; border-radius: 10px; border: 1px solid var(--border); background: var(--surface); }
  input[type="checkbox"] { width: 26px; height: 26px; accent-color: var(--accent); }
  .actions { display: flex; gap: .7rem; flex-wrap: wrap; }
  .hint { margin: .2rem 0 .4rem; font-size: .9rem; }
  .row input[type="color"] { width: var(--tap); height: var(--tap); padding: 2px; border-radius: 10px; border: 1px solid var(--border); background: var(--bg); }
  .lname { flex: 1; min-height: var(--tap); padding: 0 .7rem; border-radius: 10px; border: 1px solid var(--border); background: var(--bg); }
</style>
