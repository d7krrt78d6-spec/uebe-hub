import type { UebeHubDB } from "./db";
import type { Annotation } from "./types";
import { rotateAnnotation } from "../annotations/geometry";
import { nowIso } from "../lib/id";

export const listAnnotations = (db: UebeHubDB, pageId: string): Promise<Annotation[]> =>
  db.annotations.where("pageId").equals(pageId).toArray();

/** Replaces all annotations of one page with `items` (what the editor holds after an action). */
export async function replacePageAnnotations(db: UebeHubDB, pageId: string, items: readonly Annotation[]): Promise<void> {
  await db.transaction("rw", db.annotations, async () => {
    const existing = await db.annotations.where("pageId").equals(pageId).primaryKeys();
    const keep = new Set(items.map((a) => a.id));
    const gone = existing.filter((id) => !keep.has(id));
    if (gone.length) await db.annotations.bulkDelete(gone);
    await db.annotations.bulkPut(items.map((a) => ({ ...a, pageId })));
  });
}

/** Pages that carry at least one annotation. */
export async function pagesWithAnnotations(db: UebeHubDB): Promise<Set<string>> {
  return new Set((await db.annotations.orderBy("pageId").uniqueKeys()) as string[]);
}

/** Rotates the marks of a page together with the page (`oldAspect` = height / width before rotating). */
export async function rotatePageAnnotations(db: UebeHubDB, pageId: string, dir: 1 | -1, oldAspect: number): Promise<void> {
  const items = await listAnnotations(db, pageId);
  await db.annotations.bulkPut(items.map((a) => ({ ...rotateAnnotation(a, dir, oldAspect), updatedAt: nowIso() })));
}
