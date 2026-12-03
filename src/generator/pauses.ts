import type { Phase } from "../db/types";

export const PAUSE_INTERVAL_MIN = 13; // "after about 10-15 minutes of playing"
export const PAUSE_MIN = 1;
export const PAUSE_MAX = 3;

export interface PlannedPause {
  /** The pause is inserted after the item with this index. */
  afterIndex: number;
  durationMin: number;
}

function splitEvenly(total: number, parts: number): number[] {
  return Array.from({ length: parts }, (_, i) => Math.floor(total / parts) + (i < total % parts ? 1 : 0));
}

/**
 * Places pauses between exercises. Rules: never at the start, never after the last item,
 * never inside or directly after the warm-up block. Each pause lasts 1-3 minutes.
 * Returns the pauses and how many minutes they absorbed (can be less than `totalPause`
 * if there are too few places; the caller then gives the rest to the exercises).
 */
export function placePauses(
  items: readonly { durationMin: number; phase: Phase }[],
  totalPause: number,
  /** One additional long pause (part of `totalPause`) around the middle of the session. */
  longPause = 0,
): { pauses: PlannedPause[]; absorbed: number } {
  if (totalPause <= 0 || items.length < 2) return { pauses: [], absorbed: 0 };

  const cum: number[] = [];
  let t = 0;
  for (const it of items) cum.push((t += it.durationMin));
  const play = t;

  const candidates: number[] = [];
  for (let i = 0; i < items.length - 1; i++) if (items[i].phase !== "warmup") candidates.push(i);
  if (!candidates.length) return { pauses: [], absorbed: 0 };

  // the long pause sits at the boundary closest to the middle of the playing time
  const long: PlannedPause[] = [];
  if (longPause > 0 && longPause <= totalPause) {
    let best = candidates[0];
    for (const c of candidates) if (Math.abs(cum[c] - play / 2) < Math.abs(cum[best] - play / 2)) best = c;
    long.push({ afterIndex: best, durationMin: longPause });
    candidates.splice(candidates.indexOf(best), 1);
    totalPause -= longPause;
    if (totalPause <= 0 || !candidates.length) return { pauses: long, absorbed: longPause };
  }

  const wanted = Math.round(play / PAUSE_INTERVAL_MIN);
  const k = Math.min(
    Math.max(wanted - long.length, Math.ceil(totalPause / PAUSE_MAX)),
    totalPause,
    candidates.length,
  );
  const absorbed = Math.min(totalPause, k * PAUSE_MAX);
  const durations = splitEvenly(absorbed, k).sort((a, b) => b - a);

  const free = new Set(candidates);
  const chosen: number[] = [];
  for (let j = 1; j <= k; j++) {
    const target = (j * play) / (k + 1);
    let best = -1, bestDist = Infinity;
    for (const c of free) {
      const d = Math.abs(cum[c] - target);
      if (d < bestDist) { best = c; bestDist = d; }
    }
    free.delete(best);
    chosen.push(best);
  }
  chosen.sort((a, b) => a - b);
  const regular = chosen.map((afterIndex, i) => ({ afterIndex, durationMin: durations[i] }));
  const all = [...regular, ...long].sort((a, b) => a.afterIndex - b.afterIndex);
  return { pauses: all, absorbed: absorbed + (long.length ? longPause : 0) };
}
