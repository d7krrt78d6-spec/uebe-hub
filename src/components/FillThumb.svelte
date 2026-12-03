<script lang="ts">
  import { thumbnailFromBlob } from "../import/imaging";
  import type { OpenedPdf } from "../import/pdf";

  export interface FillItem {
    file: File;
    /** 1-based page within a PDF; undefined for image files */
    pdfPage?: number;
    pdf?: OpenedPdf;
  }

  let { item }: { item: FillItem } = $props();

  let box: HTMLElement | undefined = $state();
  let visible = $state(false);
  let url = $state<string>();
  let failed = $state(false);

  $effect(() => {
    if (!box) return;
    const io = new IntersectionObserver((e) => (visible = e.some((x) => x.isIntersecting)), { rootMargin: "200px" });
    io.observe(box);
    return () => io.disconnect();
  });

  $effect(() => {
    if (!visible) return;
    let cancelled = false;
    let made: string | undefined;
    void (async () => {
      try {
        const blob = item.pdf && item.pdfPage ? (await item.pdf.render(item.pdfPage, 240)).thumb : await thumbnailFromBlob(item.file);
        if (cancelled) return;
        made = URL.createObjectURL(blob);
        url = made;
      } catch {
        failed = true;
      }
    })();
    return () => { cancelled = true; if (made) URL.revokeObjectURL(made); url = undefined; };
  });
</script>

<span class="box" bind:this={box}>
  {#if url}<img src={url} alt="" />{:else if failed}<span class="muted s">nicht lesbar</span>{/if}
</span>

<style>
  .box { display: grid; place-items: center; width: 70px; aspect-ratio: 3 / 4; background: var(--surface-2); border-radius: 6px; overflow: hidden; flex: none; }
  img { width: 100%; height: 100%; object-fit: contain; background: #fff; }
  .s { font-size: .7rem; text-align: center; }
</style>
