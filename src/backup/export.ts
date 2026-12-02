import JSZip from "jszip";
import type { UebeHubDB } from "../db/db";
import { SCHEMA_VERSION } from "../db/db";
import { loadSettings } from "../db/settings";
import { BACKUP_APP, DATA_FILE, backupFileName, pageFile, summarize, type BackupData, type BackupSummary } from "./format";

export interface ExportProgress {
  phase: "read" | "zip";
  /** 0..100 */
  percent: number;
  detail?: string;
}

export interface ExportResult {
  blob: Blob;
  fileName: string;
  summary: BackupSummary;
  /** Pages whose image was missing in the database (should be 0). */
  missingImages: number;
}

/**
 * Builds the backup ZIP. Images are stored without compression (JPEG is already compressed), which
 * keeps the export fast. The exported settings carry lastBackupAt = now, so a restore knows this backup is the latest.
 */
export async function createBackup(
  db: UebeHubDB, onProgress: (p: ExportProgress) => void = () => {}, now: Date = new Date(),
): Promise<ExportResult> {
  const exportedAt = now.toISOString();
  const settings = await loadSettings(db);

  const data: BackupData = {
    app: BACKUP_APP,
    schemaVersion: SCHEMA_VERSION,
    exportedAt,
    categories: await db.categories.toArray(),
    sources: await db.sources.toArray(),
    pages: await db.pages.toArray(),
    exercises: await db.exercises.toArray(),
    programs: await db.programs.toArray(),
    sessions: await db.sessions.toArray(),
    settings: [{ ...settings, lastBackupAt: exportedAt }],
  };

  const zip = new JSZip();
  zip.file(DATA_FILE, JSON.stringify(data, null, 1), { compression: "DEFLATE" });

  let missingImages = 0;
  for (const [i, page] of data.pages.entries()) {
    const img = await db.pageImages.get(page.blobId);
    if (img) zip.file(pageFile(page.id), img.blob, { compression: "STORE" });
    else missingImages++;
    if (i % 5 === 0 || i === data.pages.length - 1) {
      onProgress({ phase: "read", percent: Math.round(((i + 1) / Math.max(1, data.pages.length)) * 100), detail: `Seite ${i + 1} / ${data.pages.length}` });
      await new Promise((r) => setTimeout(r, 0)); // let the UI breathe
    }
  }

  const blob = await zip.generateAsync(
    { type: "blob", compression: "STORE", mimeType: "application/zip", streamFiles: true },
    (m) => onProgress({ phase: "zip", percent: Math.round(m.percent) }),
  );
  return { blob, fileName: backupFileName(now), summary: summarize(data), missingImages };
}
