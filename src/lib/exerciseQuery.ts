import type { Category, Exercise, Phase, Source } from "../db/types";
import { naturalCompare } from "../import/natsort";

export const STALE_DAYS = 14;

export interface Filters {
  search: string;
  categoryIds: string[]; // match any
  sourceId: string; // "" = all
  difficulty: number; // 0 = all
  favoritesOnly: boolean;
  activeState: "all" | "active" | "inactive";
  staleOnly: boolean;
}

export type SortKey = "title" | "source" | "lastPracticed" | "difficulty";

export interface QueryContext {
  sources: ReadonlyMap<string, Pick<Source, "title">>;
  /** pageId -> index within its source */
  pageIndex: ReadonlyMap<string, number>;
  now: Date;
}

export const defaultFilters = (): Filters => ({
  search: "", categoryIds: [], sourceId: "", difficulty: 0, favoritesOnly: false, activeState: "all", staleOnly: false,
});

export const filtersActive = (f: Filters) => JSON.stringify(f) !== JSON.stringify(defaultFilters());

/** Lowercase and strip diacritics so "ubung" finds "Übung". */
export function normalizeText(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export const mainCategoryId = (e: Pick<Exercise, "categoryIds">): string | undefined => e.categoryIds[0];

export function phaseOf(e: Pick<Exercise, "categoryIds">, categories: readonly Category[]): Phase | undefined {
  const id = mainCategoryId(e);
  return categories.find((c) => c.id === id)?.phase;
}

export function daysSince(iso: string | undefined, now: Date): number {
  if (!iso) return Infinity;
  return (now.getTime() - new Date(iso).getTime()) / 86_400_000;
}

export function matchesFilters(e: Exercise, f: Filters, ctx: QueryContext): boolean {
  if (f.categoryIds.length && !e.categoryIds.some((id) => f.categoryIds.includes(id))) return false;
  if (f.sourceId && e.sourceId !== f.sourceId) return false;
  if (f.difficulty && e.difficulty !== f.difficulty) return false;
  if (f.favoritesOnly && !e.favorite) return false;
  if (f.activeState === "active" && !e.active) return false;
  if (f.activeState === "inactive" && e.active) return false;
  if (f.staleOnly && daysSince(e.lastPracticedAt, ctx.now) <= STALE_DAYS) return false;
  const q = normalizeText(f.search.trim());
  if (q) {
    const hay = normalizeText(
      [e.title, e.sourceId ? ctx.sources.get(e.sourceId)?.title ?? "" : "", ...e.tags, e.instructions ?? ""].join("\n"),
    );
    if (!q.split(/\s+/).every((word) => hay.includes(word))) return false;
  }
  return true;
}

function firstPage(e: Exercise, ctx: QueryContext): number {
  const idx = e.pageRefs.map((r) => ctx.pageIndex.get(r.pageId)).filter((v): v is number => v !== undefined);
  return idx.length ? Math.min(...idx) : Infinity;
}

export function sortExercises(list: readonly Exercise[], key: SortKey, ctx: QueryContext): Exercise[] {
  const byTitle = (a: Exercise, b: Exercise) => naturalCompare(a.title, b.title);
  const out = [...list];
  switch (key) {
    case "title":
      return out.sort(byTitle);
    case "difficulty":
      return out.sort((a, b) => a.difficulty - b.difficulty || byTitle(a, b));
    case "lastPracticed": // most recent first, never practiced last
      return out.sort((a, b) => daysSince(a.lastPracticedAt, ctx.now) - daysSince(b.lastPracticedAt, ctx.now) || byTitle(a, b));
    case "source":
      return out.sort((a, b) => {
        const sa = a.sourceId ? ctx.sources.get(a.sourceId)?.title ?? "￿" : "￿";
        const sb = b.sourceId ? ctx.sources.get(b.sourceId)?.title ?? "￿" : "￿";
        const c = naturalCompare(sa, sb);
        if (c) return c;
        const pa = firstPage(a, ctx), pb = firstPage(b, ctx);
        if (pa !== pb) return pa === Infinity ? 1 : pb === Infinity ? -1 : pa - pb;
        return byTitle(a, b);
      });
  }
}
