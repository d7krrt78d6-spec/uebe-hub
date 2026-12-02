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

async function decode(blob: Blob): Promise<{ source: CanvasImageSource; w: number; h: number; close: () => void }> {
  try {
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

/** Photo/scan -> downscaled JPEG page (also converts HEIC/PNG for portable backups). */
export async function processImage(file: Blob): Promise<RenderedPage> {
  const d = await decode(file);
  try {
    const { width, height } = fitDims(d.w, d.h, MAX_EDGE);
    const c = makeCanvas(width, height);
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#fff"; // transparency would turn black in JPEG
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(d.source, 0, 0, width, height);
    const out = await canvasToRenderedPage(c);
    releaseCanvas(c);
    return out;
  } finally {
    d.close();
  }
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
