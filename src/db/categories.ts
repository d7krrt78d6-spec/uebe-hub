import type { UebeHubDB } from "./db";
import type { Category, Exercise, Phase } from "./types";
import { nowIso, uuid } from "../lib/id";

export async function createCategory(
  db: UebeHubDB, data: { name: string; phase: Phase; color: string },
): Promise<Category> {
  const last = await db.categories.orderBy("order").last();
  const t = nowIso();
  const c: Category = { id: uuid(), createdAt: t, updatedAt: t, archived: false, order: (last?.order ?? -1) + 1, ...data, name: data.name.trim() };
  await db.categories.add(c);
  return c;
}

export async function updateCategory(db: UebeHubDB, id: string, patch: Partial<Pick<Category, "name" | "phase" | "color" | "archived">>) {
  await db.categories.update(id, { ...patch, ...(patch.name !== undefined ? { name: patch.name.trim() } : {}), updatedAt: nowIso() });
}

/** Swaps a category with its neighbour and renumbers `order` to 0..n-1. */
export async function moveCategory(db: UebeHubDB, id: string, dir: -1 | 1): Promise<void> {
  await db.transaction("rw", db.categories, async () => {
    const all = await db.categories.orderBy("order").toArray();
    const i = all.findIndex((c) => c.id === id), j = i + dir;
    if (i < 0 || j < 0 || j >= all.length) return;
    [all[i], all[j]] = [all[j], all[i]];
    await db.categories.bulkUpdate(all.map((c, order) => ({ key: c.id, changes: { order, updatedAt: nowIso() } })));
  });
}

/** Exercises that would be left without any category if `id` were deleted. */
export async function soleCategoryExercises(db: UebeHubDB, id: string): Promise<Exercise[]> {
  return db.exercises.filter((e) => e.categoryIds.length === 1 && e.categoryIds[0] === id).toArray();
}

/**
 * Deletes a category. If exercises have it as their only category a target category is required;
 * those exercises move there. In all other exercises the id is simply removed.
 */
export async function deleteCategory(db: UebeHubDB, id: string, moveToId?: string): Promise<void> {
  await db.transaction("rw", db.categories, db.exercises, async () => {
    const sole = await soleCategoryExercises(db, id);
    if (sole.length && (!moveToId || moveToId === id)) {
      throw new Error("Zielkategorie erforderlich: Es gibt Übungen, die nur diese Kategorie haben.");
    }
    const affected = await db.exercises.where("categoryIds").equals(id).toArray();
    for (const e of affected) {
      const rest = e.categoryIds.filter((c) => c !== id);
      const next = rest.length ? rest : [moveToId!];
      await db.exercises.update(e.id, { categoryIds: next, updatedAt: nowIso() });
    }
    await db.categories.delete(id);
  });
}
