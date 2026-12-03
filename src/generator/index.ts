import type { Category, Exercise, Phase, Program, ProgramItem } from "../db/types";
import { nowIso, uuid } from "../lib/id";
import { PHASE_LABEL, PHASE_ORDER, budget as computeBudget, redistribute } from "./budget";
import { placePauses } from "./pauses";
import { Rng } from "./prng";
import { candidatesByPhase, fillPhase, pickReplacement, type WeightContext } from "./select";

export { LENGTHS, PHASE_LABEL, PHASE_ORDER } from "./budget";

export interface GenerateInput {
  /** 10-180, multiple of 5 */
  lengthMin: number;
  focusCategoryIds: string[];
  pausesEnabled: boolean;
  /** Phases to use, default all four. At least one. */
  phases?: Phase[];
}

type ExerciseItem = Extract<ProgramItem, { type: "exercise" }>;

/**
 * Builds a program. Pure: no DB, no UI, the only randomness comes from `seed`.
 * Invariant: if at least one active exercise exists, the item minutes sum to exactly `lengthMin`
 * (exercises that cannot fill the time are extended; with locked items only, it can exceed it).
 */
export function generateProgram(
  input: GenerateInput, exercises: readonly Exercise[], categories: readonly Category[], now: Date, seed: number,
): Program {
  return build(input, exercises, categories, now, new Rng(seed), []);
}

/** Re-rolls everything except locked items, which stay with their duration. */
export function rerollProgram(
  program: Program, exercises: readonly Exercise[], categories: readonly Category[], now: Date, seed: number,
  pausesEnabled = program.pausesEnabled ?? program.items.some((i) => i.type === "pause"),
): Program {
  const locked = program.items.filter((i): i is ExerciseItem => i.type === "exercise" && i.locked);
  const next = build(
    { lengthMin: program.lengthMin, focusCategoryIds: program.focusCategoryIds, pausesEnabled, phases: program.phases },
    exercises, categories, now, new Rng(seed), locked,
  );
  return { ...next, id: program.id, createdAt: program.createdAt, name: program.name, saved: program.saved };
}

/** Another exercise for slot `index` (same category first, then same phase), or undefined if none is left. */
export function swapCandidate(
  program: Program, index: number, exercises: readonly Exercise[], categories: readonly Category[], now: Date, seed: number,
): Exercise | undefined {
  const item = program.items[index];
  if (item?.type !== "exercise") return undefined;
  const current = exercises.find((e) => e.id === item.exerciseId);
  if (!current) return undefined;
  const inProgram = new Set(program.items.flatMap((i) => (i.type === "exercise" ? [i.exerciseId] : [])));
  const ctx: WeightContext = { focusCategoryIds: new Set(program.focusCategoryIds), now };
  return pickReplacement(current, item.phase, inProgram, exercises, categories, new Rng(seed), ctx);
}

function build(
  input: GenerateInput, exercises: readonly Exercise[], categories: readonly Category[], now: Date, rng: Rng,
  locked: ExerciseItem[],
): Program {
  const warnings: string[] = [];
  const ctx: WeightContext = { focusCategoryIds: new Set(input.focusCategoryIds), now };
  const lockedIds = new Set(locked.map((l) => l.exerciseId));
  const activePhases = (input.phases?.length ? input.phases : PHASE_ORDER).filter((p) => PHASE_ORDER.includes(p));
  const pools = candidatesByPhase(exercises.filter((e) => !lockedIds.has(e.id)), categories);
  for (const p of PHASE_ORDER) if (!activePhases.includes(p)) pools[p] = []; // deselected phases do not appear
  const lockedMin = (p: Phase) => locked.filter((l) => l.phase === p).reduce((a, l) => a + l.durationMin, 0);
  const b = computeBudget(input.lengthMin, activePhases, input.pausesEnabled);
  const pauseTotal = b.pause;

  // Active phases without any exercise hand their minutes to the others.
  const empty = new Set(activePhases.filter((p) => !pools[p].length && !locked.some((l) => l.phase === p)));
  const base = b.phases;
  for (const p of PHASE_ORDER) {
    if (empty.has(p) && base[p] > 0 && exercises.length) warnings.push(`Keine Übungen für ${PHASE_LABEL[p]} vorhanden.`);
  }
  const budget = redistribute(base, empty);

  // New minutes per phase = budget minus what is locked there; trim if locked items overshoot.
  const target: Record<Phase, number> = { warmup: 0, technique: 0, repertoire: 0, cooldown: 0 };
  for (const p of PHASE_ORDER) target[p] = Math.max(0, budget[p] - lockedMin(p));
  const contentTarget = Math.max(0, input.lengthMin - pauseTotal - locked.reduce((a, l) => a + l.durationMin, 0));
  let over = PHASE_ORDER.reduce((a, p) => a + target[p], 0) - contentTarget;
  while (over > 0) {
    const biggest = [...PHASE_ORDER].sort((a, b) => target[b] - target[a])[0];
    target[biggest]--;
    over--;
  }

  // Fill the phases.
  const fresh: Record<Phase, ExerciseItem[]> = { warmup: [], technique: [], repertoire: [], cooldown: [] };
  let spill = 0;
  for (const p of PHASE_ORDER) {
    if (target[p] <= 0) continue;
    const r = fillPhase(pools[p], target[p], rng, ctx, { variety: p === "technique", focusQuota: p === "technique" || p === "repertoire" });
    spill += r.spill;
    fresh[p] = r.slots.map((s) => ({ type: "exercise", exerciseId: s.exercise.id, durationMin: s.durationMin, phase: p, locked: false }));
  }

  // Order: phase by phase, locked items first within a phase.
  const items: ExerciseItem[] = PHASE_ORDER.flatMap((p) => [...locked.filter((l) => l.phase === p), ...fresh[p]]);

  // Minutes nobody could fill (pools exhausted): extend the free exercises, technique and repertoire first.
  const extend = (minutes: number) => {
    const free = items.filter((i) => !i.locked);
    const order = [...free].sort((a, b) => rank(a.phase) - rank(b.phase));
    for (let n = 0, i = 0; n < minutes && order.length; n++, i = (i + 1) % order.length) order[i].durationMin++;
  };
  const rank = (p: Phase) => ({ technique: 0, repertoire: 1, cooldown: 2, warmup: 3 })[p];

  const total = () => items.reduce((a, i) => a + i.durationMin, 0);
  const missing = input.lengthMin - pauseTotal - total();
  if (missing > 0 && items.some((i) => !i.locked)) {
    extend(missing);
    if (spill > 0 || missing >= 3) warnings.push("Zu wenige passende Übungen: Einige Übungen wurden verlängert, um die Zeit zu füllen.");
  }
  if (!exercises.some((e) => e.active)) warnings.push("Keine aktiven Übungen vorhanden. Lege zuerst Übungen an.");

  // Pauses, then give unplaceable pause minutes to the exercises.
  const { pauses, absorbed } = placePauses(items, pauseTotal, b.longPause);
  if (pauseTotal - absorbed > 0 && items.length) extend(pauseTotal - absorbed);
  const out: ProgramItem[] = [];
  items.forEach((it, i) => {
    out.push(it);
    const p = pauses.find((x) => x.afterIndex === i);
    if (p) out.push({ type: "pause", durationMin: p.durationMin });
  });

  const t = nowIso();
  return {
    id: uuid(), createdAt: t, updatedAt: t, lengthMin: input.lengthMin, focusCategoryIds: [...input.focusCategoryIds],
    phases: [...activePhases], items: out, saved: false, pausesEnabled: input.pausesEnabled, warnings,
  };
}

