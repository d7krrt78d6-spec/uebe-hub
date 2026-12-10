import type { Audition, AuditionItem, Exercise, Session, SessionEntry } from "../db/types";
import { levelIndex, levelOf, LEVELS, type Readiness } from "../auditions/readiness";
import type { Rng } from "../generator/prng";

/**
 * Audition simulation: warm-up, optional wait ("outside the door"), then piece after piece without going back.
 * Pure and timestamp based like the practice engine, so it is right after a lock screen or reload.
 */

export type SimSelection = "random" | "weakest" | "all";
export type SimResult = "clean" | "shaky" | "miss";
export type SimPhase = "warmup" | "wait" | "prep" | "play" | "review";

export interface SimSettings {
  warmupMin: number; // 0-30
  waitMin: number; // 0-10
  count: number; // number of excerpts
  selection: SimSelection;
  shuffle: boolean;
  prepSec: number;
  /** programme indices of the required pieces to play (first) */
  requiredIdx: number[];
}

export const DEFAULT_SIM: SimSettings = { warmupMin: 10, waitMin: 0, count: 6, selection: "random", shuffle: true, prepSec: 10, requiredIdx: [] };

export interface SimStep {
  exerciseId: string;
  kind: AuditionItem["kind"];
  voice?: string;
  instrument?: string;
  passage?: string;
  note?: string;
}

export interface SimState {
  v: 1;
  id: string;
  auditionId: string;
  settings: SimSettings;
  steps: SimStep[];
  startedAt: number;
  phase: SimPhase;
  phaseStartedAt: number;
  index: number;
  /** Time spent playing per step (ms). */
  playMs: number[];
  /** Time spent waiting outside the door (ms), not counted as playing time. */
  waitMs: number;
  endedAt?: number;
  results: Record<number, { result?: SimResult; note?: string }>;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(n)));
export function normalizeSettings(s: SimSettings): SimSettings {
  return { ...s, warmupMin: clamp(s.warmupMin, 0, 30), waitMin: clamp(s.waitMin, 0, 10), count: clamp(s.count, 0, 200), prepSec: clamp(s.prepSec, 0, 60) };
}

/** Chooses and orders the steps: the chosen required pieces first, then the excerpts the "committee" asks for. */
export function selectSteps(
  audition: Pick<Audition, "items">, exercises: ReadonlyMap<string, Exercise>, s: SimSettings, rng: Rng,
): SimStep[] {
  const toStep = (it: AuditionItem): SimStep => ({
    exerciseId: it.exerciseId, kind: it.kind, voice: it.voice, instrument: it.instrument ?? exercises.get(it.exerciseId)?.defaultInstrument,
    passage: it.passage, note: it.note,
  });
  const live = audition.items.map((it, i) => ({ it, i })).filter((x) => exercises.has(x.it.exerciseId));
  const required = s.requiredIdx.map((i) => live.find((x) => x.i === i)).filter((x): x is NonNullable<typeof x> => !!x);
  const reqSet = new Set(required.map((x) => x.i));
  let pool = live.filter((x) => x.it.kind === "excerpt" && !reqSet.has(x.i));
  if (s.selection === "weakest") {
    // weakest first (new < shaky < solid < ready), then longest not played
    const age = (e: Exercise) => (e.lastPracticedAt ? new Date(e.lastPracticedAt).getTime() : 0);
    pool = [...pool].sort((a, b) => {
      const ea = exercises.get(a.it.exerciseId)!, eb = exercises.get(b.it.exerciseId)!;
      return levelIndex(levelOf(ea)) - levelIndex(levelOf(eb)) || age(ea) - age(eb) || a.i - b.i;
    }).slice(0, s.count);
  } else if (s.selection === "random") {
    const rest = [...pool];
    const picked: typeof pool = [];
    while (picked.length < s.count && rest.length) picked.push(rest.splice(rng.int(rest.length), 1)[0]);
    pool = picked;
  } // "all": everything
  if (s.shuffle) {
    for (let i = pool.length - 1; i > 0; i--) { const j = rng.int(i + 1); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  } else pool.sort((a, b) => a.i - b.i);
  return [...required, ...pool].map((x) => toStep(x.it));
}

const initialPhase = (s: SimSettings): SimPhase => (s.warmupMin > 0 ? "warmup" : s.waitMin > 0 ? "wait" : "prep");

export function createSim(p: { id: string; auditionId: string; settings: SimSettings; steps: SimStep[]; now: number }): SimState {
  const settings = normalizeSettings(p.settings);
  const phase: SimPhase = p.steps.length ? initialPhase(settings) : "review";
  return {
    v: 1, id: p.id, auditionId: p.auditionId, settings, steps: p.steps, startedAt: p.now, phase, phaseStartedAt: p.now, index: 0,
    playMs: [], waitMs: 0, results: {}, ...(phase === "review" ? { endedAt: p.now } : {}),
  };
}

const phaseMs = (s: SimState): number =>
  s.phase === "warmup" ? s.settings.warmupMin * 60_000 : s.phase === "wait" ? s.settings.waitMin * 60_000 : s.phase === "prep" ? s.settings.prepSec * 1000 : Infinity;

/** Remaining time of a timed phase (warm-up, wait, preparation); Infinity while playing. */
export const phaseRemainingMs = (s: SimState, now: number): number => phaseMs(s) - (now - s.phaseStartedAt);

function leave(s: SimState, now: number): SimState {
  const base = { ...s, phaseStartedAt: now };
  if (s.phase === "warmup") return s.settings.waitMin > 0 ? { ...base, phase: "wait" } : { ...base, phase: "prep" };
  if (s.phase === "wait") return { ...base, phase: "prep", waitMs: s.waitMs + Math.min(phaseMs(s), now - s.phaseStartedAt) };
  if (s.phase === "prep") return { ...base, phase: "play" };
  return s;
}

/** Moves on when a timed phase is over (also several at once after a long lock screen). */
export function tickSim(s: SimState, now: number): SimState {
  let cur = s;
  for (let guard = 0; guard < 5; guard++) {
    if (cur.phase === "play" || cur.phase === "review" || phaseRemainingMs(cur, now) > 0) break;
    cur = leave(cur, cur.phaseStartedAt + phaseMs(cur));
  }
  return cur;
}

/** "Skip" a warm-up, wait or preparation. Not possible while playing or in the review. */
export function skipPhase(s: SimState, now: number): SimState {
  return s.phase === "play" || s.phase === "review" ? s : leave(s, now);
}

/** "Weiter": ends the current piece for good (no way back) and starts the next announcement, or the review. */
export function nextPiece(s: SimState, now: number): SimState {
  if (s.phase !== "play") return s;
  const playMs = [...s.playMs];
  playMs[s.index] = Math.max(0, now - s.phaseStartedAt);
  if (s.index >= s.steps.length - 1) return { ...s, playMs, phase: "review", phaseStartedAt: now, endedAt: now };
  return { ...s, playMs, index: s.index + 1, phase: s.settings.prepSec > 0 ? "prep" : "play", phaseStartedAt: now };
}

export function setResult(s: SimState, i: number, result: SimResult | undefined): SimState {
  return { ...s, results: { ...s.results, [i]: { ...s.results[i], result } } };
}
export function setNote(s: SimState, i: number, note: string): SimState {
  return { ...s, results: { ...s.results, [i]: { ...s.results[i], note } } };
}

export const totalMs = (s: SimState, now: number) => (s.endedAt ?? now) - s.startedAt;
export const allRated = (s: SimState) => s.steps.every((_, i) => !!s.results[i]?.result);

/**
 * Suggested readiness after a simulation. clean = one level up, "ready" only if the previous simulation of this
 * piece was clean too; shaky = stays ("new" becomes "shaky"); miss = "shaky". Always a suggestion, never applied silently.
 */
export function suggestLevel(current: Readiness, result: SimResult, previousClean: boolean): Readiness {
  const i = levelIndex(current);
  if (result === "miss") return "shaky";
  if (result === "shaky") return i === 0 ? "shaky" : current;
  const up = LEVELS[Math.min(i + 1, LEVELS.length - 1)];
  return up === "ready" && current !== "ready" && !previousClean ? "solid" : up;
}

/** Result of the most recent earlier simulation in which the exercise was played. */
export function lastSimResult(sessions: readonly Session[], exerciseId: string): SimResult | undefined {
  const sims = sessions.filter((s) => s.kind === "simulation").sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  for (const s of sims) {
    const e = s.entries.find((x) => x.exerciseId === exerciseId);
    if (e?.result) return e.result;
  }
  return undefined;
}

export function buildSimSession(s: SimState, meta: { id: string; nowIso: string }): Session {
  const entries: SessionEntry[] = s.steps.map((st, i) => ({
    exerciseId: st.exerciseId, plannedMin: 0, actualMin: Math.round((s.playMs[i] ?? 0) / 60_000), done: true,
    ...(s.results[i]?.result ? { result: s.results[i]!.result } : {}),
    ...(s.results[i]?.note?.trim() ? { note: s.results[i]!.note!.trim() } : {}),
  }));
  const end = s.endedAt ?? s.startedAt;
  return {
    id: meta.id, createdAt: meta.nowIso, updatedAt: meta.nowIso, startedAt: new Date(s.startedAt).toISOString(),
    endedAt: new Date(end).toISOString(), plannedMin: 0, actualMin: Math.max(0, Math.round((end - s.startedAt - s.waitMs) / 60_000)),
    entries, kind: "simulation", auditionId: s.auditionId,
  };
}

/** Storage of the running simulation (small, so localStorage is enough). */
const KEY = "uebe-hub.simulation";
export const loadSim = (): SimState | undefined => {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? "null"); return v?.v === 1 ? (v as SimState) : undefined; } catch { return undefined; }
};
export const saveSim = (s: SimState) => localStorage.setItem(KEY, JSON.stringify(s));
export const clearSim = () => localStorage.removeItem(KEY);
