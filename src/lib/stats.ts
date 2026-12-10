import type { Category, Exercise, Session } from "../db/types";
import { daysSince } from "./exerciseQuery";

/** Pure statistics for history and start page. Weeks start on Monday, days are local days of `startedAt`. */

export const BACKUP_DUE_DAYS = 14;

export function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

export function startOfWeek(d: Date): Date {
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  return addDays(day, -((day.getDay() + 6) % 7));
}

/** ISO 8601 week number. */
export function isoWeek(d: Date): number {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - dayNum);
  const yearStart = Date.UTC(t.getUTCFullYear(), 0, 1);
  return Math.ceil(((t.getTime() - yearStart) / 86_400_000 + 1) / 7);
}

export function sessionsInWeek(sessions: readonly Session[], weekStart: Date): Session[] {
  const end = addDays(weekStart, 7).getTime();
  return sessions.filter((s) => {
    const t = new Date(s.startedAt).getTime();
    return t >= weekStart.getTime() && t < end;
  });
}

/** Playing time of the week (work without the instrument is counted separately, see `weekOffMinutes`). */
export const weekMinutes = (sessions: readonly Session[], weekStart: Date): number =>
  sessionsInWeek(sessions, weekStart).filter((s) => s.kind !== "offInstrument").reduce((a, s) => a + s.actualMin, 0);

export const weekOffMinutes = (sessions: readonly Session[], weekStart: Date): number =>
  sessionsInWeek(sessions, weekStart).filter((s) => s.kind === "offInstrument").reduce((a, s) => a + s.actualMin, 0);

export function minutesPerDay(sessions: readonly Session[], weekStart: Date, off = false): { date: Date; minutes: number }[] {
  const days = Array.from({ length: 7 }, (_, i) => ({ date: addDays(weekStart, i), minutes: 0 }));
  for (const s of sessionsInWeek(sessions, weekStart)) {
    if ((s.kind === "offInstrument") !== off) continue;
    const d = new Date(s.startedAt);
    const idx = Math.floor((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - weekStart.getTime()) / 86_400_000 + 0.5);
    if (days[idx]) days[idx].minutes += s.actualMin;
  }
  return days;
}

export interface CategoryMinutes {
  id: string | null;
  name: string;
  color: string;
  minutes: number;
}

/** Exercise minutes of the week per main category of the exercise (pauses are not included). */
export function minutesPerCategory(
  sessions: readonly Session[], exercises: readonly Exercise[], categories: readonly Category[], weekStart: Date,
): CategoryMinutes[] {
  const ex = new Map(exercises.map((e) => [e.id, e]));
  const cat = new Map(categories.map((c) => [c.id, c]));
  const acc = new Map<string | null, CategoryMinutes>();
  for (const s of sessionsInWeek(sessions, weekStart)) {
    if (s.kind === "offInstrument") continue;
    for (const entry of s.entries) {
      const c = cat.get(ex.get(entry.exerciseId)?.categoryIds[0] ?? "");
      const key = c?.id ?? null;
      const row = acc.get(key) ?? { id: key, name: c?.name ?? "Gelöschte Übung", color: c?.color ?? "#8a8f98", minutes: 0 };
      row.minutes += entry.actualMin;
      acc.set(key, row);
    }
  }
  return [...acc.values()].filter((r) => r.minutes > 0).sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name, "de"));
}

export const latestSession = (sessions: readonly Session[]): Session | undefined =>
  [...sessions].sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];

/** The exercises practised longest ago (never practised first), active ones only. */
export function staleExercises(exercises: readonly Exercise[], limit = 5): Exercise[] {
  return exercises
    .filter((e) => e.active)
    .sort((a, b) => (a.lastPracticedAt ?? "").localeCompare(b.lastPracticedAt ?? "") || a.title.localeCompare(b.title, "de", { numeric: true }))
    .slice(0, limit);
}

/** Backup reminder: older than 14 days, or never made while there is data worth saving. */
export function backupStatus(
  lastBackupAt: string | undefined, now: Date, hasData: boolean, limitDays = BACKUP_DUE_DAYS,
): { due: boolean; days?: number } {
  if (!lastBackupAt) return { due: hasData };
  const days = Math.floor(daysSince(lastBackupAt, now));
  return { due: days > limitDays, days };
}

export function agoLabel(iso: string | undefined, now: Date): string {
  if (!iso) return "noch nie";
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(new Date(iso))) / 86_400_000);
  if (days <= 0) return "heute";
  if (days === 1) return "gestern";
  return `vor ${days} Tagen`;
}
