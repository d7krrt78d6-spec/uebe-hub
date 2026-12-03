<script lang="ts">
  import type { AnnotationController, Tool } from "../annotations/controller.svelte";
  import { HIGHLIGHT_COLORS, PEN_COLORS } from "../annotations/geometry";
  import { updateSettings } from "../lib/app.svelte";
  import type { Settings } from "../db/types";

  let { ctl, settings, ondone }: { ctl: AnnotationController; settings: Settings; ondone: () => void } = $props();

  let text = $state("");
  $effect(() => { text = ctl.textEdit?.text ?? ""; });

  const tools: { id: Tool; label: string; icon: string }[] = [
    { id: "pen", label: "Stift", icon: "✎" },
    { id: "highlight", label: "Textmarker", icon: "▬" },
    { id: "eraser", label: "Radierer", icon: "⌫" },
    { id: "lasso", label: "Lasso", icon: "◌" },
    { id: "text", label: "Text", icon: "T" },
  ];
  const widthLabels = ["fein", "mittel", "dick"];

  function setLayerVisible(l: number) {
    const v = [...settings.layersVisible] as [boolean, boolean, boolean];
    v[l] = !v[l];
    void updateSettings({ layersVisible: v });
  }
  function clear() {
    const n = ctl.layerCount(ctl.layer);
    if (n && confirm(`Alle ${n} Markierungen der Ebene „${settings.layerNames[ctl.layer]}“ auf dieser Seite löschen?`)) ctl.clearLayer();
  }
</script>

<div class="bar" role="toolbar" aria-label="Markieren">
  <div class="row">
    {#each [0, 1, 2] as l (l)}
      <span class="lay" class:on={ctl.layer === l}>
        <button class="layerbtn" onclick={() => (ctl.layer = l as 0 | 1 | 2)} aria-pressed={ctl.layer === l} style:--c={settings.layerColors[l]}>
          <span class="dot"></span>{settings.layerNames[l]}
        </button>
        <button class="eye" onclick={() => setLayerVisible(l)} aria-pressed={settings.layersVisible[l]} aria-label={`Ebene ${settings.layerNames[l]} ${settings.layersVisible[l] ? "ausblenden" : "einblenden"}`}>{settings.layersVisible[l] ? "👁" : "–"}</button>
      </span>
    {/each}
    <button class="eye" onclick={() => updateSettings({ annotationsVisible: !settings.annotationsVisible })} aria-pressed={settings.annotationsVisible}>{settings.annotationsVisible ? "Alle an" : "Alle aus"}</button>
  </div>

  <div class="row">
    {#each tools as t (t.id)}
      <button class="tool" class:on={ctl.tool === t.id} aria-pressed={ctl.tool === t.id} onclick={() => { ctl.tool = t.id; }} aria-label={t.label} title={t.label}>{t.icon}</button>
    {/each}
    <span class="sep"></span>

    {#if ctl.tool === "pen" || ctl.tool === "text"}
      <button class="sw" class:on={ctl.penColor === undefined} style:background={settings.layerColors[ctl.layer]} onclick={() => (ctl.penColor = undefined)} aria-label="Farbe der Ebene"></button>
      {#each PEN_COLORS as c (c)}<button class="sw" class:on={ctl.penColor === c} style:background={c} onclick={() => (ctl.penColor = c)} aria-label={`Farbe ${c}`}></button>{/each}
    {/if}
    {#if ctl.tool === "highlight"}
      {#each HIGHLIGHT_COLORS as c (c)}<button class="sw" class:on={ctl.highlightColor === c} style:background={c} onclick={() => (ctl.highlightColor = c)} aria-label={`Farbe ${c}`}></button>{/each}
    {/if}
    {#if ctl.tool === "pen" || ctl.tool === "highlight"}
      {#each [0, 1, 2] as w (w)}
        {@const cur = ctl.tool === "pen" ? ctl.penSize : ctl.highlightSize}
        <button class="w" class:on={cur === w} aria-pressed={cur === w} aria-label={`Stärke ${widthLabels[w]}`} onclick={() => (ctl.tool === "pen" ? (ctl.penSize = w) : (ctl.highlightSize = w))}>
          <span style:height={`${(w + 1) * (ctl.tool === "pen" ? 2 : 3)}px`}></span>
        </button>
      {/each}
    {/if}
    {#if ctl.tool === "eraser"}
      <button class:on={ctl.eraserMode === "stroke"} onclick={() => (ctl.eraserMode = "stroke")}>Ganzer Strich</button>
      <button class:on={ctl.eraserMode === "point"} onclick={() => (ctl.eraserMode = "point")}>Punktgenau</button>
    {/if}
    {#if ctl.tool === "text"}
      {#each [1, 2, 3] as s (s)}<button class="w" class:on={ctl.textSize === s} aria-label={`Schriftgröße ${s}`} onclick={() => (ctl.textSize = s as 1 | 2 | 3)}>{"A".repeat(1)}<small>{s}</small></button>{/each}
    {/if}

    <span class="sep"></span>
    <button onclick={() => ctl.undo()} disabled={!ctl.canUndo} aria-label="Rückgängig">↶</button>
    <button onclick={() => ctl.redo()} disabled={!ctl.canRedo} aria-label="Wiederholen">↷</button>
    <button onclick={clear} disabled={!ctl.layerCount(ctl.layer)}>Ebene leeren</button>
    <button class="primary" onclick={ondone}>Fertig</button>
  </div>

  {#if ctl.tool === "lasso" && ctl.selection.size}
    <div class="row">
      <span class="muted">{ctl.selection.size} ausgewählt</span>
      <button class="danger" onclick={() => ctl.deleteSelection()}>Löschen</button>
      {#each [0, 1, 2] as l (l)}
        {#if l !== ctl.layer}<button onclick={() => ctl.moveSelectionToLayer(l as 0 | 1 | 2)}>Nach „{settings.layerNames[l]}“</button>{/if}
      {/each}
      <span class="muted small">Ziehen verschiebt die Auswahl.</span>
    </div>
  {/if}

  {#if ctl.textEdit}
    <form class="row" onsubmit={(e) => { e.preventDefault(); ctl.confirmText(text); }}>
      <!-- svelte-ignore a11y_autofocus -->
      <textarea bind:value={text} rows="2" placeholder="Notiz" aria-label="Text der Notiz" autofocus></textarea>
      <button class="primary" type="submit">OK</button>
      <button type="button" onclick={() => ctl.cancelText()}>Abbrechen</button>
    </form>
  {/if}
</div>

<style>
  .bar { display: grid; gap: .3rem; padding: .35rem .6rem; background: var(--surface); border-bottom: 1px solid var(--border); }
  .row { display: flex; gap: .35rem; align-items: center; flex-wrap: wrap; }
  .lay { display: inline-flex; border: 1px solid var(--border); border-radius: 12px; overflow: hidden; }
  .lay.on { border-color: var(--accent); border-width: 2px; }
  .layerbtn { border: none; border-radius: 0; display: inline-flex; align-items: center; gap: .35rem; padding: 0 .6rem; }
  .dot { width: 12px; height: 12px; border-radius: 50%; background: var(--c); }
  .eye { border: none; border-radius: 0; min-width: 40px; padding: 0 .4rem; }
  .tool { min-width: 48px; font-size: 1.2rem; padding: 0; }
  .sw { min-width: 34px; width: 34px; min-height: 34px; height: 34px; padding: 0; border-radius: 50%; border: 2px solid var(--border); }
  .sw.on { border: 3px solid var(--accent); outline: 2px solid var(--surface); outline-offset: -5px; }
  .w { min-width: 44px; padding: 0 .4rem; display: inline-flex; align-items: center; justify-content: center; gap: .15rem; }
  .w span { display: block; width: 24px; background: var(--text); border-radius: 4px; }
  .w small { font-size: .7rem; }
  button.on { background: var(--accent); color: var(--accent-text); border-color: transparent; }
  .sep { width: 1px; height: 28px; background: var(--border); margin: 0 .2rem; }
  textarea { flex: 1; min-width: 160px; padding: .4rem .6rem; border-radius: 10px; border: 1px solid var(--border); background: var(--bg); }
  .small { font-size: .8rem; }
</style>
