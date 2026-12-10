import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { UebeHubDB } from "../src/db/db";
import { deleteSession } from "../src/db/sessions";
import type { AuditionItem, Exercise, Session } from "../src/db/types";
import { minutesPerDay, weekMinutes, weekOffMinutes } from "../src/lib/stats";
import { uuid } from "../src/lib/id";
import {
  buildOffSession, cleanLink, createOff, dayBudgets, elapsedMs, finishOff, isRunning, pauseOff, remainingMs, restoreOff, resumeOff, shouldAlertOff,
  suggestPieces,
} from "../src/offinstrument/logic";

const NOW = new Date(2026, 11, 10, 12);
const at = (daysAgo: number, h = 10) => new Date(2026, 11, 10 - daysAgo, h).toISOString();
let n = 0;
const ex = (o: Partial<Exercise> = {}): Exercise => ({
  id: `e${++n}`, createdAt: "", updatedAt: "", title: `E${n}`, categoryIds: [], pageRefs: [], difficulty: 3, durationMin: 5, tags: [], favorite: false, active: true, practiceCount: 0, ...o,
});
const ses = (o: Partial<Session>): Session => ({ id: uuid(), createdAt: "", updatedAt: "", startedAt: at(0), endedAt: at(0), plannedMin: 0, actualMin: 10, entries: [], ...o });

describe("timer", () => {
  const s0 = createOff({ id: "x", activity: "study", exerciseIds: [], mode: "countdown", targetMin: 15, now: 0 });
  it("counts down, pauses, resumes and finishes", () => {
    expect(remainingMs(s0, 5 * 60_000)).toBe(10 * 60_000);
    const p = pauseOff(s0, 5 * 60_000);
    expect(isRunning(p)).toBe(false);
    expect(elapsedMs(p, 99 * 60_000)).toBe(5 * 60_000);
    const r = resumeOff(p, 20 * 60_000);
    expect(elapsedMs(r, 23 * 60_000)).toBe(8 * 60_000);
    const f = finishOff(r, 23 * 60_000);
    expect(f.endedAt).toBe(23 * 60_000);
    expect(elapsedMs(f, 999 * 60_000)).toBe(8 * 60_000);
  });
  it("signals once at the end of a countdown, never for the stopwatch", () => {
    expect(shouldAlertOff(s0, 14 * 60_000)).toBe(false);
    expect(shouldAlertOff(s0, 15 * 60_000)).toBe(true);
    expect(shouldAlertOff({ ...s0, alerted: true }, 16 * 60_000)).toBe(false);
    expect(shouldAlertOff({ ...s0, mode: "stopwatch" }, 99 * 60_000)).toBe(false);
  });
  it("after a reload the time up to the last heartbeat is kept, paused", () => {
    const r = restoreOff(s0, 4 * 60_000);
    expect(r.runningSince).toBeNull();
    expect(elapsedMs(r, 999 * 60_000)).toBe(4 * 60_000);
  });
});

describe("session and budgets", () => {
  it("is saved as offInstrument with activity and note; pieces do not count as played", () => {
    const s = finishOff(createOff({ id: "x", auditionId: "a", activity: "listen", exerciseIds: ["e1", "e2"], mode: "stopwatch", targetMin: 0, now: 0 }), 12 * 60_000 + 20_000);
    const out = buildOffSession(s, " leiser ", { id: "i", nowIso: "n" });
    expect(out).toMatchObject({ kind: "offInstrument", activity: "listen", auditionId: "a", actualMin: 12, plannedMin: 0, note: "leiser" });
    expect(out.entries.map((e) => e.exerciseId)).toEqual(["e1", "e2"]);
  });
  it("playing and off-instrument time are kept apart per day", () => {
    const list = [ses({ actualMin: 40 }), ses({ kind: "simulation", actualMin: 25 }), ses({ kind: "offInstrument", actualMin: 15 }), ses({ startedAt: at(1), actualMin: 99 }), ses({ startedAt: at(1), kind: "offInstrument", actualMin: 77 })];
    expect(dayBudgets(list, NOW)).toEqual({ playedMin: 65, offMin: 15 });
  });
  it("statistics: the week counts playing time only; off-instrument time is separate, per day too", () => {
    const week = new Date(2026, 11, 7);
    const list = [ses({ actualMin: 30 }), ses({ kind: "offInstrument", actualMin: 20 })];
    expect(weekMinutes(list, week)).toBe(30);
    expect(weekOffMinutes(list, week)).toBe(20);
    expect(minutesPerDay(list, week)[3].minutes).toBe(30);
    expect(minutesPerDay(list, week, true)[3].minutes).toBe(20);
  });
});

describe("suggestion", () => {
  const it0 = (e: Exercise): AuditionItem => ({ exerciseId: e.id, kind: "excerpt" });
  it("recently played shaky/solid pieces first; ready, new and old ones not", () => {
    n = 0;
    const shaky = ex({ readiness: "shaky", lastPracticedAt: at(0) }), solid = ex({ readiness: "solid", lastPracticedAt: at(1) });
    const ready = ex({ readiness: "ready", lastPracticedAt: at(0) }), old = ex({ readiness: "shaky", lastPracticedAt: at(10) }), fresh = ex({});
    const all = [solid, ready, old, fresh, shaky];
    const map = new Map(all.map((e) => [e.id, e]));
    expect(suggestPieces(all.map(it0), map, NOW, false)).toEqual([shaky.id, solid.id]);
  });
  it("with the playing limit reached, weak pieces that will not be played anymore today are added", () => {
    n = 0;
    const today = ex({ readiness: "shaky", lastPracticedAt: at(0) }), neu = ex({}), ready = ex({ readiness: "ready" });
    const all = [neu, ready, today];
    const map = new Map(all.map((e) => [e.id, e]));
    const out = suggestPieces(all.map(it0), map, NOW, true);
    expect(out).toContain(neu.id);
    expect(out).not.toContain(ready.id);
    expect(suggestPieces(all.map(it0), map, NOW, true, 1)).toHaveLength(1);
  });
});

describe("links", () => {
  it("only https, with a title or the host name", () => {
    expect(cleanLink("Aufnahme", "https://open.spotify.com/track/1")).toEqual({ title: "Aufnahme", url: "https://open.spotify.com/track/1" });
    expect(cleanLink("", "https://youtube.com/watch?v=x")?.title).toBe("youtube.com");
    expect(cleanLink("x", "http://example.org")).toBeUndefined();
    expect(cleanLink("x", "javascript:alert(1)")).toBeUndefined();
    expect(cleanLink("x", "kein link")).toBeUndefined();
  });
});

describe("deleting sessions", () => {
  let db: UebeHubDB;
  beforeEach(async () => { db = new UebeHubDB(`test-${uuid()}`); await db.open(); });
  it("deleting an off-instrument session does not touch the exercise statistics", async () => {
    await db.exercises.add(ex({ id: "z", practiceCount: 3, lastPracticedAt: "2026-12-01T10:00:00.000Z" }));
    const off = ses({ kind: "offInstrument", entries: [{ exerciseId: "z", plannedMin: 0, actualMin: 0, done: true }] });
    await db.sessions.add(off);
    await deleteSession(db, off.id);
    expect(await db.exercises.get("z")).toMatchObject({ practiceCount: 3, lastPracticedAt: "2026-12-01T10:00:00.000Z" });
  });
  it("off-instrument sessions are not counted when other sessions are deleted", async () => {
    await db.exercises.add(ex({ id: "z", practiceCount: 2 }));
    const entries = [{ exerciseId: "z", plannedMin: 5, actualMin: 5, done: true }];
    const a = ses({ entries, endedAt: "2026-12-02T10:00:00.000Z" }), b = ses({ entries, endedAt: "2026-12-03T10:00:00.000Z" });
    const off = ses({ kind: "offInstrument", entries: [{ ...entries[0], plannedMin: 0 }] });
    await db.sessions.bulkAdd([a, b, off]);
    await deleteSession(db, a.id);
    expect(await db.exercises.get("z")).toMatchObject({ practiceCount: 1 });
  });
});

describe("share files", () => {
  it("never contain off-instrument sessions or simulations, but normal sessions", async () => {
    const { createBackupParts } = await import("../src/backup/export");
    const { readZip } = await import("../src/backup/zip");
    const db = new UebeHubDB(`test-${uuid()}`);
    await db.open();
    await db.sessions.bulkAdd([ses({ id: "play" }), ses({ id: "off", kind: "offInstrument" }), ses({ id: "sim", kind: "simulation", auditionId: "a" })]);
    const share = await createBackupParts(db, { share: { sourceIdsWithImages: [], includeSessions: true, resetStats: true, includeTemplates: true, annotationLayers: [] } });
    const data = JSON.parse(await (await readZip(share.parts[0].blob)).readText("data.json"));
    expect(data.sessions.map((s: { id: string }) => s.id)).toEqual(["play"]);
    const full = await createBackupParts(db);
    expect(JSON.parse(await (await readZip(full.parts[0].blob)).readText("data.json")).sessions).toHaveLength(3);
  });
});
