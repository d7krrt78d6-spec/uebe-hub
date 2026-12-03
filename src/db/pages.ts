import type { UebeHubDB } from "./db";
import type { Page, Source } from "./types";
import { nowIso, uuid } from "../lib/id";

export interface NewPage {
  blob: Blob;
  thumb: Blob;
  width: number;
  height: number;
  originFile?: string;
  label?: string;
}

export async function createSource(
  db: UebeHubDB,
  data: { title: string; kind: Source["kind"]; author?: string },
): Promise<Source> {
  const t = nowIso();
  const source: Source = { id: uuid(), createdAt: t, updatedAt: t, pageCount: 0, shareable: false, ...data };
  await db.sources.add(source);
  return source;
}

export async function listPages(db: UebeHubDB, sourceId: string): Promise<Page[]> {
  return db.pages.where("[sourceId+index]").between([sourceId, -Infinity], [sourceId, Infinity]).toArray();
}

/** Keeps pageCount and the cover page in sync with the actual pages. */
export async function refreshSource(db: UebeHubDB, sourceId: string): Promise<void> {
  const pages = await listPages(db, sourceId);
  await db.sources.update(sourceId, { pageCount: pages.length, coverPageId: pages[0]?.id, updatedAt: nowIso() });
}

/** Appends one page at the end of a source (index = current count). */
export async function appendPage(db: UebeHubDB, sourceId: string, p: NewPage): Promise<Page> {
  return db.transaction("rw", db.pages, db.pageImages, db.pageThumbs, async () => {
    const index = await db.pages.where("sourceId").equals(sourceId).count();
    const t = nowIso();
    const page: Page = {
      id: uuid(), createdAt: t, updatedAt: t, sourceId, index, label: p.label,
      blobId: uuid(), width: p.width, height: p.height, originFile: p.originFile,
    };
    await db.pageImages.add({ id: page.blobId, blob: p.blob, mime: p.blob.type || "image/jpeg" });
    await db.pageThumbs.add({ id: uuid(), pageId: page.id, blob: p.thumb });
    await db.pages.add(page);
    return page;
  });
}

/** Deletes pages with images/thumbs, closes index gaps and drops references from exercises. */
export async function deletePages(db: UebeHubDB, sourceId: string, pageIds: string[]): Promise<void> {
  const ids = new Set(pageIds);
  await db.transaction("rw", [db.pages, db.pageImages, db.pageThumbs, db.exercises, db.sources, db.annotations], async () => {
    const doomed = (await db.pages.bulkGet(pageIds)).filter((p): p is Page => !!p);
    await db.pageImages.bulkDelete(doomed.map((p) => p.blobId));
    await db.pageThumbs.where("pageId").anyOf(pageIds).delete();
    await db.annotations.where("pageId").anyOf(pageIds).delete();
    await db.pages.bulkDelete(pageIds);

    const affected = await db.exercises.filter((e) => e.pageRefs.some((r) => ids.has(r.pageId))).toArray();
    for (const e of affected) {
      await db.exercises.update(e.id, { pageRefs: e.pageRefs.filter((r) => !ids.has(r.pageId)), updatedAt: nowIso() });
    }

    const rest = await listPages(db, sourceId);
    await db.pages.bulkUpdate(rest.map((p, i) => ({ key: p.id, changes: { index: i } })));
    await refreshSource(db, sourceId);
  });
}

/** Pure: moves the selected ids within `ids`, keeping their relative order. */
export function moveSelected(ids: string[], selected: ReadonlySet<string>, to: "start" | "end" | -1 | 1): string[] {
  if (to === "start" || to === "end") {
    const sel = ids.filter((id) => selected.has(id));
    const rest = ids.filter((id) => !selected.has(id));
    return to === "start" ? [...sel, ...rest] : [...rest, ...sel];
  }
  const out = [...ids];
  if (to === -1) {
    for (let i = 1; i < out.length; i++) {
      if (selected.has(out[i]) && !selected.has(out[i - 1])) [out[i - 1], out[i]] = [out[i], out[i - 1]];
    }
  } else {
    for (let i = out.length - 2; i >= 0; i--) {
      if (selected.has(out[i]) && !selected.has(out[i + 1])) [out[i + 1], out[i]] = [out[i], out[i + 1]];
    }
  }
  return out;
}

export async function reorderPages(db: UebeHubDB, sourceId: string, orderedIds: string[]): Promise<void> {
  await db.transaction("rw", db.pages, db.sources, async () => {
    await db.pages.bulkUpdate(orderedIds.map((id, i) => ({ key: id, changes: { index: i, updatedAt: nowIso() } })));
    await refreshSource(db, sourceId);
  });
}

export async function setLabel(db: UebeHubDB, pageId: string, label: string): Promise<void> {
  await db.pages.update(pageId, { label: label.trim() || undefined, updatedAt: nowIso() });
}

/** Pure: label for every page when page `anchorIndex` carries printed number `anchorNumber`. */
export function offsetLabels(count: number, anchorIndex: number, anchorNumber: number): (string | undefined)[] {
  return Array.from({ length: count }, (_, i) => {
    const n = anchorNumber + (i - anchorIndex);
    return n >= 1 ? String(n) : undefined;
  });
}

export async function applyLabelOffset(db: UebeHubDB, sourceId: string, anchorPageId: string, anchorNumber: number) {
  const pages = await listPages(db, sourceId);
  const anchor = pages.findIndex((p) => p.id === anchorPageId);
  if (anchor < 0) return;
  const labels = offsetLabels(pages.length, anchor, anchorNumber);
  await db.pages.bulkUpdate(pages.map((p, i) => ({ key: p.id, changes: { label: labels[i], updatedAt: nowIso() } })));
}

export async function replacePageImage(
  db: UebeHubDB, pageId: string, r: { blob: Blob; thumb: Blob; width: number; height: number },
): Promise<void> {
  await db.transaction("rw", db.pages, db.pageImages, db.pageThumbs, async () => {
    const page = await db.pages.get(pageId);
    if (!page) return;
    await db.pageImages.put({ id: page.blobId, blob: r.blob, mime: r.blob.type || "image/jpeg" });
    await db.pageThumbs.where("pageId").equals(pageId).delete();
    await db.pageThumbs.add({ id: uuid(), pageId, blob: r.thumb });
    await db.pages.update(pageId, { width: r.width, height: r.height, updatedAt: nowIso() });
  });
}

/** Removes a source with all its pages. Exercises survive but lose the source and page links. */
export async function deleteSource(db: UebeHubDB, sourceId: string): Promise<void> {
  await db.transaction("rw", [db.sources, db.pages, db.pageImages, db.pageThumbs, db.exercises, db.annotations], async () => {
    const pages = await db.pages.where("sourceId").equals(sourceId).toArray();
    const pageIds = pages.map((p) => p.id);
    await db.pageImages.bulkDelete(pages.map((p) => p.blobId));
    await db.pageThumbs.where("pageId").anyOf(pageIds).delete();
    await db.annotations.where("pageId").anyOf(pageIds).delete();
    await db.pages.bulkDelete(pageIds);
    const ids = new Set(pageIds);
    const affected = await db.exercises
      .filter((e) => e.sourceId === sourceId || e.pageRefs.some((r) => ids.has(r.pageId)))
      .toArray();
    for (const e of affected) {
      await db.exercises.update(e.id, {
        sourceId: e.sourceId === sourceId ? undefined : e.sourceId,
        pageRefs: e.pageRefs.filter((r) => !ids.has(r.pageId)),
        updatedAt: nowIso(),
      });
    }
    await db.sources.delete(sourceId);
  });
}

/** Ids of pages of a source (or all) that have no stored image: "placeholder pages" (e.g. after importing a share file). */
export async function missingPageIds(db: UebeHubDB, sourceId?: string): Promise<Set<string>> {
  const pages = sourceId ? await listPages(db, sourceId) : await db.pages.toArray();
  const have = new Set((await db.pageImages.toCollection().primaryKeys()) as string[]);
  return new Set(pages.filter((p) => !have.has(p.blobId)).map((p) => p.id));
}

/** Per source: how many pages exist and how many of them have an image. */
export async function sourcePresence(db: UebeHubDB): Promise<Record<string, { present: number; total: number }>> {
  const have = new Set((await db.pageImages.toCollection().primaryKeys()) as string[]);
  const out: Record<string, { present: number; total: number }> = {};
  await db.pages.each((p) => {
    const e = (out[p.sourceId] ??= { present: 0, total: 0 });
    e.total++;
    if (have.has(p.blobId)) e.present++;
  });
  return out;
}
