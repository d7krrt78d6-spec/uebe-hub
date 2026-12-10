import type { UebeHubDB } from "./db";
import type { Exercise } from "./types";
import { nowIso, uuid } from "../lib/id";

export type ExerciseDraft = Omit<Exercise, "id" | "createdAt" | "updatedAt" | "practiceCount" | "lastPracticedAt">;

export function emptyDraft(): ExerciseDraft {
  return {
    title: "", categoryIds: [], pageRefs: [], difficulty: 3, durationMin: 5, tags: [], favorite: false, active: true,
  };
}

/** Normalises user input before it is stored. */
export function cleanDraft<T extends ExerciseDraft>(d: T): T {
  const durationMin = Math.max(1, Math.round(d.durationMin || 5));
  const min = d.minDurationMin ? Math.min(Math.max(1, Math.round(d.minDurationMin)), durationMin) : undefined;
  const num = (v?: number) => (v && v > 0 ? Math.round(v) : undefined);
  return {
    ...d,
    title: d.title.trim(),
    categoryIds: [...new Set(d.categoryIds)],
    durationMin,
    minDurationMin: min,
    tempoTarget: num(d.tempoTarget),
    tempoCurrent: num(d.tempoCurrent),
    instructions: d.instructions?.trim() || undefined,
    composer: d.composer?.trim() || undefined,
    work: d.work?.trim() || undefined,
    passage: d.passage?.trim() || undefined,
    defaultVoice: d.defaultVoice?.trim() || undefined,
    defaultInstrument: d.defaultInstrument?.trim() || undefined,
    tags: [...new Set(d.tags.map((t) => t.trim()).filter(Boolean))],
  };
}

export function validateDraft(d: ExerciseDraft): string | undefined {
  if (!d.title.trim()) return "Bitte einen Titel eingeben.";
  if (!d.categoryIds.length) return "Bitte mindestens eine Kategorie wählen. Die erste bestimmt den Programmabschnitt.";
  return undefined;
}

export async function createExercise(db: UebeHubDB, draft: ExerciseDraft): Promise<Exercise> {
  const t = nowIso();
  const ex: Exercise = { ...cleanDraft(draft), id: uuid(), createdAt: t, updatedAt: t, practiceCount: 0 };
  await db.exercises.add(ex);
  return ex;
}

export async function updateExercise(db: UebeHubDB, id: string, draft: ExerciseDraft): Promise<void> {
  const old = await db.exercises.get(id);
  if (!old) throw new Error("Übung nicht gefunden");
  await db.exercises.put({ ...old, ...cleanDraft(draft), id, updatedAt: nowIso() });
}

/** Deletes an exercise and removes it from saved programs (history keeps its entry). */
export async function deleteExercise(db: UebeHubDB, id: string): Promise<void> {
  await db.transaction("rw", db.exercises, db.programs, db.auditions, async () => {
    await db.exercises.delete(id);
    for (const a of await db.auditions.filter((x) => x.items.some((i) => i.exerciseId === id)).toArray()) {
      await db.auditions.update(a.id, { items: a.items.filter((i) => i.exerciseId !== id), updatedAt: nowIso() });
    }
    const programs = await db.programs.filter((p) => p.items.some((i) => i.type === "exercise" && i.exerciseId === id)).toArray();
    for (const p of programs) {
      await db.programs.update(p.id, {
        items: p.items.filter((i) => !(i.type === "exercise" && i.exerciseId === id)),
        updatedAt: nowIso(),
      });
    }
  });
}

export async function setFlag(db: UebeHubDB, id: string, flag: "favorite" | "active", value: boolean) {
  await db.exercises.update(id, flag === "favorite" ? { favorite: value, updatedAt: nowIso() } : { active: value, updatedAt: nowIso() });
}

export interface ImportedExercise {
  title: string;
  categoryId: string;
  pageIds: string[];
}

/** Batch import of own exercises: one exercise per imported file, pointing at all of that file's pages. */
export async function createExercisesFromImport(db: UebeHubDB, sourceId: string, items: readonly ImportedExercise[]): Promise<number> {
  let n = 0;
  for (const it of items) {
    if (!it.title.trim() || !it.pageIds.length) continue;
    await createExercise(db, {
      ...emptyDraft(), title: it.title, categoryIds: [it.categoryId], sourceId, pageRefs: it.pageIds.map((pageId) => ({ pageId })),
    });
    n++;
  }
  return n;
}

/** Listening links of an exercise (https only, opened externally). */
export async function setLinks(db: UebeHubDB, id: string, links: { title: string; url: string }[]): Promise<void> {
  await db.exercises.update(id, { links: links.length ? links : undefined, updatedAt: nowIso() });
}
