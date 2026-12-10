import { describe, expect, it } from "vitest";
import { generateProgram, rerollProgram, swapCandidate } from "../src/generator";
import { AUDITION_RULES, bundleByInstrument, pieceWeight, planFor, repertoireBoost, todayLength } from "../src/generator/audition";
import { totalMinutes } from "../src/generator/edit";
import type { Audition, Category, Exercise, Phase, Program, ProgramItem } from "../src/db/types";

const NOW = new Date("2026-12-02T12:00:00");
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const inDays = (n: number, base = NOW) => iso(new Date(base.getTime() + n * 86_400_000));
const agoIso = (n: number, base = NOW) => new Date(base.getTime() - n * 86_400_000).toISOString();

const cat = (id: string, phase: Phase): Category => ({ id, name: id, phase, color: "#000", order: 0, archived: false, createdAt: "", updatedAt: "" });
let n = 0;
const ex = (cats: string[], o: Partial<Exercise> = {}): Exercise => ({
  id: `e${++n}`, createdAt: "", updatedAt: "", title: `Übung ${n}`, categoryIds: cats, pageRefs: [], difficulty: 3,
  durationMin: 5, tags: [], favorite: false, active: true, practiceCount: 0, ...o,
});
const aud = (date: string, items: Audition["items"], o: Partial<Audition> = {}): Audition => ({
  id: `a${++n}`, createdAt: "", updatedAt: "", orchestra: "Test", date, status: "planned", items,
  dailyPlayLimitMin: 180, dailyOffInstrumentLimitMin: 120, ...o,
});
const items = (p: Program) => p.items.filter((i): i is Extract<ProgramItem, { type: "exercise" }> => i.type === "exercise");

function world() {
  n = 0;
  const cats = [cat("w", "warmup"), cat("t1", "technique"), cat("t2", "technique"), cat("t3", "technique"), cat("r", "repertoire"), cat("c", "cooldown")];
  const exs: Exercise[] = [];
  for (const c of ["w", "t1", "t2", "t3", "c"]) for (let i = 0; i < 3; i++) exs.push(ex([c]));
  // other repertoire that is NOT in an audition
  for (let i = 0; i < 4; i++) exs.push(ex(["r"], { title: `Fremd ${i}` }));
  const pieces: Exercise[] = [];
  for (let i = 0; i < 12; i++) pieces.push(ex(["r"], { title: `Stelle ${i}`, durationMin: 4, readiness: (["new", "shaky", "solid", "ready"] as const)[i % 4] }));
  exs.push(...pieces);
  return { cats, exs, pieces };
}

describe("plan", () => {
  it("is undefined without an audition in the next 8 weeks; ignores past, done and far ones", () => {
    const { pieces } = world();
    const it0 = pieces.map((p) => ({ exerciseId: p.id, kind: "excerpt" as const }));
    expect(planFor([], NOW)).toBeUndefined();
    expect(planFor([aud(inDays(-1), it0), aud(inDays(10), it0, { status: "done" }), aud(inDays(60), it0)], NOW)).toBeUndefined();
    expect(planFor([aud(inDays(56), it0)], NOW)?.mode).toBe("normal");
  });
  it("modes: audition day, taper day, normal", () => {
    const it0 = [{ exerciseId: "x", kind: "excerpt" as const }];
    expect(planFor([aud(inDays(0), it0)], NOW)?.mode).toBe("auditionDay");
    expect(planFor([aud(inDays(1), it0)], NOW)?.mode).toBe("taper");
    expect(planFor([aud(inDays(2), it0)], NOW)?.mode).toBe("normal");
  });
  it("unites auditions: required wins, nearest date, first instrument", () => {
    const p = planFor([
      aud(inDays(14), [{ exerciseId: "x", kind: "excerpt", instrument: "Piccolo" }]),
      aud(inDays(28), [{ exerciseId: "x", kind: "required" }, { exerciseId: "y", kind: "excerpt" }]),
    ], NOW)!;
    expect(p.daysToNext).toBe(14);
    expect(p.pieces.get("x")).toEqual({ required: true, instrument: "Piccolo", weeks: 2 });
    expect(p.pieces.get("y")?.weeks).toBe(4);
  });
  it("repertoire boost by distance", () => {
    expect([40, 28, 8, 7, 2].map(repertoireBoost)).toEqual([1, 1.3, 1.3, 1.5, 1.5]);
  });
});

describe("weights", () => {
  it("due, level factor and proximity", () => {
    const e = ex(["r"], { readiness: "shaky", lastPracticedAt: agoIso(3) });
    // due = 3 / 1.5 = 2, factor 1.4, 8 weeks = 1.0
    expect(pieceWeight(e, { required: false, weeks: 8 }, NOW)).toBeCloseTo(2 * 1.4, 5);
    // 1 week: near = 1.7
    expect(pieceWeight(e, { required: false, weeks: 1 }, NOW)).toBeCloseTo(2 * 1.4 * 1.7, 5);
    const fresh = ex(["r"], { readiness: "ready", lastPracticedAt: agoIso(0) });
    expect(pieceWeight(fresh, undefined, NOW)).toBeCloseTo(AUDITION_RULES.minWeight * 0.7, 5);
  });
});

describe("generator with audition", () => {
  it("repertoire comes only from audition pieces; sum exact; share grows near the date", () => {
    const { cats, exs, pieces } = world();
    const list = pieces.map((p, i) => ({ exerciseId: p.id, kind: i < 2 ? ("required" as const) : ("excerpt" as const) }));
    const ids = new Set(pieces.map((p) => p.id));
    const rep = (days: number, seed: number) => {
      const plan = planFor([aud(inDays(days), list)], NOW)!;
      const p = generateProgram({ lengthMin: 90, focusCategoryIds: [], pausesEnabled: true, audition: plan }, exs, cats, NOW, seed);
      expect(totalMinutes(p.items)).toBe(90);
      const r = items(p).filter((i) => i.phase === "repertoire");
      for (const i of r) expect(ids.has(i.exerciseId)).toBe(true);
      return r.reduce((a, i) => a + i.durationMin, 0);
    };
    const far = [1, 2, 3, 4, 5].map((s) => rep(40, s)), mid = [1, 2, 3, 4, 5].map((s) => rep(20, s)), near = [1, 2, 3, 4, 5].map((s) => rep(5, s));
    const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(avg(mid)).toBeGreaterThan(avg(far));
    expect(avg(near)).toBeGreaterThan(avg(mid));
  });

  it("required pieces get their share (30 %, 40 % in the last week)", () => {
    const { cats, exs, pieces } = world();
    const list = pieces.map((p, i) => ({ exerciseId: p.id, kind: i < 3 ? ("required" as const) : ("excerpt" as const) }));
    const req = new Set(pieces.slice(0, 3).map((p) => p.id));
    for (const p of pieces.slice(0, 3)) p.durationMin = 6; // fine granularity so the quota can be met
    for (const [days, share] of [[20, 0.3], [5, 0.4]] as const) {
      let r = 0, all = 0;
      for (let s = 1; s <= 20; s++) {
        const plan = planFor([aud(inDays(days), list)], NOW)!;
        const p = generateProgram({ lengthMin: 120, focusCategoryIds: [], pausesEnabled: true, audition: plan }, exs, cats, NOW, s);
        for (const i of items(p).filter((x) => x.phase === "repertoire")) { all += i.durationMin; if (req.has(i.exerciseId)) r += i.durationMin; }
      }
      expect(r / all).toBeGreaterThan(share - 0.1);
      expect(r / all).toBeLessThan(share + 0.15);
    }
  });

  it("bundles instruments: required instrument first, one change", () => {
    const { cats, exs, pieces } = world();
    const list = pieces.map((p, i) => ({
      exerciseId: p.id, kind: i === 0 ? ("required" as const) : ("excerpt" as const), instrument: i % 3 === 0 ? "C-Trompete" : "B-Trompete",
    }));
    for (let s = 1; s <= 10; s++) {
      const plan = planFor([aud(inDays(20), list)], NOW)!;
      const p = generateProgram({ lengthMin: 120, focusCategoryIds: [], pausesEnabled: true, audition: plan }, exs, cats, NOW, s);
      const r = items(p).filter((i) => i.phase === "repertoire");
      expect(r[0].instrument).toBe("C-Trompete");
      const changes = r.filter((x, i) => i > 0 && x.instrument !== r[i - 1].instrument).length;
      expect(changes).toBeLessThanOrEqual(1);
    }
  });

  it("taper day: at most 45 min, no technique, only solid/ready pieces, one required piece", () => {
    const { cats, exs, pieces } = world();
    const list = pieces.map((p, i) => ({ exerciseId: p.id, kind: i % 4 === 2 || i % 4 === 3 ? ("required" as const) : ("excerpt" as const) }));
    for (let s = 1; s <= 10; s++) {
      const plan = planFor([aud(inDays(1), list)], NOW)!;
      const p = generateProgram({ lengthMin: 90, focusCategoryIds: [], pausesEnabled: true, audition: plan }, exs, cats, NOW, s);
      expect(p.dayMode).toBe("taper");
      expect(totalMinutes(p.items)).toBeLessThanOrEqual(45);
      expect(totalMinutes(p.items)).toBe(p.lengthMin);
      expect(items(p).some((i) => i.phase === "technique")).toBe(false);
      const rep = items(p).filter((i) => i.phase === "repertoire");
      expect(rep.length).toBeGreaterThan(0);
      for (const i of rep) expect(["solid", "ready"]).toContain(exs.find((e) => e.id === i.exerciseId)!.readiness);
      expect(rep.filter((i) => list.find((l) => l.exerciseId === i.exerciseId)!.kind === "required").length).toBeLessThanOrEqual(1);
    }
  });

  it("audition day: only warm-up and technique", () => {
    const { cats, exs, pieces } = world();
    const plan = planFor([aud(inDays(0), pieces.map((p) => ({ exerciseId: p.id, kind: "excerpt" as const })))], NOW)!;
    const p = generateProgram({ lengthMin: 20, focusCategoryIds: [], pausesEnabled: true, audition: plan }, exs, cats, NOW, 3);
    expect(p.dayMode).toBe("auditionDay");
    expect(totalMinutes(p.items)).toBe(20);
    expect(new Set(items(p).map((i) => i.phase))).toEqual(new Set(["warmup", "technique"]));
  });

  it("reroll and swap stay inside the audition programme", () => {
    const { cats, exs, pieces } = world();
    const ids = new Set(pieces.map((p) => p.id));
    const plan = planFor([aud(inDays(10), pieces.map((p) => ({ exerciseId: p.id, kind: "excerpt" as const })))], NOW)!;
    const p = generateProgram({ lengthMin: 60, focusCategoryIds: [], pausesEnabled: true, audition: plan }, exs, cats, NOW, 7);
    const r2 = rerollProgram(p, exs, cats, NOW, 8, true, plan);
    expect(totalMinutes(r2.items)).toBe(60);
    for (const i of items(r2).filter((x) => x.phase === "repertoire")) expect(ids.has(i.exerciseId)).toBe(true);
    const idx = r2.items.findIndex((i) => i.type === "exercise" && i.phase === "repertoire");
    const cand = swapCandidate(r2, idx, exs, cats, NOW, 9, plan);
    if (cand) expect(ids.has(cand.id)).toBe(true);
  });

  it("without a plan nothing changes (no audition fields)", () => {
    const { cats, exs } = world();
    const p = generateProgram({ lengthMin: 60, focusCategoryIds: [], pausesEnabled: true }, exs, cats, NOW, 1);
    expect(p.auditionPrep).toBeUndefined();
    expect(items(p).every((i) => i.instrument === undefined)).toBe(true);
  });
});

describe("rotation over 28 days", () => {
  it("every piece is drawn as often as its level demands; new/shaky much more often than ready", () => {
    const { cats, exs, pieces } = world();
    const list = pieces.map((p) => ({ exerciseId: p.id, kind: "excerpt" as const }));
    const date = inDays(28);
    const state = new Map(exs.map((e) => [e.id, { ...e }]));
    const played = new Map<string, number>();
    for (let day = 0; day < 27; day++) {
      const now = new Date(NOW.getTime() + day * 86_400_000);
      const plan = planFor([aud(date, list)], now)!;
      const p = generateProgram({ lengthMin: 60, focusCategoryIds: [], pausesEnabled: true, audition: plan }, [...state.values()], cats, now, 100 + day);
      for (const i of items(p)) {
        const e = state.get(i.exerciseId)!;
        e.lastPracticedAt = now.toISOString();
        if (i.phase === "repertoire") played.set(i.exerciseId, (played.get(i.exerciseId) ?? 0) + 1);
      }
    }
    const byLevel = (lv: string) => pieces.filter((p) => p.readiness === lv).map((p) => played.get(p.id) ?? 0);
    const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    // every piece is drawn at least once a week on average (27 days / ready interval 6 days ≈ 4)
    for (const p of pieces) expect(played.get(p.id) ?? 0).toBeGreaterThanOrEqual(3);
    expect(avg(byLevel("new"))).toBeGreaterThan(avg(byLevel("ready")));
    expect(avg(byLevel("shaky"))).toBeGreaterThan(avg(byLevel("ready")));
    expect(avg(byLevel("new"))).toBeGreaterThan(avg(byLevel("solid")));
  });
});

describe("bundleByInstrument", () => {
  it("keeps order within groups and puts items without instrument into the first group", () => {
    const list = ["a", "b", "c", "d", "e"].map((exerciseId) => ({ exerciseId }));
    const instr: Record<string, string | undefined> = { a: "B", b: "C", c: undefined, d: "B", e: "C" };
    const out = bundleByInstrument(list, (id) => instr[id], new Set(["b"]));
    expect(out.map((x) => x.exerciseId)).toEqual(["b", "c", "e", "a", "d"]);
  });
});

describe("todayLength", () => {
  it("last length, capped by the limit minus today's play, rounded to 5", () => {
    expect(todayLength("normal", 60, 180, 0)).toEqual({ lengthMin: 60, remainingMin: 180, limitReached: false });
    expect(todayLength("normal", 60, 180, 140).lengthMin).toBe(40);
    expect(todayLength("normal", 60, 180, 177).lengthMin).toBe(10); // at least 10
    expect(todayLength("normal", 60, 180, 190)).toMatchObject({ lengthMin: 10, limitReached: true });
  });
  it("taper day at most 45, audition day 20", () => {
    expect(todayLength("taper", 90, 180, 0).lengthMin).toBe(45);
    expect(todayLength("taper", 30, 180, 0).lengthMin).toBe(30);
    expect(todayLength("auditionDay", 90, 180, 0).lengthMin).toBe(20);
  });
});
