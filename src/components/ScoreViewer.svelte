<script lang="ts">
  import { onDestroy } from "svelte";
  import { AnnotationController } from "../annotations/controller.svelte";
  import { routePointer, visibleLayers } from "../annotations/geometry";
  import { db } from "../db/db";
  import type { PageRef } from "../db/types";
  import { app, isDarkTheme } from "../lib/app.svelte";
  import AnnotationOverlay from "./AnnotationOverlay.svelte";
  import AnnotationToolbar from "./AnnotationToolbar.svelte";

  let {
    refs,
    start = 0,
    title = "",
    overlay = false,
    onclose,
    onmark,
    markLabel = "+ Übung",
    allowFill = true,
    layers,
  }: {
    /** Annotation layers to show (an exercise can remember its own); default: the global setting. */
    layers?: number[];
    refs: PageRef[]; start?: number; title?: string; overlay?: boolean; onclose?: () => void;
    /** Offer to import the missing music of a placeholder page (not in practice mode). */
    allowFill?: boolean;
    /** Optional action on the current page, e.g. "create exercise from this page". */
    onmark?: (index: number) => void; markLabel?: string;
  } = $props();

  // svelte-ignore state_referenced_locally
  let index = $state(Math.min(Math.max(start, 0), Math.max(refs.length - 1, 0)));
  let scale = $state(1);
  let pan = $state({ x: 0, y: 0 });
  let fullscreen = $state(false);
  let stageW = $state(0);
  let stageH = $state(0);

  const MAX_SCALE = 5;
  const urls = $state<Record<string, string>>({});
  const dims = $state<Record<string, { w: number; h: number }>>({});
  /** Placeholder pages (no stored image): shown as "Noten fehlen" with source and page number. */
  const missing = $state<Record<string, { sourceId: string; title: string; number: string }>>({});
  const cache = new Map<string, string>(); // pageId -> object URL ("" while loading)

  const current = $derived(refs[index]);
  const invert = $derived(app.settings?.invertScores === true && isDarkTheme());

  // --- pencil annotations ---------------------------------------------------------------------------------------
  const ctl = new AnnotationController();
  let sheetEl: HTMLElement | undefined = $state();
  const aspect = $derived(current && dims[current.pageId] ? dims[current.pageId].h / dims[current.pageId].w : 1.4);
  const shown = $derived(
    app.settings ? visibleLayers(app.settings, layers, ctl.editing ? ctl.layer : undefined) : ([true, true, true] as [boolean, boolean, boolean]),
  );
  $effect(() => { ctl.layerColors = app.settings?.layerColors ?? ctl.layerColors; });
  // load the marks of the page being shown (also in plain viewing, so they appear everywhere the page is shown)
  $effect(() => {
    const id = current?.pageId;
    if (id && dims[id] && !missing[id]) void ctl.setPage(id, dims[id].h / dims[id].w);
  });

  /** Client coordinates -> position on the page (0..1), taking zoom, pan and the exercise's crop into account. */
  function toPage(cx: number, cy: number) {
    const r = sheetEl!.getBoundingClientRect();
    const u = Math.min(1, Math.max(0, (cx - r.left) / r.width)), v = Math.min(1, Math.max(0, (cy - r.top) / r.height));
    const c = current?.crop;
    return c ? { x: c.x + u * c.w, y: c.y + v * c.h } : { x: u, y: v };
  }
  async function leaveEdit() {
    await ctl.exit();
  }

  async function ensure(pageId: string) {
    if (cache.has(pageId)) return;
    cache.set(pageId, "");
    const page = await db.pages.get(pageId);
    const img = page && (await db.pageImages.get(page.blobId));
    if (page && !img) {
      const src = await db.sources.get(page.sourceId);
      missing[pageId] = { sourceId: page.sourceId, title: src?.title ?? "Quelle", number: page.label ?? String(page.index + 1) };
      return; // stays in the cache as "" so it is not looked up again
    }
    if (!page || !img) { cache.delete(pageId); return; }
    const url = URL.createObjectURL(img.blob);
    if (!cache.has(pageId)) { URL.revokeObjectURL(url); return; } // evicted meanwhile
    cache.set(pageId, url);
    dims[pageId] = { w: page.width, h: page.height };
    urls[pageId] = url;
  }

  // Keep current page ±1 loaded, free the rest.
  $effect(() => {
    const want = new Set([index - 1, index, index + 1].filter((i) => refs[i]).map((i) => refs[i].pageId));
    for (const id of want) void ensure(id);
    for (const [id, url] of [...cache]) {
      if (want.has(id)) continue;
      if (url) URL.revokeObjectURL(url);
      cache.delete(id);
      delete urls[id];
      delete missing[id];
    }
  });

  onDestroy(() => {
    void ctl.exit(); // saves pending marks
    for (const url of cache.values()) if (url) URL.revokeObjectURL(url);
    cache.clear();
  });

  // Aspect ratio of what is shown (crop or whole page).
  const ar = $derived.by(() => {
    const d = current && dims[current.pageId];
    if (!d) return 0.75;
    const c = current.crop;
    return c ? (c.w * d.w) / (c.h * d.h) : d.w / d.h;
  });
  // Fit the sheet into the stage ("contain").
  const sheetW = $derived(Math.max(0, Math.min(stageW, stageH * ar)));
  const sheetH = $derived(sheetW / ar);

  function clampPan(x: number, y: number, s = scale) {
    const mx = Math.max(0, (sheetW * s - stageW) / 2) + (s > 1 ? 40 : 0);
    const my = Math.max(0, (sheetH * s - stageH) / 2) + (s > 1 ? 40 : 0);
    return { x: Math.min(mx, Math.max(-mx, x)), y: Math.min(my, Math.max(-my, y)) };
  }

  function go(delta: number) {
    const next = index + delta;
    if (next < 0 || next >= refs.length) return;
    index = next;
    scale = 1;
    pan = { x: 0, y: 0 };
  }

  function zoomTo(s: number, cx = 0, cy = 0) {
    const next = Math.min(MAX_SCALE, Math.max(1, s));
    // keep the point under the finger (cx,cy relative to stage centre) roughly fixed
    const k = next / scale;
    pan = next === 1 ? { x: 0, y: 0 } : clampPan(cx - (cx - pan.x) * k, cy - (cy - pan.y) * k, next);
    scale = next;
  }

  // --- gestures -------------------------------------------------------------
  const pointers = new Map<number, { x: number; y: number }>();
  let gesture: null | {
    kind: "tap-or-pan" | "pinch";
    startX: number; startY: number; startT: number; startPan: { x: number; y: number };
    dist0: number; scale0: number; moved: boolean;
  } = null;
  let lastTap = { t: 0, x: 0, y: 0 };

  const dist = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  const touchIds = new Map<number, { x: number; y: number }>();

  function down(e: PointerEvent) {
    ctl.noteTouch(e);
    const route = routePointer({
      pointerType: e.pointerType, editMode: ctl.editing, fingerDrawing: app.settings?.fingerDrawing === true, penActiveRecently: ctl.penActiveRecently(),
    });
    if (route === "ignore") return;
    if (e.pointerType === "touch" && ctl.editing) touchIds.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (route === "draw") {
      // with finger drawing a second finger means zoom: drop the stroke and pinch instead
      if (e.pointerType === "touch" && touchIds.size >= 2) {
        ctl.cancelStroke();
        for (const [id, pos] of touchIds) pointers.set(id, pos);
        gesture = { kind: "pinch", startX: 0, startY: 0, startT: 0, startPan: pan, dist0: dist(), scale0: scale, moved: true };
        return;
      }
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      if (ctl.pointerDown(e, toPage)) return;
    }
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      gesture = { kind: "pinch", startX: 0, startY: 0, startT: 0, startPan: pan, dist0: dist(), scale0: scale, moved: true };
    } else if (pointers.size === 1) {
      gesture = { kind: "tap-or-pan", startX: e.clientX, startY: e.clientY, startT: e.timeStamp, startPan: pan, dist0: 0, scale0: scale, moved: false };
    }
  }

  function move(e: PointerEvent) {
    ctl.noteTouch(e);
    if (touchIds.has(e.pointerId)) touchIds.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ctl.activePointer === e.pointerId) { ctl.pointerMove(e, toPage); return; }
    if (!pointers.has(e.pointerId) || !gesture) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (gesture.kind === "pinch" && pointers.size >= 2) {
      const s = Math.min(MAX_SCALE, Math.max(1, gesture.scale0 * (dist() / gesture.dist0)));
      scale = s;
      pan = s === 1 ? { x: 0, y: 0 } : clampPan(pan.x, pan.y, s);
    } else if (gesture.kind === "tap-or-pan") {
      const dx = e.clientX - gesture.startX, dy = e.clientY - gesture.startY;
      if (Math.hypot(dx, dy) > 10) gesture.moved = true;
      if (scale > 1 && gesture.moved) pan = clampPan(gesture.startPan.x + dx, gesture.startPan.y + dy);
    }
  }

  function up(e: PointerEvent) {
    touchIds.delete(e.pointerId);
    if (ctl.activePointer === e.pointerId) { ctl.pointerUp(e, toPage); return; }
    const g = gesture;
    pointers.delete(e.pointerId);
    if (!g) return;
    if (g.kind === "pinch") {
      if (pointers.size === 0) gesture = null;
      return;
    }
    gesture = null;
    const stage = e.currentTarget as HTMLElement;
    const r = stage.getBoundingClientRect();
    const dx = e.clientX - g.startX, dy = e.clientY - g.startY;

    if (g.moved) {
      // swipe to turn pages (only while not zoomed)
      if (!ctl.editing && scale === 1 && Math.abs(dx) > 70 && Math.abs(dy) < 60 && e.timeStamp - g.startT < 700) go(dx < 0 ? 1 : -1);
      return;
    }

    const x = e.clientX - r.left, rel = x / r.width;
    // double tap -> zoom toggle
    if (e.timeStamp - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40) {
      lastTap = { t: 0, x: 0, y: 0 };
      zoomTo(scale > 1 ? 1 : 2.5, e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2));
      return;
    }
    lastTap = { t: e.timeStamp, x: e.clientX, y: e.clientY };
    // edge tap -> turn page
    if (scale === 1 && !ctl.editing) {
      if (rel < 0.2) go(-1);
      else if (rel > 0.8) go(1);
    }
  }

  function cancel(e: PointerEvent) {
    touchIds.delete(e.pointerId);
    if (ctl.activePointer === e.pointerId) ctl.cancelStroke();
    pointers.delete(e.pointerId);
    if (pointers.size === 0) gesture = null;
  }

  function onKey(e: KeyboardEvent) {
    const t = e.target as HTMLElement | null;
    if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
    if (ctl.editing && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) ctl.redo(); else ctl.undo();
      return;
    }
    switch (e.key) {
      case "ArrowRight": case "ArrowDown": case "PageDown": go(1); break;
      case "ArrowLeft": case "ArrowUp": case "PageUp": go(-1); break;
      case "Escape":
        if (ctl.editing) void leaveEdit();
        else if (fullscreen) fullscreen = false;
        else onclose?.();
        break;
      default: return;
    }
    e.preventDefault();
  }
</script>

<svelte:window onkeydown={onKey} />

<div class="viewer" class:overlay class:fullscreen>
  {#if !fullscreen}
    <header>
      {#if onclose}<button onclick={onclose} aria-label="Schließen">✕</button>{/if}
      <strong class="title">{title}</strong>
      <span class="muted count">{refs.length ? `${index + 1} / ${refs.length}` : ""}</span>
      {#if onmark}<button onclick={() => onmark(index)}>{markLabel}</button>{/if}
      {#if current && !missing[current.pageId]}
        <button class:on={ctl.editing} aria-pressed={ctl.editing} onclick={() => (ctl.editing ? void leaveEdit() : ctl.enter())} aria-label="Markieren" title="Mit dem Stift markieren">✎</button>
      {/if}
      <button onclick={() => zoomTo(scale > 1 ? 1 : 2.5)} aria-label="Zoom umschalten">{scale > 1 ? "−" : "+"}</button>
      <button onclick={() => (fullscreen = true)} aria-label="Vollbild">⤢</button>
    </header>
  {:else}
    <button class="exit" onclick={() => (fullscreen = false)} aria-label="Vollbild beenden">⤡</button>
  {/if}

  {#if ctl.editing && app.settings}
    <AnnotationToolbar {ctl} settings={app.settings} ondone={leaveEdit} />
  {/if}

  <div
    class="stage"
    bind:clientWidth={stageW}
    bind:clientHeight={stageH}
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={cancel}
    role="img"
    aria-label={title || "Notenansicht"}
  >
    {#if !refs.length}
      <p class="muted">Keine Noten verknüpft.</p>
    {:else if current && missing[current.pageId]}
      {@const m = missing[current.pageId]}
      <div class="missing" role="status">
        <p class="where">{m.title}, Seite {m.number}</p>
        <p class="what">Noten fehlen</p>
        {#if allowFill}
          <a class="fill" href={`#/quellen/${m.sourceId}?fill=${current.pageId}`}>Seite {m.number} aus deiner eigenen Ausgabe importieren</a>
        {/if}
      </div>
    {:else if current && urls[current.pageId]}
      <div class="pan" style:transform={`translate(${pan.x}px, ${pan.y}px) scale(${scale})`}>
        <div class="sheet" bind:this={sheetEl} style:width={`${sheetW}px`} style:height={`${sheetH}px`}>
          <img
            src={urls[current.pageId]}
            alt=""
            draggable="false"
            class:invert
            style:width={current.crop ? `${100 / current.crop.w}%` : "100%"}
            style:height={current.crop ? `${100 / current.crop.h}%` : "100%"}
            style:left={current.crop ? `${(-current.crop.x / current.crop.w) * 100}%` : "0"}
            style:top={current.crop ? `${(-current.crop.y / current.crop.h) * 100}%` : "0"}
          />
          <!-- the marks sit on the page exactly like the image: same crop window, same filter in dark mode -->
          <div
            class="marks" class:invert class:editing={ctl.editing}
            style:width={current.crop ? `${100 / current.crop.w}%` : "100%"}
            style:height={current.crop ? `${100 / current.crop.h}%` : "100%"}
            style:left={current.crop ? `${(-current.crop.x / current.crop.w) * 100}%` : "0"}
            style:top={current.crop ? `${(-current.crop.y / current.crop.h) * 100}%` : "0"}
          >
            <AnnotationOverlay {ctl} {aspect} {shown} colors={app.settings?.layerColors ?? []} />
          </div>
        </div>
      </div>
    {:else}
      <p class="muted">Lade …</p>
    {/if}
  </div>

  {#if !fullscreen && refs.length > 1}
    <footer>
      <button onclick={() => go(-1)} disabled={index === 0} aria-label="Zurück">‹ Zurück</button>
      <button onclick={() => go(1)} disabled={index === refs.length - 1} aria-label="Weiter">Weiter ›</button>
    </footer>
  {/if}
</div>

<style>
  .viewer { display: flex; flex-direction: column; height: 100%; min-height: 0; background: var(--bg); }
  .viewer.overlay {
    position: fixed; inset: 0; z-index: 50;
    padding: var(--sai-top) var(--sai-right) var(--sai-bottom) var(--sai-left);
  }
  header, footer { display: flex; align-items: center; gap: .6rem; padding: .4rem .7rem; }
  header { border-bottom: 1px solid var(--border); }
  footer { border-top: 1px solid var(--border); justify-content: space-between; }
  footer button { flex: 1; min-height: 52px; font-size: 1.05rem; }
  .title { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .count { font-variant-numeric: tabular-nums; }
  .stage {
    flex: 1; min-height: 0; position: relative; overflow: hidden;
    display: flex; align-items: center; justify-content: center;
    touch-action: none; user-select: none; -webkit-user-select: none;
  }
  .pan { transform-origin: center; will-change: transform; }
  .sheet { position: relative; overflow: hidden; background: #fff; box-shadow: 0 1px 8px rgba(0, 0, 0, .25); }
  img { position: absolute; max-width: none; user-select: none; -webkit-user-drag: none; }
  .marks { position: absolute; pointer-events: none; }
  .marks.invert { filter: invert(1) hue-rotate(180deg); }
  img.invert { filter: invert(1) hue-rotate(180deg); }
  .missing { display: grid; gap: .6rem; text-align: center; padding: 1.5rem; max-width: 36rem; }
  .missing .where { font-size: clamp(1.6rem, 5vw, 2.6rem); font-weight: 700; margin: 0; }
  .missing .what { font-size: 1.2rem; color: var(--text-muted); margin: 0; }
  .missing .fill { display: inline-flex; align-items: center; justify-content: center; min-height: var(--tap); padding: 0 1rem; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); color: inherit; text-decoration: none; }
  .exit {
    position: absolute; top: calc(.6rem + var(--sai-top)); right: calc(.6rem + var(--sai-right)); z-index: 2; opacity: .55;
  }
  .viewer.fullscreen { position: fixed; inset: 0; z-index: 60; }
</style>
