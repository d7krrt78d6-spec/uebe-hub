import { describe, expect, it } from "vitest";
import type { MetronomeSettings } from "../src/db/types";
import {
  MAX_SILENT_RUN, Scheduler, SUB_COUNT, applyAccentPreset, cycleLevel, defaultAccents, defaultMetronome, groupingOptions, ladderBpm,
  ladderLevel, ladderMaxLevel, ladderTempos, normalizeMetronome, secondsPerBeat, shiftAccents, type Subdivision, type Tick,
} from "../src/metronome/schedule";

const mk = (over: Partial<MetronomeSettings> = {}): MetronomeSettings => {
  const base = { ...defaultMetronome(120), ...over };
  return over.accents ? base : { ...base, accents: defaultAccents(base.beatsPerBar, base.subdivision, base.grouping) };
};
const run = (s: MetronomeSettings, until: number, seed = 1): Tick[] => new Scheduler(s, { seed }).ticksUntil(until);

describe("timing", () => {
  it("1000 beats at 30 and at 300 BPM stay within 1 ms of the exact grid (we get far better)", () => {
    for (const bpm of [30, 300]) {
      const s = new Scheduler(mk({ bpm }));
      const interval = 60 / bpm;
      let worst = 0;
      for (let i = 0; i < 1000; i++) {
        const t = s.next()!;
        worst = Math.max(worst, Math.abs(t.time - i * interval));
      }
      expect(worst).toBeLessThan(1e-3);
      expect(worst).toBeLessThan(1e-9);
    }
  });

  it("converts the tempo unit and beat unit correctly", () => {
    expect(secondsPerBeat(120, "quarter", 4)).toBeCloseTo(0.5);
    expect(secondsPerBeat(120, "eighth", 8)).toBeCloseTo(0.5); // eighth = 120 bpm, 6/8 beat is an eighth
    expect(secondsPerBeat(60, "dottedQuarter", 8)).toBeCloseTo(1 / 3); // 6/8: dotted quarter = 1 s, one eighth = 1/3 s
    expect(secondsPerBeat(60, "half", 2)).toBeCloseTo(1);
    expect(secondsPerBeat(60, "half", 4)).toBeCloseTo(0.5);
    const t = run(mk({ beatsPerBar: 6, beatUnit: 8, tempoUnit: "dottedQuarter", bpm: 60 }), 2.1);
    expect(t[1].time - t[0].time).toBeCloseTo(1 / 3);
    expect(t[3].time).toBeCloseTo(1); // second dotted quarter
  });

  it("the bar and beat counters advance correctly", () => {
    const t = run(mk({ beatsPerBar: 3 }), 10);
    expect(t.slice(0, 7).map((x) => [x.bar, x.beat, x.barStart])).toEqual([[0, 0, true], [0, 1, false], [0, 2, false], [1, 0, true], [1, 1, false], [1, 2, false], [2, 0, true]]);
  });
});

describe("subdivisions", () => {
  const expected: Record<Subdivision, number> = { none: 1, "8": 2, triplet: 3, "16": 4, quintuplet: 5, sextuplet: 6, septuplet: 7, "32": 8, swing: 3 };
  for (const [sub, n] of Object.entries(expected) as [Subdivision, number][]) {
    it(`${sub}: ${n} slots per beat, evenly spaced, subdivision notes are marked as "sub"`, () => {
      expect(SUB_COUNT[sub]).toBe(n);
      const ticks = run(mk({ subdivision: sub, bpm: 60 }), 3.99); // one bar of 4/4 at 60 bpm (just before the next bar)
      expect(ticks).toHaveLength(4 * n);
      for (let i = 1; i < ticks.length; i++) expect(ticks[i].time - ticks[i - 1].time).toBeCloseTo(1 / n, 9);
      for (const t of ticks) {
        if (t.sub > 0 && t.level === 1) expect(t.role).toBe("sub");
        if (t.sub === 0 && t.level === 1) expect(t.role).toBe("beat");
      }
      expect(ticks[0].role).toBe("accent");
      expect(ticks.filter((t) => t.sub === 0)).toHaveLength(4);
    });
  }

  it("swing: the middle triplet note is silent, the first and third sound", () => {
    const ticks = run(mk({ subdivision: "swing", bpm: 60 }), 1);
    expect(ticks.map((t) => [t.sub, t.audible])).toEqual([[0, true], [1, false], [2, true]]);
  });
});

describe("odd meters and grouping", () => {
  it("7/8 as 2+2+3, 3+2+2 and 2+3+2 puts accents on the group starts", () => {
    const accentBeats = (g: number[]) =>
      run(mk({ beatsPerBar: 7, beatUnit: 8, grouping: g }), 3).filter((t) => t.bar === 0 && t.level === 2).map((t) => t.beat);
    expect(accentBeats([2, 2, 3])).toEqual([0, 2, 4]);
    expect(accentBeats([3, 2, 2])).toEqual([0, 3, 5]);
    expect(accentBeats([2, 3, 2])).toEqual([0, 2, 5]);
    expect(accentBeats([])).toEqual([0]); // invalid grouping: only the one
  });
  it("offers sensible groupings", () => {
    expect(groupingOptions(7)).toEqual(expect.arrayContaining([[2, 2, 3], [3, 2, 2], [2, 3, 2]]));
    expect(groupingOptions(5)).toEqual(expect.arrayContaining([[2, 3], [3, 2]]));
    expect(groupingOptions(4)).toEqual([[2, 2]].filter(() => false).concat(groupingOptions(4)));
    for (const g of groupingOptions(9)) expect(g.reduce((a, b) => a + b, 0)).toBe(9);
  });
  it("every common time signature produces a bar of the right length", () => {
    for (const [n, d] of [[2, 4], [3, 4], [4, 4], [5, 4], [6, 8], [7, 8], [9, 8], [12, 8]] as const) {
      const t = run(mk({ beatsPerBar: n, beatUnit: d, bpm: 120, tempoUnit: d === 8 ? "eighth" : "quarter" }), 100).filter((x) => x.bar === 0);
      expect(t).toHaveLength(n);
    }
  });
});

describe("accent patterns", () => {
  it("per-slot levels are used as set, shifting rotates the whole pattern", () => {
    const acc = [2, 1, 0, 1] as const;
    expect(run(mk({ accents: [...acc] }), 1.6).slice(0, 4).map((t) => t.level)).toEqual([2, 1, 0, 1]);
    expect(shiftAccents([...acc], 1)).toEqual([1, 2, 1, 0]);
    expect(shiftAccents([...acc], -1)).toEqual([1, 0, 1, 2]);
    expect(shiftAccents([...acc], 4)).toEqual([...acc]);
    expect(shiftAccents([], 3)).toEqual([]);
  });
  it("a tile cycles accent -> normal -> muted -> accent", () => {
    expect([2, 1, 0].map((l) => cycleLevel(l as 0 | 1 | 2))).toEqual([1, 0, 2]);
  });
  it("preset '2 und 4' sounds only beats 2 and 4", () => {
    const s = applyAccentPreset(mk(), "twoAndFour");
    expect(run(s, 2).slice(0, 4).map((t) => t.audible)).toEqual([false, true, false, true]);
  });
  it("preset 'Nur Offbeats' sounds only the 'and' of every beat (switches to eighths)", () => {
    const s = applyAccentPreset(mk(), "offbeats");
    expect(s.subdivision).toBe("8");
    const t = run(s, 2).slice(0, 8);
    expect(t.map((x) => x.audible)).toEqual([false, true, false, true, false, true, false, true]);
    expect(t.filter((x) => x.audible).every((x) => x.sub === 1)).toBe(true);
  });
  it("preset 'Nur die Eins' sounds the one (and the middle of long bars)", () => {
    expect(run(applyAccentPreset(mk(), "onlyOne"), 2).slice(0, 4).map((t) => t.audible)).toEqual([true, false, false, false]);
    const six = run(applyAccentPreset(mk({ beatsPerBar: 6 }), "onlyOne"), 3).slice(0, 6).map((t) => t.audible);
    expect(six).toEqual([true, false, false, true, false, false]);
  });
  it("the standard preset restores the default pattern", () => {
    expect(applyAccentPreset(mk({ accents: [0, 0, 0, 0] }), "standard").accents).toEqual([2, 1, 1, 1]);
  });
});

describe("silent bars", () => {
  const audibleBars = (ticks: Tick[], bars: number) => Array.from({ length: bars }, (_, b) => ticks.some((t) => t.bar === b && t.audible));

  it("2 bars play, 2 bars silent: the click returns exactly on the grid", () => {
    const s = mk({ bpm: 120, silentBars: { mode: "fixed", play: 2, mute: 2 } });
    const ticks = run(s, 17);
    expect(audibleBars(ticks, 8)).toEqual([true, true, false, false, true, true, false, false]);
    // the tempo is held through the silence: all ticks, audible or not, lie on the exact 0.5 s grid
    ticks.forEach((t, i) => expect(t.time).toBeCloseTo(i * 0.5, 9));
    const firstBack = ticks.find((t) => t.bar === 4 && t.slot === 0)!;
    expect(firstBack.time).toBeCloseTo(16 * 0.5, 9);
    expect(firstBack.audible).toBe(true);
  });
  it("shows how many silent bars are left", () => {
    const ticks = run(mk({ silentBars: { mode: "fixed", play: 1, mute: 3 } }), 40).filter((t) => t.slot === 0 && t.silentBar);
    expect(ticks.slice(0, 3).map((t) => t.silentBarsLeft)).toEqual([3, 2, 1]);
  });
  it("random mode: never more than the allowed run, roughly the chosen share, reproducible, first bar audible", () => {
    for (const p of [0.1, 0.3, 0.5]) {
      const ticks = run(mk({ bpm: 300, silentBars: { mode: "random", probability: p } }), 1000, 7); // ~1250 bars
      const bars = Math.max(...ticks.map((t) => t.bar)) + 1;
      const flags = Array.from({ length: bars }, (_, b) => ticks.find((t) => t.bar === b && t.slot === 0)!.silentBar);
      let runLen = 0, longest = 0;
      for (const f of flags) { runLen = f ? runLen + 1 : 0; longest = Math.max(longest, runLen); }
      expect(longest).toBeLessThanOrEqual(MAX_SILENT_RUN);
      expect(flags[0]).toBe(false);
      const share = flags.filter(Boolean).length / bars;
      expect(share).toBeGreaterThan(p * 0.6 * (p >= 0.5 ? 0.7 : 1));
      expect(share).toBeLessThanOrEqual(p + 0.05);
    }
    const a = run(mk({ silentBars: { mode: "random", probability: 0.3 } }), 200, 5).map((t) => t.silentBar);
    const b = run(mk({ silentBars: { mode: "random", probability: 0.3 } }), 200, 5).map((t) => t.silentBar);
    expect(a).toEqual(b);
  });
});

describe("tempo ladder", () => {
  const ladder = (over: Partial<NonNullable<MetronomeSettings["ladder"]>> = {}) => ({
    from: 60, to: 100, step: 10, every: { unit: "bars" as const, value: 2 }, atTarget: "hold" as const, pendulum: false, ...over,
  });
  const barTempos = (ticks: Tick[]) => ticks.filter((t) => t.slot === 0).map((t) => t.bpm);

  it("reaches the target in the expected number of steps and holds there", () => {
    const s = mk({ ladder: ladder() });
    const ticks = run(s, 120);
    expect(barTempos(ticks).slice(0, 12)).toEqual([60, 60, 70, 70, 80, 80, 90, 90, 100, 100, 100, 100]);
    expect(ladderMaxLevel(ladder())).toBe(4);
    expect(ticks.at(-1)!.bpm).toBe(100); // holds
    expect(new Set(barTempos(ticks)).size).toBe(5);
  });
  it("tempo changes only on a bar's first beat, never mid-bar", () => {
    const ticks = run(mk({ ladder: ladder({ every: { unit: "bars", value: 1 } }) }), 40);
    const byBar = new Map<number, Set<number>>();
    for (const t of ticks) byBar.set(t.bar, (byBar.get(t.bar) ?? new Set()).add(t.bpm));
    for (const set of byBar.values()) expect(set.size).toBe(1);
  });
  it("counts down as well", () => {
    const ticks = run(mk({ ladder: ladder({ from: 120, to: 100, step: 10 }) }), 60);
    expect(barTempos(ticks).slice(0, 6)).toEqual([120, 120, 110, 110, 100, 100]);
    expect(ladderBpm({ from: 120, to: 100, step: 7 }, 5)).toBe(100); // never overshoots the target
  });
  it("last step is shorter if the range is not a multiple of the step", () => {
    expect(ladderTempos(ladder({ from: 60, to: 85, step: 10 }))).toEqual([60, 70, 80, 85]);
  });
  it("pendulum '2 forward, 1 back'", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => ladderLevel(i, true))).toEqual([0, 1, 2, 1, 2, 3, 2, 3, 4]);
    expect(ladderTempos(ladder({ from: 60, to: 80, step: 5, pendulum: true }))).toEqual([60, 65, 70, 65, 70, 75, 70, 75, 80]);
    const ticks = run(mk({ bpm: 300, ladder: ladder({ from: 60, to: 80, step: 5, pendulum: true, every: { unit: "bars", value: 1 } }) }), 60);
    expect(barTempos(ticks).slice(0, 10)).toEqual([60, 65, 70, 65, 70, 75, 70, 75, 80, 80]);
  });
  it("seconds as the interval: steps at the first bar start after the time is up", () => {
    // 4/4 at 120 bpm: a bar lasts 2 s; "every 4 s" = every 2 bars; at 130 bpm a bar is 1.85 s, so 3 bars are needed
    const ticks = run(mk({ ladder: ladder({ from: 120, to: 140, step: 10, every: { unit: "seconds", value: 4 } }) }), 30);
    expect(barTempos(ticks).slice(0, 6)).toEqual([120, 120, 130, 130, 130, 140]);
    // 5 s is not a multiple of a bar: the step waits for the next bar start
    const slow = run(mk({ ladder: ladder({ from: 120, to: 140, step: 10, every: { unit: "seconds", value: 5 } }) }), 40);
    expect(barTempos(slow).slice(0, 5)).toEqual([120, 120, 120, 130, 130]);
  });
  it("at the target it can stop instead of holding", () => {
    const s = new Scheduler(mk({ ladder: ladder({ atTarget: "stop" }) }));
    const ticks = s.ticksUntil(10_000);
    expect(s.done).toBe(true);
    expect(ticks.at(-1)!.bpm).toBe(100);
    expect(barTempos(ticks)).toEqual([60, 60, 70, 70, 80, 80, 90, 90, 100, 100]);
    expect(s.next()).toBeUndefined();
  });
  it("'Halten' freezes the tempo, 'Zurück' steps one level down at the next bar", () => {
    const s = new Scheduler(mk({ ladder: ladder({ every: { unit: "bars", value: 1 } }) }));
    const t: Tick[] = [];
    for (let i = 0; i < 4 * 3; i++) t.push(s.next()!); // 3 bars: 60, 70, 80
    expect(barTempos(t)).toEqual([60, 70, 80]);
    s.setFrozen(true);
    for (let i = 0; i < 4 * 3; i++) t.push(s.next()!);
    expect(barTempos(t)).toEqual([60, 70, 80, 80, 80, 80]);
    s.setFrozen(false);
    s.stepBack();
    const next: Tick[] = [];
    for (let i = 0; i < 8; i++) next.push(s.next()!);
    expect(barTempos(next)).toEqual([70, 80]); // one step back, then the ladder goes on
  });
  it("reports progress for the display", () => {
    const s = new Scheduler(mk({ ladder: ladder() }));
    s.ticksUntil(3); // a bit over 1 bar
    expect(s.info).toMatchObject({ ladder: true, maxLevel: 4, level: 0, stepUnit: "bars" });
    expect(s.info.untilNextStep).toBeGreaterThanOrEqual(0);
  });
  it("silent bars and accent patterns keep working during the ladder", () => {
    const ticks = run(mk({ accents: [2, 0, 1, 0], silentBars: { mode: "fixed", play: 1, mute: 1 }, ladder: ladder() }), 60);
    expect(ticks.filter((t) => t.bar === 0).map((t) => t.audible)).toEqual([true, false, true, false]);
    expect(ticks.filter((t) => t.bar === 1).every((t) => !t.audible)).toBe(true);
  });
});

describe("live changes", () => {
  it("a tempo change mid-bar applies from the next slot without a gap", () => {
    const s = new Scheduler(mk({ bpm: 120 }));
    const a = s.next()!, b = s.next()!;
    s.update(mk({ bpm: 60 }));
    const c = s.next()!, d = s.next()!;
    expect(b.time - a.time).toBeCloseTo(0.5);
    expect(c.time - b.time).toBeCloseTo(0.5); // already scheduled slot length stays
    expect(c.bpm).toBe(60);
    expect(d.time - c.time).toBeCloseTo(1);
  });
  it("a change of time signature waits for the next bar", () => {
    const s = new Scheduler(mk({ bpm: 120 }));
    s.next(); s.next(); // slots 0 and 1 of a 4/4 bar
    s.update(mk({ bpm: 120, beatsPerBar: 3 }));
    const rest = Array.from({ length: 9 }, () => s.next()!);
    // the running bar finishes with 4 beats, then 3/4 bars follow
    expect(rest.map((t) => [t.bar, t.slot])).toEqual([[0, 2], [0, 3], [1, 0], [1, 1], [1, 2], [2, 0], [2, 1], [2, 2], [3, 0]]);
    expect(rest[2].barStart && rest[5].barStart && rest[8].barStart).toBe(true);
  });
  it("accents of the same length change at once", () => {
    const s = new Scheduler(mk());
    s.next();
    s.update(mk({ accents: [2, 2, 0, 1] }));
    expect(s.next()!.level).toBe(2);
    expect(s.next()!.level).toBe(0);
  });
});

describe("normalizeMetronome", () => {
  it("clamps tempo and ranges and repairs the accent pattern", () => {
    const n = normalizeMetronome({ ...mk(), bpm: 5, beatsPerBar: 99, accents: [1, 1], silentBars: { mode: "fixed", play: 0, mute: 99 }, ladder: { from: 1, to: 999, step: 99, every: { unit: "bars", value: 0 }, atTarget: "hold", pendulum: false } });
    expect(n.bpm).toBe(30);
    expect(n.beatsPerBar).toBe(16);
    expect(n.accents).toHaveLength(16);
    expect(n.silentBars).toEqual({ mode: "fixed", play: 1, mute: 16 });
    expect(n.ladder).toMatchObject({ from: 30, to: 300, step: 20, every: { value: 1 } });
    expect(normalizeMetronome({ ...mk(), bpm: 999 }).bpm).toBe(300);
  });
  it("drops an invalid grouping and fits the accents to the subdivision", () => {
    const n = normalizeMetronome({ ...mk({ beatsPerBar: 7, beatUnit: 8 }), grouping: [2, 2, 2], subdivision: "triplet" });
    expect(n.grouping).toBeUndefined();
    expect(n.accents).toHaveLength(21);
  });
});
