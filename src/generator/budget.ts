import type { Phase } from "../db/types";

export const PHASE_ORDER: readonly Phase[] = ["warmup", "technique", "repertoire", "cooldown"];

export const PHASE_LABEL: Record<Phase, string> = {
  warmup: "Einblasen",
  technique: "Technik",
  repertoire: "Repertoire",
  cooldown: "Cool-down",
};

export type ProgramLength = 30 | 45 | 60 | 90;
export const LENGTHS: readonly ProgramLength[] = [30, 45, 60, 90];

/** Minutes per phase and for pauses. Each row sums to the program length. */
export const BUDGET_TABLE: Record<ProgramLength, Record<Phase | "pause", number>> = {
  30: { warmup: 5, technique: 13, repertoire: 7, cooldown: 2, pause: 3 },
  45: { warmup: 6, technique: 20, repertoire: 11, cooldown: 3, pause: 5 },
  60: { warmup: 8, technique: 26, repertoire: 15, cooldown: 3, pause: 8 },
  90: { warmup: 10, technique: 40, repertoire: 24, cooldown: 4, pause: 12 },
};

/** Splits `total` over keys proportionally to `weights` with integer results that sum exactly (largest remainder). */
export function apportion<K extends string>(total: number, weights: Record<K, number>): Record<K, number> {
  const keys = Object.keys(weights) as K[];
  const sum = keys.reduce((a, k) => a + weights[k], 0);
  const out = {} as Record<K, number>;
  if (!keys.length) return out;
  if (sum <= 0) {
    keys.forEach((k, i) => (out[k] = Math.floor(total / keys.length) + (i < total % keys.length ? 1 : 0)));
    return out;
  }
  const exact = keys.map((k) => ({ k, v: (total * weights[k]) / sum }));
  let left = total;
  for (const e of exact) { out[e.k] = Math.floor(e.v); left -= out[e.k]; }
  exact.sort((a, b) => (b.v - Math.floor(b.v)) - (a.v - Math.floor(a.v)));
  for (let i = 0; left > 0; i = (i + 1) % exact.length, left--) out[exact[i].k]++;
  return out;
}

/** Minutes for the four phases. With pauses off, the pause time goes to technique and repertoire. */
export function phaseBudget(length: ProgramLength, pausesEnabled: boolean): Record<Phase, number> {
  const row = BUDGET_TABLE[length];
  const b: Record<Phase, number> = { warmup: row.warmup, technique: row.technique, repertoire: row.repertoire, cooldown: row.cooldown };
  if (!pausesEnabled) {
    const extra = apportion(row.pause, { technique: row.technique, repertoire: row.repertoire });
    b.technique += extra.technique;
    b.repertoire += extra.repertoire;
  }
  return b;
}

/** Moves the minutes of phases without exercises onto the remaining phases (proportionally). */
export function redistribute(budget: Record<Phase, number>, emptyPhases: ReadonlySet<Phase>): Record<Phase, number> {
  const freed = PHASE_ORDER.filter((p) => emptyPhases.has(p)).reduce((a, p) => a + budget[p], 0);
  const keep = PHASE_ORDER.filter((p) => !emptyPhases.has(p));
  const out: Record<Phase, number> = { ...budget };
  for (const p of emptyPhases) out[p] = 0;
  if (!freed || !keep.length) return out;
  const w = Object.fromEntries(keep.map((p) => [p, budget[p]])) as Record<Phase, number>;
  const add = apportion(freed, w);
  for (const p of keep) out[p] += add[p];
  return out;
}
