import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { UebeHubDB } from "../src/db/db";
import { deleteSession } from "../src/db/sessions";
import type { Category, Exercise, Session } from "../src/db/types";
import { uuid } from "../src/lib/id";
import {
  agoLabel, backupStatus, isoWeek, latestSession, minutesPerCategory, minutesPerDay, sessionsInWeek, staleExercises,
  startOfWeek, weekMinutes,
} from "../src/lib/stats";

const local = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h, 0, 0);
const sess = (when: Date, actualMin: number, entries: Session["entries"] = [], id = uuid()): Session => ({
  id, createdAt: "", updatedAt: "", startedAt: when.toISOString(), endedAt: new Date(when.getTime() + actualMin * 60000).toISOString(),
  plannedMin: actualMin, actualMin, entries,
});
const entry = (exerciseId: string, actualMin: number, done = true) => ({ exerciseId, plannedMin: actualMin, actualMin, done });

describe("weeks", () => {
  it("starts on Monday and computes ISO weeks", () => {
    expect(startOfWeek(local(2026, 12, 2))).toEqual(local(2026, 11, 30, 0)); // Wednesday -> Monday
    expect(startOfWeek(local(2026, 12, 6, 23))).toEqual(local(2026, 11, 30, 0)); // Sunday belongs to the same week
    expect(startOfWeek(local(2026, 11, 30, 0))).toEqual(local(2026, 11, 30, 0));
    expect(isoWeek(local(2026, 12, 2))).toBe(49);
    expect(isoWeek(local(2026, 1, 1))).toBe(1);
    expect(isoWeek(local(2021, 1, 3))).toBe(53);
  });

  it("sums minutes per week and per day with local-day bucketing", () => {
    const w = local(2026, 11, 30, 0);
    const list = [
      sess(local(2026, 11, 29, 23), 40), // previous week (Sunday)
      sess(local(2026, 11, 30, 0), 10), // Monday, midnight sharp
      sess(local(2026, 11, 30, 18), 20),
      sess(local(2026, 12, 2, 9), 45),
      sess(local(2026, 12, 6, 23), 30), // Sunday night, still this week
      sess(local(2026, 12, 7, 0), 99), // next week
    ];
    expect(sessionsInWeek(list, w)).toHaveLength(4);
    expect(weekMinutes(list, w)).toBe(105);
    expect(minutesPerDay(list, w).map((d) => d.minutes)).toEqual([30, 0, 45, 0, 0, 0, 30]);
    expect(minutesPerDay(list, w)[0].date).toEqual(w);
    expect(weekMinutes([], w)).toBe(0);
  });
});

describe("minutes per category", () => {
  const cat = (id: string, name: string): Category => ({ id, name, phase: "technique", color: `#${id}`, order: 0, archived: false, createdAt: "", updatedAt: "" });
  const exo = (id: string, categoryIds: string[]): Exercise => ({
    id, createdAt: "", updatedAt: "", title: id, categoryIds, pageRefs: [], difficulty: 3, durationMin: 5, tags: [], favorite: false, active: true, practiceCount: 0,
  });
  it("attributes entries to the main category, groups deleted exercises and sorts descending", () => {
    const cats = [cat("aaa", "Legato"), cat("bbb", "Dynamik")];
    const exs = [exo("e1", ["aaa", "bbb"]), exo("e2", ["bbb"])];
    const w = local(2026, 11, 30, 0);
    const list = [
      sess(local(2026, 12, 1), 20, [entry("e1", 5), entry("e2", 10), entry("gone", 3)]),
      sess(local(2026, 12, 2), 10, [entry("e1", 4), entry("e2", 0)]),
      sess(local(2026, 11, 20), 10, [entry("e2", 50)]), // other week
    ];
    expect(minutesPerCategory(list, exs, cats, w).map((r) => [r.name, r.minutes])).toEqual([["Dynamik", 10], ["Legato", 9], ["Gelöschte Übung", 3]]);
  });
});

describe("start page helpers", () => {
  const ex = (title: string, last?: string, active = true): Exercise => ({
    id: title, createdAt: "", updatedAt: "", title, categoryIds: [], pageRefs: [], difficulty: 3, durationMin: 5, tags: [], favorite: false,
    active, practiceCount: 0, lastPracticedAt: last,
  });
  it("lists the 5 stalest active exercises, never practised first", () => {
    const list = [ex("B", "2026-11-01T10:00:00Z"), ex("A", "2026-12-01T10:00:00Z"), ex("N2"), ex("N1"), ex("C", "2026-10-01T10:00:00Z"),
      ex("D", "2026-11-20T10:00:00Z"), ex("Inactive", undefined, false), ex("E", "2026-11-25T10:00:00Z")];
    expect(staleExercises(list).map((e) => e.title)).toEqual(["N1", "N2", "C", "B", "D"]);
    expect(staleExercises(list, 2)).toHaveLength(2);
  });
  it("finds the latest session", () => {
    const a = sess(local(2026, 12, 1), 5), b = sess(local(2026, 12, 2), 5);
    expect(latestSession([a, b])).toBe(b);
    expect(latestSession([])).toBeUndefined();
  });
  it("backup reminder after more than 14 days, or when never made but data exists", () => {
    const now = local(2026, 12, 2);
    expect(backupStatus(undefined, now, true)).toEqual({ due: true });
    expect(backupStatus(undefined, now, false)).toEqual({ due: false });
    expect(backupStatus(local(2026, 11, 18).toISOString(), now, true)).toMatchObject({ due: false, days: 14 });
    expect(backupStatus(local(2026, 11, 17).toISOString(), now, true)).toMatchObject({ due: true, days: 15 });
  });
  it("labels how long ago", () => {
    const now = local(2026, 12, 2, 10);
    expect(agoLabel(undefined, now)).toBe("noch nie");
    expect(agoLabel(local(2026, 12, 2, 8).toISOString(), now)).toBe("heute");
    expect(agoLabel(local(2026, 12, 1, 23).toISOString(), now)).toBe("gestern");
    expect(agoLabel(local(2026, 11, 27).toISOString(), now)).toBe("vor 5 Tagen");
  });
});

describe("deleteSession", () => {
  let db: UebeHubDB;
  beforeEach(async () => {
    db = new UebeHubDB(`test-${uuid()}`);
    await db.open();
  });
  it("removes the session and recomputes count and last date of its exercises", async () => {
    await db.exercises.add({
      id: "e1", createdAt: "", updatedAt: "", title: "E", categoryIds: [], pageRefs: [], difficulty: 3, durationMin: 5, tags: [],
      favorite: false, active: true, practiceCount: 3, lastPracticedAt: "x",
    });
    const s1 = sess(local(2026, 11, 1), 5, [entry("e1", 5)]);
    const s2 = sess(local(2026, 11, 2), 5, [entry("e1", 5)]);
    const s3 = sess(local(2026, 11, 3), 5, [entry("e1", 5)]);
    await db.sessions.bulkAdd([s1, s2, s3]);
    await deleteSession(db, s3.id);
    expect(await db.sessions.count()).toBe(2);
    expect(await db.exercises.get("e1")).toMatchObject({ practiceCount: 2, lastPracticedAt: s2.endedAt });
    await deleteSession(db, s1.id);
    await deleteSession(db, s2.id);
    const e = (await db.exercises.get("e1"))!;
    expect(e.practiceCount).toBe(0);
    expect(e.lastPracticedAt).toBeUndefined();
    await expect(deleteSession(db, "missing")).resolves.toBeUndefined();
  });
  it("ignores entries that were not done", async () => {
    await db.exercises.add({
      id: "e1", createdAt: "", updatedAt: "", title: "E", categoryIds: [], pageRefs: [], difficulty: 3, durationMin: 5, tags: [],
      favorite: false, active: true, practiceCount: 1, lastPracticedAt: "x",
    });
    const s = sess(local(2026, 11, 1), 5, [entry("e1", 2, false)]);
    await db.sessions.add(s);
    await deleteSession(db, s.id);
    expect((await db.exercises.get("e1"))!.practiceCount).toBe(1); // untouched
  });
});
