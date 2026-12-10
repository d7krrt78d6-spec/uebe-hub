import type { Category, Exercise, Phase } from "../db/types";
import { daysSince, phaseOf } from "../lib/exerciseQuery";
import type { Rng } from "./prng";

export interface WeightContext {
  focusCategoryIds: ReadonlySet<string>;
  now: Date;
  /** Replaces the default factors (audition rotation). */
  factors?: readonly WeightFactor[];
}

/** A weight factor; the final weight is the product of all factors. New factors (exam dates, daily form, ...) plug in here. */
export type WeightFactor = (e: Exercise, ctx: WeightContext) => number;

export const focusFactor: WeightFactor = (e, ctx) => (e.categoryIds.some((c) => ctx.focusCategoryIds.has(c)) ? 4 : 1);
/** 1 ... 3: the longer ago, the higher (capped at 14 days); never practised = 3. */
export const stalenessFactor: WeightFactor = (e, ctx) => 1 + Math.min(daysSince(e.lastPracticedAt, ctx.now), 14) / 7;
export const favoriteFactor: WeightFactor = (e) => (e.favorite ? 1.3 : 1);

export const defaultFactors: readonly WeightFactor[] = [focusFactor, stalenessFactor, favoriteFactor];

export function weightOf(e: Exercise, ctx: WeightContext, factors: readonly WeightFactor[] = ctx.factors ?? defaultFactors): number {
  return factors.reduce((w, f) => w * f(e, ctx), 1);
}

/** Minimum minutes an exercise may be shortened to (default 60 % of the target, at least 2). */
export function minDuration(e: Exercise): number {
  return Math.min(e.durationMin, e.minDurationMin ?? Math.max(2, Math.ceil(e.durationMin * 0.6)));
}

/** Active exercises whose main category exists and is not archived, grouped by phase. */
export function candidatesByPhase(exercises: readonly Exercise[], categories: readonly Category[]): Record<Phase, Exercise[]> {
  const out: Record<Phase, Exercise[]> = { warmup: [], technique: [], repertoire: [], cooldown: [] };
  const live = categories.filter((c) => !c.archived);
  for (const e of exercises) {
    if (!e.active) continue;
    const phase = phaseOf(e, live);
    if (phase) out[phase].push(e);
  }
  return out;
}

export interface Slot {
  exercise: Exercise;
  durationMin: number;
}

export interface FillOptions {
  /** Technique: do not repeat a main category while others are available. */
  variety: boolean;
  /** Let focus categories take about 50-70 % of the phase time (if the phase has any). */
  focusQuota: boolean;
}

/**
 * Fills `target` minutes from `pool` by weighted random draws without replacement.
 * Returns the slots and the minutes that could not be filled (>= 2, or everything if empty).
 */
export function fillPhase(
  pool: readonly Exercise[], target: number, rng: Rng, ctx: WeightContext, opts: FillOptions,
): { slots: Slot[]; spill: number } {
  const slots: Slot[] = [];
  let remaining = target;
  const available = [...pool];
  const usedMain = new Set<string | undefined>();
  const isFocus = (e: Exercise) => e.categoryIds.some((c) => ctx.focusCategoryIds.has(c));
  const hasFocus = opts.focusQuota && pool.some(isFocus);
  const focusTarget = hasFocus ? target * rng.range(0.5, 0.7) : 0;
  let focusTime = 0;
  const w = (e: Exercise) => weightOf(e, ctx);

  while (remaining > 0 && available.length) {
    const fittable = available.filter((e) => minDuration(e) <= remaining);
    if (!fittable.length) break;

    let group = fittable;
    if (hasFocus) {
      const focus = fittable.filter(isFocus), other = fittable.filter((e) => !isFocus(e));
      group = focusTime < focusTarget && focus.length ? focus : other.length ? other : focus;
    }
    if (opts.variety) {
      const fresh = group.filter((e) => !usedMain.has(e.categoryIds[0]));
      if (fresh.length) group = fresh;
    }

    const e = rng.weighted(group, w)!;
    const durationMin = Math.min(e.durationMin, remaining);
    slots.push({ exercise: e, durationMin });
    available.splice(available.indexOf(e), 1);
    usedMain.add(e.categoryIds[0]);
    if (isFocus(e)) focusTime += durationMin;
    remaining -= durationMin;
  }

  // Nothing fit (e.g. a 2 minute cool-down but only long exercises): take one and shorten it.
  if (!slots.length && target > 0 && pool.length) {
    const e = rng.weighted(pool, w)!;
    return { slots: [{ exercise: e, durationMin: target }], spill: 0 };
  }

  // Tiny remainders go to the exercises of this phase, bigger ones are handed back.
  if (remaining > 0 && remaining < 2 && slots.length) {
    for (let i = 0; remaining > 0; i = (i + 1) % slots.length, remaining--) slots[i].durationMin++;
  }
  return { slots, spill: remaining };
}

/** Picks a replacement for a program slot: same main category first, then same phase; never one already in the program. */
export function pickReplacement(
  current: Exercise, phase: Phase, inProgram: ReadonlySet<string>, exercises: readonly Exercise[],
  categories: readonly Category[], rng: Rng, ctx: WeightContext,
): Exercise | undefined {
  const pool = candidatesByPhase(exercises, categories)[phase].filter((e) => e.id !== current.id && !inProgram.has(e.id));
  const sameCat = pool.filter((e) => e.categoryIds[0] === current.categoryIds[0]);
  return rng.weighted(sameCat.length ? sameCat : pool, (e) => weightOf(e, ctx));
}
