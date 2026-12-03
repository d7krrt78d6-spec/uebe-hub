import type { UebeHubDB } from "../db/db";

export interface PageProblem {
  pageId: string;
  sourceTitle: string;
  /** 1-based position in the source */
  pageNumber: number;
  label?: string;
  reason: string;
}

export interface ImageCheck {
  total: number;
  readable: number;
  /** Pages without a stored image: placeholder pages (e.g. from an imported share file), not an error. */
  placeholders: number;
  problems: PageProblem[];
  /** Stored size per page, used to plan backup parts without reading everything again. */
  sizes: Map<string, number>;
}

/**
 * Reads every stored page image once for real (not just its metadata) and reports pages whose image is
 * missing, empty, unreadable or not a JPEG. WebKit has had bugs where stored blobs become unreadable.
 */
export async function checkImages(
  db: UebeHubDB, onProgress: (done: number, total: number) => void = () => {}, onlyPageIds?: ReadonlySet<string>,
): Promise<ImageCheck> {
  const pages = (await db.pages.toArray()).filter((p) => !onlyPageIds || onlyPageIds.has(p.id)).sort((a, b) => a.sourceId.localeCompare(b.sourceId) || a.index - b.index);
  const sources = new Map((await db.sources.toArray()).map((s) => [s.id, s.title]));
  const problems: PageProblem[] = [];
  const sizes = new Map<string, number>();
  let readable = 0;
  let placeholders = 0;

  for (const [i, page] of pages.entries()) {
    const problem = (reason: string) =>
      problems.push({ pageId: page.id, sourceTitle: sources.get(page.sourceId) ?? "unbekannte Quelle", pageNumber: page.index + 1, label: page.label, reason });
    try {
      const img = await db.pageImages.get(page.blobId);
      if (!img) placeholders++; // placeholder page: structure only, the music is imported later
      else if (!img.blob || img.blob.size === 0) problem("Bild ist leer");
      else {
        const head = new Uint8Array(await img.blob.slice(0, 16).arrayBuffer());
        if (head.length < 3) problem("Bild nicht lesbar");
        else if (head[0] !== 0xff || head[1] !== 0xd8) problem("Bild ist kein gültiges JPEG");
        else {
          readable++;
          sizes.set(page.id, img.blob.size);
        }
      }
    } catch (e) {
      problem(`Bild nicht lesbar (${e instanceof Error ? e.message : String(e)})`);
    }
    if (i % 10 === 0 || i === pages.length - 1) {
      onProgress(i + 1, pages.length);
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  return { total: pages.length, readable, placeholders, problems, sizes };
}

export function describeProblems(check: ImageCheck, max = 8): string {
  const lines = check.problems.slice(0, max).map(
    (p) => `${p.sourceTitle}, Seite ${p.pageNumber}${p.label ? ` (gedruckt ${p.label})` : ""}: ${p.reason}`,
  );
  if (check.problems.length > max) lines.push(`… und ${check.problems.length - max} weitere`);
  return lines.join("\n");
}
