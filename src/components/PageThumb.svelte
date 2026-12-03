<script lang="ts">
  import { thumbUrl } from "../lib/blobUrl.svelte";

  let { pageId, alt = "" }: { pageId: string; alt?: string } = $props();

  let box: HTMLElement | undefined = $state();
  let visible = $state(false);

  $effect(() => {
    if (!box) return;
    const io = new IntersectionObserver((entries) => {
      visible = entries.some((e) => e.isIntersecting);
    }, { rootMargin: "300px" });
    io.observe(box);
    return () => io.disconnect();
  });

  const thumb = thumbUrl(() => pageId, () => visible);
</script>

<span class="box" bind:this={box}>
  {#if thumb.url}<img src={thumb.url} {alt} draggable="false" />{:else if thumb.loaded}<span class="miss">Noten fehlen</span>{/if}
</span>

<style>
  .box { display: block; aspect-ratio: 3 / 4; background: var(--surface-2); border-radius: 6px; overflow: hidden; }
  .miss { display: grid; place-items: center; height: 100%; font-size: .7rem; color: var(--text-muted); text-align: center; padding: .2rem; background: repeating-linear-gradient(45deg, var(--surface-2), var(--surface-2) 6px, var(--surface) 6px, var(--surface) 12px); }
  img { width: 100%; height: 100%; object-fit: contain; display: block; background: #fff; }
</style>
