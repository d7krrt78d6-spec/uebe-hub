import { describe, expect, it } from "vitest";
import type { Audition, Exercise, Session } from "../src/db/types";
import { Rng } from "../src/generator/prng";
import {
  DEFAULT_SIM, allRated, buildSimSession, createSim, lastSimResult, nextPiece, phaseRemainingMs, selectSteps, setResult, skipPhase,
  suggestLevel, tickSim, totalMs,
} from "../src/simulation/engine";

let n = 0;
const ex = (o: Partial<Exercise> = {}): Exercise => ({
  id: `e${++n}`, createdAt: "", updatedAt: "", title: "x", categoryIds: [], pageRefs: [], difficulty: 3, durationMin: 5, tags: [],
  favorite: false, active: true, practiceCount: 0, ...o,
});
function setup() {
  n = 0;
  const exs = [ex({ readiness: "ready" }), ex({ readiness: "new" }), ex({ readiness: "solid", lastPracticedAt: "2026-01-01" }), ex({ readiness: "shaky" }), ex({ readiness: "solid", lastPracticedAt: "2026-02-01" }), ex({ defaultInstrument: "Piccolo" })];
  const a: Pick<Audition, "items"> = {
    items: [
      { exerciseId: exs[0].id, kind: "required" }, { exerciseId: exs[1].id, kind: "excerpt" }, { exerciseId: exs[2].id, kind: "excerpt" },
      { exerciseId: exs[3].id, kind: "excerpt" }, { exerciseId: exs[4].id, kind: "excerpt" }, { exerciseId: exs[5].id, kind: "excerpt", instrument: undefined },
    ],
  };
  return { exs, a, map: new Map(exs.map((e) => [e.id, e])) };
}

describe("selectSteps", () => {
  it("required first, then the requested number of excerpts; no duplicates", () => {
    const { a, map } = setup();
    for (let seed = 1; seed < 20; seed++) {
      const st = selectSteps(a, map, { ...DEFAULT_SIM, count: 3, requiredIdx: [0] }, new Rng(seed));
      expect(st).toHaveLength(4);
      expect(st[0].kind).toBe("required");
      expect(new Set(st.map((x) => x.exerciseId)).size).toBe(4);
      expect(st.slice(1).every((x) => x.kind === "excerpt")).toBe(true);
    }
  });
  it("random draws are reproducible per seed and differ between seeds", () => {
    const { a, map } = setup();
    const f = (seed: number) => selectSteps(a, map, { ...DEFAULT_SIM, count: 3 }, new Rng(seed)).map((x) => x.exerciseId).join();
    expect(f(5)).toBe(f(5));
    expect(new Set([1, 2, 3, 4, 5, 6, 7, 8].map(f)).size).toBeGreaterThan(1);
  });
  it("weakest first: new, shaky, then the longer unplayed solid piece", () => {
    const { a, map, exs } = setup();
    const st = selectSteps(a, map, { ...DEFAULT_SIM, count: 3, selection: "weakest", shuffle: false }, new Rng(1));
    // new (1), shaky (3) come before solid; the 6th (no readiness = new) is among the first three
    expect(st.map((x) => x.exerciseId)).toContain(exs[1].id);
    expect(st.map((x) => x.exerciseId)).toContain(exs[3].id);
    expect(st.map((x) => x.exerciseId)).not.toContain(exs[4].id);
  });
  it("all excerpts, without shuffle in the order of the invitation; instrument default is used", () => {
    const { a, map, exs } = setup();
    const st = selectSteps(a, map, { ...DEFAULT_SIM, selection: "all", shuffle: false }, new Rng(1));
    expect(st.map((x) => x.exerciseId)).toEqual(exs.slice(1).map((e) => e.id));
    expect(st[4].instrument).toBe("Piccolo");
  });
});

describe("flow", () => {
  const steps = [{ exerciseId: "a", kind: "excerpt" as const }, { exerciseId: "b", kind: "excerpt" as const }];
  const mk = (settings = {}) => createSim({ id: "s", auditionId: "x", settings: { ...DEFAULT_SIM, ...settings }, steps, now: 0 });

  it("warm-up, wait, then announcement with preparation, then play", () => {
    let s = mk({ warmupMin: 10, waitMin: 2 });
    expect(s.phase).toBe("warmup");
    expect(phaseRemainingMs(s, 60_000)).toBe(9 * 60_000);
    s = tickSim(s, 10 * 60_000);
    expect(s.phase).toBe("wait");
    s = tickSim(s, 12 * 60_000 + 10_000); // catches up: wait is over and the preparation too
    expect(s.phase).toBe("play");
    expect(s.waitMs).toBe(2 * 60_000);
  });
  it("without warm-up and wait it starts with the announcement; preparation runs out by itself", () => {
    let s = mk({ warmupMin: 0, waitMin: 0, prepSec: 10 });
    expect(s.phase).toBe("prep");
    expect(tickSim(s, 9_000).phase).toBe("prep");
    s = tickSim(s, 10_000);
    expect(s.phase).toBe("play");
  });
  it("skipping works for warm-up/wait/prep, but not while playing; no way back", () => {
    let s = mk({ warmupMin: 5 });
    s = skipPhase(skipPhase(s, 1000), 2000);
    expect(s.phase).toBe("play");
    expect(skipPhase(s, 3000)).toBe(s);
    s = nextPiece(s, 40_000);
    expect(s).toMatchObject({ index: 1, phase: "prep" });
    expect(s.playMs[0]).toBe(38_000);
    s = nextPiece(skipPhase(s, 41_000), 100_000);
    expect(s.phase).toBe("review");
    expect(totalMs(s, 999_999)).toBe(100_000);
  });
  it("review needs a rating for each piece; the session counts as a simulation without waiting time", () => {
    let s = mk({ warmupMin: 0, waitMin: 1, prepSec: 0 });
    s = tickSim(s, 60_000);
    expect(s.phase).toBe("play");
    s = nextPiece(nextPiece(s, 180_000), 300_000);
    expect(allRated(s)).toBe(false);
    s = setResult(setResult(s, 0, "clean"), 1, "miss");
    expect(allRated(s)).toBe(true);
    const ses = buildSimSession(s, { id: "i", nowIso: "n" });
    expect(ses).toMatchObject({ kind: "simulation", auditionId: "x", actualMin: 4 });
    expect(ses.entries.map((e) => e.result)).toEqual(["clean", "miss"]);
  });
  it("no pieces: straight to the review", () => {
    expect(createSim({ id: "s", auditionId: "x", settings: DEFAULT_SIM, steps: [], now: 0 }).phase).toBe("review");
  });
});

describe("level suggestions", () => {
  it("clean: one up; ready only after two clean simulations in a row", () => {
    expect(suggestLevel("new", "clean", false)).toBe("shaky");
    expect(suggestLevel("shaky", "clean", false)).toBe("solid");
    expect(suggestLevel("solid", "clean", false)).toBe("solid");
    expect(suggestLevel("solid", "clean", true)).toBe("ready");
    expect(suggestLevel("ready", "clean", false)).toBe("ready");
  });
  it("shaky stays (new becomes shaky); miss becomes shaky", () => {
    expect(suggestLevel("new", "shaky", false)).toBe("shaky");
    expect(suggestLevel("solid", "shaky", false)).toBe("solid");
    expect(suggestLevel("ready", "shaky", false)).toBe("ready");
    expect(suggestLevel("ready", "miss", false)).toBe("shaky");
    expect(suggestLevel("new", "miss", false)).toBe("shaky");
  });
  it("finds the last earlier simulation result", () => {
    const s = (startedAt: string, result: "clean" | "miss"): Session => ({
      id: startedAt, createdAt: "", updatedAt: "", startedAt, endedAt: startedAt, plannedMin: 0, actualMin: 1, kind: "simulation",
      entries: [{ exerciseId: "a", plannedMin: 0, actualMin: 1, done: true, result }],
    });
    expect(lastSimResult([s("2026-01-01", "miss"), s("2026-02-01", "clean")], "a")).toBe("clean");
    expect(lastSimResult([], "a")).toBeUndefined();
  });
});
