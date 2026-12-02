export const MAX_EDGE = 2400; // long edge of stored page images
export const THUMB_EDGE = 300;
export const JPEG_QUALITY = 0.85;

export interface RenderedPage {
  blob: Blob;
  thumb: Blob;
  width: number;
  height: number;
}

/** Scale (w,h) so the long edge is at most `maxEdge`. Never upscales. */
export function fitDims(w: number, h: number, maxEdge: number): { width: number; height: number } {
  const k = Math.min(1, maxEdge / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

export function canvasToJpeg(c: HTMLCanvasElement, quality = JPEG_QUALITY): Promise<Blob> {
  return new Promise((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new Error("JPEG-Kodierung fehlgeschlagen"))), "image/jpeg", quality),
  );
}

/**
 * True if the canvas is (nearly) entirely white or transparent. Samples a 64 px downscale.
 * Used to notice failed renders: iOS returns blank canvases when memory runs out, pdf.js draws nothing
 * for images it cannot decode.
 */
export function isBlankCanvas(c: HTMLCanvasElement): boolean {
  if (c.width === 0 || c.height === 0) return true;
  const k = 64 / Math.max(c.width, c.height);
  const w = Math.max(1, Math.round(c.width * k)), h = Math.max(1, Math.round(c.height * k));
  const probe = makeCanvas(w, h);
  try {
    const ctx = probe.getContext("2d", { willReadFrequently: true })!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(c, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h).data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] < 245 || d[i + 1] < 245 || d[i + 2] < 245) return false;
    }
    return true;
  } catch {
    return false; // cannot tell: do not raise a false alarm
  } finally {
    releaseCanvas(probe);
  }
}

/** Frees the pixel memory right away (important on iOS, which caps total canvas memory). */
export function releaseCanvas(c: HTMLCanvasElement): void {
  c.width = 0;
  c.height = 0;
}

/** Encodes a full-size canvas as page JPEG and derives the thumbnail from it. */
export async function canvasToRenderedPage(full: HTMLCanvasElement): Promise<RenderedPage> {
  const { width, height } = full;
  const blob = await canvasToJpeg(full);
  const t = fitDims(width, height, THUMB_EDGE);
  const tc = makeCanvas(t.width, t.height);
  tc.getContext("2d")!.drawImage(full, 0, 0, t.width, t.height);
  const thumb = await canvasToJpeg(tc, 0.75);
  releaseCanvas(tc);
  return { blob, thumb, width, height };
}

async function decode(blob: Blob, forceImg = false): Promise<{ source: CanvasImageSource; w: number; h: number; close: () => void }> {
  try {
    if (forceImg) throw new Error("use <img>");
    const bmp = await createImageBitmap(blob, { imageOrientation: "from-image" });
    return { source: bmp, w: bmp.width, h: bmp.height, close: () => bmp.close() };
  } catch {
    // Fallback (e.g. HEIC on some Safari versions goes through <img>).
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return { source: img, w: img.naturalWidth, h: img.naturalHeight, close: () => {} };
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

/**
 * Photo/scan -> downscaled JPEG page (also converts HEIC/PNG for portable backups).
 * `blank` is set if even the fallback decoding (via <img>, smaller canvas) came out white.
 */
export async function processImage(file: Blob): Promise<RenderedPage & { blank: boolean }> {
  const attempt = async (forceImg: boolean, edge: number) => {
    const d = await decode(file, forceImg);
    try {
      const { width, height } = fitDims(d.w, d.h, edge);
      const c = makeCanvas(width, height);
      try {
        const ctx = c.getContext("2d")!;
        ctx.fillStyle = "#fff"; // transparency would turn black in JPEG
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(d.source, 0, 0, width, height);
        const blank = isBlankCanvas(c);
        return { ...(await canvasToRenderedPage(c)), blank };
      } finally {
        releaseCanvas(c);
      }
    } finally {
      d.close();
    }
  };
  let r = await attempt(false, MAX_EDGE);
  if (r.blank) r = await attempt(true, 1600);
  return r;
}

/** Rotates a page image by 90° steps (+1 = clockwise, -1 = counter-clockwise). */
export async function rotateImage(blob: Blob, dir: 1 | -1): Promise<RenderedPage> {
  const d = await decode(blob);
  try {
    const c = makeCanvas(d.h, d.w);
    const ctx = c.getContext("2d")!;
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate((dir * Math.PI) / 2);
    ctx.drawImage(d.source, -d.w / 2, -d.h / 2);
    const out = await canvasToRenderedPage(c);
    releaseCanvas(c);
    return out;
  } finally {
    d.close();
  }
}

/** ~300 px JPEG thumbnail of a stored page image (used to rebuild thumbnails after a backup import). */
export async function thumbnailFromBlob(blob: Blob): Promise<Blob> {
  const d = await decode(blob);
  try {
    const t = fitDims(d.w, d.h, THUMB_EDGE);
    const c = makeCanvas(t.width, t.height);
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, t.width, t.height);
    ctx.drawImage(d.source, 0, 0, t.width, t.height);
    const out = await canvasToJpeg(c, 0.75);
    releaseCanvas(c);
    return out;
  } finally {
    d.close();
  }
}
