import type { Category, Exercise, Phase, Program, ProgramItem } from "../db/types";
import { nowIso, uuid } from "../lib/id";
import { PHASE_LABEL, PHASE_ORDER, budget as computeBudget, redistribute } from "./budget";
import { placePauses } from "./pauses";
import { Rng } from "./prng";
import { candidatesByPhase, fillPhase, pickReplacement, weightOf, type Slot, type WeightContext } from "./select";
import {
  AUDITION_RULES, auditionFactor, bundleByInstrument, instrumentOf, repertoireBoost, requiredShare, type AuditionPlan,
} from "./audition";
import { levelOf } from "../auditions/readiness";

export { LENGTHS, PHASE_LABEL, PHASE_ORDER } from "./budget";

export interface GenerateInput {
  /** 10-180, multiple of 5 */
  lengthMin: number;
  focusCategoryIds: string[];
  pausesEnabled: boolean;
  /** Phases to use, default all four. At least one. */
  phases?: Phase[];
  /** Audition preparation: the repertoire phase draws from the programmes of the upcoming auditions. */
  audition?: AuditionPlan;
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
  audition?: AuditionPlan,
): Program {
  const locked = program.items.filter((i): i is ExerciseItem => i.type === "exercise" && i.locked);
  const next = build(
    { lengthMin: program.lengthMin, focusCategoryIds: program.focusCategoryIds, pausesEnabled, phases: program.phases, audition: program.auditionPrep ? audition : undefined },
    exercises, categories, now, new Rng(seed), locked,
  );
  return { ...next, id: program.id, createdAt: program.createdAt, name: program.name, saved: program.saved };
}

/** Another exercise for slot `index` (same category first, then same phase), or undefined if none is left. */
export function swapCandidate(
  program: Program, index: number, exercises: readonly Exercise[], categories: readonly Category[], now: Date, seed: number,
  audition?: AuditionPlan,
): Exercise | undefined {
  const item = program.items[index];
  if (item?.type !== "exercise") return undefined;
  const current = exercises.find((e) => e.id === item.exerciseId);
  if (!current) return undefined;
  const inProgram = new Set(program.items.flatMap((i) => (i.type === "exercise" ? [i.exerciseId] : [])));
  const ctx: WeightContext = { focusCategoryIds: new Set(program.focusCategoryIds), now };
  if (program.auditionPrep && audition && item.phase === "repertoire") {
    const factor = auditionFactor(audition);
    const free = exercises.filter((e) => e.active && audition.pieces.has(e.id) && e.id !== current.id && !inProgram.has(e.id));
    return new Rng(seed).weighted(free, (e) => factor(e, ctx));
  }
  return pickReplacement(current, item.phase, inProgram, exercises, categories, new Rng(seed), ctx);
}

function build(
  input: GenerateInput, exercises: readonly Exercise[], categories: readonly Category[], now: Date, rng: Rng,
  locked: ExerciseItem[],
): Program {
  const warnings: string[] = [];
  const ctx: WeightContext = { focusCategoryIds: new Set(input.focusCategoryIds), now };
  const lockedIds = new Set(locked.map((l) => l.exerciseId));
  const plan = input.audition;
  const mode = plan?.mode ?? "normal";
  // Day before an audition: short, no technique. Audition day: warm-up programme only.
  if (mode === "taper") input = { ...input, lengthMin: Math.min(input.lengthMin, AUDITION_RULES.taperMaxMin) };
  let activePhases = (input.phases?.length ? input.phases : PHASE_ORDER).filter((p) => PHASE_ORDER.includes(p));
  if (mode === "taper") activePhases = activePhases.filter((p) => p !== "technique");
  if (mode === "auditionDay") activePhases = ["warmup", "technique"];
  if (!activePhases.length) activePhases = mode === "taper" ? ["warmup", "repertoire"] : [...PHASE_ORDER];
  const pools = candidatesByPhase(exercises.filter((e) => !lockedIds.has(e.id)), categories);
  const prep = !!plan && mode !== "auditionDay";
  if (prep) {
    // The repertoire phase draws only from the programmes of the upcoming auditions.
    let from = exercises.filter((e) => e.active && !lockedIds.has(e.id) && plan.pieces.has(e.id));
    if (mode === "taper") from = from.filter((e) => ["solid", "ready"].includes(levelOf(e)));
    pools.repertoire = from;
  }
  for (const p of PHASE_ORDER) if (!activePhases.includes(p)) pools[p] = []; // deselected phases do not appear
  const lockedMin = (p: Phase) => locked.filter((l) => l.phase === p).reduce((a, l) => a + l.durationMin, 0);
  const b = computeBudget(input.lengthMin, activePhases, input.pausesEnabled);
  const pauseTotal = b.pause;
  if (prep && mode === "normal" && activePhases.includes("repertoire") && activePhases.includes("technique")) {
    // closer to the date: more repertoire at the expense of technique
    const extra = Math.min(b.phases.technique, Math.round(b.phases.repertoire * (repertoireBoost(plan.daysToNext) - 1)));
    b.phases = { ...b.phases, repertoire: b.phases.repertoire + extra, technique: b.phases.technique - extra };
  }

  // Active phases without any exercise hand their minutes to the others.
  const empty = new Set(activePhases.filter((p) => !pools[p].length && !locked.some((l) => l.phase === p)));
  const base = b.phases;
  for (const p of PHASE_ORDER) {
    if (empty.has(p) && base[p] > 0 && exercises.length) {
      warnings.push(prep && p === "repertoire"
        ? mode === "taper" ? "Keine sicheren oder probespielreifen Stellen im Programm." : "Keine aktiven Stellen in den anstehenden Probespielen."
        : `Keine Übungen für ${PHASE_LABEL[p]} vorhanden.`);
    }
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
    const r = prep && p === "repertoire"
      ? fillRepertoire(pools[p], target[p], rng, { ...ctx, factors: [auditionFactor(plan)] }, plan)
      : fillPhase(pools[p], target[p], rng, ctx, { variety: p === "technique", focusQuota: p === "technique" || p === "repertoire" });
    spill += r.spill;
    let slots: ExerciseItem[] = r.slots.map((s) => ({ type: "exercise", exerciseId: s.exercise.id, durationMin: s.durationMin, phase: p, locked: false }));
    if (prep && p === "repertoire") {
      const byId = new Map(exercises.map((e) => [e.id, e]));
      const instr = (id: string) => (byId.get(id) ? instrumentOf(byId.get(id)!, plan) : undefined);
      const required = new Set([...plan.pieces].filter(([, v]) => v.required).map(([k]) => k));
      slots = bundleByInstrument(slots, instr, required).map((it) => ({ ...it, instrument: instr(it.exerciseId) }));
    }
    fresh[p] = slots;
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
    ...(plan ? { auditionPrep: true, dayMode: mode } : {}),
  };
}


/**
 * Repertoire phase of the audition preparation: required pieces get a fixed share of the time (30 %, 40 % in the last
 * week), the rest is drawn from the excerpts by the rotation weights. Taper day: only one required piece.
 */
function fillRepertoire(
  pool: readonly Exercise[], target: number, rng: Rng, ctx: WeightContext, plan: AuditionPlan,
): { slots: Slot[]; spill: number } {
  const isReq = (e: Exercise) => !!plan.pieces.get(e.id)?.required;
  let req = pool.filter(isReq);
  const rest = pool.filter((e) => !isReq(e));
  if (plan.mode === "taper" && req.length > 1) req = [rng.weighted(req, (e) => weightOf(e, ctx))!];
  const reqTarget = !req.length ? 0 : !rest.length ? target : Math.round(target * requiredShare(plan.daysToNext));
  const opts = { variety: false, focusQuota: false };
  const a = reqTarget > 0 ? fillPhase(req, reqTarget, rng, ctx, opts) : { slots: [], spill: 0 };
  const b = fillPhase(rest, target - reqTarget + a.spill, rng, ctx, opts);
  return { slots: [...a.slots, ...b.slots], spill: b.spill };
}
