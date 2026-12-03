import { listAnnotations, replacePageAnnotations } from "../db/annotations";
import { db } from "../db/db";
import type { Annotation } from "../db/types";
import { nowIso, uuid } from "../lib/id";
import {
  ERASER_RADIUS, HIGHLIGHT_COLORS, HIGHLIGHT_WIDTHS, History, PEN_WIDTHS, bounds, erasePointwise, hits, selectInLasso, translate, type P, type Pt,
} from "./geometry";

export type Tool = "pen" | "highlight" | "eraser" | "lasso" | "text";

export interface LiveStroke {
  kind: "stroke" | "highlight";
  points: P[];
  color: string;
  width: number;
  layer: 0 | 1 | 2;
}

type ToPage = (clientX: number, clientY: number) => Pt;

/**
 * State and behaviour of the pencil editor for the page currently shown. The viewer feeds it pointer events;
 * every finished action becomes one undo step (per page, while the edit mode is open) and is saved at once.
 */
export class AnnotationController {
  editing = $state(false);
  tool = $state<Tool>("pen");
  layer = $state<0 | 1 | 2>(0);
  penColor = $state<string | undefined>(undefined); // undefined = colour of the layer
  penSize = $state(1);
  highlightColor = $state<string>(HIGHLIGHT_COLORS[0]);
  highlightSize = $state(1);
  eraserMode = $state<"stroke" | "point">("stroke");
  textSize = $state<1 | 2 | 3>(2);

  items = $state.raw<Annotation[]>([]);
  live = $state.raw<LiveStroke | null>(null);
  lasso = $state.raw<Pt[] | null>(null);
  selection = $state.raw<ReadonlySet<string>>(new Set());
  dragOffset = $state.raw<{ dx: number; dy: number } | null>(null);
  textEdit = $state.raw<{ id?: string; x: number; y: number; text: string } | null>(null);
  canUndo = $state(false);
  canRedo = $state(false);
  /** The pointer currently drawing (so the viewer can route move/up events). */
  activePointer = $state<number | null>(null);

  layerColors: readonly string[] = ["#d32f2f", "#1976d2", "#2e7d32"];
  pageId: string | undefined;
  aspect = 1.4;

  private histories = new Map<string, History<Annotation[]>>();
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private dirty = false;
  private penSeenAt = 0;
  private downAt?: Pt;
  private moved = false;
  private dragStart?: Pt;
  private erasedBase?: Annotation[];

  // --- page and persistence ------------------------------------------------------------------------------------
  async setPage(pageId: string, aspect: number): Promise<void> {
    if (pageId === this.pageId) { this.aspect = aspect; return; }
    await this.flush();
    this.pageId = pageId;
    this.aspect = aspect;
    this.cancelStroke();
    this.selection = new Set();
    const h = this.histories.get(pageId);
    this.items = h ? h.value : await listAnnotations(db, pageId);
    this.syncHistoryFlags();
  }

  private history(): History<Annotation[]> {
    let h = this.histories.get(this.pageId!);
    if (!h) { h = new History<Annotation[]>(this.items); this.histories.set(this.pageId!, h); }
    return h;
  }

  private syncHistoryFlags() {
    const h = this.pageId ? this.histories.get(this.pageId) : undefined;
    this.canUndo = !!h?.canUndo;
    this.canRedo = !!h?.canRedo;
  }

  private commit(next: Annotation[]) {
    this.history().push(next);
    this.items = next;
    this.syncHistoryFlags();
    this.scheduleSave();
  }

  private scheduleSave() {
    this.dirty = true;
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.flush(), 350);
  }

  /** Writes pending changes now (page change, leaving the edit mode, closing the viewer). */
  async flush(): Promise<void> {
    clearTimeout(this.saveTimer);
    if (!this.dirty || !this.pageId) return;
    this.dirty = false;
    await replacePageAnnotations(db, this.pageId, this.items);
  }

  /** Reloads the marks of the current page from the database (after changes made elsewhere). */
  async reload(): Promise<void> {
    if (!this.pageId) return;
    this.items = await listAnnotations(db, this.pageId);
  }

  enter() {
    this.editing = true;
  }

  async exit(): Promise<void> {
    this.editing = false;
    this.cancelStroke();
    this.selection = new Set();
    this.textEdit = null;
    await this.flush();
    this.histories.clear(); // undo is only available while the edit mode is open
    this.syncHistoryFlags();
  }

  // --- pointer handling ------------------------------------------------------------------------------------------
  noteTouch(e: PointerEvent) {
    if (e.pointerType === "pen") this.penSeenAt = performance.now();
  }

  penActiveRecently(): boolean {
    return performance.now() - this.penSeenAt < 700;
  }

  private widthFor(tool: "pen" | "highlight") {
    return tool === "pen" ? PEN_WIDTHS[this.penSize] : HIGHLIGHT_WIDTHS[this.highlightSize];
  }

  private pressure(e: PointerEvent): number {
    return e.pointerType === "pen" ? e.pressure || 0.5 : 0.6;
  }

  get selectedItems(): Annotation[] {
    return this.items.filter((a) => this.selection.has(a.id));
  }

  pointerDown(e: PointerEvent, toPage: ToPage): boolean {
    if (!this.pageId) return false;
    const p = toPage(e.clientX, e.clientY);
    this.activePointer = e.pointerId;
    this.downAt = p;
    this.moved = false;
    switch (this.tool) {
      case "pen":
      case "highlight":
        this.live = {
          kind: this.tool === "pen" ? "stroke" : "highlight", layer: this.layer,
          color: this.tool === "pen" ? this.penColor ?? this.layerColors[this.layer] : this.highlightColor,
          width: this.widthFor(this.tool), points: [[p.x, p.y, this.pressure(e)]],
        };
        break;
      case "eraser":
        this.erasedBase = this.items;
        this.erase(p);
        break;
      case "lasso": {
        const sel = this.selectedItems;
        const b = sel.length ? bounds(sel, this.aspect) : null;
        const py = p.y * this.aspect;
        if (b && p.x >= b.x - 0.01 && p.x <= b.x + b.w + 0.01 && py >= b.y - 0.01 && py <= b.y + b.h + 0.01) {
          this.dragStart = p;
          this.dragOffset = { dx: 0, dy: 0 };
        } else {
          this.selection = new Set();
          this.lasso = [p];
        }
        break;
      }
      case "text":
        break;
    }
    return true;
  }

  pointerMove(e: PointerEvent, toPage: ToPage): void {
    if (this.activePointer !== e.pointerId) return;
    const events = e.getCoalescedEvents?.() ?? [];
    const list = events.length ? events : [e];
    for (const ev of list) {
      const p = toPage(ev.clientX, ev.clientY);
      if (this.downAt && Math.hypot(p.x - this.downAt.x, (p.y - this.downAt.y) * this.aspect) > 0.004) this.moved = true;
      if (this.live) {
        const last = this.live.points[this.live.points.length - 1];
        if (Math.hypot(p.x - last[0], (p.y - last[1]) * this.aspect) < 0.0007) continue;
        this.live = { ...this.live, points: [...this.live.points, [p.x, p.y, this.pressure(ev)]] };
      } else if (this.tool === "eraser") this.erase(p);
      else if (this.tool === "lasso") {
        if (this.dragStart) this.dragOffset = { dx: p.x - this.dragStart.x, dy: p.y - this.dragStart.y };
        else if (this.lasso) this.lasso = [...this.lasso, p];
      }
    }
  }

  pointerUp(e: PointerEvent, toPage: ToPage): void {
    if (this.activePointer !== e.pointerId) return;
    this.activePointer = null;
    const p = toPage(e.clientX, e.clientY);
    const live = this.live;
    this.live = null;
    if (live && live.points.length) {
      const t = nowIso();
      this.commit([...this.items, {
        id: uuid(), pageId: this.pageId!, layer: live.layer, kind: live.kind, color: live.color, width: live.width,
        points: live.points, createdAt: t, updatedAt: t,
      }]);
    } else if (this.tool === "eraser" && this.erasedBase) {
      if (this.erasedChanged()) {
        const after = this.items;
        this.items = this.erasedBase;
        this.commit(after);
      }
      this.erasedBase = undefined;
    } else if (this.tool === "lasso") {
      if (this.dragStart && this.dragOffset) {
        const { dx, dy } = this.dragOffset;
        if (Math.abs(dx) + Math.abs(dy) > 1e-4) this.commit(this.items.map((a) => (this.selection.has(a.id) ? { ...translate(a, dx, dy), updatedAt: nowIso() } : a)));
        this.dragStart = undefined;
        this.dragOffset = null;
      } else if (this.lasso) {
        this.selection = new Set(selectInLasso(this.items.filter((a) => a.layer === this.layer), this.lasso));
        this.lasso = null;
      }
    } else if (this.tool === "text" && !this.moved) {
      this.placeText(p);
    }
  }

  private erasedChanged(): boolean {
    const base = this.erasedBase!;
    return base.length !== this.items.length || base.some((a, i) => a !== this.items[i]);
  }

  /** Aborts whatever is being drawn (second finger arrived, page changed). */
  cancelStroke() {
    this.live = null;
    this.lasso = null;
    this.dragStart = undefined;
    this.dragOffset = null;
    if (this.erasedBase) { this.items = this.erasedBase; this.erasedBase = undefined; }
    this.activePointer = null;
  }

  private erase(p: Pt) {
    const r = ERASER_RADIUS;
    const out: Annotation[] = [];
    let changed = false;
    for (const a of this.items) {
      if (a.layer !== this.layer || !hits(a, p, r, this.aspect)) { out.push(a); continue; } // only the active layer
      changed = true;
      if (this.eraserMode === "stroke" || a.kind === "text") continue;
      const pieces = erasePointwise(a, p, r, this.aspect);
      if (pieces === null) out.push(a);
      else out.push(...pieces);
    }
    if (changed) this.items = out;
  }

  // --- text notes ------------------------------------------------------------------------------------------------
  private placeText(p: Pt) {
    const existing = this.items.find((a) => a.kind === "text" && a.layer === this.layer && hits(a, p, 0.005, this.aspect));
    this.textEdit = existing ? { id: existing.id, x: existing.x ?? p.x, y: existing.y ?? p.y, text: existing.text ?? "" } : { x: p.x, y: p.y, text: "" };
  }

  confirmText(text: string) {
    const edit = this.textEdit;
    this.textEdit = null;
    if (!edit) return;
    const value = text.trim();
    if (edit.id) {
      this.commit(value
        ? this.items.map((a) => (a.id === edit.id ? { ...a, text: value, fontSize: this.textSize, updatedAt: nowIso() } : a))
        : this.items.filter((a) => a.id !== edit.id));
    } else if (value) {
      const t = nowIso();
      this.commit([...this.items, {
        id: uuid(), pageId: this.pageId!, layer: this.layer, kind: "text", color: this.penColor ?? this.layerColors[this.layer],
        text: value, x: edit.x, y: edit.y, fontSize: this.textSize, createdAt: t, updatedAt: t,
      }]);
    }
  }

  cancelText() {
    this.textEdit = null;
  }

  // --- actions ----------------------------------------------------------------------------------------------------
  undo() {
    if (!this.pageId) return;
    this.items = this.history().undo();
    this.selection = new Set();
    this.syncHistoryFlags();
    this.scheduleSave();
  }

  redo() {
    if (!this.pageId) return;
    this.items = this.history().redo();
    this.selection = new Set();
    this.syncHistoryFlags();
    this.scheduleSave();
  }

  deleteSelection() {
    if (!this.selection.size) return;
    this.commit(this.items.filter((a) => !this.selection.has(a.id)));
    this.selection = new Set();
  }

  moveSelectionToLayer(layer: 0 | 1 | 2) {
    if (!this.selection.size) return;
    this.commit(this.items.map((a) => (this.selection.has(a.id) ? { ...a, layer, updatedAt: nowIso() } : a)));
    this.selection = new Set();
  }

  /** Removes all marks of the active layer on this page (one undo step). */
  clearLayer() {
    this.commit(this.items.filter((a) => a.layer !== this.layer));
    this.selection = new Set();
  }

  layerCount(layer: number): number {
    return this.items.filter((a) => a.layer === layer).length;
  }
}
