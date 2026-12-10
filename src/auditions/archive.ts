import type { Audition, AuditionResult, Exercise, Session } from "../db/types";
import { daysUntil } from "../db/auditions";
import { levelOf, type Readiness } from "./readiness";

export type Outcome = AuditionResult["outcome"];
export const OUTCOMES: readonly Outcome[] = ["round2", "final", "won", "out", "cancelled"];
export const OUTCOME_LABEL: Record<Outcome, string> = {
  round2: "Weiter zur 2. Runde", final: "Finale", won: "Gewonnen", out: "Ausgeschieden", cancelled: "Abgesagt",
};

/** Status that results from a result: only "cancelled" cancels, everything else is done. */
export const statusFor = (o: Outcome): Audition["status"] => (o === "cancelled" ? "cancelled" : "done");

/** Planned auditions whose date has passed and that have no result yet (oldest first): the app asks for the result. */
export function awaitingResult(auditions: readonly Audition[], now: Date): Audition[] {
  return auditions
    .filter((a) => a.status === "planned" && !a.result && daysUntil(a.date, now) < 0)
    .sort((x, y) => x.date.localeCompare(y.date));
}

/** The result with a snapshot of the readiness of all programme pieces at that time (the level itself stays global). */
export function makeResult(
  audition: Pick<Audition, "items">, exercises: ReadonlyMap<string, Exercise>,
  input: { outcome: Outcome; playedItemIds: string[]; notes?: string }, now: Date,
): AuditionResult {
  const snapshot: Record<string, Readiness> = {};
  for (const it of audition.items) snapshot[it.exerciseId] = levelOf(exercises.get(it.exerciseId));
  const valid = new Set(audition.items.map((i) => i.exerciseId));
  return {
    outcome: input.outcome,
    playedItemIds: [...new Set(input.playedItemIds)].filter((id) => valid.has(id)),
    ...(input.notes?.trim() ? { notes: input.notes.trim() } : {}),
    readinessAtDate: snapshot,
    decidedAt: now.toISOString(),
  };
}

export interface PrepStats {
  /** Playing time (practice and simulations) from the creation of the audition to its date. */
  playedMin: number;
  /** Of that, practice time on pieces of the programme. */
  piecesMin: number;
  simulations: number;
  offInstrumentMin: number;
  /** Levels at the date (snapshot of the result, otherwise the current ones). */
  levels: Record<Readiness, number>;
  levelsFromSnapshot: boolean;
}

/** Statistics of the preparation for the archive view. */
export function prepStats(a: Audition, sessions: readonly Session[], exercises: ReadonlyMap<string, Exercise>): PrepStats {
  const from = new Date(a.createdAt || 0).getTime();
  const to = new Date(`${a.date}T23:59:59`).getTime();
  const ids = new Set(a.items.map((i) => i.exerciseId));
  let playedMin = 0, piecesMin = 0, simulations = 0, offInstrumentMin = 0;
  for (const s of sessions) {
    const t = new Date(s.startedAt).getTime();
    if (s.kind === "offInstrument") {
      if (s.auditionId === a.id) offInstrumentMin += s.actualMin;
      continue;
    }
    if (s.kind === "simulation") {
      if (s.auditionId === a.id) { simulations++; playedMin += s.actualMin; }
      continue;
    }
    if (t < from || t > to) continue;
    playedMin += s.actualMin;
    for (const e of s.entries) if (ids.has(e.exerciseId)) piecesMin += e.actualMin;
  }
  const levels: Record<Readiness, number> = { new: 0, shaky: 0, solid: 0, ready: 0 };
  const snap = a.result?.readinessAtDate;
  for (const it of a.items) levels[snap ? snap[it.exerciseId] ?? "new" : levelOf(exercises.get(it.exerciseId))]++;
  return { playedMin, piecesMin, simulations, offInstrumentMin, levels, levelsFromSnapshot: !!snap };
}

export interface RequestedRow {
  exerciseId: string;
  /** how often the piece was asked for */
  count: number;
  /** auditions with a result that contained the piece */
  of: number;
}

/**
 * How often each piece was asked for across all auditions with a result (cancelled ones do not count). Most often first.
 * Helps to weigh future preparation.
 */
export function requestedStats(auditions: readonly Audition[]): { rows: RequestedRow[]; auditions: number } {
  const done = auditions.filter((a) => a.result && a.result.outcome !== "cancelled");
  const acc = new Map<string, RequestedRow>();
  for (const a of done) {
    const asked = new Set(a.result!.playedItemIds);
    for (const id of new Set([...a.items.map((i) => i.exerciseId), ...asked])) {
      const r = acc.get(id) ?? { exerciseId: id, count: 0, of: 0 };
      r.of++;
      if (asked.has(id)) r.count++;
      acc.set(id, r);
    }
  }
  const rows = [...acc.values()].filter((r) => r.count > 0).sort((x, y) => y.count - x.count || y.of - x.of);
  return { rows, auditions: done.length };
}
