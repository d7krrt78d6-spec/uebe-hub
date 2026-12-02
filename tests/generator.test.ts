import { describe, expect, it } from "vitest";
import { BUDGET_TABLE, LENGTHS, apportion, phaseBudget, redistribute } from "../src/generator/budget";
import { changeDuration, insertExercise, moveItem, removeItem, toggleLock, totalMinutes } from "../src/generator/edit";
import { generateProgram, rerollProgram, swapCandidate } from "../src/generator";
import { placePauses } from "../src/generator/pauses";
import { Rng } from "../src/generator/prng";
import { favoriteFactor, minDuration, stalenessFactor, weightOf } from "../src/generator/select";
import type { Category, Exercise, Phase, Program, ProgramItem } from "../src/db/types";

const NOW = new Date("2026-12-02T12:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();

const PHASES: Phase[] = ["warmup", "technique", "repertoire", "cooldown"];
function cat(id: string, phase: Phase, archived = false): Category {
  return { id, name: id, phase, color: "#000", order: 0, archived, createdAt: "", updatedAt: "" };
}
let counter = 0;
function ex(cats: string[], o: Partial<Exercise> = {}): Exercise {
  counter++;
  return {
    id: `e${counter}`, createdAt: "", updatedAt: "", title: `Übung ${counter}`, categoryIds: cats, pageRefs: [], difficulty: 3,
    durationMin: 5, tags: [], favorite: false, active: true, practiceCount: 0, ...o,
  };
}

/** A realistic library: 1 warm-up, 8 technique, 2 repertoire and 1 cool-down category with several exercises each. */
function library() {
  counter = 0;
  const cats = [
    cat("w", "warmup"), ...["t1", "t2", "t3", "t4", "t5", "t6", "t7", "t8"].map((c) => cat(c, "technique")),
    cat("r1", "repertoire"), cat("r2", "repertoire"), cat("c", "cooldown"),
  ];
  const exs: Exercise[] = [];
  for (const c of cats) for (let i = 0; i < (c.phase === "technique" ? 4 : 3); i++) exs.push(ex([c.id], { durationMin: [3, 4, 5, 6][i % 4] }));
  return { cats, exs };
}

const exerciseItems = (p: Program) => p.items.filter((i): i is Extract<ProgramItem, { type: "exercise" }> => i.type === "exercise");
const phaseSeq = (p: Program) => exerciseItems(p).map((i) => PHASES.indexOf(i.phase));

function assertValid(p: Program, length: number) {
  expect(totalMinutes(p.items)).toBe(length);
  for (const i of p.items) {
    expect(Number.isInteger(i.durationMin)).toBe(true);
    expect(i.durationMin).toBeGreaterThanOrEqual(1);
  }
  const ids = exerciseItems(p).map((i) => i.exerciseId);
  expect(new Set(ids).size).toBe(ids.length);
  const seq = phaseSeq(p);
  expect([...seq].sort((a, b) => a - b)).toEqual(seq); // phases in order
  p.items.forEach((it, idx) => {
    if (it.type !== "pause") return;
    expect(idx).toBeGreaterThan(0);
    expect(idx).toBeLessThan(p.items.length - 1);
    expect(it.durationMin).toBeLessThanOrEqual(3);
    const prev = p.items[idx - 1], next = p.items[idx + 1];
    expect(prev.type).toBe("exercise");
    expect(next.type).toBe("exercise");
    expect((prev as { phase: Phase }).phase).not.toBe("warmup");
  });
}

describe("budget", () => {
  it("every table row sums to its length", () => {
    for (const l of LENGTHS) expect(Object.values(BUDGET_TABLE[l]).reduce((a, b) => a + b, 0)).toBe(l);
  });
  it("pauses off: pause minutes go proportionally to technique and repertoire, total unchanged", () => {
    for (const l of LENGTHS) {
      const b = phaseBudget(l, false);
      expect(Object.values(b).reduce((a, c) => a + c, 0)).toBe(l);
      expect(b.warmup).toBe(BUDGET_TABLE[l].warmup);
      expect(b.technique).toBeGreaterThan(BUDGET_TABLE[l].technique);
    }
  });
  it("apportions with exact integer sums", () => {
    expect(apportion(7, { a: 1, b: 1, c: 1 })).toEqual({ a: 3, b: 2, c: 2 });
    expect(Object.values(apportion(13, { a: 5, b: 3, c: 9 })).reduce((x, y) => x + y, 0)).toBe(13);
  });
  it("redistributes minutes of empty phases", () => {
    const b = redistribute(phaseBudget(30, true), new Set<Phase>(["cooldown"]));
    expect(b.cooldown).toBe(0);
    expect(Object.values(b).reduce((a, c) => a + c, 0)).toBe(27);
  });
});

describe("pauses", () => {
  const items = (d: number[], phases: Phase[]) => d.map((durationMin, i) => ({ durationMin, phase: phases[i] }));
  it("never places pauses at the start, end, or in/after the warm-up", () => {
    const it = items([5, 6, 6, 6, 6, 6, 6], ["warmup", "technique", "technique", "technique", "repertoire", "repertoire", "cooldown"]);
    const { pauses, absorbed } = placePauses(it, 5);
    expect(absorbed).toBe(5);
    for (const p of pauses) {
      expect(p.afterIndex).toBeGreaterThanOrEqual(1);
      expect(p.afterIndex).toBeLessThanOrEqual(it.length - 2);
      expect(p.durationMin).toBeGreaterThanOrEqual(1);
      expect(p.durationMin).toBeLessThanOrEqual(3);
    }
    expect(new Set(pauses.map((p) => p.afterIndex)).size).toBe(pauses.length);
  });
  it("absorbs less when there is no room and reports it", () => {
    expect(placePauses(items([5, 5], ["warmup", "technique"]), 3)).toEqual({ pauses: [], absorbed: 0 });
    const r = placePauses(items([5, 5, 5], ["technique", "technique", "technique"]), 12);
    expect(r.absorbed).toBeLessThan(12);
    expect(r.pauses.reduce((a, p) => a + p.durationMin, 0)).toBe(r.absorbed);
  });
});

describe("generator invariants", () => {
  it("sums exactly to the length for all lengths, with/without pauses, many seeds", () => {
    const { cats, exs } = library();
    for (const l of LENGTHS) for (const pausesEnabled of [true, false]) {
      for (let seed = 1; seed <= 150; seed++) {
        const p = generateProgram({ lengthMin: l, focusCategoryIds: [], pausesEnabled }, exs, cats, NOW, seed);
        assertValid(p, l);
        expect(p.items.some((i) => i.type === "pause")).toBe(pausesEnabled);
      }
    }
  });

  it("holds with very few exercises, odd durations and missing phases", () => {
    counter = 0;
    const cats = [cat("w", "warmup"), cat("t", "technique"), cat("r", "repertoire"), cat("c", "cooldown")];
    const libs: Exercise[][] = [
      [ex(["t"])],
      [ex(["t"], { durationMin: 1 })],
      [ex(["t"], { durationMin: 30 }), ex(["r"], { durationMin: 40 })],
      [ex(["w"]), ex(["c"], { durationMin: 20 })],
      [ex(["t"]), ex(["t"]), ex(["r"], { durationMin: 7, minDurationMin: 7 })],
    ];
    for (const lib of libs) for (const l of LENGTHS) for (const pausesEnabled of [true, false]) {
      for (let seed = 1; seed <= 60; seed++) {
        assertValid(generateProgram({ lengthMin: l, focusCategoryIds: [], pausesEnabled }, lib, cats, NOW, seed), l);
      }
    }
  });

  it("warns about phases without exercises and still fills the time", () => {
    const { cats, exs } = library();
    const noCooldown = exs.filter((e) => e.categoryIds[0] !== "c");
    const p = generateProgram({ lengthMin: 45, focusCategoryIds: [], pausesEnabled: true }, noCooldown, cats, NOW, 7);
    expect(p.warnings).toContain("Keine Übungen für Cool-down vorhanden.");
    expect(exerciseItems(p).some((i) => i.phase === "cooldown")).toBe(false);
    assertValid(p, 45);
  });

  it("returns an empty program with a hint when there are no exercises", () => {
    const p = generateProgram({ lengthMin: 30, focusCategoryIds: [], pausesEnabled: true }, [], [cat("t", "technique")], NOW, 1);
    expect(p.items).toEqual([]);
    expect(p.warnings?.join(" ")).toMatch(/Keine aktiven Übungen/);
  });

  it("ignores inactive exercises and exercises of archived categories", () => {
    const { cats, exs } = library();
    exs.forEach((e) => { if (e.categoryIds[0] === "t1") e.active = false; });
    cats.find((c) => c.id === "t2")!.archived = true;
    for (let seed = 1; seed <= 80; seed++) {
      const p = generateProgram({ lengthMin: 60, focusCategoryIds: [], pausesEnabled: true }, exs, cats, NOW, seed);
      for (const i of exerciseItems(p)) {
        const e = exs.find((x) => x.id === i.exerciseId)!;
        expect(["t1", "t2"]).not.toContain(e.categoryIds[0]);
      }
    }
  });

  it("is reproducible for the same seed and differs between seeds", () => {
    const { cats, exs } = library();
    const gen = (seed: number) => generateProgram({ lengthMin: 60, focusCategoryIds: [], pausesEnabled: true }, exs, cats, NOW, seed).items;
    expect(gen(42)).toEqual(gen(42));
    expect(JSON.stringify(gen(1))).not.toEqual(JSON.stringify(gen(2)));
  });

  it("shortens the last exercise down to its minimum before moving on", () => {
    counter = 0;
    const cats = [cat("t", "technique")];
    const lib = [ex(["t"], { durationMin: 10, minDurationMin: 3 }), ex(["t"], { durationMin: 10, minDurationMin: 3 })];
    expect(minDuration(lib[0])).toBe(3);
    const p = generateProgram({ lengthMin: 30, focusCategoryIds: [], pausesEnabled: false }, lib, cats, NOW, 3);
    assertValid(p, 30);
  });
});

describe("weighting", () => {
  it("combines focus, staleness and favourite factors as specified", () => {
    const ctx = { focusCategoryIds: new Set(["a"]), now: NOW };
    expect(stalenessFactor(ex(["x"]), ctx)).toBeCloseTo(3); // never practised
    expect(stalenessFactor(ex(["x"], { lastPracticedAt: daysAgo(0) }), ctx)).toBeCloseTo(1);
    expect(stalenessFactor(ex(["x"], { lastPracticedAt: daysAgo(7) }), ctx)).toBeCloseTo(2);
    expect(stalenessFactor(ex(["x"], { lastPracticedAt: daysAgo(100) }), ctx)).toBeCloseTo(3);
    expect(favoriteFactor(ex(["x"], { favorite: true }), ctx)).toBe(1.3);
    expect(weightOf(ex(["a"], { favorite: true, lastPracticedAt: daysAgo(7) }), ctx)).toBeCloseTo(4 * 2 * 1.3);
  });
});

describe("statistics", () => {
  const techShare = (p: Program, exs: Exercise[], catId: string) => {
    const tech = exerciseItems(p).filter((i) => i.phase === "technique");
    const all = tech.reduce((a, i) => a + i.durationMin, 0);
    const mine = tech.filter((i) => exs.find((e) => e.id === i.exerciseId)!.categoryIds[0] === catId).reduce((a, i) => a + i.durationMin, 0);
    return mine / all;
  };

  it("focus categories take a clearly larger share of technique time", () => {
    const { cats, exs } = library();
    let withFocus = 0, without = 0;
    const N = 200;
    for (let seed = 1; seed <= N; seed++) {
      withFocus += techShare(generateProgram({ lengthMin: 60, focusCategoryIds: ["t3"], pausesEnabled: true }, exs, cats, NOW, seed), exs, "t3");
      without += techShare(generateProgram({ lengthMin: 60, focusCategoryIds: [], pausesEnabled: true }, exs, cats, NOW, seed), exs, "t3");
    }
    expect(withFocus / N).toBeGreaterThan(0.45);
    expect(without / N).toBeLessThan(0.25);
  });

  it("mixes categories in the technique phase when there is no focus", () => {
    const { cats, exs } = library();
    for (let seed = 1; seed <= 100; seed++) {
      const p = generateProgram({ lengthMin: 60, focusCategoryIds: [], pausesEnabled: true }, exs, cats, NOW, seed);
      const mains = exerciseItems(p).filter((i) => i.phase === "technique").map((i) => exs.find((e) => e.id === i.exerciseId)!.categoryIds[0]);
      expect(mains.length).toBeGreaterThanOrEqual(3);
      expect(new Set(mains).size).toBe(mains.length); // 8 categories available, so no repeats
    }
  });

  it("prefers exercises that were not practised for a long time", () => {
    counter = 0;
    const cats = [cat("t", "technique")];
    const stale = Array.from({ length: 6 }, () => ex(["t"], { lastPracticedAt: daysAgo(30) }));
    const fresh = Array.from({ length: 6 }, () => ex(["t"], { lastPracticedAt: daysAgo(0) }));
    const lib = [...stale, ...fresh];
    const freshIds = new Set(fresh.map((e) => e.id));
    let nStale = 0, nFresh = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const p = generateProgram({ lengthMin: 30, focusCategoryIds: [], pausesEnabled: false }, lib, cats, NOW, seed);
      for (const i of exerciseItems(p)) (freshIds.has(i.exerciseId) ? nFresh++ : nStale++);
    }
    expect(nStale).toBeGreaterThan(nFresh * 1.4);
  });
});

describe("locking, swapping and editing", () => {
  it("keeps locked items (with duration) when re-rolling and keeps the total", () => {
    const { cats, exs } = library();
    for (let seed = 1; seed <= 60; seed++) {
      let p = generateProgram({ lengthMin: 60, focusCategoryIds: [], pausesEnabled: true }, exs, cats, NOW, seed);
      const idx = p.items.findIndex((i) => i.type === "exercise" && i.phase === "technique");
      const lockedItem = { ...(p.items[idx] as Extract<ProgramItem, { type: "exercise" }>), durationMin: 7 };
      p = { ...p, items: p.items.map((i, k) => (k === idx ? { ...lockedItem, locked: true } : i)) };
      const r = rerollProgram(p, exs, cats, NOW, seed + 1000);
      expect(r.items.filter((i) => i.type === "exercise" && i.locked)).toEqual([lockedItem].map((l) => ({ ...l, locked: true })));
      assertValid(r, 60);
      expect(r.id).toBe(p.id);
    }
  });

  it("re-roll never duplicates a locked exercise and keeps the sum when much is locked", () => {
    const { cats, exs } = library();
    let p = generateProgram({ lengthMin: 30, focusCategoryIds: [], pausesEnabled: true }, exs, cats, NOW, 5);
    p = { ...p, items: p.items.map((i) => (i.type === "exercise" ? { ...i, locked: true } : i)) };
    const r = rerollProgram(p, exs, cats, NOW, 9);
    expect(exerciseItems(r).map((i) => i.exerciseId).sort()).toEqual(exerciseItems(p).map((i) => i.exerciseId).sort());
  });

  it("swap suggests another exercise of the same category that is not in the program", () => {
    const { cats, exs } = library();
    const p = generateProgram({ lengthMin: 60, focusCategoryIds: [], pausesEnabled: true }, exs, cats, NOW, 11);
    const idx = p.items.findIndex((i) => i.type === "exercise" && i.phase === "technique");
    const cur = exs.find((e) => e.id === (p.items[idx] as { exerciseId: string }).exerciseId)!;
    const inProg = new Set(exerciseItems(p).map((i) => i.exerciseId));
    for (let seed = 1; seed <= 30; seed++) {
      const s = swapCandidate(p, idx, exs, cats, NOW, seed)!;
      expect(s.categoryIds[0]).toBe(cur.categoryIds[0]);
      expect(inProg.has(s.id)).toBe(false);
    }
    expect(swapCandidate(p, p.items.findIndex((i) => i.type === "pause"), exs, cats, NOW, 1)).toBeUndefined();
  });

  it("edit helpers behave", () => {
    const { cats, exs } = library();
    const p = generateProgram({ lengthMin: 30, focusCategoryIds: [], pausesEnabled: true }, exs, cats, NOW, 3);
    const t = totalMinutes(p.items);
    expect(totalMinutes(changeDuration(p.items, 0, 1))).toBe(t + 1);
    expect(changeDuration([{ type: "pause", durationMin: 1 }], 0, -5)[0].durationMin).toBe(1);
    expect(removeItem(p.items, 0)).toHaveLength(p.items.length - 1);
    expect(moveItem(p.items, 0, 2)[2]).toEqual(p.items[0]);
    expect(moveItem(p.items, 0, 99)).toEqual(p.items);
    const ex0 = p.items.findIndex((i) => i.type === "exercise");
    expect((toggleLock(p.items, ex0)[ex0] as { locked: boolean }).locked).toBe(true);
    const extra = exs.find((e) => e.categoryIds[0] === "r1" && !p.items.some((i) => i.type === "exercise" && i.exerciseId === e.id))!;
    const ins = insertExercise(p.items, extra, cats);
    const seq = ins.filter((i) => i.type === "exercise").map((i) => PHASES.indexOf((i as { phase: Phase }).phase));
    expect([...seq].sort((a, b) => a - b)).toEqual(seq);
  });

  it("Rng is deterministic and weighted() respects weights", () => {
    const a = new Rng(5), b = new Rng(5);
    expect([a.next(), a.next()]).toEqual([b.next(), b.next()]);
    const r = new Rng(1);
    let heavy = 0;
    for (let i = 0; i < 2000; i++) if (r.weighted(["x", "y"], (v) => (v === "x" ? 9 : 1)) === "x") heavy++;
    expect(heavy / 2000).toBeGreaterThan(0.85);
    expect(r.weighted([], () => 1)).toBeUndefined();
  });
});
