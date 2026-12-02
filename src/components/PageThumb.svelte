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
  {#if thumb.url}<img src={thumb.url} {alt} draggable="false" />{/if}
</span>

<style>
  .box { display: block; aspect-ratio: 3 / 4; background: var(--surface-2); border-radius: 6px; overflow: hidden; }
  img { width: 100%; height: 100%; object-fit: contain; display: block; background: #fff; }
</style>
