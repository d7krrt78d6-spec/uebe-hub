import type { UebeHubDB } from "./db";
import { createExercise, emptyDraft } from "./exercises";
import type { Audition, AuditionItem, AuditionResult, Category, Exercise } from "./types";
import { makeTitle, type ParsedLine } from "../auditions/parse";
import { nowIso, uuid } from "../lib/id";
import { loadSettings, saveSettings } from "./settings";

export const DEFAULT_PLAY_LIMIT_MIN = 180;
export const DEFAULT_OFF_INSTRUMENT_LIMIT_MIN = 120;

export async function createAudition(
  db: UebeHubDB, data: { orchestra: string; date: string; position?: string; time?: string; location?: string },
): Promise<Audition> {
  const t = nowIso();
  const a: Audition = {
    id: uuid(), createdAt: t, updatedAt: t, status: "planned", items: [],
    dailyPlayLimitMin: DEFAULT_PLAY_LIMIT_MIN, dailyOffInstrumentLimitMin: DEFAULT_OFF_INSTRUMENT_LIMIT_MIN,
    ...data, orchestra: data.orchestra.trim(),
  };
  await db.auditions.add(a);
  return a;
}

export async function updateAudition(db: UebeHubDB, id: string, patch: Partial<Omit<Audition, "id" | "createdAt">>): Promise<void> {
  await db.auditions.update(id, { ...patch, updatedAt: nowIso() });
}

export async function deleteAudition(db: UebeHubDB, id: string): Promise<void> {
  await db.transaction("rw", db.auditions, db.settings, async () => {
    await db.auditions.delete(id);
    const s = await loadSettings(db);
    if (s.activeAuditionId === id) await saveSettings(db, { activeAuditionId: undefined });
  });
}

/** A copy as starting point for the next audition: same programme, planned, no result. */
export async function duplicateAudition(db: UebeHubDB, id: string): Promise<Audition | undefined> {
  const src = await db.auditions.get(id);
  if (!src) return undefined;
  const t = nowIso();
  const copy: Audition = {
    ...structuredClone(src), id: uuid(), createdAt: t, updatedAt: t, orchestra: `${src.orchestra} (Kopie)`, status: "planned", result: undefined,
  };
  delete copy.result;
  await db.auditions.add(copy);
  return copy;
}

export async function setActiveAudition(db: UebeHubDB, id: string | undefined): Promise<void> {
  await saveSettings(db, { activeAuditionId: id });
}

// ----- programme -----------------------------------------------------------------------------------------------------

export function addItems(items: readonly AuditionItem[], add: readonly AuditionItem[]): AuditionItem[] {
  const have = new Set(items.map((i) => i.exerciseId));
  return [...items, ...add.filter((a) => !have.has(a.exerciseId) && have.add(a.exerciseId))];
}

export function moveInList<T>(list: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return [...list];
  const out = [...list];
  const [it] = out.splice(from, 1);
  out.splice(to, 0, it);
  return out;
}

/** Item defaults come from the exercise (voice, instrument, passage), the audition may override them. */
export function itemFromExercise(e: Exercise, kind: AuditionItem["kind"], over: Partial<AuditionItem> = {}): AuditionItem {
  return {
    exerciseId: e.id, kind,
    ...(e.defaultVoice ? { voice: e.defaultVoice } : {}),
    ...(e.defaultInstrument ? { instrument: e.defaultInstrument } : {}),
    ...(e.passage ? { passage: e.passage } : {}),
    ...over,
  };
}

// ----- dates -----------------------------------------------------------------------------------------------------------

export const isoDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Calendar days from `now` to the audition date (0 = today, negative = past). */
export function daysUntil(date: string, now: Date): number {
  const [y, m, d] = date.split("-").map(Number);
  const target = Date.UTC(y, m - 1, d);
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target - today) / 86_400_000);
}

export const sortByDate = (list: readonly Audition[]) => [...list].sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? "").localeCompare(b.time ?? ""));

/** The next planned audition that has not passed. */
export function nextAudition(auditions: readonly Audition[], now: Date): Audition | undefined {
  return sortByDate(auditions.filter((a) => a.status === "planned" && daysUntil(a.date, now) >= 0))[0];
}

/** The audition the app focuses on: the chosen one if it is still planned, otherwise the next one. */
export function activeAudition(auditions: readonly Audition[], activeId: string | undefined, now: Date): Audition | undefined {
  const chosen = auditions.find((a) => a.id === activeId);
  if (chosen && chosen.status === "planned") return chosen;
  return nextAudition(auditions, now);
}

// ----- creating exercises from a pasted list ----------------------------------------------------------------------

/** Category for new excerpts ("Orchesterstellen") and required pieces ("Solo-Literatur"). */
export function pickCategoryFor(kind: AuditionItem["kind"], categories: readonly Category[]): string | undefined {
  const live = categories.filter((c) => !c.archived);
  const wanted = kind === "required" ? "solo-literatur" : "orchesterstellen";
  return (live.find((c) => c.name.toLowerCase() === wanted) ?? live.find((c) => c.phase === "repertoire") ?? live[0])?.id;
}

export interface PasteRow {
  parsed: ParsedLine;
  /** existing exercise to use, or undefined = create a new one */
  useExerciseId?: string;
  include: boolean;
}

/**
 * Applies the confirmed preview: creates the exercises that are new (without sheet music, which can be linked
 * later) and returns the items for the programme in the order of the list.
 */
export async function applyPastedRows(
  db: UebeHubDB, rows: readonly PasteRow[], categories: readonly Category[],
): Promise<{ items: AuditionItem[]; created: Exercise[] }> {
  const items: AuditionItem[] = [];
  const created: Exercise[] = [];
  for (const row of rows) {
    if (!row.include) continue;
    const p = row.parsed;
    if (row.useExerciseId) {
      const e = await db.exercises.get(row.useExerciseId);
      if (e) items.push(itemFromExercise(e, p.kind, { voice: p.voice ?? e.defaultVoice, instrument: p.instrument ?? e.defaultInstrument, passage: p.passage ?? e.passage }));
      continue;
    }
    const categoryId = pickCategoryFor(p.kind, categories);
    if (!categoryId) continue;
    const e = await createExercise(db, {
      ...emptyDraft(), title: makeTitle(p), categoryIds: [categoryId], composer: p.composer, work: p.work, passage: p.passage,
      defaultVoice: p.voice, defaultInstrument: p.instrument, readiness: "new",
    });
    created.push(e);
    items.push(itemFromExercise(e, p.kind));
  }
  return { items, created };
}

/** Sets the readiness of an exercise (global, applies to all auditions). */
export async function setReadiness(db: UebeHubDB, exerciseId: string, level: NonNullable<Exercise["readiness"]> | undefined): Promise<void> {
  await db.exercises.update(exerciseId, { readiness: level, readinessUpdatedAt: level ? nowIso() : undefined, updatedAt: nowIso() });
}

/** Ids of all exercises that belong to the programme of any planned audition. */
export async function exercisesInAuditions(db: UebeHubDB): Promise<Set<string>> {
  const out = new Set<string>();
  for (const a of await db.auditions.toArray()) if (a.status === "planned") for (const i of a.items) out.add(i.exerciseId);
  return out;
}

/** Stores the result of an audition and sets its status (done, or cancelled). The readiness levels stay as they are. */
export async function saveResult(db: UebeHubDB, id: string, result: AuditionResult): Promise<void> {
  await updateAudition(db, id, { result, status: result.outcome === "cancelled" ? "cancelled" : "done" });
}

export async function clearResult(db: UebeHubDB, id: string): Promise<void> {
  await db.auditions.update(id, { result: undefined, updatedAt: nowIso() });
}
