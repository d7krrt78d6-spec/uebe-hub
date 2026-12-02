import { MAX_EDGE, canvasToRenderedPage, makeCanvas, releaseCanvas, type RenderedPage } from "./imaging";

let pdfjsPromise: Promise<typeof import("pdfjs-dist")> | undefined;

/** Lazy-loads pdf.js; its parsing runs in its own web worker. */
function loadPdfjs() {
  pdfjsPromise ??= (async () => {
    const [pdfjs, worker] = await Promise.all([
      import("pdfjs-dist"),
      import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
    ]);
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    return pdfjs;
  })();
  return pdfjsPromise;
}

export interface PdfPage extends RenderedPage {
  pageNumber: number;
  total: number;
}

/**
 * Renders a PDF page by page (JPEG, long edge ~2400 px). Being a generator, only one
 * page is in memory at a time and the UI gets a turn between pages.
 */
export async function* renderPdfPages(file: Blob, signal?: AbortSignal): AsyncGenerator<PdfPage> {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await task.promise;
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      if (signal?.aborted) return;
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const scale = MAX_EDGE / Math.max(base.width, base.height);
      const viewport = page.getViewport({ scale });
      const canvas = makeCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      const rendered = await canvasToRenderedPage(canvas);
      releaseCanvas(canvas);
      page.cleanup();
      yield { ...rendered, pageNumber: n, total: doc.numPages };
      await new Promise((r) => setTimeout(r, 0)); // let the UI breathe
    }
  } finally {
    void task.destroy();
  }
}
