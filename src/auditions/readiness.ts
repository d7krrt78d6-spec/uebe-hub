import type { Audition, AuditionItem, Exercise } from "../db/types";
import { daysSince } from "../lib/exerciseQuery";

/** Readiness of a piece for an audition. Global per exercise, so it applies to all auditions. */

export type Readiness = NonNullable<Exercise["readiness"]>;
export const LEVELS: readonly Readiness[] = ["new", "shaky", "solid", "ready"];
export const DEFAULT_NAMES: readonly [string, string, string, string] = ["Neu", "Unsicher", "Sicher", "Probespielreif"];

/** Traffic-light colours (ready = green, solid = amber, shaky = red, new = grey). */
export const LEVEL_COLOR: Record<Readiness, string> = { new: "#8a8f98", shaky: "#d84a3c", solid: "#e0a21f", ready: "#2e9d57" };

export const levelOf = (e: Pick<Exercise, "readiness"> | undefined): Readiness => e?.readiness ?? "new";
export const levelIndex = (r: Readiness) => LEVELS.indexOf(r);
export const levelName = (r: Readiness, names: readonly string[] = DEFAULT_NAMES) => names[levelIndex(r)] ?? DEFAULT_NAMES[levelIndex(r)];

export const WARN_NOT_PLAYED_DAYS = 7;
export const WARN_NEW_DAYS_LEFT = 14;

export interface Progress {
  total: number;
  ready: number;
  counts: Record<Readiness, number>;
}

export function progress(items: readonly AuditionItem[], exercises: ReadonlyMap<string, Exercise>): Progress {
  const counts: Record<Readiness, number> = { new: 0, shaky: 0, solid: 0, ready: 0 };
  for (const it of items) counts[levelOf(exercises.get(it.exerciseId))]++;
  return { total: items.length, ready: counts.ready, counts };
}

export type Warning =
  | { kind: "noMusic" }
  | { kind: "notPlayed"; days: number | null }
  | { kind: "stillNew"; daysLeft: number }
  | { kind: "missing" };

/**
 * Warnings for one programme item: no music, not played for more than 7 days (or never), still "new" with less
 * than 14 days left. `daysLeft` is the time to the audition; for past or finished auditions there are none.
 */
export function warnings(e: Exercise | undefined, daysLeft: number, now: Date): Warning[] {
  if (!e) return [{ kind: "missing" }];
  if (daysLeft < 0) return [];
  const out: Warning[] = [];
  if (!e.pageRefs.length) out.push({ kind: "noMusic" });
  const since = daysSince(e.lastPracticedAt, now);
  if (since > WARN_NOT_PLAYED_DAYS) out.push({ kind: "notPlayed", days: Number.isFinite(since) ? Math.floor(since) : null });
  if (levelOf(e) === "new" && daysLeft < WARN_NEW_DAYS_LEFT) out.push({ kind: "stillNew", daysLeft });
  return out;
}

export function warningText(w: Warning): string {
  switch (w.kind) {
    case "missing": return "Übung gelöscht";
    case "noMusic": return "Noten fehlen";
    case "notPlayed": return w.days === null ? "noch nie gespielt" : `seit ${w.days} Tagen nicht gespielt`;
    case "stillNew": return `noch „neu“, nur noch ${w.daysLeft} ${w.daysLeft === 1 ? "Tag" : "Tage"}`;
  }
}

export type SortKey = "order" | "level" | "lastPlayed";

/** Sorted view of the programme; "order" is the order of the invitation. The returned indices point into `items`. */
export function sortedIndices(items: readonly AuditionItem[], exercises: ReadonlyMap<string, Exercise>, key: SortKey, now: Date): number[] {
  const idx = items.map((_, i) => i);
  if (key === "order") return idx;
  const ex = (i: number) => exercises.get(items[i].exerciseId);
  return idx.sort((a, b) => {
    if (key === "level") return levelIndex(levelOf(ex(a))) - levelIndex(levelOf(ex(b))) || a - b; // weakest first
    const da = daysSince(ex(a)?.lastPracticedAt, now), db = daysSince(ex(b)?.lastPracticedAt, now);
    return (db === da ? 0 : db > da ? 1 : -1) || a - b; // longest ago first, never played on top
  });
}

export function summaryText(a: Pick<Audition, "items">, p: Progress): string {
  return `${p.ready} von ${a.items.length} probespielreif`;
}
