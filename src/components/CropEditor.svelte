<script lang="ts">
  import { db } from "../db/db";
  import {
    hitCorner, insideRect, isValidCrop, moveRect, rectFromPoints, resizeRect, type Corner, type Pt, type Rect,
  } from "../lib/crop";

  let {
    pageId,
    crop,
    oncancel,
    onconfirm,
  }: { pageId: string; crop?: Rect; oncancel: () => void; onconfirm: (crop: Rect | undefined) => void } = $props();

  // svelte-ignore state_referenced_locally
  let rect = $state<Rect | undefined>(crop ? { ...crop } : undefined);
  let url = $state<string>();
  let noImage = $state(false);
  let box: HTMLElement | undefined = $state();

  $effect(() => {
    let made: string | undefined;
    let cancelled = false;
    void (async () => {
      const page = await db.pages.get(pageId);
      const img = page && (await db.pageImages.get(page.blobId));
      if (cancelled) return;
      if (!img) { noImage = true; return; }
      made = URL.createObjectURL(img.blob);
      url = made;
    })();
    return () => { cancelled = true; if (made) URL.revokeObjectURL(made); };
  });

  type Drag =
    | { mode: "new"; anchor: Pt; prev?: Rect }
    | { mode: "move"; start: Pt; startRect: Rect }
    | { mode: "resize"; corner: Corner; startRect: Rect };
  let drag: Drag | null = null;

  function pt(e: PointerEvent): Pt {
    const r = box!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  }

  function down(e: PointerEvent) {
    if (!box) return;
    box.setPointerCapture(e.pointerId);
    const p = pt(e);
    const reach = e.pointerType === "mouse" ? 0.025 : 0.06;
    if (rect) {
      const corner = hitCorner(rect, p, reach);
      if (corner) { drag = { mode: "resize", corner, startRect: rect }; return; }
      if (insideRect(rect, p)) { drag = { mode: "move", start: p, startRect: rect }; return; }
    }
    drag = { mode: "new", anchor: p, prev: rect };
  }

  function move(e: PointerEvent) {
    if (!drag) return;
    const p = pt(e);
    if (drag.mode === "new") rect = rectFromPoints(drag.anchor, p);
    else if (drag.mode === "move") rect = moveRect(drag.startRect, p.x - drag.start.x, p.y - drag.start.y);
    else rect = resizeRect(drag.startRect, drag.corner, p);
  }

  function up() {
    if (drag?.mode === "new" && rect && !isValidCrop(rect)) rect = drag.prev; // a tap, not a drag
    drag = null;
  }

  const corners: Corner[] = ["nw", "ne", "sw", "se"];
</script>

<div class="backdrop">
  <div class="dialog" role="dialog" aria-modal="true" aria-label="Ausschnitt wählen">
    <p class="hint">Mit dem Finger oder Pencil einen Rahmen aufziehen. Ecken ziehen ändert die Größe, Ziehen im Rahmen verschiebt ihn.</p>
    <div class="area">
      {#if url}
        <div
          class="box" bind:this={box}
          onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up}
          role="application" aria-label="Notenseite mit Auswahlrahmen"
        >
          <img src={url} alt="" draggable="false" />
          {#if rect}
            <div class="sel" style:left={`${rect.x * 100}%`} style:top={`${rect.y * 100}%`} style:width={`${rect.w * 100}%`} style:height={`${rect.h * 100}%`}>
              {#each corners as c}<span class={`h ${c}`}></span>{/each}
            </div>
          {/if}
        </div>
      {:else if noImage}
        <p class="muted">Für diese Seite fehlen die Noten. Importiere sie zuerst in der Quelle („Fehlende Seiten auffüllen“).</p>
      {:else}
        <p class="muted">Lade …</p>
      {/if}
    </div>
    <div class="actions">
      <button onclick={oncancel}>Abbrechen</button>
      <button onclick={() => (rect = undefined)} disabled={!rect}>Rahmen entfernen</button>
      <button onclick={() => onconfirm(undefined)}>Ganze Seite</button>
      <button class="primary" disabled={!rect || !isValidCrop(rect)} onclick={() => onconfirm(rect)}>Ausschnitt übernehmen</button>
    </div>
  </div>
</div>

<style>
  .backdrop { position: fixed; inset: 0; z-index: 80; background: var(--bg); padding: var(--sai-top) var(--sai-right) var(--sai-bottom) var(--sai-left); display: flex; }
  .dialog { display: flex; flex-direction: column; flex: 1; min-height: 0; padding: .6rem .8rem; gap: .5rem; }
  .hint { margin: 0; color: var(--text-muted); font-size: .9rem; }
  .area { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; overflow: hidden; }
  .box { position: relative; display: inline-block; line-height: 0; touch-action: none; user-select: none; -webkit-user-select: none; overflow: hidden; background: #fff; }
  img { max-width: 100%; max-height: calc(100vh - 190px); max-height: calc(100dvh - 190px); display: block; -webkit-user-drag: none; }
  .sel { position: absolute; border: 2px solid var(--accent); box-shadow: 0 0 0 9999px rgba(0, 0, 0, .45); box-sizing: border-box; }
  .h { position: absolute; width: 26px; height: 26px; border-radius: 50%; background: var(--accent); border: 3px solid #fff; box-sizing: border-box; }
  .nw { left: -13px; top: -13px; } .ne { right: -13px; top: -13px; }
  .sw { left: -13px; bottom: -13px; } .se { right: -13px; bottom: -13px; }
  .actions { display: flex; gap: .6rem; flex-wrap: wrap; justify-content: flex-end; }
</style>
