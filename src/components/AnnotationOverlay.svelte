<script lang="ts">
  import type { AnnotationController } from "../annotations/controller.svelte";
  import { TEXT_SIZES, bounds, polylinePath, strokePath } from "../annotations/geometry";
  import type { Annotation } from "../db/types";

  let {
    ctl,
    aspect,
    shown,
    colors,
  }: { ctl: AnnotationController; aspect: number; shown: [boolean, boolean, boolean]; colors: readonly string[] } = $props();

  // Path strings are cached per annotation object, so a page with hundreds of strokes is not rebuilt on every change.
  const cache = new WeakMap<Annotation, { aspect: number; d: string }>();
  function path(a: Annotation): string {
    const hit = cache.get(a);
    if (hit && hit.aspect === aspect) return hit.d;
    const d = strokePath(a.points ?? [], a.width ?? 0.004, aspect, a.kind === "stroke");
    cache.set(a, { aspect, d });
    return d;
  }

  const visible = $derived(ctl.items.filter((a) => shown[a.layer]));
  const highlights = $derived(visible.filter((a) => a.kind === "highlight"));
  const strokes = $derived(visible.filter((a) => a.kind === "stroke"));
  const texts = $derived(visible.filter((a) => a.kind === "text"));
  const op = (a: Annotation) => (ctl.editing && a.layer !== ctl.layer ? 0.35 : 1);
  const selected = $derived(ctl.selectedItems);
  const frame = $derived(selected.length ? bounds(selected, aspect) : null);
  const drag = $derived(ctl.dragOffset ? `translate(${ctl.dragOffset.dx} ${ctl.dragOffset.dx * 0 + ctl.dragOffset.dy * aspect})` : undefined);
  const lines = (t: string | undefined) => (t ?? "").split("\n");
</script>

<svg class="ov" viewBox={`0 0 1 ${aspect}`} preserveAspectRatio="none" aria-hidden="true">
  <!-- highlighters: multiplied with the page, so they look as if they lay behind the notes -->
  {#each highlights as a (a.id)}
    <path d={path(a)} fill={a.color} fill-opacity={0.55 * op(a)} style="mix-blend-mode: multiply" transform={ctl.selection.has(a.id) ? drag : undefined} />
  {/each}
  {#each strokes as a (a.id)}
    <path d={path(a)} fill={a.color} fill-opacity={op(a)} transform={ctl.selection.has(a.id) ? drag : undefined} />
  {/each}
  {#each texts as a (a.id)}
    <text
      x={a.x} y={(a.y ?? 0) * aspect} font-size={TEXT_SIZES[a.fontSize ?? 2]} fill={a.color} fill-opacity={op(a)}
      style="font-family: -apple-system, system-ui, sans-serif; font-weight: 500" transform={ctl.selection.has(a.id) ? drag : undefined}
    >{#each lines(a.text) as line, i}<tspan x={a.x} dy={i === 0 ? 0 : TEXT_SIZES[a.fontSize ?? 2] * 1.25}>{line}</tspan>{/each}</text>
  {/each}

  {#if ctl.live}
    <path
      d={strokePath(ctl.live.points, ctl.live.width, aspect, ctl.live.kind === "stroke")} fill={ctl.live.color}
      fill-opacity={ctl.live.kind === "highlight" ? 0.55 : 1} style={ctl.live.kind === "highlight" ? "mix-blend-mode: multiply" : undefined}
    />
  {/if}
  {#if ctl.lasso && ctl.lasso.length > 1}
    <path d={polylinePath(ctl.lasso, aspect, true)} fill="rgba(25,118,210,.08)" stroke="#1976d2" stroke-width="0.002" stroke-dasharray="0.01 0.008" />
  {/if}
  {#if frame}
    <rect
      x={frame.x - 0.008} y={frame.y - 0.008} width={frame.w + 0.016} height={frame.h + 0.016} fill="none" stroke="#1976d2"
      stroke-width="0.002" stroke-dasharray="0.01 0.008" transform={drag}
    />
  {/if}
</svg>

<style>
  .ov { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; overflow: hidden; }
</style>
