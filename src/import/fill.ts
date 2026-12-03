import type { Page } from "../db/types";

/** "Fehlende Seiten auffüllen": maps the pages of the user's own edition onto the placeholder pages of a source. */

export interface FillRow {
  pageId: string;
  /** 0-based position in the source */
  pageIndex: number;
  label?: string;
  /** Index into the list of file pages (0-based) or null if the file has no page for it. */
  itemIndex: number | null;
}

/**
 * Pages are assigned in order: file page 1 -> source page index 0, and so on. `offset` is the number of extra
 * pages at the start of the file (a cover, say): file page index = page index + offset. A negative offset skips
 * the first source pages (the file starts later in the book). Only placeholder pages are filled.
 */
export function planFill(
  placeholders: readonly Pick<Page, "id" | "index" | "label">[], itemCount: number, offset: number,
): FillRow[] {
  return [...placeholders]
    .sort((a, b) => a.index - b.index)
    .map((p) => {
      const item = p.index + offset;
      return { pageId: p.id, pageIndex: p.index, label: p.label, itemIndex: item >= 0 && item < itemCount ? item : null };
    });
}

/** Single-page mode: exactly one placeholder receives file page number `itemNumber` (1-based). */
export function planSingle(page: Pick<Page, "id" | "index" | "label">, itemCount: number, itemNumber: number): FillRow[] {
  const item = itemNumber - 1;
  return [{ pageId: page.id, pageIndex: page.index, label: page.label, itemIndex: item >= 0 && item < itemCount ? item : null }];
}
