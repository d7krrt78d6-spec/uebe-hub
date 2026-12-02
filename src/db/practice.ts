import type { UebeHubDB } from "./db";
import type { Session } from "./types";
import { buildSession, type PracticeState } from "../practice/engine";
import { nowIso, uuid } from "../lib/id";

export const ACTIVE_ID = "active";

export interface PracticeRecord {
  id: typeof ACTIVE_ID;
  state: PracticeState;
}

export async function loadPractice(db: UebeHubDB): Promise<PracticeState | undefined> {
  return (await db.practice.get(ACTIVE_ID))?.state;
}

export async function savePractice(db: UebeHubDB, state: PracticeState): Promise<void> {
  await db.practice.put({ id: ACTIVE_ID, state });
}

export async function clearPractice(db: UebeHubDB): Promise<void> {
  await db.practice.delete(ACTIVE_ID);
}

/**
 * Saves the finished session, updates lastPracticedAt/practiceCount (and the current tempo, if one
 * was entered) of every exercise that was completed, and removes the running-session record.
 */
export async function finishPractice(
  db: UebeHubDB, state: PracticeState, extra: { rating?: 1 | 2 | 3 | 4 | 5; note?: string },
): Promise<Session> {
  const session = buildSession(state, extra, { id: uuid(), nowIso: nowIso() });
  await db.transaction("rw", db.sessions, db.exercises, db.practice, async () => {
    await db.sessions.add(session);
    for (const entry of session.entries) {
      if (!entry.done) continue;
      const ex = await db.exercises.get(entry.exerciseId);
      if (!ex) continue;
      await db.exercises.update(ex.id, {
        lastPracticedAt: session.endedAt,
        practiceCount: ex.practiceCount + 1,
        ...(entry.tempo ? { tempoCurrent: entry.tempo } : {}),
        updatedAt: nowIso(),
      });
    }
    await db.practice.delete(ACTIVE_ID);
  });
  return session;
}
