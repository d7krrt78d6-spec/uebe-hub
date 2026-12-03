import { MAX_EDGE, canvasToRenderedPage, isBlankCanvas, makeCanvas, releaseCanvas, type RenderedPage } from "./imaging";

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

/** Absolute URL of a pdf.js support folder (copied to public/pdfjs, see scripts/copy-pdfjs-assets.mjs). */
const assetUrl = (dir: string) => new URL(`${import.meta.env.BASE_URL}pdfjs/${dir}/`, location.href).href;

export interface PdfPage extends RenderedPage {
  pageNumber: number;
  total: number;
  /** The page came out completely white (a genuinely empty page, or something pdf.js could not draw). */
  suspectBlank: boolean;
  /** Rendering failed, a white placeholder keeps the page numbering intact. */
  failed?: string;
}

/**
 * Renders a PDF page by page (JPEG, long edge ~2400 px). Being a generator, only one
 * page is in memory at a time and the UI gets a turn between pages.
 * Scanned PDFs need pdf.js' WASM decoders (JBIG2, JPEG 2000) and font data, passed via the *Url options.
 * A white result is retried once at lower resolution (iOS silently returns blank canvases when it runs
 * low on canvas memory); a failing page does not abort the file.
 */
export async function* renderPdfPages(file: Blob, signal?: AbortSignal): AsyncGenerator<PdfPage> {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    wasmUrl: assetUrl("wasm"),
    standardFontDataUrl: assetUrl("standard_fonts"),
    iccUrl: assetUrl("iccs"),
    cMapUrl: assetUrl("cmaps"),
    cMapPacked: true,
  });
  const doc = await task.promise;
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      if (signal?.aborted) return;
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });

      const draw = async (edge: number): Promise<{ page: RenderedPage; blank: boolean }> => {
        const viewport = page.getViewport({ scale: edge / Math.max(base.width, base.height) });
        const canvas = makeCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        try {
          const ctx = canvas.getContext("2d")!;
          ctx.fillStyle = "#fff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvas, canvasContext: ctx, viewport }).promise;
          const blank = isBlankCanvas(canvas);
          return { page: await canvasToRenderedPage(canvas), blank };
        } finally {
          releaseCanvas(canvas);
        }
      };

      let out: PdfPage;
      try {
        let r = await draw(MAX_EDGE);
        if (r.blank) {
          page.cleanup();
          r = await draw(1600);
        }
        out = { ...r.page, pageNumber: n, total: doc.numPages, suspectBlank: r.blank };
      } catch (e) {
        const w = Math.max(1, Math.round(base.width)), h = Math.max(1, Math.round(base.height));
        const canvas = makeCanvas(w, h);
        canvas.getContext("2d")!.fillStyle = "#fff";
        canvas.getContext("2d")!.fillRect(0, 0, w, h);
        const placeholder = await canvasToRenderedPage(canvas);
        releaseCanvas(canvas);
        out = { ...placeholder, pageNumber: n, total: doc.numPages, suspectBlank: true, failed: e instanceof Error ? e.message : String(e) };
      }
      page.cleanup();
      yield out;
      await new Promise((r) => setTimeout(r, 0)); // let the UI breathe
    }
  } finally {
    void task.destroy();
  }
}

export interface OpenedPdf {
  numPages: number;
  /** Renders page n (1-based) with the long edge `edge` px; retries once smaller if the result is blank. */
  render(n: number, edge: number): Promise<RenderedPage & { blank: boolean }>;
  close(): void;
}

/** Opens a PDF for random access to single pages (used by "Fehlende Seiten auffüllen"). */
export async function openPdf(file: Blob): Promise<OpenedPdf> {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    wasmUrl: assetUrl("wasm"), standardFontDataUrl: assetUrl("standard_fonts"), iccUrl: assetUrl("iccs"), cMapUrl: assetUrl("cmaps"), cMapPacked: true,
  });
  const doc = await task.promise;
  const draw = async (n: number, edge: number) => {
    const page = await doc.getPage(n);
    try {
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: edge / Math.max(base.width, base.height) });
      const canvas = makeCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      try {
        const ctx = canvas.getContext("2d")!;
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, canvasContext: ctx, viewport }).promise;
        const blank = isBlankCanvas(canvas);
        return { ...(await canvasToRenderedPage(canvas)), blank };
      } finally {
        releaseCanvas(canvas);
      }
    } finally {
      page.cleanup();
    }
  };
  return {
    numPages: doc.numPages,
    async render(n, edge) {
      let r = await draw(n, edge);
      if (r.blank && edge > 1600) r = await draw(n, 1600);
      return r;
    },
    close() { void task.destroy(); },
  };
}
