import { describe, expect, it } from "vitest";
import { BUDGET_RULES, BUDGET_TABLE, LENGTHS, LENGTH_MAX, LENGTH_MIN, LENGTH_STEP, apportion, budget } from "../src/generator/budget";
import { generateProgram } from "../src/generator";
import { placePauses } from "../src/generator/pauses";
import { totalMinutes } from "../src/generator/edit";
import type { Category, Exercise, Phase, ProgramItem } from "../src/db/types";

const PHASES: Phase[] = ["warmup", "technique", "repertoire", "cooldown"];
const lengths = Array.from({ length: (LENGTH_MAX - LENGTH_MIN) / LENGTH_STEP + 1 }, (_, i) => LENGTH_MIN + i * LENGTH_STEP);
const subsets: Phase[][] = Array.from({ length: 15 }, (_, i) => PHASES.filter((_, b) => ((i + 1) >> b) & 1));
const sum = (b: ReturnType<typeof budget>) => Object.values(b.phases).reduce((a, c) => a + c, 0) + b.pause;

describe("budget()", () => {
  it("covers 10 to 180 minutes in steps of 5", () => {
    expect(lengths[0]).toBe(10);
    expect(lengths.at(-1)).toBe(180);
    expect(lengths).toHaveLength(35);
  });

  it("sums exactly to the length for every length, every phase combination, pauses on and off", () => {
    for (const L of lengths) for (const phases of subsets) for (const pauses of [true, false]) {
      const b = budget(L, phases, pauses);
      expect(sum(b), `${L} ${phases} ${pauses}`).toBe(L);
      for (const v of [...Object.values(b.phases), b.pause]) {
        expect(Number.isInteger(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(0);
      }
      for (const p of PHASES) if (!phases.includes(p)) expect(b.phases[p]).toBe(0);
      if (!pauses) expect(b.pause).toBe(0);
    }
  });

  it("regression: 30/45/60/90 with all phases give exactly the v1 table", () => {
    for (const L of LENGTHS) {
      const row = BUDGET_TABLE[L];
      expect(budget(L)).toEqual({
        phases: { warmup: row.warmup, technique: row.technique, repertoire: row.repertoire, cooldown: row.cooldown },
        pause: row.pause, longPause: 0,
      });
    }
  });

  it("regression: 30/45/60/90 without pauses give the v1 values (pause time proportional to technique and repertoire)", () => {
    for (const L of LENGTHS) {
      const row = BUDGET_TABLE[L];
      const extra = apportion(row.pause, { technique: row.technique, repertoire: row.repertoire });
      expect(budget(L, PHASES, false).phases).toEqual({
        warmup: row.warmup, technique: row.technique + extra.technique, repertoire: row.repertoire + extra.repertoire, cooldown: row.cooldown,
      });
    }
  });

  it("interpolates between the support points", () => {
    const b = budget(75);
    expect(b.phases).toMatchObject({ warmup: 9, technique: 33 }); // midpoints; the half minutes (repertoire 19.5, cool-down 3.5) go by largest remainder
    expect(b.pause).toBe(10);
    expect(sum(b)).toBe(75);
    // monotonic: more time never means less technique
    let last = -1;
    for (const L of lengths.filter((x) => x >= 30 && x <= 90)) {
      const t = budget(L).phases.technique;
      expect(t).toBeGreaterThanOrEqual(last);
      last = t;
    }
  });

  it("below 30 minutes: at least 3 min warm-up and 1 min cool-down, no pauses below 20", () => {
    for (const L of [10, 15]) {
      const b = budget(L);
      expect(b.pause).toBe(0);
      expect(b.phases.warmup).toBeGreaterThanOrEqual(BUDGET_RULES.warmupMin);
      expect(b.phases.cooldown).toBeGreaterThanOrEqual(BUDGET_RULES.cooldownMin);
      expect(b.phases.technique).toBeGreaterThan(0);
    }
    expect(budget(20).pause).toBeGreaterThan(0);
    expect(budget(25).pause).toBeGreaterThan(0);
  });

  it("above 90 minutes: warm-up at most 15, cool-down at most 5; a long 5 minute pause from 120", () => {
    for (const L of lengths.filter((x) => x > 90)) {
      const b = budget(L);
      expect(b.phases.warmup).toBeLessThanOrEqual(BUDGET_RULES.warmupMax);
      expect(b.phases.cooldown).toBeLessThanOrEqual(BUDGET_RULES.cooldownMax);
      expect(b.longPause).toBe(L >= 120 ? 5 : 0);
      if (L >= 120) expect(b.pause).toBeGreaterThanOrEqual(5);
    }
    expect(budget(180).phases.warmup).toBe(15);
    expect(budget(180).phases.cooldown).toBe(5);
    expect(budget(180, PHASES, false).longPause).toBe(0);
  });

  it("deselected phases give their time to the active ones; caps still apply", () => {
    const b = budget(45, ["warmup", "technique"]);
    expect(b.phases.repertoire).toBe(0);
    expect(b.phases.cooldown).toBe(0);
    expect(b.phases.warmup).toBeLessThanOrEqual(BUDGET_RULES.warmupMax);
    expect(b.phases.technique).toBeGreaterThan(BUDGET_TABLE[45].technique);
    // a single active phase takes everything (cap ignored when there is nobody else)
    expect(budget(30, ["cooldown"], false).phases).toEqual({ warmup: 0, technique: 0, repertoire: 0, cooldown: 30 });
    // warm-up capped at 15 when technique is active
    expect(budget(90, ["warmup", "technique"], false).phases.warmup).toBeLessThanOrEqual(15);
  });

  it("refuses an empty phase selection", () => {
    expect(() => budget(30, [])).toThrow(/Phase/);
  });
});

describe("long pause placement", () => {
  it("puts the long pause near the middle and keeps the other pauses between 1 and 3 minutes", () => {
    const items = Array.from({ length: 24 }, (_, i) => ({ durationMin: 6, phase: (i === 0 ? "warmup" : "technique") as Phase }));
    const r = placePauses(items, 30, 5);
    const long = r.pauses.filter((p) => p.durationMin === 5);
    expect(long).toHaveLength(1);
    expect(Math.abs(long[0].afterIndex - 11)).toBeLessThanOrEqual(1); // ~half of 24 exercises
    for (const p of r.pauses.filter((x) => x !== long[0])) expect(p.durationMin).toBeLessThanOrEqual(3);
    expect(r.pauses.reduce((a, p) => a + p.durationMin, 0)).toBe(r.absorbed);
    expect(r.absorbed).toBe(30);
  });
});

// --- generator integration -------------------------------------------------------------------------------------
const NOW = new Date("2026-12-02T12:00:00Z");
function cat(id: string, phase: Phase): Category {
  return { id, name: id, phase, color: "#000", order: 0, archived: false, createdAt: "", updatedAt: "" };
}
let counter = 0;
function ex(c: string, o: Partial<Exercise> = {}): Exercise {
  counter++;
  return { id: `e${counter}`, createdAt: "", updatedAt: "", title: `Ü${counter}`, categoryIds: [c], pageRefs: [], difficulty: 3, durationMin: 5, tags: [], favorite: false, active: true, practiceCount: 0, ...o };
}
function library() {
  counter = 0;
  const cats = [cat("w", "warmup"), ...["t1", "t2", "t3", "t4", "t5", "t6"].map((c) => cat(c, "technique")), cat("r1", "repertoire"), cat("r2", "repertoire"), cat("c", "cooldown")];
  const exs: Exercise[] = [];
  for (const c of cats) for (let i = 0; i < (c.phase === "technique" ? 6 : 4); i++) exs.push(ex(c.id, { durationMin: [3, 4, 5, 6][i % 4] }));
  return { cats, exs };
}
const exerciseItems = (items: ProgramItem[]) => items.filter((i): i is Extract<ProgramItem, { type: "exercise" }> => i.type === "exercise");

describe("generator with free length and phases", () => {
  it("sum equals the length for every length 10-180 and every phase combination (many seeds, pauses on/off)", () => {
    const { cats, exs } = library();
    for (const L of lengths) for (const phases of subsets) {
      for (const pausesEnabled of [true, false]) {
        for (const seed of [1, 2, 3]) {
          const p = generateProgram({ lengthMin: L, focusCategoryIds: [], pausesEnabled, phases }, exs, cats, NOW, seed * 977 + L);
          expect(totalMinutes(p.items), `${L} ${phases} ${pausesEnabled} ${seed}`).toBe(L);
          expect(p.phases).toEqual(phases);
          // deselected phases never appear
          for (const it of exerciseItems(p.items)) expect(phases).toContain(it.phase);
          const ids = exerciseItems(p.items).map((i) => i.exerciseId);
          expect(new Set(ids).size).toBe(ids.length);
        }
      }
    }
  }, 60_000); // thousands of programs: close to the default 5 s under load

  it("holds with a tiny library too (1-3 exercises, odd phases)", () => {
    counter = 0;
    const cats = [cat("w", "warmup"), cat("t", "technique"), cat("r", "repertoire"), cat("c", "cooldown")];
    const libs: Exercise[][] = [[ex("t")], [ex("w"), ex("c", { durationMin: 20 })], [ex("t", { durationMin: 1 }), ex("r", { durationMin: 40 })]];
    for (const lib of libs) for (const L of lengths) for (const phases of subsets) {
      const p = generateProgram({ lengthMin: L, focusCategoryIds: [], pausesEnabled: true, phases }, lib, cats, NOW, L);
      const active = lib.filter((e) => phases.includes(e.categoryIds[0] === "w" ? "warmup" : e.categoryIds[0] === "t" ? "technique" : e.categoryIds[0] === "r" ? "repertoire" : "cooldown"));
      if (active.length) expect(totalMinutes(p.items)).toBe(L);
    }
  });

  it("under 20 minutes there are no pauses; from 120 there is a longer pause roughly in the middle", () => {
    const { cats, exs } = library();
    for (const L of [10, 15]) {
      for (let seed = 1; seed <= 20; seed++) {
        const p = generateProgram({ lengthMin: L, focusCategoryIds: [], pausesEnabled: true }, exs, cats, NOW, seed);
        expect(p.items.some((i) => i.type === "pause")).toBe(false);
      }
    }
    let found = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const p = generateProgram({ lengthMin: 150, focusCategoryIds: [], pausesEnabled: true }, exs, cats, NOW, seed);
      const longIdx = p.items.findIndex((i) => i.type === "pause" && i.durationMin === 5);
      if (longIdx < 0) continue;
      found++;
      const before = totalMinutes(p.items.slice(0, longIdx));
      expect(before / 150).toBeGreaterThan(0.3);
      expect(before / 150).toBeLessThan(0.7);
    }
    expect(found).toBeGreaterThan(25);
  });

  it("the 'Einspielen' preset (warm-up + technique) yields only those phases", () => {
    const { cats, exs } = library();
    const p = generateProgram({ lengthMin: 15, focusCategoryIds: [], pausesEnabled: true, phases: ["warmup", "technique"] }, exs, cats, NOW, 5);
    expect(new Set(exerciseItems(p.items).map((i) => i.phase))).toEqual(new Set(["warmup", "technique"]));
    expect(totalMinutes(p.items)).toBe(15);
  });

  it("v1 behaviour is unchanged for the quick lengths (same totals, phases default to all four)", () => {
    const { cats, exs } = library();
    for (const L of LENGTHS) {
      const p = generateProgram({ lengthMin: L, focusCategoryIds: [], pausesEnabled: true }, exs, cats, NOW, 11);
      expect(totalMinutes(p.items)).toBe(L);
      expect(p.phases).toEqual(PHASES);
    }
  });
});
