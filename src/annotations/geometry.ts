import type { Annotation } from "../db/types";

/**
 * Pure geometry for pencil annotations. Points are normalised to the page (x and y in 0..1) with pressure as
 * third value. For distances and drawing, y is multiplied by the page aspect (height / width) so that a brush is
 * round and widths (relative to the page width) mean the same in both directions.
 */

export type P = [number, number, number];
export interface Pt { x: number; y: number }

/** Stroke widths relative to the page width: three steps each. */
export const PEN_WIDTHS = [0.0022, 0.0038, 0.0065] as const;
export const HIGHLIGHT_WIDTHS = [0.016, 0.024, 0.034] as const;
/** Text sizes (relative to the page width). */
export const TEXT_SIZES = { 1: 0.016, 2: 0.024, 3: 0.036 } as const;
export const ERASER_RADIUS = 0.012;
export const MAX_UNDO = 60;

export const PEN_COLORS = ["#111111", "#d32f2f", "#1976d2", "#2e7d32"] as const;
export const HIGHLIGHT_COLORS = ["#ffe94d", "#7be57b", "#ff9ad0"] as const;

const round = (n: number) => Math.round(n * 10000) / 10000;

/** Light smoothing: each inner point is averaged with its neighbours (ends stay). */
export function smoothPoints(points: readonly P[]): P[] {
  if (points.length < 3) return [...points];
  const out: P[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const [a, b, c] = [points[i - 1], points[i], points[i + 1]];
    out.push([(a[0] + 2 * b[0] + c[0]) / 4, (a[1] + 2 * b[1] + c[1]) / 4, b[2]]);
  }
  out.push(points[points.length - 1]);
  return out;
}

/**
 * Closed SVG path (in page units: x 0..1, y 0..aspect) of a variable-width stroke. The width follows the pressure.
 * A single point becomes a dot.
 */
export function strokePath(points: readonly P[], baseWidth: number, aspect: number, pressure = true): string {
  if (!points.length) return "";
  const pts = smoothPoints(points);
  const w = (p: P) => baseWidth * (pressure ? 0.45 + 0.9 * Math.min(1, Math.max(0, p[2])) : 1);
  if (pts.length === 1 || (pts.length === 2 && pts[0][0] === pts[1][0] && pts[0][1] === pts[1][1])) {
    const r = w(pts[0]) / 2, cx = pts[0][0], cy = pts[0][1] * aspect;
    return `M${round(cx - r)} ${round(cy)}a${round(r)} ${round(r)} 0 1 0 ${round(2 * r)} 0a${round(r)} ${round(r)} 0 1 0 ${round(-2 * r)} 0Z`;
  }
  const left: [number, number][] = [], right: [number, number][] = [];
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)], next = pts[Math.min(pts.length - 1, i + 1)];
    let dx = (next[0] - prev[0]), dy = (next[1] - prev[1]) * aspect;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len; dy /= len;
    const h = w(pts[i]) / 2, x = pts[i][0], y = pts[i][1] * aspect;
    left.push([x - dy * h, y + dx * h]);
    right.push([x + dy * h, y - dx * h]);
  }
  const cap = (p: P, a: [number, number], b: [number, number]) => `A${round(w(p) / 2)} ${round(w(p) / 2)} 0 0 1 ${round(b[0])} ${round(b[1])}`;
  const first = pts[0], last = pts[pts.length - 1];
  let d = `M${round(left[0][0])} ${round(left[0][1])}`;
  for (let i = 1; i < left.length; i++) d += `L${round(left[i][0])} ${round(left[i][1])}`;
  d += cap(last, left[left.length - 1], right[right.length - 1]);
  for (let i = right.length - 2; i >= 0; i--) d += `L${round(right[i][0])} ${round(right[i][1])}`;
  d += cap(first, right[0], left[0]) + "Z";
  return d;
}

/** Plain polyline path for the lasso outline. */
export function polylinePath(points: readonly { x: number; y: number }[] | readonly P[], aspect: number, close = false): string {
  return points.map((p, i) => {
    const x = Array.isArray(p) ? p[0] : (p as Pt).x, y = Array.isArray(p) ? p[1] : (p as Pt).y;
    return `${i ? "L" : "M"}${round(x)} ${round(y * aspect)}`;
  }).join("") + (close ? "Z" : "");
}

function distToSegment(p: Pt, a: Pt, b: Pt, aspect: number): number {
  const px = p.x, py = p.y * aspect, ax = a.x, ay = a.y * aspect, bx = b.x, by = b.y * aspect;
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

const pt = (p: P): Pt => ({ x: p[0], y: p[1] });

/** Approximate box (x, y, w, h in page units with y scaled by aspect) of a text note. */
export function textBox(a: Annotation, aspect: number): { x: number; y: number; w: number; h: number } {
  const size = TEXT_SIZES[a.fontSize ?? 2];
  const lines = (a.text ?? "").split("\n");
  const w = Math.max(...lines.map((l) => l.length), 1) * size * 0.56;
  const h = lines.length * size * 1.25;
  return { x: a.x ?? 0, y: (a.y ?? 0) * aspect - size, w, h };
}

/** Does the point (within `radius`) touch the annotation? */
export function hits(a: Annotation, p: Pt, radius: number, aspect: number): boolean {
  if (a.kind === "text") {
    const b = textBox(a, aspect);
    const py = p.y * aspect;
    return p.x >= b.x - radius && p.x <= b.x + b.w + radius && py >= b.y - radius && py <= b.y + b.h + radius;
  }
  const pts = a.points ?? [];
  const reach = radius + (a.width ?? 0.004) / 2;
  if (pts.length === 1) return Math.hypot((pts[0][0] - p.x), (pts[0][1] - p.y) * aspect) <= reach;
  for (let i = 1; i < pts.length; i++) if (distToSegment(p, pt(pts[i - 1]), pt(pts[i]), aspect) <= reach) return true;
  return false;
}

/**
 * Point-wise eraser: returns what is left of the stroke after removing every point within `radius` of `p`
 * (as separate pieces of at least 2 points). `null` means the stroke is not touched at all.
 */
export function erasePointwise(a: Annotation, p: Pt, radius: number, aspect: number): Annotation[] | null {
  if (a.kind === "text" || !a.points) return null;
  // add the midpoints so a quick pass between two far points still cuts
  const dense: P[] = [];
  for (let i = 0; i < a.points.length; i++) {
    if (i) {
      const [q, r] = [a.points[i - 1], a.points[i]];
      const gap = Math.hypot(r[0] - q[0], (r[1] - q[1]) * aspect);
      const n = Math.min(60, Math.floor(gap / Math.max(radius / 2, 1e-4)));
      for (let k = 1; k <= n; k++) dense.push([q[0] + ((r[0] - q[0]) * k) / (n + 1), q[1] + ((r[1] - q[1]) * k) / (n + 1), (q[2] + r[2]) / 2]);
    }
    dense.push(a.points[i]);
  }
  const keep = dense.map((q) => Math.hypot(q[0] - p.x, (q[1] - p.y) * aspect) > radius);
  if (keep.every(Boolean)) return null;
  const pieces: P[][] = [];
  let cur: P[] = [];
  dense.forEach((q, i) => {
    if (keep[i]) cur.push(q);
    else { if (cur.length >= 2) pieces.push(cur); cur = []; }
  });
  if (cur.length >= 2) pieces.push(cur);
  return pieces.map((pts, i) => ({ ...a, id: i === 0 ? a.id : `${a.id}-${i}-${Math.round(pts[0][0] * 1e4)}`, points: pts }));
}

export function pointInPolygon(p: Pt, poly: readonly Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Lasso: strokes with at least half of their points inside, text notes with their anchor inside. */
export function selectInLasso(items: readonly Annotation[], poly: readonly Pt[]): string[] {
  if (poly.length < 3) return [];
  return items.filter((a) => {
    if (a.kind === "text") return pointInPolygon({ x: a.x ?? 0, y: a.y ?? 0 }, poly);
    const pts = a.points ?? [];
    return pts.length > 0 && pts.filter((q) => pointInPolygon(pt(q), poly)).length * 2 >= pts.length;
  }).map((a) => a.id);
}

export function translate(a: Annotation, dx: number, dy: number): Annotation {
  if (a.kind === "text") return { ...a, x: (a.x ?? 0) + dx, y: (a.y ?? 0) + dy };
  return { ...a, points: (a.points ?? []).map(([x, y, pr]) => [x + dx, y + dy, pr] as P) };
}

/** Bounding box of annotations in page units (y scaled by aspect), for the selection frame. */
export function bounds(items: readonly Annotation[], aspect: number): { x: number; y: number; w: number; h: number } | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const a of items) {
    if (a.kind === "text") {
      const b = textBox(a, aspect);
      x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
    } else for (const [x, y] of a.points ?? []) { x0 = Math.min(x0, x); y0 = Math.min(y0, y * aspect); x1 = Math.max(x1, x); y1 = Math.max(y1, y * aspect); }
  }
  return x0 === Infinity ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/**
 * Rotates an annotation together with its page by 90° (+1 clockwise, -1 counter-clockwise).
 * `oldAspect` is height / width of the page before rotating; stroke widths are relative to the page width,
 * which becomes the old height.
 */
export function rotateAnnotation(a: Annotation, dir: 1 | -1, oldAspect: number): Annotation {
  const map = (x: number, y: number): [number, number] => (dir === 1 ? [1 - y, x] : [y, 1 - x]);
  const scale = 1 / oldAspect; // new page width / old page width
  if (a.kind === "text") {
    const [x, y] = map(a.x ?? 0, a.y ?? 0);
    return { ...a, x, y };
  }
  return {
    ...a,
    points: (a.points ?? []).map(([x, y, p]) => [...map(x, y), p] as P),
    width: a.width !== undefined ? a.width * scale : undefined,
  };
}

/** Undo/redo with a step limit. Entries are whole snapshots (cheap enough per page). */
export class History<T> {
  private past: T[] = [];
  private future: T[] = [];

  constructor(private current: T, private limit = MAX_UNDO) {}

  get value(): T {
    return this.current;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  push(next: T): void {
    this.past.push(this.current);
    if (this.past.length > this.limit) this.past.shift();
    this.current = next;
    this.future = [];
  }

  undo(): T {
    const prev = this.past.pop();
    if (prev !== undefined) { this.future.push(this.current); this.current = prev; }
    return this.current;
  }

  redo(): T {
    const next = this.future.pop();
    if (next !== undefined) { this.past.push(this.current); this.current = next; }
    return this.current;
  }
}

export type PointerRoute = "draw" | "gesture" | "ignore";

/**
 * Decides what a pointer does. Outside edit mode nothing draws. In edit mode the pen (and the mouse) draw,
 * a finger zooms and pans, unless "mit Finger zeichnen" is on. Touches near a recent pen contact are palm
 * and are ignored.
 */
export function routePointer(o: { pointerType: string; editMode: boolean; fingerDrawing: boolean; penActiveRecently: boolean }): PointerRoute {
  if (!o.editMode) return "gesture";
  if (o.pointerType === "pen" || o.pointerType === "mouse") return "draw";
  if (o.penActiveRecently) return "ignore";
  return o.fingerDrawing ? "draw" : "gesture";
}

/** Which of the three layers are shown: global switches, optional per-exercise selection. */
export function visibleLayers(
  s: { annotationsVisible: boolean; layersVisible: readonly [boolean, boolean, boolean] }, override?: readonly number[], forceLayer?: number,
): [boolean, boolean, boolean] {
  const base = [0, 1, 2].map((l) => (override ? override.includes(l) : s.layersVisible[l])) as [boolean, boolean, boolean];
  const shown = s.annotationsVisible ? base : ([false, false, false] as [boolean, boolean, boolean]);
  if (forceLayer !== undefined) shown[forceLayer] = true; // the layer being edited is always visible
  return shown;
}
