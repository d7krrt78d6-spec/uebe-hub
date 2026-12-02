import type { Category, Exercise, ProgramItem } from "../db/types";
import { phaseOf } from "../lib/exerciseQuery";
import { PHASE_ORDER } from "./budget";

/** Pure helpers for editing the program preview. All return new arrays. */

export const totalMinutes = (items: readonly ProgramItem[]) => items.reduce((a, i) => a + i.durationMin, 0);

export function changeDuration(items: readonly ProgramItem[], index: number, delta: number): ProgramItem[] {
  return items.map((it, i) => (i === index ? { ...it, durationMin: Math.max(1, it.durationMin + delta) } : it));
}

export function removeItem(items: readonly ProgramItem[], index: number): ProgramItem[] {
  return items.filter((_, i) => i !== index);
}

export function moveItem(items: readonly ProgramItem[], from: number, to: number): ProgramItem[] {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return [...items];
  const out = [...items];
  const [it] = out.splice(from, 1);
  out.splice(to, 0, it);
  return out;
}

export function toggleLock(items: readonly ProgramItem[], index: number): ProgramItem[] {
  return items.map((it, i) => (i === index && it.type === "exercise" ? { ...it, locked: !it.locked } : it));
}

export function replaceExercise(items: readonly ProgramItem[], index: number, exercise: Exercise): ProgramItem[] {
  return items.map((it, i) => (i === index && it.type === "exercise" ? { ...it, exerciseId: exercise.id, locked: false } : it));
}

/** Adds an exercise after the last item of its phase (or earlier phases), so phase order is kept. */
export function insertExercise(items: readonly ProgramItem[], exercise: Exercise, categories: readonly Category[]): ProgramItem[] {
  const phase = phaseOf(exercise, categories) ?? "technique";
  const item: ProgramItem = { type: "exercise", exerciseId: exercise.id, durationMin: exercise.durationMin, phase, locked: false };
  let at = 0;
  items.forEach((it, i) => {
    if (it.type === "exercise" && PHASE_ORDER.indexOf(it.phase) <= PHASE_ORDER.indexOf(phase)) at = i + 1;
  });
  const out = [...items];
  out.splice(at, 0, item);
  return out;
}
