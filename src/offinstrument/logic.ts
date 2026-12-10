import type { Audition, AuditionItem, Exercise, Session } from "../db/types";
import { levelOf } from "../auditions/readiness";
import { daysSince } from "../lib/exerciseQuery";

/** Work without the instrument: score study, listening, mental run-through, visualisation. Counts against its own daily budget. */

export type OffActivity = "study" | "listen" | "mental" | "visualize" | "other";
export const ACTIVITIES: readonly OffActivity[] = ["study", "listen", "mental", "visualize", "other"];
export const ACTIVITY_LABEL: Record<OffActivity, string> = {
  study: "Partitur studieren", listen: "Aufnahmen hören", mental: "Mentales Durchspielen", visualize: "Visualisierung", other: "Sonstiges",
};
export const COUNTDOWNS = [10, 15, 20, 30] as const;

export interface OffState {
  v: 1;
  id: string;
  auditionId?: string;
  activity: OffActivity;
  exerciseIds: string[];
  startedAt: number;
  mode: "stopwatch" | "countdown";
  targetMin: number;
  /** ms counted before the last start */
  accumMs: number;
  runningSince: number | null;
  /** end signal already given */
  alerted: boolean;
  endedAt?: number;
}

export function createOff(p: { id: string; auditionId?: string; activity: OffActivity; exerciseIds: string[]; mode: "stopwatch" | "countdown"; targetMin: number; now: number }): OffState {
  return { v: 1, id: p.id, auditionId: p.auditionId, activity: p.activity, exerciseIds: p.exerciseIds, startedAt: p.now, mode: p.mode, targetMin: p.targetMin, accumMs: 0, runningSince: p.now, alerted: false };
}

export const elapsedMs = (s: OffState, now: number) => s.accumMs + (s.runningSince !== null ? Math.max(0, now - s.runningSince) : 0);
export const remainingMs = (s: OffState, now: number) => s.targetMin * 60_000 - elapsedMs(s, now);
export const isRunning = (s: OffState) => s.runningSince !== null && s.endedAt === undefined;
export const pauseOff = (s: OffState, now: number): OffState => (s.runningSince === null ? s : { ...s, accumMs: elapsedMs(s, now), runningSince: null });
export const resumeOff = (s: OffState, now: number): OffState => (s.runningSince !== null || s.endedAt !== undefined ? s : { ...s, runningSince: now });
export const finishOff = (s: OffState, now: number): OffState => ({ ...s, accumMs: elapsedMs(s, now), runningSince: null, endedAt: now });
export const shouldAlertOff = (s: OffState, now: number) => s.mode === "countdown" && !s.alerted && s.endedAt === undefined && s.runningSince !== null && remainingMs(s, now) <= 0;

/** After a reload the time up to the last known state is kept, the timer waits paused. */
export const restoreOff = (s: OffState, lastSeen: number): OffState => (s.runningSince === null ? s : { ...s, accumMs: s.accumMs + Math.max(0, lastSeen - s.runningSince), runningSince: null });

export function buildOffSession(s: OffState, note: string | undefined, meta: { id: string; nowIso: string }): Session {
  const end = s.endedAt ?? s.startedAt;
  return {
    id: meta.id, createdAt: meta.nowIso, updatedAt: meta.nowIso, startedAt: new Date(s.startedAt).toISOString(), endedAt: new Date(end).toISOString(),
    plannedMin: s.mode === "countdown" ? s.targetMin : 0, actualMin: Math.round(s.accumMs / 60_000), kind: "offInstrument", activity: s.activity,
    ...(s.auditionId ? { auditionId: s.auditionId } : {}),
    // pieces worked on; "done" is not meant as played, so the exercise statistics are not touched
    entries: s.exerciseIds.map((exerciseId) => ({ exerciseId, plannedMin: 0, actualMin: 0, done: true })),
    ...(note?.trim() ? { note: note.trim() } : {}),
  };
}

// ----- budgets ---------------------------------------------------------------------------------------------------

const sameDay = (iso: string, now: Date) => {
  const d = new Date(iso);
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
};

export interface DayBudgets {
  playedMin: number;
  offMin: number;
}

/** Playing time (practice and simulations) and time without the instrument of one day, kept apart. */
export function dayBudgets(sessions: readonly Session[], now: Date): DayBudgets {
  const r = { playedMin: 0, offMin: 0 };
  for (const s of sessions) {
    if (!sameDay(s.startedAt, now)) continue;
    if (s.kind === "offInstrument") r.offMin += s.actualMin;
    else r.playedMin += s.actualMin;
  }
  return r;
}

// ----- suggestion ------------------------------------------------------------------------------------------------

/**
 * Pieces worth thinking through today: played today or yesterday and "shaky" or "solid"; pieces that will not be
 * played anymore today because the playing limit is reached count too (weak ones first).
 */
export function suggestPieces(
  items: readonly AuditionItem[], exercises: ReadonlyMap<string, Exercise>, now: Date, playLimitReached: boolean, max = 4,
): string[] {
  const scored = items.flatMap((it, i) => {
    const e = exercises.get(it.exerciseId);
    if (!e) return [];
    const level = levelOf(e);
    const since = daysSince(e.lastPracticedAt, now);
    let score = 0;
    if (since <= 2 && (level === "shaky" || level === "solid")) score += level === "shaky" ? 3 : 2;
    if (playLimitReached && since > 0.5 && level !== "ready") score += level === "new" || level === "shaky" ? 2 : 1;
    return score > 0 ? [{ id: e.id, score, i }] : [];
  });
  return [...new Set(scored.sort((a, b) => b.score - a.score || a.i - b.i).map((x) => x.id))].slice(0, max);
}

/** Only https links are stored and opened. */
export function cleanLink(title: string, url: string): { title: string; url: string } | undefined {
  try {
    const u = new URL(url.trim());
    if (u.protocol !== "https:") return undefined;
    return { title: title.trim() || u.hostname, url: u.toString() };
  } catch { return undefined; }
}

export const limitsOf = (a: Pick<Audition, "dailyPlayLimitMin" | "dailyOffInstrumentLimitMin"> | undefined) => ({
  play: a?.dailyPlayLimitMin ?? 180, off: a?.dailyOffInstrumentLimitMin ?? 120,
});
