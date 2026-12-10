import type { CalendarBlock, CalendarSource, Settings } from "../db/types";

/** Rules for the available practice time of a day (from the settings). */
export interface AvailabilityRules {
  /** "08:00" */
  from: string;
  to: string;
  bufferBeforeMin: number;
  bufferAfterMin: number;
  /** Share of the duty duration deducted from the daily playing limit (playing during the duty). */
  dutyFactor: number;
  /** Events whose title contains one of these words are ignored (case-insensitive). */
  ignoreWords: string[];
}

export const DEFAULT_RULES: AvailabilityRules = { from: "08:00", to: "22:00", bufferBeforeMin: 60, bufferAfterMin: 30, dutyFactor: 0.5, ignoreWords: ["Übezeit"] };

export const rulesFromSettings = (s: Partial<Settings> | null | undefined): AvailabilityRules => ({
  from: s?.practiceFrom ?? DEFAULT_RULES.from, to: s?.practiceTo ?? DEFAULT_RULES.to,
  bufferBeforeMin: s?.bufferBeforeMin ?? DEFAULT_RULES.bufferBeforeMin, bufferAfterMin: s?.bufferAfterMin ?? DEFAULT_RULES.bufferAfterMin,
  dutyFactor: s?.dutyFactor ?? DEFAULT_RULES.dutyFactor, ignoreWords: s?.ignoreWords ?? DEFAULT_RULES.ignoreWords,
});

export interface DayAvailability {
  date: string;
  /** A calendar covers this day. Without data nothing is blocked. */
  hasData: boolean;
  /** Free windows (ms), at least 15 minutes each. */
  windows: { start: number; end: number }[];
  freeMin: number;
  /** Duty time of the whole day (minutes). */
  dutyMin: number;
  /** Buffer minutes before/after duties inside the practice window. */
  bufferMin: number;
  /** Length of the practice window (after cutting off the past when `fromMs` is given). */
  windowMin: number;
  /** An all-day event of a blocking calendar. */
  blocked: boolean;
  /** An all-day event of a calendar that marks the day as free. */
  freeDay: boolean;
  /** Daily limit minus the duty load. */
  capMin: number;
  /** min(free time, cap), rounded down to 5. */
  recommendedMin: number;
}

const MIN = 60_000;
const floor5 = (n: number) => Math.floor(Math.max(0, n) / 5) * 5;

const localMs = (date: string, hhmm: string): number => {
  const [y, m, d] = date.split("-").map(Number);
  const [h, mi] = hhmm.split(":").map(Number);
  return new Date(y, m - 1, d, h || 0, mi || 0).getTime();
};

type Interval = [number, number];
function union(list: Interval[]): Interval[] {
  const out: Interval[] = [];
  for (const [s, e] of [...list].filter(([s, e]) => e > s).sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  return out;
}
const total = (list: Interval[]) => list.reduce((a, [s, e]) => a + (e - s), 0);
const clip = (list: Interval[], lo: number, hi: number): Interval[] => list.map(([s, e]) => [Math.max(s, lo), Math.min(e, hi)] as Interval).filter(([s, e]) => e > s);

const addDay = (date: string, n: number) => {
  const [y, m, d] = date.split("-").map(Number);
  const x = new Date(Date.UTC(y, m - 1, d + n));
  return x.toISOString().slice(0, 10);
};
export const addDaysIso = addDay;

/**
 * Free practice time of one day (local time of the device). `fromMs` cuts off the past (for today).
 * `limitMin` is the daily playing limit of the audition.
 */
export function dayAvailability(
  date: string, blocks: readonly CalendarBlock[], calendars: readonly CalendarSource[], rules: AvailabilityRules, limitMin: number, fromMs?: number,
): DayAvailability {
  const dayStart = localMs(date, "00:00"), dayEnd = localMs(addDay(date, 1), "00:00");
  const hasData = calendars.some((c) => c.from <= date && date <= c.to);
  const mode = new Map(calendars.map((c) => [c.id, c.allDay]));
  const ignored = (t: string) => rules.ignoreWords.some((w) => w.trim() && t.toLowerCase().includes(w.trim().toLowerCase()));

  const dayAll = blocks.filter((b) => b.allDay && b.start <= date && date < b.end);
  const blocked = dayAll.some((b) => mode.get(b.calendarId) === "block" && !ignored(b.title));
  const freeDay = dayAll.some((b) => mode.get(b.calendarId) === "free" && !ignored(b.title));

  const timed: Interval[] = blocks
    .filter((b) => !b.allDay && !ignored(b.title))
    .map((b) => [Date.parse(b.start), Date.parse(b.end)] as Interval)
    .filter(([s, e]) => e > dayStart && s < dayEnd && e >= s);
  const duty = union(clip(timed, dayStart, dayEnd));
  const dutyMin = Math.round(total(duty) / MIN);

  let wStart = localMs(date, rules.from);
  const wEnd = localMs(date, rules.to);
  if (fromMs !== undefined) wStart = Math.max(wStart, Math.ceil(fromMs / MIN) * MIN);
  const hasWindow = wEnd > wStart;
  const win: Interval = [wStart, Math.max(wStart, wEnd)];
  const buffered = union(timed.map(([s, e]) => [s - rules.bufferBeforeMin * MIN, e + rules.bufferAfterMin * MIN] as Interval));
  const busyInWin = union(clip(buffered, win[0], win[1]));
  const dutyInWin = union(clip(duty, win[0], win[1]));
  const free: Interval[] = [];
  let pos = win[0];
  for (const [s, e] of busyInWin) { if (s > pos) free.push([pos, s]); pos = Math.max(pos, e); }
  if (pos < win[1]) free.push([pos, win[1]]);
  const windows = blocked || !hasWindow ? [] : free.filter(([s, e]) => e - s >= 15 * MIN).map(([start, end]) => ({ start, end }));
  const freeMin = Math.round(windows.reduce((a, w) => a + (w.end - w.start), 0) / MIN);

  const dutyLoad = freeDay ? 0 : dutyMin * rules.dutyFactor;
  const capMin = Math.max(0, Math.round(limitMin - dutyLoad));
  return {
    date, hasData, windows, freeMin, dutyMin, windowMin: hasWindow ? Math.round((win[1] - win[0]) / MIN) : 0,
    bufferMin: Math.max(0, Math.round((total(busyInWin) - total(dutyInWin)) / MIN)), blocked, freeDay, capMin,
    recommendedMin: floor5(Math.min(freeMin, capMin)),
  };
}

/** Age of the newest import in days (undefined without calendars). */
export function importAgeDays(calendars: readonly CalendarSource[], now: Date): number | undefined {
  if (!calendars.length) return undefined;
  const newest = Math.max(...calendars.map((c) => Date.parse(c.importedAt)));
  return Math.floor((now.getTime() - newest) / 86_400_000);
}
