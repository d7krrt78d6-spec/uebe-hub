import JSZip from "jszip";
import type { UebeHubDB } from "../db/db";
import { defaultSettings, loadSettings } from "../db/settings";
import type { PageImage, PageThumb } from "../db/types";
import { uuid } from "../lib/id";
import {
  BackupError, DATA_FILE, migrateBackup, pageFile, parseBackupData, summarize, type BackupData, type BackupSummary,
} from "./format";

export interface InspectedBackup {
  zip: JSZip;
  data: BackupData;
  summary: BackupSummary;
}

/** Opens the ZIP, validates it and migrates older data. Nothing is written yet. */
export async function inspectBackup(file: Blob): Promise<InspectedBackup> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(file);
  } catch {
    throw new BackupError("Die Datei ist kein gültiges ZIP-Archiv.");
  }
  const entry = zip.file(DATA_FILE);
  if (!entry) throw new BackupError("Das ist kein Übe-Hub-Backup (data.json fehlt).");
  const data = migrateBackup(parseBackupData(await entry.async("text")));

  const missing = data.pages.filter((p) => !zip.file(pageFile(p.id)));
  if (missing.length) {
    throw new BackupError(`Das Backup ist unvollständig: Bei ${missing.length} Seite(n) fehlt das Notenbild.`);
  }
  return { zip, data, summary: summarize(data) };
}

export interface ImportProgress {
  phase: "images" | "write" | "thumbs";
  done: number;
  total: number;
}

export interface ImportOptions {
  /** Creates a ~300 px thumbnail from a page image (needs a canvas, so it is injected). */
  makeThumb: (image: Blob) => Promise<Blob>;
  onProgress?: (p: ImportProgress) => void;
  batchSize?: number;
}

const tick = () => new Promise((r) => setTimeout(r, 0));

/**
 * Replaces all data with the backup. Order matters for safety: images are added first (harmless
 * if something fails), then ONE transaction swaps all tables, then thumbnails are regenerated.
 * lastBackupAt comes from the backup (the import itself does not change it); the device-specific
 * storage-persistence status is kept.
 */
export async function importBackup(db: UebeHubDB, inspected: InspectedBackup, opts: ImportOptions): Promise<BackupSummary> {
  const { zip, data } = inspected;
  const batch = opts.batchSize ?? 20;
  const progress = opts.onProgress ?? (() => {});
  const localSettings = await loadSettings(db);

  // 1. images (new ids are added next to the old ones; orphans are removed in step 2)
  for (let i = 0; i < data.pages.length; i += batch) {
    const part = data.pages.slice(i, i + batch);
    const images: PageImage[] = await Promise.all(
      part.map(async (p) => {
        const raw = await zip.file(pageFile(p.id))!.async("blob");
        return { id: p.blobId, blob: new Blob([raw], { type: "image/jpeg" }), mime: "image/jpeg" };
      }),
    );
    await db.pageImages.bulkPut(images);
    progress({ phase: "images", done: Math.min(i + batch, data.pages.length), total: data.pages.length });
    await tick();
  }

  // 2. swap all tables in a single transaction
  progress({ phase: "write", done: 0, total: 1 });
  await db.transaction(
    "rw",
    [db.categories, db.sources, db.pages, db.pageImages, db.pageThumbs, db.exercises, db.programs, db.sessions, db.settings, db.practice],
    async () => {
      await Promise.all([
        db.categories.clear(), db.sources.clear(), db.pages.clear(), db.pageThumbs.clear(), db.exercises.clear(),
        db.programs.clear(), db.sessions.clear(), db.settings.clear(), db.practice.clear(),
      ]);
      const keep = new Set(data.pages.map((p) => p.blobId));
      const existing = await db.pageImages.toCollection().primaryKeys();
      await db.pageImages.bulkDelete(existing.filter((k) => !keep.has(k)));

      await db.categories.bulkAdd(data.categories);
      await db.sources.bulkAdd(data.sources);
      await db.pages.bulkAdd(data.pages);
      await db.exercises.bulkAdd(data.exercises);
      await db.programs.bulkAdd(data.programs);
      await db.sessions.bulkAdd(data.sessions);
      const restored = data.settings[0];
      // merge with defaults so settings added in later versions get a value
      if (restored) await db.settings.put({ ...defaultSettings(), ...restored, id: "main", persistStatus: localSettings.persistStatus });
    },
  );
  await loadSettings(db); // creates the record if the backup had none
  progress({ phase: "write", done: 1, total: 1 });

  // 3. thumbnails are not part of the backup
  for (let i = 0; i < data.pages.length; i += batch) {
    const part = data.pages.slice(i, i + batch);
    const thumbs: PageThumb[] = [];
    for (const p of part) {
      const img = await db.pageImages.get(p.blobId);
      if (!img) continue;
      try {
        thumbs.push({ id: uuid(), pageId: p.id, blob: await opts.makeThumb(img.blob) });
      } catch { /* a broken image just has no thumbnail */ }
    }
    await db.pageThumbs.bulkAdd(thumbs);
    progress({ phase: "thumbs", done: Math.min(i + batch, data.pages.length), total: data.pages.length });
    await tick();
  }
  return inspected.summary;
}
