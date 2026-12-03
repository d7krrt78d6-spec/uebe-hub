import "fake-indexeddb/auto";
import Dexie from "dexie";
import { beforeEach, describe, expect, it } from "vitest";
import { SCHEMA_VERSION, UebeHubDB } from "../src/db/db";
import { clearPractice, finishPractice, loadPractice, savePractice } from "../src/db/practice";
import {
  addMinute, advance, buildSession, createState, elapsedMs, finishEarly, formatClock, inTransition, isPaused, markAlerted,
  pause, remainingMs, restore, resume, shouldAlert, skipTransition, summary, tick, togglePause, totalElapsedMs,
  type PracticeState, type PracticeStep,
} from "../src/practice/engine";
import { uuid } from "../src/lib/id";

const MIN = 60_000;
const T0 = 1_800_000_000_000;
const ex = (id: string, plannedMin: number): PracticeStep => ({ kind: "exercise", exerciseId: id, plannedMin, phase: "technique" });
const pauseStep = (plannedMin: number): PracticeStep => ({ kind: "pause", plannedMin });
const mk = (steps: PracticeStep[], transitionSec = 0, mode: "program" | "single" = "program") =>
  createState({ id: "s", mode, steps, now: T0, transitionSec, runId: "run1" });

describe("timer is timestamp based", () => {
  it("counts down and goes negative without stopping", () => {
    const s = mk([ex("a", 5)]);
    expect(remainingMs(s, T0)).toBe(5 * MIN);
    expect(remainingMs(s, T0 + 2 * MIN)).toBe(3 * MIN);
    expect(remainingMs(s, T0 + 7 * MIN)).toBe(-2 * MIN);
  });

  it("is still correct after 5 minutes of screen lock (no ticks, only a later timestamp)", () => {
    const s = mk([ex("a", 10)]);
    // no state change for 5 minutes: only the clock moved
    expect(elapsedMs(s, T0 + 5 * MIN)).toBe(5 * MIN);
    expect(remainingMs(s, T0 + 5 * MIN + 1000)).toBe(5 * MIN - 1000);
  });

  it("pause stops and resume continues without counting the pause", () => {
    let s = mk([ex("a", 10)]);
    s = pause(s, T0 + 2 * MIN);
    expect(isPaused(s)).toBe(true);
    expect(elapsedMs(s, T0 + 9 * MIN)).toBe(2 * MIN);
    s = resume(s, T0 + 9 * MIN);
    expect(elapsedMs(s, T0 + 10 * MIN)).toBe(3 * MIN);
    s = togglePause(s, T0 + 10 * MIN);
    expect(isPaused(s)).toBe(true);
    expect(pause(s, T0 + 11 * MIN)).toBe(s); // already paused
  });

  it("+1 Min. extends the step and re-arms the alert only if time is left again", () => {
    let s = mk([ex("a", 1)]);
    expect(shouldAlert(s, T0 + 30_000)).toBe(false);
    expect(shouldAlert(s, T0 + MIN)).toBe(true);
    s = markAlerted(s);
    expect(shouldAlert(s, T0 + 2 * MIN)).toBe(false); // alerts once per step
    s = addMinute(s, T0 + 70_000); // 1:10 elapsed, now 2 min planned: 50 s left
    expect(remainingMs(s, T0 + 70_000)).toBe(50_000);
    expect(s.alerted).toBe(false);
    expect(shouldAlert(s, T0 + 2 * MIN)).toBe(true);
    // adding while still in overtime does not re-arm
    let o = markAlerted(mk([ex("a", 1)]));
    o = addMinute(o, T0 + 5 * MIN);
    expect(o.alerted).toBe(true);
  });

  it("does not alert while paused and never in stopwatch mode", () => {
    const s = pause(mk([ex("a", 1)]), T0 + 10_000);
    expect(shouldAlert(s, T0 + 5 * MIN)).toBe(false);
    expect(shouldAlert(mk([ex("a", 0)], 0, "single"), T0 + 5 * MIN)).toBe(false);
  });
});

describe("steps", () => {
  it("does not switch automatically; Fertig moves on and stores actual time, tempo and note", () => {
    let s = mk([ex("a", 2), pauseStep(1), ex("b", 2)]);
    expect(s.index).toBe(0);
    expect(remainingMs(s, T0 + 10 * MIN)).toBeLessThan(0); // overtime, still step 0
    expect(s.index).toBe(0);
    s = advance(s, T0 + 3 * MIN, { done: true, tempo: 96.4, note: " sauber " });
    expect(s.index).toBe(1);
    expect(s.results[0]).toEqual({ done: true, actualMs: 3 * MIN, tempo: 96, note: "sauber" });
    expect(elapsedMs(s, T0 + 3 * MIN)).toBe(0);
    expect(s.extraMs).toBe(0);
    expect(s.alerted).toBe(false);
    s = advance(s, T0 + 4 * MIN, { done: false });
    expect(s.results[1]).toMatchObject({ done: false, actualMs: MIN });
    s = advance(s, T0 + 6 * MIN, { done: true });
    expect(s.finished).toBe(true);
    expect(s.endedAt).toBe(T0 + 6 * MIN);
    expect(s.runningSince).toBeNull();
    expect(advance(s, T0 + 7 * MIN, { done: true })).toBe(s);
  });

  it("starts the next step running even if the previous one was paused", () => {
    let s = mk([ex("a", 5), pauseStep(2)]);
    s = pause(s, T0 + MIN);
    s = advance(s, T0 + 2 * MIN, { done: true });
    expect(s.runningSince).toBe(T0 + 2 * MIN);
  });

  it("inserts a gap only between two exercises and counts the next step from the end of the gap", () => {
    let s = mk([ex("a", 5), ex("b", 5), pauseStep(2), ex("c", 5)], 10);
    s = advance(s, T0 + MIN, { done: true });
    expect(inTransition(s)).toBe(true);
    expect(s.transitionUntil).toBe(T0 + MIN + 10_000);
    expect(resume(s, T0 + MIN + 1000)).toBe(s); // no pause button during the gap
    expect(tick(s, T0 + MIN + 5000)).toBe(s);
    const started = tick(s, T0 + MIN + 30_000); // e.g. returning from lock screen
    expect(inTransition(started)).toBe(false);
    expect(elapsedMs(started, T0 + MIN + 30_000)).toBe(20_000);

    let t = advance(started, T0 + 2 * MIN, { done: true }); // exercise -> pause: no gap
    expect(inTransition(t)).toBe(false);
    expect(t.steps[t.index].kind).toBe("pause");
    t = advance(t, T0 + 3 * MIN, { done: true }); // pause -> exercise: no gap
    expect(inTransition(t)).toBe(false);

    const g = advance(mk([ex("a", 5), ex("b", 5)], 10), T0 + MIN, { done: true });
    const skipped = skipTransition(g, T0 + MIN + 2000);
    expect(skipped.runningSince).toBe(T0 + MIN + 2000);
    expect(skipTransition(skipped, T0)).toBe(skipped);
  });

  it("transition seconds 0 means no gap", () => {
    const s = advance(mk([ex("a", 5), ex("b", 5)], 0), T0 + MIN, { done: true });
    expect(inTransition(s)).toBe(false);
  });
});

describe("resume after reload", () => {
  it("counts up to the last heartbeat and leaves the timer paused", () => {
    let s = mk([ex("a", 10)]);
    s = { ...s, savedAt: T0 + 4 * MIN }; // last write 4 min after start; app killed afterwards
    const r = restore(s, "run2");
    expect(r.runId).toBe("run2");
    expect(isPaused(r)).toBe(true);
    expect(elapsedMs(r, T0 + 60 * MIN)).toBe(4 * MIN);
    expect(restore(r, "run2")).toBe(r); // same page lifetime: unchanged
  });
  it("keeps a state that was already paused and drops an open transition gap", () => {
    const paused = { ...pause(mk([ex("a", 10)]), T0 + 3 * MIN), savedAt: T0 + 9 * MIN };
    expect(elapsedMs(restore(paused, "x"), T0 + 99 * MIN)).toBe(3 * MIN);
    const gap = advance(mk([ex("a", 5), ex("b", 5)], 10), T0 + MIN, { done: true });
    expect(restore(gap, "x").transitionUntil).toBeNull();
  });
});

describe("finish, summary and session", () => {
  it("builds the summary and session entries", () => {
    let s = mk([ex("a", 5), pauseStep(2), ex("b", 5), ex("c", 5)]);
    s = advance(s, T0 + 5 * MIN, { done: true, tempo: 80 });
    s = advance(s, T0 + 7 * MIN, { done: true });
    s = advance(s, T0 + 9 * MIN, { done: false }); // skipped after 2 min
    s = finishEarly(s, T0 + 9 * MIN); // third exercise never started
    expect(s.finished).toBe(true);
    const sum = summary(s);
    expect(sum).toMatchObject({ actualMs: 9 * MIN, plannedMin: 17, exercisesTotal: 3, exercisesDone: 1 });
    const session = buildSession(s, { rating: 4, note: " gut " }, { id: "id1", nowIso: "2026-12-02T10:00:00.000Z" });
    expect(session).toMatchObject({ plannedMin: 17, actualMin: 9, rating: 4, note: "gut" });
    expect(session.entries).toEqual([
      { exerciseId: "a", plannedMin: 5, actualMin: 5, done: true, tempo: 80 },
      { exerciseId: "b", plannedMin: 5, actualMin: 2, done: false },
    ]); // pause is no entry; the untouched exercise c is left out
    expect(session.startedAt).toBe(new Date(T0).toISOString());
    expect(session.endedAt).toBe(new Date(T0 + 9 * MIN).toISOString());
  });

  it("aborting mid-step keeps the elapsed part as not done", () => {
    const s = finishEarly(mk([ex("a", 10), ex("b", 5)]), T0 + 4 * MIN);
    expect(s.results[0]).toEqual({ done: false, actualMs: 4 * MIN });
    expect(totalElapsedMs(s, T0 + 99 * MIN)).toBe(4 * MIN);
    expect(buildSession(s, {}, { id: "i", nowIso: "x" }).entries).toHaveLength(1);
  });

  it("single mode is a stopwatch with planned 0", () => {
    let s = mk([{ kind: "exercise", exerciseId: "a", plannedMin: 0 }], 0, "single");
    expect(elapsedMs(s, T0 + 3 * MIN)).toBe(3 * MIN);
    s = advance(s, T0 + 3 * MIN, { done: true });
    expect(s.finished).toBe(true);
    expect(buildSession(s, {}, { id: "i", nowIso: "x" })).toMatchObject({ plannedMin: 0, actualMin: 3 });
  });

  it("total elapsed adds finished steps and the running one", () => {
    let s = mk([ex("a", 5), ex("b", 5)]);
    s = advance(s, T0 + 2 * MIN, { done: true });
    expect(totalElapsedMs(s, T0 + 5 * MIN)).toBe(5 * MIN);
  });
});

describe("clock format", () => {
  it("formats countdown and overtime", () => {
    expect(formatClock(5 * MIN)).toBe("5:00");
    expect(formatClock(90_500)).toBe("1:31");
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(-300)).toBe("0:00");
    expect(formatClock(-1300)).toBe("−0:01");
    expect(formatClock(-61_000)).toBe("−1:01");
    expect(formatClock(3 * 3600_000 + 5_000)).toBe("3:00:05");
  });
});

describe("persistence and session saving", () => {
  let db: UebeHubDB;
  beforeEach(async () => {
    db = new UebeHubDB(`test-${uuid()}`);
    await db.open();
  });

  it("stores, loads and clears the running state", async () => {
    const s = mk([ex("a", 5)]);
    expect(await loadPractice(db)).toBeUndefined();
    await savePractice(db, s);
    await savePractice(db, { ...s, index: 0, extraMs: 60_000 });
    expect((await loadPractice(db))!.extraMs).toBe(60_000);
    expect(await db.practice.count()).toBe(1);
    await clearPractice(db);
    expect(await loadPractice(db)).toBeUndefined();
  });

  it("finishPractice saves the session and updates lastPracticedAt, practiceCount and tempo of done exercises only", async () => {
    const base = { createdAt: "", updatedAt: "", categoryIds: ["c"], pageRefs: [], difficulty: 3 as const, durationMin: 5, tags: [], favorite: false, active: true };
    await db.exercises.bulkAdd([
      { ...base, id: "a", title: "A", practiceCount: 2, tempoCurrent: 70 },
      { ...base, id: "b", title: "B", practiceCount: 0 },
      { ...base, id: "c", title: "C", practiceCount: 5 },
    ]);
    let s = mk([ex("a", 5), ex("b", 5), ex("c", 5)]);
    s = advance(s, T0 + 5 * MIN, { done: true, tempo: 88 });
    s = advance(s, T0 + 6 * MIN, { done: false });
    s = finishEarly(s, T0 + 6 * MIN);
    await savePractice(db, s);
    const session = await finishPractice(db, s, { rating: 5 });
    expect(await db.sessions.count()).toBe(1);
    expect((await db.sessions.get(session.id))!.rating).toBe(5);
    expect(await db.exercises.get("a")).toMatchObject({ practiceCount: 3, tempoCurrent: 88, lastPracticedAt: session.endedAt });
    const b = (await db.exercises.get("b"))!;
    expect(b.practiceCount).toBe(0);
    expect(b.lastPracticedAt).toBeUndefined();
    expect((await db.exercises.get("c"))!.practiceCount).toBe(5);
    expect(await loadPractice(db)).toBeUndefined(); // record is gone
  });

  it("skips exercises that were deleted during the session", async () => {
    let s = mk([ex("gone", 5)]);
    s = advance(s, T0 + MIN, { done: true });
    await expect(finishPractice(db, s, {})).resolves.toBeDefined();
    expect(await db.sessions.count()).toBe(1);
  });
});

describe("schema migration v1 -> v2", () => {
  it("keeps existing data and adds the practice table", async () => {
    const name = `mig-${uuid()}`;
    const old = new Dexie(name);
    old.version(1).stores({
      categories: "id, order, phase, archived", sources: "id, kind", pages: "id, sourceId, [sourceId+index]", pageImages: "id",
      pageThumbs: "id, pageId", exercises: "id, sourceId, *categoryIds, active, favorite, lastPracticedAt",
      programs: "id, saved", sessions: "id, startedAt", settings: "id",
    });
    await old.open();
    await old.table("sources").add({ id: "s1", title: "Alt", kind: "book", pageCount: 0 });
    old.close();

    const upgraded = new UebeHubDB(name);
    await upgraded.open();
    expect(upgraded.verno).toBe(SCHEMA_VERSION);
    expect((await upgraded.sources.get("s1"))!.title).toBe("Alt");
    await upgraded.practice.put({ id: "active", state: mk([ex("a", 1)]) });
    expect(await upgraded.practice.count()).toBe(1);
  });
});

describe("state shape", () => {
  it("is plain JSON (safe to store and restore)", () => {
    const s: PracticeState = advance(mk([ex("a", 5), ex("b", 5)], 5), T0 + MIN, { done: true, note: "x" });
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });
});
