import { db } from "../db/db";
import { loadPractice, savePractice } from "../db/practice";
import type { Exercise, Program } from "../db/types";
import { uuid } from "../lib/id";
import { createState, type PracticeState, type PracticeStep } from "./engine";

/** Identifies this page lifetime. A stored state with another id was left by an earlier run (see `restore`). */
export const RUN_ID = uuid();

export function stepsFromProgram(program: Program): PracticeStep[] {
  return program.items.map((it) =>
    it.type === "pause"
      ? { kind: "pause", plannedMin: it.durationMin }
      : { kind: "exercise", exerciseId: it.exerciseId, plannedMin: it.durationMin, phase: it.phase, ...(it.instrument ? { instrument: it.instrument } : {}) },
  );
}

/** Asks before replacing an unfinished session. Returns false if the user wants to keep it. */
async function confirmReplace(): Promise<boolean> {
  const open = await loadPractice(db);
  if (!open) return true;
  return confirm("Es läuft noch eine andere Einheit. Verwerfen und neu starten?");
}

export async function startProgram(program: Program, transitionSec: number): Promise<boolean> {
  if (!program.items.some((i) => i.type === "exercise")) return false;
  if (!(await confirmReplace())) return false;
  const state: PracticeState = createState({
    id: uuid(), mode: "program", programId: program.saved ? program.id : undefined,
    steps: stepsFromProgram(program), now: Date.now(), transitionSec, runId: RUN_ID,
  });
  await savePractice(db, state);
  return true;
}

export async function startSingle(exercise: Exercise): Promise<boolean> {
  if (!(await confirmReplace())) return false;
  const state = createState({
    id: uuid(), mode: "single", steps: [{ kind: "exercise", exerciseId: exercise.id, plannedMin: 0 }],
    now: Date.now(), transitionSec: 0, runId: RUN_ID,
  });
  await savePractice(db, state);
  return true;
}
