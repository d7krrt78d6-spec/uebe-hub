import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_NAMES, LEVELS, LEVEL_COLOR, levelName, levelOf, progress, sortedIndices, summaryText, warningText, warnings } from "../src/auditions/readiness";
import { UebeHubDB } from "../src/db/db";
import { exercisesInAuditions, createAudition, updateAudition, setReadiness } from "../src/db/auditions";
import { createExercise, emptyDraft } from "../src/db/exercises";
import { loadSettings, saveSettings } from "../src/db/settings";
import type { AuditionItem, Exercise } from "../src/db/types";
import { uuid } from "../src/lib/id";

const NOW = new Date(2026, 11, 10, 12);
const dayAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();
const ex = (id: string, o: Partial<Exercise> = {}): Exercise => ({
  id, createdAt: "", updatedAt: "", title: id, categoryIds: [], pageRefs: [{ pageId: "p" }], difficulty: 3, durationMin: 5, tags: [], favorite: false,
  active: true, practiceCount: 0, lastPracticedAt: dayAgo(1), ...o,
});
const item = (exerciseId: string): AuditionItem => ({ exerciseId, kind: "excerpt" });
const map = (list: Exercise[]) => new Map(list.map((e) => [e.id, e]));

describe("readiness levels", () => {
  it("four levels, an exercise without a level counts as new, names can be replaced", () => {
    expect(LEVELS).toEqual(["new", "shaky", "solid", "ready"]);
    expect(levelOf(undefined)).toBe("new");
    expect(levelOf(ex("a"))).toBe("new");
    expect(levelOf(ex("a", { readiness: "solid" }))).toBe("solid");
    expect(levelName("ready")).toBe("Probespielreif");
    expect(levelName("shaky", ["a", "Wackelig", "c", "d"])).toBe("Wackelig");
    expect(DEFAULT_NAMES).toHaveLength(4);
    expect(new Set(Object.values(LEVEL_COLOR)).size).toBe(4);
  });
});

describe("progress", () => {
  it("counts the levels and 'x of y ready'", () => {
    const list = [ex("a", { readiness: "ready" }), ex("b", { readiness: "ready" }), ex("c", { readiness: "solid" }), ex("d"), ex("e", { readiness: "shaky" })];
    const items = list.map((e) => item(e.id));
    const p = progress(items, map(list));
    expect(p).toEqual({ total: 5, ready: 2, counts: { new: 1, shaky: 1, solid: 1, ready: 2 } });
    expect(summaryText({ items }, p)).toBe("2 von 5 probespielreif");
    expect(progress([item("gone")], map([])).counts.new).toBe(1); // a deleted exercise does not crash
  });
});

describe("warnings", () => {
  it("no music, not played for more than 7 days, still new with less than 14 days left", () => {
    expect(warnings(ex("a"), 30, NOW)).toEqual([]);
    expect(warnings(ex("a", { pageRefs: [] }), 30, NOW)).toEqual([{ kind: "noMusic" }]);
    expect(warnings(ex("a", { lastPracticedAt: dayAgo(7) }), 30, NOW)).toEqual([]); // exactly 7 days is fine
    expect(warnings(ex("a", { lastPracticedAt: dayAgo(8) }), 30, NOW)).toEqual([{ kind: "notPlayed", days: 8 }]);
    expect(warnings(ex("a", { lastPracticedAt: undefined, readiness: "solid" }), 30, NOW)).toEqual([{ kind: "notPlayed", days: null }]);
    expect(warnings(ex("a"), 14, NOW)).toEqual([]);
    expect(warnings(ex("a"), 13, NOW)).toEqual([{ kind: "stillNew", daysLeft: 13 }]);
    expect(warnings(ex("a", { readiness: "shaky" }), 3, NOW)).toEqual([]);
    expect(warnings(undefined, 5, NOW)).toEqual([{ kind: "missing" }]);
  });
  it("combines warnings and gives none once the audition has passed", () => {
    const w = warnings(ex("a", { pageRefs: [], lastPracticedAt: dayAgo(20) }), 5, NOW);
    expect(w.map((x) => x.kind)).toEqual(["noMusic", "notPlayed", "stillNew"]);
    expect(warnings(ex("a", { pageRefs: [] }), -1, NOW)).toEqual([]);
    expect(w.map(warningText)).toEqual(["Noten fehlen", "seit 20 Tagen nicht gespielt", "noch „neu“, nur noch 5 Tage"]);
    expect(warningText({ kind: "stillNew", daysLeft: 1 })).toContain("1 Tag");
  });
});

describe("sorting the overview", () => {
  const list = [
    ex("a", { readiness: "ready", lastPracticedAt: dayAgo(1) }),
    ex("b", { readiness: "new", lastPracticedAt: dayAgo(10) }),
    ex("c", { readiness: "solid", lastPracticedAt: undefined }),
    ex("d", { readiness: "shaky", lastPracticedAt: dayAgo(3) }),
  ];
  const items = list.map((e) => item(e.id));
  const order = (key: "order" | "level" | "lastPlayed") => sortedIndices(items, map(list), key, NOW).map((i) => list[i].id);
  it("by invitation order, weakest first, and longest ago first", () => {
    expect(order("order")).toEqual(["a", "b", "c", "d"]);
    expect(order("level")).toEqual(["b", "d", "c", "a"]);
    expect(order("lastPlayed")).toEqual(["c", "b", "d", "a"]); // never played first
  });
});

describe("database", () => {
  let db: UebeHubDB;
  beforeEach(async () => {
    db = new UebeHubDB(`test-${uuid()}`);
    await db.open();
  });

  it("sets and clears the level with a date, globally per exercise", async () => {
    const e = await createExercise(db, { ...emptyDraft(), title: "E", categoryIds: ["c"] });
    await setReadiness(db, e.id, "shaky");
    const a = (await db.exercises.get(e.id))!;
    expect(a.readiness).toBe("shaky");
    expect(a.readinessUpdatedAt).toBeTruthy();
    await setReadiness(db, e.id, undefined);
    expect((await db.exercises.get(e.id))!.readiness).toBeUndefined();
  });

  it("level names are stored in the settings and old settings get the defaults", async () => {
    const s = await loadSettings(db);
    expect(s.readinessNames).toEqual(["Neu", "Unsicher", "Sicher", "Probespielreif"]);
    await saveSettings(db, { readinessNames: ["N", "U", "S", "P"] });
    expect((await loadSettings(db)).readinessNames).toEqual(["N", "U", "S", "P"]);
  });

  it("knows which exercises belong to a planned audition", async () => {
    const x = await createExercise(db, { ...emptyDraft(), title: "X", categoryIds: ["c"] });
    const y = await createExercise(db, { ...emptyDraft(), title: "Y", categoryIds: ["c"] });
    const a = await createAudition(db, { orchestra: "A", date: "2027-01-01" });
    const b = await createAudition(db, { orchestra: "B", date: "2026-01-01" });
    await updateAudition(db, a.id, { items: [item(x.id)] });
    await updateAudition(db, b.id, { items: [item(y.id)], status: "done" });
    expect([...(await exercisesInAuditions(db))]).toEqual([x.id]);
  });
});
