import type { Audition, Exercise } from "../db/types";
import { daysUntil } from "../db/auditions";
import { daysSince } from "../lib/exerciseQuery";
import { levelOf, type Readiness } from "../auditions/readiness";
import type { WeightFactor } from "./select";

/** All thresholds of the audition mode in one place. */
export const AUDITION_RULES = {
  /** Auditions further away than this do not count for the rotation (8 weeks). */
  horizonDays: 56,
  /** Wanted interval in days between two plays of a piece, per readiness. */
  intervalDays: { new: 1, shaky: 1.5, solid: 3.5, ready: 6 } as Record<Readiness, number>,
  levelFactor: { new: 1.5, shaky: 1.4, solid: 1.0, ready: 0.7 } as Record<Readiness, number>,
  minWeight: 0.2,
  /** Share of the repertoire time for required pieces. */
  requiredShare: 0.3,
  requiredShareLastWeek: 0.4,
  /** Repertoire share multipliers by days until the audition (taken from technique). */
  boostFar: 1.3, // 28..8 days
  boostNear: 1.5, // 7..2 days
  /** Day before the audition (taper): at most this long. */
  taperMaxMin: 45,
  /** Audition day: warm-up programme length. */
  auditionDayMin: 20,
} as const;

export type DayMode = "normal" | "taper" | "auditionDay";

export interface PieceInfo {
  required: boolean;
  instrument?: string;
  /** Weeks until the nearest audition containing the piece. */
  weeks: number;
}

export interface AuditionPlan {
  mode: DayMode;
  /** Days until the nearest audition (0 = today). */
  daysToNext: number;
  /** Pieces of all upcoming auditions in the horizon, keyed by exercise id. */
  pieces: ReadonlyMap<string, PieceInfo>;
}

/** Planned auditions that have not passed and lie within the horizon. */
export function upcomingAuditions(auditions: readonly Audition[], now: Date): Audition[] {
  return auditions.filter((a) => {
    if (a.status !== "planned") return false;
    const d = daysUntil(a.date, now);
    return d >= 0 && d <= AUDITION_RULES.horizonDays;
  });
}

/**
 * The plan for today, or undefined if no audition is in the next 8 weeks. The pieces are the union of all of these
 * auditions; a piece required in one of them counts as required, its distance is the one of the nearest audition.
 */
export function planFor(auditions: readonly Audition[], now: Date): AuditionPlan | undefined {
  const up = upcomingAuditions(auditions, now);
  if (!up.length) return undefined;
  const pieces = new Map<string, PieceInfo>();
  let daysToNext = Infinity;
  for (const a of [...up].sort((x, y) => x.date.localeCompare(y.date))) {
    const days = daysUntil(a.date, now);
    daysToNext = Math.min(daysToNext, days);
    for (const it of a.items) {
      const prev = pieces.get(it.exerciseId);
      pieces.set(it.exerciseId, {
        required: (prev?.required ?? false) || it.kind === "required",
        instrument: prev?.instrument ?? it.instrument,
        weeks: Math.min(prev?.weeks ?? Infinity, days / 7),
      });
    }
  }
  const mode: DayMode = daysToNext === 0 ? "auditionDay" : daysToNext === 1 ? "taper" : "normal";
  return { mode, daysToNext, pieces };
}

/** Factor by which the repertoire share grows near the audition (1 = unchanged). */
export function repertoireBoost(daysToNext: number): number {
  if (daysToNext > 28) return 1;
  if (daysToNext >= 8) return AUDITION_RULES.boostFar;
  return AUDITION_RULES.boostNear;
}

export const requiredShare = (daysToNext: number) =>
  daysToNext <= 7 ? AUDITION_RULES.requiredShareLastWeek : AUDITION_RULES.requiredShare;

/** Spaced-repetition weight of a piece: max(0.2, due) × level factor × proximity. */
export function pieceWeight(e: Exercise, info: PieceInfo | undefined, now: Date): number {
  const R = AUDITION_RULES;
  const level = levelOf(e);
  const days = daysSince(e.lastPracticedAt, now);
  const due = Number.isFinite(days) ? days / R.intervalDays[level] : 3; // never played: clearly due
  const near = 1 + (8 - Math.min(8, info?.weeks ?? 8)) * 0.1;
  return Math.max(R.minWeight, due) * R.levelFactor[level] * near;
}

/** Weight factor for the generator context. */
export const auditionFactor = (plan: AuditionPlan): WeightFactor => (e, ctx) => pieceWeight(e, plan.pieces.get(e.id), ctx.now);

/** Instrument of a piece for the audition (programme entry first, then the exercise default). */
export const instrumentOf = (e: Exercise, plan: AuditionPlan): string | undefined => plan.pieces.get(e.id)?.instrument ?? e.defaultInstrument;

/**
 * Groups items by instrument so there are few changes. The first group is the instrument of the first required piece
 * (otherwise the largest group); items without an instrument join the first group. Order within a group is kept.
 */
export function bundleByInstrument<T extends { exerciseId: string }>(
  items: readonly T[], instrumentOfId: (id: string) => string | undefined, requiredIds: ReadonlySet<string>,
): T[] {
  const groups = new Map<string, T[]>();
  const first = items.find((i) => requiredIds.has(i.exerciseId) && instrumentOfId(i.exerciseId));
  const lead = first ? instrumentOfId(first.exerciseId)! : undefined;
  const withInstr = items.filter((i) => instrumentOfId(i.exerciseId));
  const fallback = lead ?? mostCommon(withInstr.map((i) => instrumentOfId(i.exerciseId)!));
  for (const it of items) {
    const key = instrumentOfId(it.exerciseId) ?? fallback ?? "";
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(it);
  }
  const keys = [...groups.keys()].sort((a, b) => {
    if (a === fallback) return -1;
    if (b === fallback) return 1;
    return groups.get(b)!.length - groups.get(a)!.length;
  });
  return keys.flatMap((k) => groups.get(k)!);
}

function mostCommon(xs: string[]): string | undefined {
  const n = new Map<string, number>();
  for (const x of xs) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** Nearest upcoming audition (the one whose limits apply today). */
export function nearestUpcoming(auditions: readonly Audition[], now: Date): Audition | undefined {
  return [...upcomingAuditions(auditions, now)].sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? "").localeCompare(b.time ?? ""))[0];
}

export interface TodayLength {
  lengthMin: number;
  /** Minutes left until the daily limit (can be 0 or negative: limit reached). */
  remainingMin: number;
  limitReached: boolean;
}

/**
 * Length of today's suggestion (without calendar data): the last used length, capped by the daily playing limit minus
 * what was already played today, rounded down to 5 minutes (at least 10). Taper day: at most 45; audition day: 20.
 */
export function todayLength(mode: DayMode, lastLengthMin: number, limitMin: number, playedTodayMin: number): TodayLength {
  const remainingMin = limitMin - playedTodayMin;
  const cap = Math.max(10, Math.floor(Math.max(0, remainingMin) / 5) * 5);
  let len = Math.min(lastLengthMin, cap);
  if (mode === "taper") len = Math.min(len, AUDITION_RULES.taperMaxMin);
  if (mode === "auditionDay") len = AUDITION_RULES.auditionDayMin;
  len = Math.min(180, Math.max(10, Math.round(len / 5) * 5));
  return { lengthMin: len, remainingMin, limitReached: remainingMin <= 0 };
}

// ----- today's suggestion with calendar data --------------------------------------------------------------------

/** Above this available time the app suggests two sessions instead of one. */
export const TWO_UNITS_ABOVE_MIN = 90;

export interface TodayUnit {
  lengthMin: number;
  label: string;
}

export interface TodaySuggestion {
  units: TodayUnit[];
  /** Minutes left until the daily limit (can be 0 or negative). */
  remainingMin: number;
  limitReached: boolean;
  /** The length comes from the calendar (otherwise: last used length). */
  fromCalendar: boolean;
  /** The calendar leaves no time today (a short session is suggested anyway). */
  noTime: boolean;
}

const round5 = (n: number) => Math.round(n / 5) * 5;
const floor5 = (n: number) => Math.floor(Math.max(0, n) / 5) * 5;

/**
 * Suggestion for today. Without calendar data: `todayLength`. With data: the free time from now on, capped by the daily
 * limit minus the duty load (already in `capMin`) minus the time played today. More than 90 minutes: two sessions
 * (about 45 % / 55 %); the second one is only generated when tapped so it sees the state after the first.
 * Taper day and audition day keep their own short lengths.
 */
export function todaySuggestion(p: {
  mode: DayMode; lastLengthMin: number; limitMin: number; playedTodayMin: number;
  /** from `dayAvailability(today, ..., now)`; undefined or hasData false = no calendar data */
  day?: { hasData: boolean; freeMin: number; capMin: number; windows: { start: number }[] };
}): TodaySuggestion {
  const remainingMin = p.limitMin - p.playedTodayMin;
  if (!p.day?.hasData) {
    const t = todayLength(p.mode, p.lastLengthMin, p.limitMin, p.playedTodayMin);
    return { units: [{ lengthMin: t.lengthMin, label: "Heute" }], remainingMin, limitReached: t.limitReached, fromCalendar: false, noTime: false };
  }
  const avail = floor5(Math.min(p.day.freeMin, p.day.capMin - p.playedTodayMin));
  const noTime = avail < 10;
  const limitReached = remainingMin <= 0;
  const morning = (p.day.windows[0] ? new Date(p.day.windows[0].start).getHours() : 12) < 12;
  if (p.mode === "taper" || p.mode === "auditionDay") {
    const len = p.mode === "taper" ? Math.min(AUDITION_RULES.taperMaxMin, Math.max(10, avail)) : AUDITION_RULES.auditionDayMin;
    return { units: [{ lengthMin: Math.max(10, round5(len)), label: "Heute" }], remainingMin, limitReached, fromCalendar: true, noTime };
  }
  if (noTime) return { units: [{ lengthMin: 10, label: "Heute" }], remainingMin, limitReached, fromCalendar: true, noTime: true };
  if (avail > TWO_UNITS_ABOVE_MIN) {
    const first = Math.min(180, floor5(avail * 0.45)), second = Math.min(180, avail - first);
    return {
      units: [{ lengthMin: first, label: morning ? "Vormittag" : "Nachmittag" }, { lengthMin: second, label: morning ? "Nachmittag" : "Abend" }],
      remainingMin, limitReached, fromCalendar: true, noTime: false,
    };
  }
  return { units: [{ lengthMin: Math.min(180, avail), label: "Heute" }], remainingMin, limitReached, fromCalendar: true, noTime: false };
}
