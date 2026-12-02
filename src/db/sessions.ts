import type { UebeHubDB } from "./db";
import { nowIso } from "../lib/id";

/**
 * Deletes a session and recomputes practiceCount/lastPracticedAt of the exercises it contained
 * from the remaining sessions, so statistics stay consistent.
 */
export async function deleteSession(db: UebeHubDB, id: string): Promise<void> {
  await db.transaction("rw", db.sessions, db.exercises, async () => {
    const session = await db.sessions.get(id);
    if (!session) return;
    await db.sessions.delete(id);
    const ids = [...new Set(session.entries.filter((e) => e.done).map((e) => e.exerciseId))];
    if (!ids.length) return;
    const rest = await db.sessions.toArray();
    for (const exId of ids) {
      const done = rest.filter((s) => s.entries.some((e) => e.exerciseId === exId && e.done));
      const last = done.map((s) => s.endedAt).sort().at(-1);
      await db.exercises.update(exId, { practiceCount: done.length, lastPracticedAt: last, updatedAt: nowIso() });
    }
  });
}
