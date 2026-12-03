<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import type { AccentLevel, MetronomeSettings } from "../db/types";
  import { app, isDarkTheme, updateSettings } from "../lib/app.svelte";
  import { MetronomeEngine } from "../metronome/audio";
  import {
    ACCENT_PRESET_LABEL, BPM_MAX, BPM_MIN, SUBDIVISION_LABEL, SUB_COUNT, TEMPO_UNIT_LABEL, applyAccentPreset, clamp, cycleLevel,
    defaultAccents, groupingOptions, normalizeMetronome, shiftAccents, type AccentPreset, type Tick,
  } from "../metronome/schedule";

  let {
    initial,
    onsave,
    onreached,
    accentColor = "#d32f2f",
  }: {
    initial: MetronomeSettings;
    /** Called (debounced and when the panel closes) with the settings to remember for the exercise. */
    onsave?: (s: MetronomeSettings) => void;
    /** Called when the tempo reached is known (while stopping / closing). */
    onreached?: (bpm: number) => void;
    accentColor?: string;
  } = $props();

  // svelte-ignore state_referenced_locally
  let m = $state<MetronomeSettings>(normalizeMetronome(structuredClone($state.snapshot(initial))));
  let running = $state(false);
  let open = $state(false);
  let showSubGrid = $state(false);
  let visualOnly = $state(false);
  let cur = $state<{ beat: number; slot: number; accent: boolean; silent: boolean; bar: number; left?: number } | null>(null);
  let flash = $state(0);
  let info = $state<NonNullable<MetronomeEngine["info"]>>();
  let taps: number[] = [];
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let frozen = $state(false);
  let presetName = $state("");
  // svelte-ignore state_referenced_locally
  let lastSaved = JSON.stringify(normalizeMetronome(structuredClone($state.snapshot(initial))));
  const save = (snap: MetronomeSettings) => {
    const json = JSON.stringify(snap);
    if (json === lastSaved) return; // nothing changed: do not touch the exercise
    lastSaved = json;
    onsave?.(snap);
  };

  const engine = new MetronomeEngine();
  engine.onVisual = (t: Tick) => {
    cur = { beat: t.beat, slot: t.slot, accent: t.level === 2 && t.audible, silent: t.silentBar, bar: t.bar, left: t.silentBarsLeft };
    if (t.audible && (t.sub === 0 || t.level === 2)) {
      flash = t.level === 2 ? 2 : 1;
      setTimeout(() => (flash = 0), 70);
    }
  };
  engine.onStopped = () => { running = false; cur = null; reportReached(); };

  const s = $derived(app.settings);
  $effect(() => {
    engine.volumes = { accent: s?.metronomeVolumeAccent ?? 1, beat: s?.metronomeVolumeBeat ?? 0.7, sub: s?.metronomeVolumeSub ?? 0.35 };
  });

  // keep the engine and the saved settings in step with the panel
  $effect(() => {
    const snapshot = normalizeMetronome($state.snapshot(m) as MetronomeSettings);
    untrack(() => {
      engine.update(snapshot);
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => save(snapshot), 600);
    });
  });

  const poll = setInterval(() => { if (running) info = engine.info; }, 120);
  onDestroy(() => {
    clearInterval(poll);
    clearTimeout(holdTimer);
    clearTimeout(saveTimer);
    reportReached();
    engine.destroy();
    save(normalizeMetronome($state.snapshot(m) as MetronomeSettings));
  });

  function reportReached() {
    const bpm = engine.reached(!!m.ladder);
    if (bpm) onreached?.(Math.round(bpm));
  }

  const n = $derived(SUB_COUNT[m.subdivision]);
  const slots = $derived(m.beatsPerBar * n);
  const groups = $derived(groupingOptions(m.beatsPerBar));

  export async function toggle() {
    if (running) {
      engine.stop();
      running = false; cur = null; info = undefined;
      reportReached();
    } else {
      frozen = false;
      await engine.start(normalizeMetronome($state.snapshot(m) as MetronomeSettings), { visualOnly });
      running = true;
    }
  }

  export function stop() {
    if (running) { engine.stop(); running = false; cur = null; reportReached(); }
  }

  // --- tempo ---------------------------------------------------------------------------------------------------
  const setBpm = (v: number) => { m.bpm = clamp(Math.round(v), BPM_MIN, BPM_MAX); };
  function holdStart(delta: number) {
    setBpm(m.bpm + delta);
    let wait = 400, step = delta;
    const tick = () => {
      setBpm(m.bpm + step);
      wait = Math.max(50, wait * 0.8);
      if (wait < 150) step = delta * 3;
      holdTimer = setTimeout(tick, wait);
    };
    holdTimer = setTimeout(tick, wait);
  }
  const holdEnd = () => clearTimeout(holdTimer);

  function tap() {
    const now = performance.now();
    if (taps.length && now - taps[taps.length - 1] > 2000) taps = [];
    taps = [...taps, now].slice(-4);
    if (taps.length >= 2) setBpm(60000 / ((taps[taps.length - 1] - taps[0]) / (taps.length - 1)));
  }

  // --- time signature -------------------------------------------------------------------------------------------
  const SIGS: [number, 2 | 4 | 8 | 16, MetronomeSettings["tempoUnit"]][] = [
    [2, 4, "quarter"], [3, 4, "quarter"], [4, 4, "quarter"], [5, 4, "quarter"], [6, 8, "dottedQuarter"], [7, 8, "eighth"], [9, 8, "dottedQuarter"], [12, 8, "dottedQuarter"],
  ];
  const sigKey = $derived(`${m.beatsPerBar}/${m.beatUnit}`);
  function setSig(beats: number, unit: 2 | 4 | 8 | 16, tempoUnit?: MetronomeSettings["tempoUnit"]) {
    m.beatsPerBar = clamp(Math.round(beats), 1, 16);
    m.beatUnit = unit;
    if (tempoUnit) m.tempoUnit = tempoUnit;
    m.grouping = undefined;
    m.accents = defaultAccents(m.beatsPerBar, m.subdivision);
  }
  function setGrouping(g: number[] | undefined) {
    m.grouping = g;
    m.accents = defaultAccents(m.beatsPerBar, m.subdivision, g);
  }
  function setSubdivision(sub: MetronomeSettings["subdivision"]) {
    m.subdivision = sub;
    m.accents = defaultAccents(m.beatsPerBar, sub, m.grouping);
  }

  // --- accents ---------------------------------------------------------------------------------------------------
  const setLevel = (slot: number) => { m.accents = m.accents.map((a, i) => (i === slot ? cycleLevel(a) : a)) as AccentLevel[]; };
  const shift = (by: number) => { m.accents = shiftAccents(m.accents, by * (showSubGrid ? 1 : n)); };
  const preset = (p: AccentPreset) => { m = { ...m, ...applyAccentPreset($state.snapshot(m) as MetronomeSettings, p) }; };
  const customPresets = $derived(s?.accentPresets ?? []);
  async function savePreset() {
    const name = presetName.trim();
    if (!name) return;
    const list = [...customPresets.filter((p) => p.name !== name), { name, beatsPerBar: m.beatsPerBar, subdivision: m.subdivision, accents: [...m.accents] }];
    await updateSettings({ accentPresets: list });
    presetName = "";
  }
  function applyCustom(p: (typeof customPresets)[number]) {
    m.beatsPerBar = p.beatsPerBar; m.subdivision = p.subdivision; m.grouping = undefined; m.accents = [...p.accents] as AccentLevel[];
  }
  const deleteCustom = (name: string) => updateSettings({ accentPresets: customPresets.filter((p) => p.name !== name) });

  // --- silent bars and ladder -------------------------------------------------------------------------------------
  const silentMode = $derived(m.silentBars?.mode ?? "off");
  function setSilent(mode: string) {
    m.silentBars = mode === "fixed" ? { mode: "fixed", play: 2, mute: 2 } : mode === "random" ? { mode: "random", probability: 0.25 } : undefined;
  }
  function toggleLadder(on: boolean) {
    m.ladder = on ? { from: Math.max(BPM_MIN, Math.round(m.bpm * 0.8)), to: m.bpm, step: 4, every: { unit: "bars", value: 4 }, atTarget: "hold", pendulum: false } : undefined;
  }
  function freeze() { frozen = !frozen; engine.setFrozen(frozen); }

  const flashOpacity = $derived((s?.metronomeFlashBrightness ?? 0.5) * (isDarkTheme() ? 0.55 : 1));
  const sub = (i: number) => (i % n);
  const tileClass = (a: AccentLevel) => (a === 2 ? "acc" : a === 1 ? "norm" : "mute");
</script>

{#if s?.metronomeFlash && running && flash}
  <div class="rim" style:--c={flash === 2 ? accentColor : "var(--text-muted)"} style:opacity={flashOpacity * (flash === 2 ? 1 : 0.5)} aria-hidden="true"></div>
{/if}

<section class="metro" aria-label="Metronom">
  <div class="head">
    <button class="big go" class:on={running} onclick={toggle} aria-pressed={running} aria-label={running ? "Metronom stoppen" : "Metronom starten"}>{running ? "■" : "▶"}</button>

    <div class="tempo">
      <button class="rep" onpointerdown={() => holdStart(-1)} onpointerup={holdEnd} onpointerleave={holdEnd} onpointercancel={holdEnd} aria-label="Langsamer">−</button>
      <label class="num">
        <input type="number" min={BPM_MIN} max={BPM_MAX} value={m.bpm} aria-label="Tempo in BPM" onchange={(e) => setBpm(Number(e.currentTarget.value))} />
        <span class="muted">BPM</span>
      </label>
      <button class="rep" onpointerdown={() => holdStart(1)} onpointerup={holdEnd} onpointerleave={holdEnd} onpointercancel={holdEnd} aria-label="Schneller">+</button>
      <button onclick={tap}>Tap</button>
    </div>

    <button class="fold" onclick={() => (open = !open)} aria-expanded={open}>{open ? "▾ Weniger" : "▸ Mehr"}</button>
  </div>

  {#if running && info?.ladder}
    <div class="ladder" role="status">
      <strong>{Math.round(info.bpm)} BPM</strong>
      <span class="bar"><span style:width={`${info.maxLevel ? Math.min(100, (info.level / info.maxLevel) * 100) : 0}%`}></span></span>
      <span class="muted">{info.atTarget ? "Ziel erreicht" : `nächster Schritt in ${info.stepUnit === "bars" ? `${Math.max(0, Math.ceil(info.untilNextStep ?? 0))} Takten` : `${Math.max(0, Math.ceil(info.untilNextStep ?? 0))} s`}`}</span>
      <button onclick={freeze} aria-pressed={frozen}>{frozen ? "Weiter" : "Halten"}</button>
      <button onclick={() => engine.stepBack()}>Zurück</button>
    </div>
  {/if}

  <div class="tiles" role="group" aria-label="Schläge. Tippen: Akzent, normal, stumm">
    {#each Array.from({ length: m.beatsPerBar }, (_, b) => b) as b (b)}
      {@const lvl = m.accents[b * n] ?? 1}
      <button class={`tile ${tileClass(lvl)}`} class:now={cur?.beat === b && cur.slot % n === 0 && !(cur.silent)} class:nowsilent={cur?.beat === b && cur.silent}
        onclick={() => setLevel(b * n)} aria-label={`Schlag ${b + 1}: ${lvl === 2 ? "Akzent" : lvl === 1 ? "normal" : "stumm"}`}>
        {b + 1}
      </button>
    {/each}
  </div>
  {#if cur?.silent && cur.left}<p class="muted small">Stiller Takt, noch {cur.left} {cur.left === 1 ? "Takt" : "Takte"} ohne Klick.</p>{/if}

  {#if open}
    <div class="grid">
      <div class="sect">
        <h4>Tempo</h4>
        <input type="range" min={BPM_MIN} max={BPM_MAX} value={m.bpm} oninput={(e) => setBpm(Number(e.currentTarget.value))} aria-label="Tempo" />
        <label>Bezugswert
          <select value={m.tempoUnit} onchange={(e) => (m.tempoUnit = e.currentTarget.value as MetronomeSettings["tempoUnit"])}>
            {#each Object.entries(TEMPO_UNIT_LABEL) as [k, l] (k)}<option value={k}>{l}</option>{/each}
          </select>
        </label>
      </div>

      <div class="sect">
        <h4>Takt</h4>
        <div class="row">
          <select aria-label="Taktart" value={SIGS.some(([a, b]) => `${a}/${b}` === sigKey) ? sigKey : "custom"} onchange={(e) => {
            const v = e.currentTarget.value; if (v === "custom") return;
            const f = SIGS.find(([a, b]) => `${a}/${b}` === v)!; setSig(f[0], f[1], f[2]);
          }}>
            {#each SIGS as [a, b] (`${a}/${b}`)}<option value={`${a}/${b}`}>{a}/{b}</option>{/each}
            <option value="custom">frei</option>
          </select>
          <input type="number" min="1" max="16" value={m.beatsPerBar} aria-label="Schläge pro Takt" onchange={(e) => setSig(Number(e.currentTarget.value), m.beatUnit)} />
          <span>/</span>
          <select aria-label="Notenwert" value={m.beatUnit} onchange={(e) => setSig(m.beatsPerBar, Number(e.currentTarget.value) as 2 | 4 | 8 | 16)}>
            {#each [2, 4, 8, 16] as d (d)}<option value={d}>{d}</option>{/each}
          </select>
        </div>
        {#if groups.length}
          <label>Gruppierung
            <select value={m.grouping ? m.grouping.join("+") : ""} onchange={(e) => setGrouping(e.currentTarget.value ? e.currentTarget.value.split("+").map(Number) : undefined)}>
              <option value="">keine</option>
              {#each groups as g (g.join("+"))}<option value={g.join("+")}>{g.join("+")}</option>{/each}
            </select>
          </label>
        {/if}
        <label>Unterteilung
          <select value={m.subdivision} onchange={(e) => setSubdivision(e.currentTarget.value as MetronomeSettings["subdivision"])}>
            {#each Object.entries(SUBDIVISION_LABEL) as [k, l] (k)}<option value={k}>{l}</option>{/each}
          </select>
        </label>
      </div>

      <div class="sect wide">
        <h4>Akzente</h4>
        <div class="row wrap">
          {#each Object.entries(ACCENT_PRESET_LABEL) as [k, l] (k)}<button onclick={() => preset(k as AccentPreset)}>{l}</button>{/each}
          <button onclick={() => shift(-1)} aria-label="Muster nach links">◀</button>
          <button onclick={() => shift(1)} aria-label="Muster nach rechts">▶</button>
          {#if n > 1}<button class:on={showSubGrid} aria-pressed={showSubGrid} onclick={() => (showSubGrid = !showSubGrid)}>Unterteilungen</button>{/if}
        </div>
        {#if showSubGrid && n > 1}
          <div class="subgrid" style:--n={n} role="group" aria-label="Alle Unterteilungen">
            {#each m.accents as a, i (i)}
              <button class={`mini ${tileClass(a)}`} class:now={cur?.slot === i && !cur.silent} class:beatstart={sub(i) === 0} onclick={() => setLevel(i)}
                aria-label={`Position ${i + 1}`}>{sub(i) === 0 ? Math.floor(i / n) + 1 : "·"}</button>
            {/each}
          </div>
        {/if}
        <div class="row wrap">
          <input placeholder="Name für Voreinstellung" bind:value={presetName} aria-label="Name für Voreinstellung" />
          <button onclick={savePreset} disabled={!presetName.trim()}>Speichern</button>
        </div>
        {#if customPresets.length}
          <div class="row wrap">
            {#each customPresets as p (p.name)}
              <span class="cp"><button onclick={() => applyCustom(p)}>{p.name}</button><button class="x" onclick={() => deleteCustom(p.name)} aria-label={`${p.name} löschen`}>×</button></span>
            {/each}
          </div>
        {/if}
      </div>

      <div class="sect">
        <h4>Klang</h4>
        <label>Klang
          <select value={m.sound} onchange={(e) => (m.sound = e.currentTarget.value as MetronomeSettings["sound"])}>
            <option value="click">Klick</option><option value="wood">Holzblock</option><option value="beep">Piepton</option>
          </select>
        </label>
        <label>Akzent <input type="range" min="0" max="1" step="0.05" value={s?.metronomeVolumeAccent ?? 1} oninput={(e) => updateSettings({ metronomeVolumeAccent: Number(e.currentTarget.value) })} /></label>
        <label>Schlag <input type="range" min="0" max="1" step="0.05" value={s?.metronomeVolumeBeat ?? 0.7} oninput={(e) => updateSettings({ metronomeVolumeBeat: Number(e.currentTarget.value) })} /></label>
        <label>Unterteilung <input type="range" min="0" max="1" step="0.05" value={s?.metronomeVolumeSub ?? 0.35} oninput={(e) => updateSettings({ metronomeVolumeSub: Number(e.currentTarget.value) })} /></label>
        <label class="chk"><input type="checkbox" bind:checked={visualOnly} onchange={() => { if (running) { stop(); } }} /> Nur Blinken (kein Ton)</label>
        <label class="chk"><input type="checkbox" checked={s?.metronomeFlash ?? false} onchange={(e) => updateSettings({ metronomeFlash: e.currentTarget.checked })} /> Rand-Blitz</label>
        {#if s?.metronomeFlash}
          <label>Helligkeit <input type="range" min="0.1" max="1" step="0.05" value={s.metronomeFlashBrightness} oninput={(e) => updateSettings({ metronomeFlashBrightness: Number(e.currentTarget.value) })} /></label>
        {/if}
      </div>

      <div class="sect">
        <h4>Stille Takte</h4>
        <select value={silentMode} onchange={(e) => setSilent(e.currentTarget.value)} aria-label="Stille Takte">
          <option value="off">aus</option><option value="fixed">fest (x spielen, y stumm)</option><option value="random">zufällig stumm</option>
        </select>
        {#if m.silentBars?.mode === "fixed"}
          <div class="row">
            <label>spielen <input type="number" min="1" max="16" value={m.silentBars.play} onchange={(e) => m.silentBars?.mode === "fixed" && (m.silentBars = { ...m.silentBars, play: Number(e.currentTarget.value) })} /></label>
            <label>stumm <input type="number" min="1" max="16" value={m.silentBars.mute} onchange={(e) => m.silentBars?.mode === "fixed" && (m.silentBars = { ...m.silentBars, mute: Number(e.currentTarget.value) })} /></label>
          </div>
        {:else if m.silentBars?.mode === "random"}
          <label>Wahrscheinlichkeit {Math.round(m.silentBars.probability * 100)} %
            <input type="range" min="0.1" max="0.5" step="0.05" value={m.silentBars.probability} oninput={(e) => (m.silentBars = { mode: "random", probability: Number(e.currentTarget.value) })} />
          </label>
        {/if}
      </div>

      <div class="sect wide">
        <h4>Tempo-Treppe</h4>
        <label class="chk"><input type="checkbox" checked={!!m.ladder} onchange={(e) => toggleLadder(e.currentTarget.checked)} /> Treppe verwenden</label>
        {#if m.ladder}
          {@const l = m.ladder}
          <div class="row wrap">
            <label>von <input type="number" min={BPM_MIN} max={BPM_MAX} value={l.from} onchange={(e) => (m.ladder = { ...l, from: Number(e.currentTarget.value) })} /></label>
            <label>bis <input type="number" min={BPM_MIN} max={BPM_MAX} value={l.to} onchange={(e) => (m.ladder = { ...l, to: Number(e.currentTarget.value) })} /></label>
            <label>Schritt <input type="number" min="1" max="20" value={l.step} onchange={(e) => (m.ladder = { ...l, step: Number(e.currentTarget.value) })} /></label>
            <label>alle <input type="number" min="1" value={l.every.value} onchange={(e) => (m.ladder = { ...l, every: { ...l.every, value: Number(e.currentTarget.value) } })} /></label>
            <select value={l.every.unit} aria-label="Einheit" onchange={(e) => (m.ladder = { ...l, every: { ...l.every, unit: e.currentTarget.value as "bars" | "seconds" } })}>
              <option value="bars">Takte</option><option value="seconds">Sekunden</option>
            </select>
          </div>
          <div class="row wrap">
            <select value={l.atTarget} aria-label="Am Ziel" onchange={(e) => (m.ladder = { ...l, atTarget: e.currentTarget.value as "hold" | "stop" })}>
              <option value="hold">am Ziel halten</option><option value="stop">am Ziel stoppen</option>
            </select>
            <label class="chk"><input type="checkbox" checked={l.pendulum} onchange={(e) => (m.ladder = { ...l, pendulum: e.currentTarget.checked })} /> Pendeln (2 vor, 1 zurück)</label>
          </div>
          <p class="muted small">{l.from > l.to ? "Abwärts" : "Aufwärts"} von {l.from} bis {l.to} BPM. Das Tempo wechselt immer auf der Eins.</p>
        {/if}
      </div>
    </div>
  {/if}
</section>

<style>
  .metro { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); padding: .6rem .7rem; display: grid; gap: .5rem; }
  .head { display: flex; align-items: center; gap: .5rem; flex-wrap: wrap; }
  .go { width: 64px; min-height: 64px; font-size: 1.6rem; padding: 0; }
  .go.on { background: var(--accent); color: var(--accent-text); }
  .tempo { display: flex; align-items: center; gap: .3rem; flex: 1; flex-wrap: wrap; }
  .rep { font-size: 1.4rem; padding: 0; touch-action: none; user-select: none; -webkit-user-select: none; }
  .num { display: flex; align-items: baseline; gap: .25rem; }
  .num input { width: 4.4rem; min-height: var(--tap); font-size: 1.5rem; font-weight: 700; text-align: center; padding: 0 .2rem; border-radius: 10px; border: 1px solid var(--border); background: var(--bg); }
  .fold { border: none; background: transparent; color: var(--accent); }
  .tiles { display: flex; gap: .4rem; flex-wrap: wrap; }
  .tile { min-width: 52px; min-height: 52px; padding: 0 .4rem; font-weight: 700; border-radius: 12px; }
  .tile.acc, .mini.acc { background: var(--accent); color: var(--accent-text); }
  .tile.norm, .mini.norm { background: var(--surface-2); }
  .tile.mute, .mini.mute { background: transparent; border-style: dashed; color: var(--text-muted); }
  .tile.now, .mini.now { outline: 4px solid var(--ok); outline-offset: 1px; }
  .tile.nowsilent { outline: 3px dashed var(--text-muted); }
  .subgrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(34px, 1fr)); gap: .25rem; }
  .mini { min-width: 0; min-height: 40px; padding: 0; font-size: .85rem; border-radius: 8px; }
  .mini.beatstart { font-weight: 700; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: .8rem; }
  .sect { display: grid; gap: .4rem; align-content: start; padding: .5rem; border: 1px solid var(--border); border-radius: 10px; }
  .sect.wide { grid-column: 1 / -1; }
  h4 { margin: 0; font-size: .95rem; }
  label { display: grid; gap: .15rem; font-size: .88rem; color: var(--text-muted); }
  label.chk { display: flex; align-items: center; gap: .5rem; min-height: var(--tap); color: var(--text); }
  label.chk input { width: 24px; height: 24px; accent-color: var(--accent); }
  select, input[type="number"], input:not([type]) { min-height: var(--tap); padding: 0 .5rem; border-radius: 10px; border: 1px solid var(--border); background: var(--bg); max-width: 100%; }
  input[type="range"] { accent-color: var(--accent); min-height: var(--tap); }
  .row { display: flex; gap: .4rem; align-items: center; }
  .row.wrap { flex-wrap: wrap; }
  .row input[type="number"] { width: 4.2rem; }
  .small { font-size: .85rem; margin: 0; }
  .cp { display: inline-flex; }
  .cp .x { padding: 0 .5rem; }
  button.on { background: var(--accent); color: var(--accent-text); }
  .ladder { display: flex; gap: .6rem; align-items: center; flex-wrap: wrap; background: var(--bg); padding: .4rem .6rem; border-radius: 10px; }
  .ladder .bar { flex: 1; min-width: 80px; height: 10px; background: var(--surface-2); border-radius: 6px; overflow: hidden; }
  .ladder .bar span { display: block; height: 100%; background: var(--accent); }
  .rim { position: fixed; inset: 0; z-index: 45; pointer-events: none; box-shadow: inset 0 0 0 14px var(--c); transition: opacity 60ms linear; }
</style>
