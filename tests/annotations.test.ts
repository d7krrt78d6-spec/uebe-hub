import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import {
  ERASER_RADIUS, History, MAX_UNDO, PEN_WIDTHS, bounds, erasePointwise, hits, pointInPolygon, rotateAnnotation, routePointer, selectInLasso,
  strokePath, translate, visibleLayers, type P,
} from "../src/annotations/geometry";
import { UebeHubDB } from "../src/db/db";
import { listAnnotations, pagesWithAnnotations, replacePageAnnotations, rotatePageAnnotations } from "../src/db/annotations";
import { appendPage, createSource, deletePages, deleteSource } from "../src/db/pages";
import type { Annotation } from "../src/db/types";
import { uuid } from "../src/lib/id";

const A = 1.4; // page aspect (height / width)
const stroke = (points: P[], over: Partial<Annotation> = {}): Annotation => ({
  id: uuid(), pageId: "p", layer: 0, kind: "stroke", color: "#111", width: 0.004, points, createdAt: "", updatedAt: "", ...over,
});
const line = (n = 20, y = 0.5): P[] => Array.from({ length: n }, (_, i) => [0.1 + (0.8 * i) / (n - 1), y, 0.5]);

describe("stroke outline", () => {
  it("builds a closed path with the width following the pressure", () => {
    const d = strokePath(line(), 0.004, A);
    expect(d.startsWith("M")).toBe(true);
    expect(d.endsWith("Z")).toBe(true);
    const soft = strokePath(line().map(([x, y]) => [x, y, 0.1] as P), 0.004, A);
    const hard = strokePath(line().map(([x, y]) => [x, y, 1] as P), 0.004, A);
    const ys = (path: string) => [...path.matchAll(/L[\d.]+ ([\d.]+)/g)].map((m) => Number(m[1]));
    const spread = (path: string) => Math.max(...ys(path)) - Math.min(...ys(path));
    expect(spread(hard)).toBeGreaterThan(spread(soft));
  });
  it("draws a single tap as a dot and an empty stroke as nothing", () => {
    expect(strokePath([[0.5, 0.5, 0.5]], 0.004, A)).toMatch(/^M[\d.]+ [\d.]+a/);
    expect(strokePath([], 0.004, A)).toBe("");
  });
  it("renders 500 strokes of 100 points in well under a second (smooth zooming and paging on the iPad)", () => {
    const t0 = performance.now();
    for (let i = 0; i < 500; i++) strokePath(line(100, (i % 100) / 100), PEN_WIDTHS[1], A);
    expect(performance.now() - t0).toBeLessThan(800);
  });
});

describe("eraser", () => {
  it("whole-stroke mode: hits only strokes near the point", () => {
    const s = stroke(line());
    expect(hits(s, { x: 0.5, y: 0.5 }, ERASER_RADIUS, A)).toBe(true);
    expect(hits(s, { x: 0.5, y: 0.7 }, ERASER_RADIUS, A)).toBe(false);
    expect(hits(stroke([[0.3, 0.3, 1]]), { x: 0.3, y: 0.3 }, ERASER_RADIUS, A)).toBe(true);
  });
  it("point-wise mode cuts a stroke in two pieces, keeps untouched strokes and can remove short ones entirely", () => {
    const s = stroke(line(41));
    const pieces = erasePointwise(s, { x: 0.5, y: 0.5 }, 0.03, A)!;
    expect(pieces).toHaveLength(2);
    expect(Math.max(...pieces[0].points!.map((p) => p[0]))).toBeLessThan(0.5);
    expect(Math.min(...pieces[1].points!.map((p) => p[0]))).toBeGreaterThan(0.5);
    expect(new Set(pieces.map((p) => p.id)).size).toBe(2); // new ids for the new pieces
    expect(erasePointwise(s, { x: 0.5, y: 0.9 }, 0.03, A)).toBeNull();
    expect(erasePointwise(stroke([[0.5, 0.5, 1], [0.51, 0.5, 1]]), { x: 0.5, y: 0.5 }, 0.03, A)).toEqual([]);
    // a quick swipe between two far apart points still cuts
    const sparse = stroke([[0.1, 0.5, 1], [0.9, 0.5, 1]]);
    expect(erasePointwise(sparse, { x: 0.5, y: 0.5 }, 0.03, A)!.length).toBe(2);
  });
  it("text notes are hit by their box", () => {
    const t: Annotation = { id: "t", pageId: "p", layer: 0, kind: "text", color: "#000", text: "Atem", x: 0.4, y: 0.4, fontSize: 2, createdAt: "", updatedAt: "" };
    expect(hits(t, { x: 0.42, y: 0.4 }, ERASER_RADIUS, A)).toBe(true);
    expect(hits(t, { x: 0.9, y: 0.9 }, ERASER_RADIUS, A)).toBe(false);
  });
});

describe("lasso, move and bounds", () => {
  const square = [{ x: 0.2, y: 0.2 }, { x: 0.6, y: 0.2 }, { x: 0.6, y: 0.6 }, { x: 0.2, y: 0.6 }];
  it("point in polygon", () => {
    expect(pointInPolygon({ x: 0.4, y: 0.4 }, square)).toBe(true);
    expect(pointInPolygon({ x: 0.7, y: 0.4 }, square)).toBe(false);
  });
  it("selects strokes mostly inside and text notes by their anchor", () => {
    const inside = stroke([[0.3, 0.3, 1], [0.4, 0.4, 1]]);
    const outside = stroke([[0.8, 0.8, 1], [0.9, 0.9, 1]]);
    const mostly = stroke([[0.3, 0.3, 1], [0.4, 0.4, 1], [0.5, 0.5, 1], [0.9, 0.9, 1]]);
    const text: Annotation = { id: "t", pageId: "p", layer: 0, kind: "text", color: "#000", text: "x", x: 0.5, y: 0.5, createdAt: "", updatedAt: "" };
    expect(selectInLasso([inside, outside, mostly, text], square)).toEqual([inside.id, mostly.id, text.id]);
    expect(selectInLasso([inside], [{ x: 0, y: 0 }, { x: 1, y: 1 }])).toEqual([]); // not a polygon
  });
  it("moves strokes and text, and measures the selection", () => {
    const s = translate(stroke([[0.1, 0.1, 1], [0.2, 0.2, 1]]), 0.1, -0.05);
    expect(s.points).toEqual([[0.2, 0.05, 1], [0.30000000000000004, 0.15000000000000002, 1]].map((p) => p));
    const t = translate({ id: "t", pageId: "p", layer: 0, kind: "text", color: "#000", text: "x", x: 0.5, y: 0.5, createdAt: "", updatedAt: "" }, 0.1, 0.1);
    expect([t.x, t.y]).toEqual([0.6, 0.6]);
    const b = bounds([stroke([[0.1, 0.2, 1], [0.5, 0.4, 1]])], A)!;
    expect(b.x).toBeCloseTo(0.1);
    expect(b.w).toBeCloseTo(0.4);
    expect(b.h).toBeCloseTo(0.2 * A);
    expect(bounds([], A)).toBeNull();
  });
});

describe("rotating annotations with the page", () => {
  it("four rotations are the identity, one turn maps the corners correctly", () => {
    const s = stroke([[0.1, 0.2, 0.7], [0.9, 0.6, 0.3]]);
    let r = s;
    // after a turn the aspect changes: 1.4 -> 1/1.4, then back
    let aspect = A;
    for (let i = 0; i < 4; i++) { r = rotateAnnotation(r, 1, aspect); aspect = 1 / aspect; }
    r.points!.forEach((p, i) => p.forEach((v, k) => expect(v).toBeCloseTo(s.points![i][k], 9)));
    expect(r.width).toBeCloseTo(s.width!, 9);
    const cw = rotateAnnotation(s, 1, A);
    expect(cw.points![0][0]).toBeCloseTo(1 - 0.2); // (x,y) -> (1-y, x)
    expect(cw.points![0][1]).toBeCloseTo(0.1);
    const ccw = rotateAnnotation(s, -1, A);
    expect([ccw.points![0][0], ccw.points![0][1]].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([0.2, 0.9]);
    // left + right is the identity
    const back = rotateAnnotation(rotateAnnotation(s, 1, A), -1, 1 / A);
    back.points!.forEach((p, i) => p.forEach((v, k) => expect(v).toBeCloseTo(s.points![i][k], 9)));
  });
  it("text notes turn too", () => {
    const t: Annotation = { id: "t", pageId: "p", layer: 0, kind: "text", color: "#000", text: "x", x: 0.25, y: 0.75, createdAt: "", updatedAt: "" };
    const r = rotateAnnotation(t, 1, A);
    expect([r.x, r.y]).toEqual([0.25, 0.25]);
  });
});

describe("undo and redo", () => {
  it("keeps at least 50 steps, redo after undo, and a new action drops the redo branch", () => {
    expect(MAX_UNDO).toBeGreaterThanOrEqual(50);
    const h = new History<number>(0);
    for (let i = 1; i <= 55; i++) h.push(i);
    for (let i = 0; i < 55; i++) h.undo();
    expect(h.value).toBe(0);
    expect(h.canUndo).toBe(false);
    expect(h.redo()).toBe(1);
    h.push(100);
    expect(h.canRedo).toBe(false);
    expect(h.undo()).toBe(1);
    const small = new History<number>(0, 3);
    for (let i = 1; i <= 10; i++) small.push(i);
    let steps = 0;
    while (small.canUndo) { small.undo(); steps++; }
    expect(steps).toBe(3);
  });
});

describe("who draws", () => {
  const route = (pointerType: string, editMode: boolean, fingerDrawing = false, penActiveRecently = false) => routePointer({ pointerType, editMode, fingerDrawing, penActiveRecently });
  it("outside edit mode nothing draws, neither finger nor pencil", () => {
    for (const t of ["pen", "touch", "mouse"]) expect(route(t, false)).toBe("gesture");
    expect(route("pen", false, true)).toBe("gesture");
  });
  it("in edit mode the pencil (and mouse) draw, the finger zooms and pans", () => {
    expect(route("pen", true)).toBe("draw");
    expect(route("mouse", true)).toBe("draw");
    expect(route("touch", true)).toBe("gesture");
  });
  it("a palm next to the pencil is ignored", () => {
    expect(route("touch", true, false, true)).toBe("ignore");
    expect(route("touch", true, true, true)).toBe("ignore");
  });
  it("with 'mit Finger zeichnen' the finger draws", () => {
    expect(route("touch", true, true)).toBe("draw");
  });
});

describe("layer visibility", () => {
  const settings = { annotationsVisible: true, layersVisible: [true, false, true] as [boolean, boolean, boolean] };
  it("follows the global switches", () => {
    expect(visibleLayers(settings)).toEqual([true, false, true]);
    expect(visibleLayers({ ...settings, annotationsVisible: false })).toEqual([false, false, false]);
  });
  it("an exercise can choose its own layers", () => {
    expect(visibleLayers(settings, [1])).toEqual([false, true, false]);
    expect(visibleLayers(settings, [])).toEqual([false, false, false]);
  });
  it("the layer being edited is always shown", () => {
    expect(visibleLayers({ ...settings, annotationsVisible: false }, undefined, 1)).toEqual([false, true, false]);
  });
});

describe("annotations in the database", () => {
  let db: UebeHubDB;
  beforeEach(async () => {
    db = new UebeHubDB(`test-${uuid()}`);
    await db.open();
  });
  const blob = () => new Blob(["x"], { type: "image/jpeg" });

  it("replaces the marks of one page without touching other pages", async () => {
    await replacePageAnnotations(db, "p1", [stroke(line(), { pageId: "p1", id: "a" }), stroke(line(), { pageId: "p1", id: "b" })]);
    await replacePageAnnotations(db, "p2", [stroke(line(), { pageId: "p2", id: "c" })]);
    await replacePageAnnotations(db, "p1", [stroke(line(), { pageId: "p1", id: "b", color: "#f00" })]);
    expect((await listAnnotations(db, "p1")).map((a) => [a.id, a.color])).toEqual([["b", "#f00"]]);
    expect((await listAnnotations(db, "p2")).map((a) => a.id)).toEqual(["c"]);
    expect([...(await pagesWithAnnotations(db))].sort()).toEqual(["p1", "p2"]);
    await replacePageAnnotations(db, "p1", []);
    expect([...(await pagesWithAnnotations(db))]).toEqual(["p2"]);
  });

  it("deleting a page (or a source) deletes its marks", async () => {
    const s = await createSource(db, { title: "S", kind: "book" });
    const p1 = await appendPage(db, s.id, { blob: blob(), thumb: blob(), width: 10, height: 14 });
    const p2 = await appendPage(db, s.id, { blob: blob(), thumb: blob(), width: 10, height: 14 });
    await replacePageAnnotations(db, p1.id, [stroke(line(), { pageId: p1.id })]);
    await replacePageAnnotations(db, p2.id, [stroke(line(), { pageId: p2.id })]);
    await deletePages(db, s.id, [p1.id]);
    expect(await db.annotations.count()).toBe(1);
    await deleteSource(db, s.id);
    expect(await db.annotations.count()).toBe(0);
  });

  it("rotating a page rotates its marks", async () => {
    await replacePageAnnotations(db, "p", [stroke([[0.1, 0.2, 1], [0.3, 0.4, 1]], { id: "s", width: 0.01 })]);
    await rotatePageAnnotations(db, "p", 1, 1.4);
    const [r] = await listAnnotations(db, "p");
    expect(r.points![0][0]).toBeCloseTo(0.8);
    expect(r.points![0][1]).toBeCloseTo(0.1);
    expect(r.width).toBeCloseTo(0.01 / 1.4);
  });
});
