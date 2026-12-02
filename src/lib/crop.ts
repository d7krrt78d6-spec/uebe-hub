/** Pure geometry for the crop editor. All values are normalised 0..1 relative to the page. */
export interface Rect { x: number; y: number; w: number; h: number }
export interface Pt { x: number; y: number }
export type Corner = "nw" | "ne" | "sw" | "se";

export const MIN_SIZE = 0.03;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export function rectFromPoints(a: Pt, b: Pt): Rect {
  const x1 = clamp01(Math.min(a.x, b.x)), x2 = clamp01(Math.max(a.x, b.x));
  const y1 = clamp01(Math.min(a.y, b.y)), y2 = clamp01(Math.max(a.y, b.y));
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

export function moveRect(r: Rect, dx: number, dy: number): Rect {
  return {
    ...r,
    x: Math.min(1 - r.w, Math.max(0, r.x + dx)),
    y: Math.min(1 - r.h, Math.max(0, r.y + dy)),
  };
}

export function cornerPoint(r: Rect, c: Corner): Pt {
  return { x: c.includes("w") ? r.x : r.x + r.w, y: c.startsWith("n") ? r.y : r.y + r.h };
}

const opposite: Record<Corner, Corner> = { nw: "se", se: "nw", ne: "sw", sw: "ne" };

/** Drags corner `c` to point `p`; the opposite corner stays fixed. */
export function resizeRect(r: Rect, c: Corner, p: Pt): Rect {
  const o = cornerPoint(r, opposite[c]);
  return enforceMin(rectFromPoints(o, p));
}

export function enforceMin(r: Rect): Rect {
  const w = Math.max(r.w, MIN_SIZE), h = Math.max(r.h, MIN_SIZE);
  return { x: Math.min(r.x, 1 - w), y: Math.min(r.y, 1 - h), w, h };
}

export const isValidCrop = (r: Rect) => r.w >= MIN_SIZE && r.h >= MIN_SIZE;

/** Which handle (if any) is within `reach` of the point. */
export function hitCorner(r: Rect, p: Pt, reach: number): Corner | undefined {
  for (const c of ["nw", "ne", "sw", "se"] as Corner[]) {
    const q = cornerPoint(r, c);
    if (Math.hypot(p.x - q.x, p.y - q.y) <= reach) return c;
  }
  return undefined;
}

export const insideRect = (r: Rect, p: Pt) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
