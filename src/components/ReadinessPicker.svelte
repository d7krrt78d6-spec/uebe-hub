<script lang="ts">
  import { LEVELS, LEVEL_COLOR, levelName, type Readiness } from "../auditions/readiness";

  let {
    value,
    names,
    onpick,
    compact = false,
    label = "Stand",
  }: { value: Readiness | undefined; names: readonly string[]; onpick: (r: Readiness) => void; compact?: boolean; label?: string } = $props();
</script>

<div class="rp" class:compact role="group" aria-label={label}>
  {#each LEVELS as l (l)}
    <button
      class:on={(value ?? "new") === l && (value !== undefined || l === "new")} aria-pressed={value === l} style:--c={LEVEL_COLOR[l]} onclick={() => onpick(l)}
      title={levelName(l, names)}
    >
      <span class="dot"></span><span class="t">{levelName(l, names)}</span>
    </button>
  {/each}
</div>

<style>
  .rp { display: flex; gap: .35rem; flex-wrap: wrap; }
  button { display: inline-flex; align-items: center; gap: .4rem; padding: 0 .7rem; border-radius: 999px; }
  .dot { width: 12px; height: 12px; border-radius: 50%; background: var(--c); flex: none; }
  button.on { background: color-mix(in srgb, var(--c) 22%, var(--surface)); border: 2px solid var(--c); font-weight: 600; }
  .compact button { min-width: 0; padding: 0 .5rem; min-height: 40px; }
  .compact .t { display: none; }
  .compact button.on .t { display: inline; }
</style>
