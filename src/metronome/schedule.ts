import type { AccentLevel, MetronomeSettings } from "../db/types";
import { Rng } from "../generator/prng";

/**
 * Metronome scheduling as pure functions: which slot sounds when, at which level, when a bar is silent and
 * when the tempo ladder steps. No audio and no timers in here, so it is testable without a browser.
 * Times are seconds on a clock that the audio layer maps onto AudioContext.currentTime.
 */

export type Subdivision = MetronomeSettings["subdivision"];
export type TempoUnit = MetronomeSettings["tempoUnit"];

export const BPM_MIN = 30;
export const BPM_MAX = 300;
/** In random mode never more than this many silent bars in a row. */
export const MAX_SILENT_RUN = 2;

/** Slots per beat. "swing" is the triplet grid with the middle note left out. */
export const SUB_COUNT: Record<Subdivision, number> = {
  none: 1, "8": 2, triplet: 3, "16": 4, quintuplet: 5, sextuplet: 6, septuplet: 7, "32": 8, swing: 3,
};

export const SUBDIVISION_LABEL: Record<Subdivision, string> = {
  none: "keine", "8": "Achtel", triplet: "Triolen", "16": "Sechzehntel", quintuplet: "Quintolen",
  sextuplet: "Sextolen", septuplet: "Septolen", "32": "Zweiunddreißigstel", swing: "Swing-Achtel",
};

/** Length of the unit the bpm refers to, as a fraction of a whole note. */
export const UNIT_WHOLE: Record<TempoUnit, number> = { quarter: 1 / 4, eighth: 1 / 8, dottedQuarter: 3 / 8, half: 1 / 2 };
export const TEMPO_UNIT_LABEL: Record<TempoUnit, string> = { quarter: "Viertel", eighth: "Achtel", dottedQuarter: "punktierte Viertel", half: "Halbe" };

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Seconds of one notated beat (the denominator of the time signature). */
export function secondsPerBeat(bpm: number, tempoUnit: TempoUnit, beatUnit: number): number {
  return 60 / bpm / UNIT_WHOLE[tempoUnit] / beatUnit;
}

export function slotsPerBeat(sub: Subdivision): number {
  return SUB_COUNT[sub];
}

export function slotsPerBar(s: Pick<MetronomeSettings, "beatsPerBar" | "subdivision">): number {
  return s.beatsPerBar * SUB_COUNT[s.subdivision];
}

export const isSwingGap = (sub: Subdivision, subIndex: number) => sub === "swing" && subIndex === 1;

/** Allowed groupings of a bar into groups of 2 and 3 beats, e.g. 7 -> 2+2+3, 3+2+2, 2+3+2. */
export function groupingOptions(beats: number): number[][] {
  const out: number[][] = [];
  const walk = (left: number, acc: number[]) => {
    if (left === 0) { out.push(acc); return; }
    for (const g of [2, 3, 4]) if (g <= left) walk(left - g, [...acc, g]);
  };
  if (beats >= 5) walk(beats, []);
  // prefer groupings made of 2 and 3 and keep the list short
  return out.filter((g) => g.every((x) => x <= 3) || beats <= 8).filter((g) => g.length > 1).slice(0, 12);
}

export const validGrouping = (g: number[] | undefined, beats: number): g is number[] =>
  !!g && g.length > 1 && g.every((x) => Number.isInteger(x) && x > 0) && g.reduce((a, b) => a + b, 0) === beats;

/** Beat indices at which a group starts (0 always). */
export function groupStarts(beats: number, grouping?: number[]): Set<number> {
  const starts = new Set<number>([0]);
  if (validGrouping(grouping, beats)) {
    let p = 0;
    for (const g of grouping) { starts.add(p); p += g; }
  }
  return starts;
}

/** Standard pattern: accent on the 1 and on every group start, normal elsewhere; swing leaves out the middle note. */
export function defaultAccents(beats: number, sub: Subdivision, grouping?: number[]): AccentLevel[] {
  const n = SUB_COUNT[sub];
  const starts = groupStarts(beats, grouping);
  const out: AccentLevel[] = [];
  for (let b = 0; b < beats; b++) {
    for (let k = 0; k < n; k++) out.push(isSwingGap(sub, k) ? 0 : k === 0 && starts.has(b) ? 2 : 1);
  }
  return out;
}

export function defaultMetronome(bpm = 80): MetronomeSettings {
  return {
    bpm: clamp(Math.round(bpm), BPM_MIN, BPM_MAX), beatsPerBar: 4, beatUnit: 4, tempoUnit: "quarter", subdivision: "none",
    accents: defaultAccents(4, "none"), sound: "click",
  };
}

/** Clamps all values to their allowed ranges and repairs the accent pattern length. */
export function normalizeMetronome(s: MetronomeSettings): MetronomeSettings {
  const beatsPerBar = clamp(Math.round(s.beatsPerBar) || 4, 1, 16);
  const beatUnit = ([2, 4, 8, 16] as const).includes(s.beatUnit) ? s.beatUnit : 4;
  const subdivision = s.subdivision in SUB_COUNT ? s.subdivision : "none";
  const grouping = validGrouping(s.grouping, beatsPerBar) ? s.grouping : undefined;
  const want = beatsPerBar * SUB_COUNT[subdivision];
  const accents = s.accents.length === want ? s.accents.map((a) => (a === 0 || a === 2 ? a : 1) as AccentLevel) : defaultAccents(beatsPerBar, subdivision, grouping);
  const out: MetronomeSettings = {
    ...s, bpm: clamp(Math.round(s.bpm), BPM_MIN, BPM_MAX), beatsPerBar, beatUnit, subdivision, grouping, accents,
    tempoUnit: s.tempoUnit in UNIT_WHOLE ? s.tempoUnit : "quarter", sound: s.sound ?? "click",
  };
  if (s.silentBars?.mode === "fixed") out.silentBars = { mode: "fixed", play: clamp(Math.round(s.silentBars.play), 1, 16), mute: clamp(Math.round(s.silentBars.mute), 1, 16) };
  else if (s.silentBars?.mode === "random") out.silentBars = { mode: "random", probability: clamp(s.silentBars.probability, 0.1, 0.5) };
  else delete out.silentBars;
  if (s.ladder) {
    out.ladder = {
      ...s.ladder, from: clamp(Math.round(s.ladder.from), BPM_MIN, BPM_MAX), to: clamp(Math.round(s.ladder.to), BPM_MIN, BPM_MAX),
      step: clamp(Math.round(s.ladder.step), 1, 20), every: { unit: s.ladder.every.unit, value: Math.max(1, Math.round(s.ladder.every.value)) },
    };
  }
  return out;
}

export type AccentPreset = "standard" | "twoAndFour" | "offbeats" | "onlyOne";
export const ACCENT_PRESET_LABEL: Record<AccentPreset, string> = {
  standard: "Standard", twoAndFour: "2 und 4", offbeats: "Nur Offbeats", onlyOne: "Nur die Eins",
};

/**
 * Preset accent patterns. "Nur Offbeats" needs a subdivision (switches to eighths if there is none).
 * "Nur die Eins" also sounds the middle of long bars (6 beats and more, even).
 */
export function applyAccentPreset(s: MetronomeSettings, preset: AccentPreset): MetronomeSettings {
  const sub = preset === "offbeats" && s.subdivision === "none" ? "8" : s.subdivision;
  const n = SUB_COUNT[sub];
  const beats = s.beatsPerBar;
  const base = { ...s, subdivision: sub };
  if (preset === "standard") return { ...base, accents: defaultAccents(beats, sub, s.grouping) };
  const acc: AccentLevel[] = [];
  for (let b = 0; b < beats; b++) {
    for (let k = 0; k < n; k++) {
      let level: AccentLevel = 0;
      if (preset === "twoAndFour") level = k === 0 && b % 2 === 1 ? 2 : 0;
      else if (preset === "offbeats") level = k === Math.floor(n / 2) && !isSwingGap(sub, k) ? 2 : 0;
      else if (preset === "onlyOne") level = k === 0 && (b === 0 || (beats >= 6 && beats % 2 === 0 && b === beats / 2)) ? (b === 0 ? 2 : 1) : 0;
      acc.push(level);
    }
  }
  return { ...base, accents: acc };
}

/** Shifts the whole pattern by `by` slots (negative = left), wrapping around the bar. */
export function shiftAccents(accents: readonly AccentLevel[], by: number): AccentLevel[] {
  const n = accents.length;
  if (!n) return [];
  const k = ((by % n) + n) % n;
  return accents.map((_, i) => accents[(i - k + n) % n]);
}

/** The three-step cycle of a beat tile: accent -> normal -> muted -> accent. */
export const cycleLevel = (a: AccentLevel): AccentLevel => (a === 2 ? 1 : a === 1 ? 0 : 2);

// ----- ladder ------------------------------------------------------------------------------------------------

type Ladder = NonNullable<MetronomeSettings["ladder"]>;

/** Level (in steps from the start tempo) at position i of the sequence. Pendulum: 0,1,2,1,2,3,2,3,4,... */
export function ladderLevel(i: number, pendulum: boolean): number {
  if (!pendulum || i <= 0) return Math.max(0, i);
  const c = Math.floor((i - 1) / 3), r = (i - 1) % 3;
  return [c + 1, c + 2, c + 1][r];
}

export const ladderMaxLevel = (l: Pick<Ladder, "from" | "to" | "step">) => Math.max(1, Math.ceil(Math.abs(l.to - l.from) / l.step));

export function ladderBpm(l: Pick<Ladder, "from" | "to" | "step">, level: number): number {
  const dir = l.to >= l.from ? 1 : -1;
  return l.from + dir * Math.min(level * l.step, Math.abs(l.to - l.from));
}

/** Tempos of a complete ladder run (without repeats from holding), for tests and the preview. */
export function ladderTempos(l: Ladder): number[] {
  const out: number[] = [];
  const max = ladderMaxLevel(l);
  for (let i = 0; ; i++) {
    const level = ladderLevel(i, l.pendulum);
    out.push(ladderBpm(l, Math.min(level, max)));
    if (level >= max || i > 10_000) break;
  }
  return out;
}

// ----- the scheduler ------------------------------------------------------------------------------------------

export interface Tick {
  /** seconds on the scheduler clock */
  time: number;
  bar: number;
  /** position in the bar, 0-based */
  slot: number;
  beat: number;
  sub: number;
  level: AccentLevel;
  /** accent / normal beat / subdivision note: picks the volume and timbre */
  role: "accent" | "beat" | "sub";
  /** sounds at all (level > 0 and the bar is not silent) */
  audible: boolean;
  barStart: boolean;
  bpm: number;
  silentBar: boolean;
  /** silent bars still to come, including this one (fixed mode only) */
  silentBarsLeft?: number;
}

const sameStructure = (a: MetronomeSettings, b: MetronomeSettings) =>
  a.beatsPerBar === b.beatsPerBar && a.beatUnit === b.beatUnit && a.subdivision === b.subdivision &&
  JSON.stringify(a.grouping ?? null) === JSON.stringify(b.grouping ?? null) && a.accents.length === b.accents.length;

export class Scheduler {
  private s: MetronomeSettings;
  private pending?: MetronomeSettings;
  private t: number;
  private bar = 0;
  private slot = 0;
  private bpm: number;
  private rng: Rng;
  private silent = false;
  private silentRun = 0;
  private cycleBar = 0;
  // ladder
  private seq = 0;
  private atTarget = false;
  private barsAtLevel = 0;
  private timeAtLevel = 0;
  private frozen = false;
  private backRequested = false;
  private resetLadder = false;
  private finished = false;

  constructor(settings: MetronomeSettings, opts: { startTime?: number; seed?: number } = {}) {
    this.s = normalizeMetronome(settings);
    this.t = opts.startTime ?? 0;
    this.rng = new Rng(opts.seed ?? 1);
    this.bpm = this.s.ladder ? this.s.ladder.from : this.s.bpm;
    this.atTarget = !!this.s.ladder && ladderMaxLevel(this.s.ladder) === 0;
  }

  get done(): boolean {
    return this.finished;
  }

  /** Changes take effect without a gap: tempo, sound and same-length accents from the next slot, the rest at the next bar. */
  update(next: MetronomeSettings): void {
    this.pending = normalizeMetronome(next);
  }

  setFrozen(v: boolean): void {
    this.frozen = v;
  }

  /** Goes one step down the ladder (at the next bar). */
  stepBack(): void {
    this.backRequested = true;
  }

  get info() {
    const l = this.s.ladder;
    const left = l ? (l.every.unit === "bars" ? l.every.value - this.barsAtLevel : l.every.value - this.timeAtLevel) : undefined;
    return {
      bpm: this.bpm, bar: this.bar, ladder: !!l, atTarget: this.atTarget, frozen: this.frozen, done: this.finished,
      level: l ? Math.min(ladderLevel(this.seq, l.pendulum), ladderMaxLevel(l)) : 0, maxLevel: l ? ladderMaxLevel(l) : 0,
      untilNextStep: left === undefined ? undefined : Math.max(0, left), stepUnit: l?.every.unit,
    };
  }

  /** The tick after the last one produced; undefined once the ladder has stopped at its target. */
  next(): Tick | undefined {
    if (this.finished) return undefined;
    if (this.slot === 0 && !this.startBar()) return undefined;
    else if (this.slot !== 0 && this.pending) this.applyLive();

    const s = this.s;
    const n = SUB_COUNT[s.subdivision];
    const beat = Math.floor(this.slot / n), sub = this.slot % n;
    const level = s.accents[this.slot] ?? 1;
    const audible = level > 0 && !this.silent;
    const tick: Tick = {
      time: this.t, bar: this.bar, slot: this.slot, beat, sub, level,
      role: level === 2 ? "accent" : sub === 0 ? "beat" : "sub", audible, barStart: this.slot === 0, bpm: this.bpm, silentBar: this.silent,
      silentBarsLeft: this.silent && s.silentBars?.mode === "fixed" ? s.silentBars.play + s.silentBars.mute - this.cycleBar : undefined,
    };

    const dur = secondsPerBeat(this.bpm, s.tempoUnit, s.beatUnit) / n;
    this.t += dur;
    this.timeAtLevel += dur;
    this.slot++;
    if (this.slot >= slotsPerBar(s)) {
      this.slot = 0;
      this.bar++;
      this.barsAtLevel++;
      this.cycleBar++;
    }
    return tick;
  }

  /** All ticks that start before `limit` (seconds). */
  ticksUntil(limit: number): Tick[] {
    const out: Tick[] = [];
    while (!this.finished && this.t < limit) {
      const t = this.next();
      if (!t) break;
      out.push(t);
    }
    return out;
  }

  peekTime(): number {
    return this.t;
  }

  /** Mid-bar changes: tempo, sound and accents of unchanged length apply at once. */
  private applyLive(): void {
    const p = this.pending!;
    if (!p.ladder && !this.s.ladder) this.bpm = p.bpm;
    this.s = { ...this.s, sound: p.sound, tempoUnit: p.tempoUnit };
    if (p.accents.length === this.s.accents.length && sameStructure(this.s, { ...p, accents: p.accents })) this.s = { ...this.s, accents: p.accents };
  }

  /** Called on slot 0. Returns false if the scheduler has finished. */
  private startBar(): boolean {
    if (this.pending) {
      const p = this.pending;
      this.pending = undefined;
      const ladderChanged = JSON.stringify(p.ladder ?? null) !== JSON.stringify(this.s.ladder ?? null);
      const silentChanged = JSON.stringify(p.silentBars ?? null) !== JSON.stringify(this.s.silentBars ?? null);
      this.s = p;
      if (ladderChanged) this.resetLadder = true;
      if (silentChanged) { this.cycleBar = 0; this.silentRun = 0; }
      if (!p.ladder) this.bpm = p.bpm;
    }
    const l = this.s.ladder;
    if (l) {
      if (this.resetLadder) {
        this.resetLadder = false;
        this.seq = 0; this.atTarget = false; this.barsAtLevel = 0; this.timeAtLevel = 0;
        this.bpm = l.from;
      } else if (this.backRequested) {
        this.seq = Math.max(0, this.seq - 1);
        this.atTarget = false; this.barsAtLevel = 0; this.timeAtLevel = 0;
        this.bpm = ladderBpm(l, Math.min(ladderLevel(this.seq, l.pendulum), ladderMaxLevel(l)));
      } else if (!this.frozen) {
        const due = l.every.unit === "bars" ? this.barsAtLevel >= l.every.value : this.timeAtLevel >= l.every.value - 1e-9;
        if (due && this.bar > 0) {
          if (this.atTarget) {
            if (l.atTarget === "stop") { this.finished = true; return false; }
          } else {
            this.seq++;
            const level = Math.min(ladderLevel(this.seq, l.pendulum), ladderMaxLevel(l));
            this.bpm = ladderBpm(l, level);
            this.barsAtLevel = 0; this.timeAtLevel = 0;
            if (level >= ladderMaxLevel(l)) this.atTarget = true;
          }
        }
      }
      this.backRequested = false;
    }

    // silent bars
    const sb = this.s.silentBars;
    if (!sb) this.silent = false;
    else if (sb.mode === "fixed") this.silent = this.cycleBar % (sb.play + sb.mute) >= sb.play;
    else {
      const wants = this.bar > 0 && this.rng.next() < sb.probability;
      this.silent = wants && this.silentRun < MAX_SILENT_RUN;
    }
    this.silentRun = this.silent ? this.silentRun + 1 : 0;
    return true;
  }
}
