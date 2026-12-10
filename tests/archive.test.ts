import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { OUTCOME_LABEL, OUTCOMES, awaitingResult, makeResult, prepStats, requestedStats, statusFor } from "../src/auditions/archive";
import { clearResult, createAudition, saveResult, setActiveAudition, updateAudition } from "../src/db/auditions";
import { UebeHubDB } from "../src/db/db";
import type { Audition, Exercise, Session } from "../src/db/types";
import { uuid } from "../src/lib/id";

const NOW = new Date(2026, 11, 10, 12);
let n = 0;
const ex = (o: Partial<Exercise> = {}): Exercise => ({
  id: `e${++n}`, createdAt: "", updatedAt: "", title: `E${n}`, categoryIds: [], pageRefs: [], difficulty: 3, durationMin: 5, tags: [], favorite: false, active: true, practiceCount: 0, ...o,
});
const aud = (o: Partial<Audition> = {}): Audition => ({
  id: uuid(), createdAt: new Date(2026, 10, 1).toISOString(), updatedAt: "", orchestra: "O", date: "2026-12-05", status: "planned", items: [], dailyPlayLimitMin: 180, dailyOffInstrumentLimitMin: 120, ...o,
});
const ses = (o: Partial<Session>): Session => ({ id: uuid(), createdAt: "", updatedAt: "", startedAt: new Date(2026, 10, 20, 10).toISOString(), endedAt: "", plannedMin: 0, actualMin: 10, entries: [], ...o });

describe("asking for the result", () => {
  it("only planned auditions whose date has passed and that have no result, oldest first", () => {
    const old = aud({ date: "2026-12-01" }), recent = aud({ date: "2026-12-09" });
    const today = aud({ date: "2026-12-10" }), future = aud({ date: "2026-12-20" });
    const done = aud({ date: "2026-11-01", status: "done" }), answered = aud({ date: "2026-11-02", result: { outcome: "out", playedItemIds: [] } });
    expect(awaitingResult([recent, today, future, done, answered, old], NOW).map((a) => a.id)).toEqual([old.id, recent.id]);
  });
  it("status: cancelled for 'Abgesagt', done otherwise; all outcomes have a label", () => {
    expect(statusFor("cancelled")).toBe("cancelled");
    for (const o of OUTCOMES.filter((x) => x !== "cancelled")) expect(statusFor(o)).toBe("done");
    expect(OUTCOMES.every((o) => !!OUTCOME_LABEL[o])).toBe(true);
  });
});

describe("result", () => {
  it("keeps a snapshot of the levels, drops unknown pieces and duplicates, trims the notes", () => {
    const a = ex({ readiness: "ready" }), b = ex({});
    const au = aud({ items: [{ exerciseId: a.id, kind: "excerpt" }, { exerciseId: b.id, kind: "required" }] });
    const r = makeResult(au, new Map([a, b].map((e) => [e.id, e])), { outcome: "final", playedItemIds: [a.id, a.id, "fremd"], notes: "  gut  " }, NOW);
    expect(r).toMatchObject({ outcome: "final", playedItemIds: [a.id], notes: "gut", readinessAtDate: { [a.id]: "ready", [b.id]: "new" } });
    expect(makeResult(au, new Map(), { outcome: "out", playedItemIds: [], notes: " " }, NOW).notes).toBeUndefined();
  });
});

describe("preparation statistics", () => {
  it("playing time in the period, time on the pieces, simulations and time without the instrument", () => {
    const a = ex({}), other = ex({});
    const au = aud({ items: [{ exerciseId: a.id, kind: "excerpt" }] });
    const sessions = [
      ses({ actualMin: 30, entries: [{ exerciseId: a.id, plannedMin: 20, actualMin: 12, done: true }, { exerciseId: other.id, plannedMin: 20, actualMin: 18, done: true }] }),
      ses({ actualMin: 99, startedAt: new Date(2026, 9, 1).toISOString() }), // before the audition was created
      ses({ actualMin: 88, startedAt: new Date(2026, 11, 8).toISOString() }), // after the date
      ses({ kind: "simulation", auditionId: au.id, actualMin: 25 }),
      ses({ kind: "simulation", auditionId: "x", actualMin: 77 }),
      ses({ kind: "offInstrument", auditionId: au.id, actualMin: 15 }),
      ses({ kind: "offInstrument", actualMin: 66 }),
    ];
    const s = prepStats(au, sessions, new Map([a, other].map((e) => [e.id, e])));
    expect(s).toMatchObject({ playedMin: 55, piecesMin: 12, simulations: 1, offInstrumentMin: 15, levelsFromSnapshot: false });
    expect(s.levels).toEqual({ new: 1, shaky: 0, solid: 0, ready: 0 });
  });
  it("levels at the date come from the snapshot, not from today's levels", () => {
    const a = ex({ readiness: "ready" });
    const au = aud({ items: [{ exerciseId: a.id, kind: "excerpt" }], result: { outcome: "round2", playedItemIds: [], readinessAtDate: { [a.id]: "shaky" } } });
    const s = prepStats(au, [], new Map([[a.id, a]]));
    expect(s.levels.shaky).toBe(1);
    expect(s.levelsFromSnapshot).toBe(true);
  });
});

describe("how often pieces were asked for", () => {
  it("counts across auditions with a result, cancelled ones excluded, most often first", () => {
    const item = (id: string) => ({ exerciseId: id, kind: "excerpt" as const });
    const a1 = aud({ items: [item("x"), item("y"), item("z")], result: { outcome: "final", playedItemIds: ["x", "y"] } });
    const a2 = aud({ items: [item("x"), item("z")], result: { outcome: "out", playedItemIds: ["x"] } });
    const a3 = aud({ items: [item("x")], result: { outcome: "cancelled", playedItemIds: ["x"] } });
    const a4 = aud({ items: [item("x")] }); // no result
    const r = requestedStats([a1, a2, a3, a4]);
    expect(r.auditions).toBe(2);
    expect(r.rows).toEqual([{ exerciseId: "x", count: 2, of: 2 }, { exerciseId: "y", count: 1, of: 1 }]);
  });
});

describe("database", () => {
  let db: UebeHubDB;
  beforeEach(async () => { db = new UebeHubDB(`test-${uuid()}`); await db.open(); });
  it("saving a result closes the audition (done/cancelled); the result can be removed again; the levels stay", async () => {
    const a = await createAudition(db, { orchestra: "A", date: "2026-12-01" });
    await setActiveAudition(db, a.id);
    await db.exercises.add(ex({ id: "p", readiness: "solid" }));
    await saveResult(db, a.id, { outcome: "final", playedItemIds: ["p"] });
    expect(await db.auditions.get(a.id)).toMatchObject({ status: "done", result: { outcome: "final" } });
    expect((await db.exercises.get("p"))!.readiness).toBe("solid");
    await clearResult(db, a.id);
    expect((await db.auditions.get(a.id))!.result).toBeUndefined();
    await updateAudition(db, a.id, { status: "planned" });
    await saveResult(db, a.id, { outcome: "cancelled", playedItemIds: [] });
    expect((await db.auditions.get(a.id))!.status).toBe("cancelled");
  });
});
