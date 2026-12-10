import type { Phase, Session, SessionEntry } from "../db/types";

/**
 * Practice-mode state machine. Pure and timestamp based: nothing counts ticks, every value is
 * derived from `now` (ms), so the timer is right after background/lock screen. All functions return new states.
 */

export interface PracticeStep {
  kind: "exercise" | "pause";
  exerciseId?: string;
  plannedMin: number;
  phase?: Phase;
  /** Audition preparation: instrument for this piece (shown as a change hint). */
  instrument?: string;
}

export interface StepResult {
  done: boolean;
  actualMs: number;
  tempo?: number;
  note?: string;
}

export interface PracticeState {
  v: 1;
  id: string;
  /** "single" = one exercise with a free-running stopwatch. */
  mode: "program" | "single";
  programId?: string;
  startedAt: number;
  steps: PracticeStep[];
  index: number;
  /** Milliseconds of the current step already counted before the last (re)start. */
  accumMs: number;
  /** Timestamp the current step has been running since; null while paused or in the transition gap. */
  runningSince: number | null;
  /** Time added with "+1 Min.". */
  extraMs: number;
  /** End of the short gap between two exercises (the next step starts counting then). */
  transitionUntil: number | null;
  /** The end-of-step signal has been given for this step. */
  alerted: boolean;
  results: (StepResult | undefined)[];
  finished: boolean;
  endedAt?: number;
  transitionSec: number;
  /** Page lifetime that wrote this state; differs after a reload, see `restore`. */
  runId: string;
  /** Last time the state was written (heartbeat while running). */
  savedAt: number;
}

export function createState(p: {
  id: string; mode: "program" | "single"; programId?: string; steps: PracticeStep[]; now: number;
  transitionSec: number; runId: string;
}): PracticeState {
  return {
    v: 1, id: p.id, mode: p.mode, programId: p.programId, startedAt: p.now, steps: p.steps, index: 0,
    accumMs: 0, runningSince: p.now, extraMs: 0, transitionUntil: null, alerted: false, results: [],
    finished: false, transitionSec: p.transitionSec, runId: p.runId, savedAt: p.now,
  };
}

export const isStopwatch = (s: PracticeState) => s.mode === "single";
export const currentStep = (s: PracticeState): PracticeStep | undefined => s.steps[s.index];
export const inTransition = (s: PracticeState) => s.transitionUntil !== null;
export const isRunning = (s: PracticeState) => s.runningSince !== null;
export const isPaused = (s: PracticeState) => !s.finished && s.runningSince === null && s.transitionUntil === null;

export function elapsedMs(s: PracticeState, now: number): number {
  return s.accumMs + (s.runningSince !== null ? Math.max(0, now - s.runningSince) : 0);
}

export const plannedMs = (s: PracticeState): number => (currentStep(s)?.plannedMin ?? 0) * 60_000 + s.extraMs;

/** Negative once the planned time is over (the timer keeps running into overtime). */
export const remainingMs = (s: PracticeState, now: number): number => plannedMs(s) - elapsedMs(s, now);

export function shouldAlert(s: PracticeState, now: number): boolean {
  return !s.finished && !isStopwatch(s) && s.runningSince !== null && !s.alerted && remainingMs(s, now) <= 0;
}

export const markAlerted = (s: PracticeState): PracticeState => (s.alerted ? s : { ...s, alerted: true });

export function pause(s: PracticeState, now: number): PracticeState {
  if (s.finished || s.runningSince === null) return s;
  return { ...s, accumMs: elapsedMs(s, now), runningSince: null };
}

export function resume(s: PracticeState, now: number): PracticeState {
  if (s.finished || s.runningSince !== null || s.transitionUntil !== null) return s;
  return { ...s, runningSince: now };
}

export const togglePause = (s: PracticeState, now: number): PracticeState => (isRunning(s) ? pause(s, now) : resume(s, now));

export function addMinute(s: PracticeState, now: number): PracticeState {
  if (s.finished || isStopwatch(s)) return s;
  const next = { ...s, extraMs: s.extraMs + 60_000 };
  return remainingMs(next, now) > 0 ? { ...next, alerted: false } : next;
}

/** Ends the transition gap once its time is over (the step counts from the exact end of the gap). */
export function tick(s: PracticeState, now: number): PracticeState {
  if (s.transitionUntil !== null && now >= s.transitionUntil) return { ...s, runningSince: s.transitionUntil, transitionUntil: null };
  return s;
}

export function skipTransition(s: PracticeState, now: number): PracticeState {
  return s.transitionUntil === null ? s : { ...s, runningSince: now, transitionUntil: null };
}

/** Finishes the current step ("Fertig" with done=true, "Überspringen" with done=false) and moves on. */
export function advance(s: PracticeState, now: number, r: { done: boolean; tempo?: number; note?: string }): PracticeState {
  if (s.finished) return s;
  const cur = s.steps[s.index];
  const results = [...s.results];
  results[s.index] = {
    done: r.done, actualMs: Math.round(elapsedMs(s, now)),
    tempo: r.tempo && r.tempo > 0 ? Math.round(r.tempo) : undefined, note: r.note?.trim() || undefined,
  };
  if (s.index >= s.steps.length - 1) {
    return { ...s, results, finished: true, endedAt: now, runningSince: null, transitionUntil: null, accumMs: 0 };
  }
  const next = s.steps[s.index + 1];
  const gap = s.transitionSec > 0 && cur.kind === "exercise" && next.kind === "exercise";
  return {
    ...s, results, index: s.index + 1, accumMs: 0, extraMs: 0, alerted: false,
    runningSince: gap ? null : now, transitionUntil: gap ? now + s.transitionSec * 1000 : null,
  };
}

/** Ends the session early, keeping what has been done so far (the running step counts as not done). */
export function finishEarly(s: PracticeState, now: number): PracticeState {
  if (s.finished) return s;
  const results = [...s.results];
  const ms = Math.round(elapsedMs(s, now));
  if (ms > 0) results[s.index] = { done: false, actualMs: ms };
  return { ...s, results, finished: true, endedAt: now, runningSince: null, transitionUntil: null, accumMs: 0 };
}

/**
 * After a reload or app restart the state comes from an earlier page lifetime: count the time up to
 * the last heartbeat and leave the timer paused, so the user resumes consciously.
 */
export function restore(s: PracticeState, runId: string): PracticeState {
  if (s.runId === runId) return s;
  const accumMs = s.runningSince !== null ? s.accumMs + Math.max(0, s.savedAt - s.runningSince) : s.accumMs;
  return { ...s, runId, accumMs, runningSince: null, transitionUntil: null };
}

export const touch = (s: PracticeState, now: number): PracticeState => ({ ...s, savedAt: now });

export function totalElapsedMs(s: PracticeState, now: number): number {
  const done = s.results.reduce((a, r) => a + (r?.actualMs ?? 0), 0);
  return done + (s.finished ? 0 : elapsedMs(s, now));
}

export const totalPlannedMin = (s: PracticeState): number => s.steps.reduce((a, st) => a + st.plannedMin, 0);

export function summary(s: PracticeState) {
  const exerciseSteps = s.steps.map((st, i) => ({ st, r: s.results[i] })).filter((x) => x.st.kind === "exercise");
  return {
    actualMs: s.results.reduce((a, r) => a + (r?.actualMs ?? 0), 0),
    plannedMin: totalPlannedMin(s),
    exercisesTotal: exerciseSteps.length,
    exercisesDone: exerciseSteps.filter((x) => x.r?.done).length,
  };
}

export function buildSession(
  s: PracticeState, extra: { rating?: 1 | 2 | 3 | 4 | 5; note?: string }, meta: { id: string; nowIso: string },
): Session {
  const entries: SessionEntry[] = [];
  s.steps.forEach((st, i) => {
    const r = s.results[i];
    if (st.kind !== "exercise" || !st.exerciseId || !r || (!r.done && r.actualMs <= 0)) return;
    entries.push({
      exerciseId: st.exerciseId, plannedMin: st.plannedMin, actualMin: Math.round(r.actualMs / 60_000),
      done: r.done, ...(r.tempo ? { tempo: r.tempo } : {}), ...(r.note ? { note: r.note } : {}),
    });
  });
  const endedAt = s.endedAt ?? s.savedAt;
  return {
    id: meta.id, createdAt: meta.nowIso, updatedAt: meta.nowIso,
    startedAt: new Date(s.startedAt).toISOString(), endedAt: new Date(endedAt).toISOString(),
    programId: s.programId, plannedMin: s.mode === "single" ? 0 : totalPlannedMin(s),
    actualMin: Math.round(summary(s).actualMs / 60_000), entries,
    ...(extra.rating ? { rating: extra.rating } : {}), ...(extra.note?.trim() ? { note: extra.note.trim() } : {}),
  };
}

/** Signed m:ss for a countdown (ceil, so "0:00" shows at the moment time is up); "−" in overtime. */
export function formatClock(ms: number): string {
  const sec = Math.ceil(ms / 1000);
  const abs = Math.abs(sec);
  const h = Math.floor(abs / 3600), m = Math.floor((abs % 3600) / 60), r = abs % 60;
  const body = h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
  return sec < 0 ? `−${body}` : body;
}
