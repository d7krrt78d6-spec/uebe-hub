import { db } from "../db/db";
import { appendPage, refreshSource } from "../db/pages";
import { processImage } from "./imaging";
import { sortFilesNaturally } from "./natsort";
import { renderPdfPages } from "./pdf";

export interface ImportProgress {
  fileIndex: number;
  fileCount: number;
  fileName: string;
  /** Page within the current PDF (1-based), or undefined for images. */
  page?: number;
  pageTotal?: number;
  added: number;
}

export interface FileResult {
  name: string;
  /** Pages created from this file, in order (empty if the file failed). */
  pageIds: string[];
}

export interface ImportResult {
  added: number;
  /** One entry per file, in the (natural) import order. */
  files: FileResult[];
  errors: { file: string; message: string }[];
  cancelled: boolean;
}

export const isPdf = (f: File) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);
export const isImage = (f: File) => f.type.startsWith("image/") || /\.(jpe?g|png|heic|heif|webp|gif|tiff?)$/i.test(f.name);

/**
 * Imports files into a source in natural filename order. Each page is stored as soon as it is
 * rendered, so memory stays flat even for 200+ page PDFs and a cancel keeps what is done.
 */
export async function importFiles(
  sourceId: string,
  input: File[],
  onProgress: (p: ImportProgress) => void,
  signal?: AbortSignal,
): Promise<ImportResult> {
  const files = sortFilesNaturally(input);
  const result: ImportResult = { added: 0, files: [], errors: [], cancelled: false };
  try {
    for (const [i, file] of files.entries()) {
      if (signal?.aborted) break;
      const fileResult: FileResult = { name: file.name, pageIds: [] };
      result.files.push(fileResult);
      const base = { fileIndex: i + 1, fileCount: files.length, fileName: file.name };
      onProgress({ ...base, added: result.added });
      try {
        if (isPdf(file)) {
          for await (const p of renderPdfPages(file, signal)) {
            fileResult.pageIds.push((await appendPage(db, sourceId, { ...p, originFile: file.name })).id);
            result.added++;
            onProgress({ ...base, page: p.pageNumber, pageTotal: p.total, added: result.added });
          }
        } else if (isImage(file)) {
          fileResult.pageIds.push((await appendPage(db, sourceId, { ...(await processImage(file)), originFile: file.name })).id);
          result.added++;
          onProgress({ ...base, added: result.added });
        } else {
          result.errors.push({ file: file.name, message: "Dateityp wird nicht unterstützt." });
        }
      } catch (e) {
        result.errors.push({ file: file.name, message: e instanceof Error ? e.message : String(e) });
      }
    }
  } finally {
    result.cancelled = !!signal?.aborted;
    await refreshSource(db, sourceId);
  }
  return result;
}
