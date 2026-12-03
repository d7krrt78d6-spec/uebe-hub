import type { Phase } from "../db/types";

export const PHASE_ORDER: readonly Phase[] = ["warmup", "technique", "repertoire", "cooldown"];

export const PHASE_LABEL: Record<Phase, string> = {
  warmup: "Einblasen",
  technique: "Technik",
  repertoire: "Repertoire",
  cooldown: "Cool-down",
};

/** Quick-select buttons. Any length from LENGTH_MIN to LENGTH_MAX (steps of 5) is possible. */
export const LENGTHS = [30, 45, 60, 90] as const;
export type ProgramLength = number;

export const LENGTH_MIN = 10;
export const LENGTH_MAX = 180;
export const LENGTH_STEP = 5;

/** Support points: minutes per phase and for pauses. Each row sums to the length. Lengths in between are interpolated. */
export const BUDGET_TABLE: Record<30 | 45 | 60 | 90, Record<Phase | "pause", number>> = {
  30: { warmup: 5, technique: 13, repertoire: 7, cooldown: 2, pause: 3 },
  45: { warmup: 6, technique: 20, repertoire: 11, cooldown: 3, pause: 5 },
  60: { warmup: 8, technique: 26, repertoire: 15, cooldown: 3, pause: 8 },
  90: { warmup: 10, technique: 40, repertoire: 24, cooldown: 4, pause: 12 },
};

/** All thresholds of the budget calculation in one place, easy to tune. */
export const BUDGET_RULES = {
  /** Below 30 minutes: proportions of the 30 minute row, but at least this much. */
  warmupMin: 3,
  cooldownMin: 1,
  /** Short programs have no pauses below this length. */
  noPausesBelow: 20,
  /** Above 90 minutes: warm-up and cool-down are capped, the rest goes to technique and repertoire. */
  warmupMax: 15,
  cooldownMax: 5,
  /** From this length on there is one additional long pause around the middle of the session. */
  longPauseFrom: 120,
  longPauseMin: 5,
} as const;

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

export interface Budget {
  phases: Record<Phase, number>;
  /** All pause minutes (including the long pause). */
  pause: number;
  /** Duration of the one additional long pause (0 if none); part of `pause`. */
  longPause: number;
}

type Raw = Record<Phase | "pause", number>;

const STOPS = [30, 45, 60, 90] as const;

/** Unrounded budget for an arbitrary length, all phases active, pauses on. */
function baseBudget(L: number): Raw {
  const R = BUDGET_RULES;
  if (L >= 30 && L <= 90) {
    const hi = STOPS.find((s) => s >= L)!;
    const lo = [...STOPS].reverse().find((s) => s <= L)!;
    const t = hi === lo ? 0 : (L - lo) / (hi - lo);
    const a = BUDGET_TABLE[lo], b = BUDGET_TABLE[hi];
    const lerp = (k: Phase | "pause") => a[k] + (b[k] - a[k]) * t;
    return { warmup: lerp("warmup"), technique: lerp("technique"), repertoire: lerp("repertoire"), cooldown: lerp("cooldown"), pause: lerp("pause") };
  }
  const r30 = BUDGET_TABLE[30], r90 = BUDGET_TABLE[90];
  if (L < 30) {
    const k = L / 30;
    const warmup = Math.max(R.warmupMin, r30.warmup * k);
    const cooldown = Math.max(R.cooldownMin, r30.cooldown * k);
    const pause = L < R.noPausesBelow ? 0 : r30.pause * k;
    const rest = Math.max(0, L - warmup - cooldown - pause);
    const tr = r30.technique + r30.repertoire;
    return { warmup, cooldown, pause, technique: (rest * r30.technique) / tr, repertoire: (rest * r30.repertoire) / tr };
  }
  // above 90 minutes
  const warmup = Math.min(R.warmupMax, (r90.warmup / 90) * L);
  const cooldown = Math.min(R.cooldownMax, (r90.cooldown / 90) * L);
  const pause = (r90.pause / 90) * L + (L >= R.longPauseFrom ? R.longPauseMin : 0);
  const rest = Math.max(0, L - warmup - cooldown - pause);
  const tr = r90.technique + r90.repertoire;
  return { warmup, cooldown, pause, technique: (rest * r90.technique) / tr, repertoire: (rest * r90.repertoire) / tr };
}

/**
 * Time budget in whole minutes. Invariant: phases + pause = lengthMin exactly.
 *  - 30/45/60/90 minutes with all phases give exactly the table values; in between it is interpolated.
 *  - Below 30 minutes: proportions of 30, at least 3 min warm-up and 1 min cool-down; no pauses below 20 minutes.
 *  - Above 90 minutes: warm-up at most 15, cool-down at most 5, one extra long pause (5 min) from 120 minutes.
 *  - Deselected phases hand their time to the active ones (caps for warm-up/cool-down still apply, the excess goes
 *    to technique/repertoire if active, otherwise to the remaining phase). Pauses off: pause time goes to the active
 *    technique/repertoire phases (or any active phase).
 */
export function budget(lengthMin: number, phases: readonly Phase[] = PHASE_ORDER, pausesEnabled = true): Budget {
  const R = BUDGET_RULES;
  const active = PHASE_ORDER.filter((p) => phases.includes(p));
  if (!active.length) throw new Error("Mindestens eine Phase muss aktiv sein.");

  const raw = baseBudget(lengthMin);
  const b: Record<Phase, number> = { warmup: raw.warmup, technique: raw.technique, repertoire: raw.repertoire, cooldown: raw.cooldown };
  let pause = pausesEnabled ? raw.pause : 0;

  const addProportionally = (amount: number, targets: readonly Phase[]) => {
    if (amount <= 0 || !targets.length) return;
    const sum = targets.reduce((a, p) => a + b[p], 0);
    for (const p of targets) b[p] += sum > 0 ? (amount * b[p]) / sum : amount / targets.length;
  };

  // pause minutes without pauses: to technique/repertoire where active, else to any active phase
  if (!pausesEnabled) {
    const tr = active.filter((p) => p === "technique" || p === "repertoire");
    addProportionally(raw.pause, tr.length ? tr : active);
  }

  // deselected phases
  const inactive = PHASE_ORDER.filter((p) => !active.includes(p));
  const freed = inactive.reduce((a, p) => a + b[p], 0);
  for (const p of inactive) b[p] = 0;
  addProportionally(freed, active);

  // caps of warm-up / cool-down (only matters when they received time or the session is long)
  const cap = (p: "warmup" | "cooldown", max: number) => {
    if (!active.includes(p) || b[p] <= max) return;
    const excess = b[p] - max;
    const others = active.filter((q) => q !== p);
    const preferred = others.filter((q) => q === "technique" || q === "repertoire");
    const to = preferred.length ? preferred : others;
    if (!to.length) return; // nothing else to give it to
    b[p] = max;
    addProportionally(excess, to);
  };
  if (inactive.length || lengthMin > 90) {
    cap("warmup", R.warmupMax);
    cap("cooldown", R.cooldownMax);
  }
  // when only warm-up and cool-down are active nothing absorbs the excess of the other one; handled by `cap` above

  // Rounding to whole minutes by largest remainder (ties: earlier phase first), so that the table values of
  // 30/45/60/90 and the old "pauses off" values come out exactly as before. Should minutes still be left over
  // they go to the largest active phase.
  const keys = [...PHASE_ORDER, "pause" as const];
  const floats: Record<Phase | "pause", number> = { ...b, pause };
  const out: Record<Phase | "pause", number> = { warmup: 0, technique: 0, repertoire: 0, cooldown: 0, pause: 0 };
  let left = lengthMin;
  for (const k of keys) {
    out[k] = Math.max(0, Math.floor(floats[k] + 1e-9));
    left -= out[k];
  }
  const byRemainder = [...keys].sort((x, y) => (floats[y] - Math.floor(floats[y] + 1e-9)) - (floats[x] - Math.floor(floats[x] + 1e-9)));
  for (const k of byRemainder) {
    if (left <= 0) break;
    if (floats[k] - out[k] > 1e-9) { out[k]++; left--; }
  }
  const largest = [...active].sort((x, y) => out[y] - out[x] || PHASE_ORDER.indexOf(x) - PHASE_ORDER.indexOf(y))[0];
  out[largest] += left;
  if (out[largest] < 0) { out.pause += out[largest]; out[largest] = 0; }
  const pauseInt = Math.max(0, out.pause);

  const longPause = pauseInt > 0 && pausesEnabled && lengthMin >= R.longPauseFrom ? Math.min(R.longPauseMin, pauseInt) : 0;
  return { phases: { warmup: out.warmup, technique: out.technique, repertoire: out.repertoire, cooldown: out.cooldown }, pause: pauseInt, longPause };
}

/** Phase minutes for the standard case (kept for the generator's callers and tests). */
export function phaseBudget(length: number, pausesEnabled: boolean, phases: readonly Phase[] = PHASE_ORDER): Record<Phase, number> {
  return budget(length, phases, pausesEnabled).phases;
}

/** Moves the minutes of phases without exercises onto the remaining phases (proportionally). */
export function redistribute(b: Record<Phase, number>, emptyPhases: ReadonlySet<Phase>): Record<Phase, number> {
  const freed = PHASE_ORDER.filter((p) => emptyPhases.has(p)).reduce((a, p) => a + b[p], 0);
  const keep = PHASE_ORDER.filter((p) => !emptyPhases.has(p));
  const out: Record<Phase, number> = { ...b };
  for (const p of emptyPhases) out[p] = 0;
  if (!freed || !keep.length) return out;
  const w = Object.fromEntries(keep.map((p) => [p, b[p]])) as Record<Phase, number>;
  const add = apportion(freed, w);
  for (const p of keep) out[p] += add[p];
  return out;
}
