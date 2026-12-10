import type { UebeHubDB } from "../db/db";
import { defaultSettings, loadSettings } from "../db/settings";
import type { PageImage, PageThumb } from "../db/types";
import { uuid } from "../lib/id";
import {
  BACKUP_APP, BackupError, DATA_FILE, MANIFEST_FILE, PART_FILE, migrateBackup, pageFile, parseBackupData, summarize,
  type BackupData, type BackupManifest, type BackupSummary, type PartInfo,
} from "./format";
import { ZipError, readZip, type ZipArchive } from "./zip";

export interface InspectedBackup {
  /** The opened archives (one for old single-file backups, otherwise all parts). */
  archives: { name: string; zip: ZipArchive; part: number }[];
  data: BackupData;
  manifest?: BackupManifest;
  partCount: number;
  /** pageId -> archive that holds its image */
  imageSource: Map<string, ZipArchive>;
  summary: BackupSummary & { parts: number; kind: "backup" | "share"; placeholderPages: number; sourcesWithoutImages: number };
}

const nameOf = (f: Blob, i: number) => (f as File).name || `Datei ${i + 1}`;

async function readJson<T>(zip: ZipArchive, name: string, label: string): Promise<T> {
  try {
    return JSON.parse(await zip.readText(name)) as T;
  } catch {
    throw new BackupError(`${label} im Backup ist beschädigt.`);
  }
}

/**
 * Opens and validates a backup made of one or more files. Nothing is written. All checks happen here, so that
 * a wrong or incomplete selection is reported (e.g. "Teil 3 fehlt") before any existing data is replaced.
 */
export async function inspectBackup(input: Blob | Blob[]): Promise<InspectedBackup> {
  const files = Array.isArray(input) ? input : [input];
  if (!files.length) throw new BackupError("Es wurde keine Datei gewählt.");

  const opened: { name: string; zip: ZipArchive; info?: PartInfo }[] = [];
  for (const [i, f] of files.entries()) {
    const name = nameOf(f, i);
    let zip: ZipArchive;
    try {
      zip = await readZip(f);
    } catch (e) {
      throw new BackupError(`„${name}“ ist kein gültiges Backup-Archiv${e instanceof ZipError ? ` (${e.message})` : ""}.`);
    }
    if (zip.has(PART_FILE)) {
      const info = await readJson<PartInfo>(zip, PART_FILE, `Teilinformation in „${name}“`);
      if (info.app !== BACKUP_APP || typeof info.part !== "number" || typeof info.partCount !== "number" || !info.backupId) {
        throw new BackupError(`„${name}“ ist kein Übe-Hub-Backup.`);
      }
      opened.push({ name, zip, info });
    } else if (zip.has(DATA_FILE)) {
      opened.push({ name, zip }); // older single-file backup
    } else {
      throw new BackupError(`„${name}“ ist kein Übe-Hub-Backup (data.json fehlt).`);
    }
  }

  const legacy = opened.filter((o) => !o.info);
  let data: BackupData;
  let manifest: BackupManifest | undefined;
  let partCount = 1;
  const imageSource = new Map<string, ZipArchive>();

  if (legacy.length) {
    if (opened.length > 1) throw new BackupError("Es wurden ein älteres Einzel-Backup und weitere Dateien gemischt. Bitte nur eine Backup-Art wählen.");
    data = migrateBackup(parseBackupData(await legacy[0].zip.readText(DATA_FILE)));
    for (const p of data.pages) if (legacy[0].zip.has(pageFile(p.id))) imageSource.set(p.id, legacy[0].zip);
  } else {
    const infos = opened.map((o) => o.info!);
    const ids = new Set(infos.map((i) => i.backupId));
    if (ids.size > 1) throw new BackupError("Die gewählten Dateien gehören zu verschiedenen Backups. Wähle alle Teile desselben Backups.");
    partCount = infos[0].partCount;
    if (infos.some((i) => i.partCount !== partCount)) throw new BackupError("Die Angaben zur Teilezahl in den Dateien passen nicht zusammen.");

    const seen = new Map<number, string>();
    for (const o of opened) {
      const n = o.info!.part;
      if (n < 1 || n > partCount) throw new BackupError(`„${o.name}“ hat eine ungültige Teilnummer (${n} von ${partCount}).`);
      if (seen.has(n)) throw new BackupError(`Teil ${n} wurde doppelt gewählt („${seen.get(n)}“ und „${o.name}“).`);
      seen.set(n, o.name);
    }
    const missing = Array.from({ length: partCount }, (_, i) => i + 1).filter((n) => !seen.has(n));
    if (missing.length) {
      throw new BackupError(
        `Das Backup besteht aus ${partCount} Teilen, aber ${missing.length === 1 ? "Teil" : "die Teile"} ${missing.join(", ")} ${missing.length === 1 ? "fehlt" : "fehlen"}. ` +
          "Wähle alle Teile auf einmal aus. Es wurde nichts verändert.",
      );
    }

    const first = opened.find((o) => o.info!.part === 1)!;
    if (!first.zip.has(MANIFEST_FILE) || !first.zip.has(DATA_FILE)) throw new BackupError("Teil 1 enthält keine Daten (manifest.json oder data.json fehlt).");
    manifest = await readJson<BackupManifest>(first.zip, MANIFEST_FILE, "manifest.json");
    data = migrateBackup(parseBackupData(await first.zip.readText(DATA_FILE)));

    // every part must contain exactly the images the manifest lists for it, with the recorded sizes
    for (const o of opened) {
      const spec = manifest.parts.find((p) => p.part === o.info!.part);
      if (!spec) throw new BackupError(`Das Manifest kennt Teil ${o.info!.part} nicht.`);
      for (const id of spec.pageIds) {
        const e = o.zip.entries.get(pageFile(id));
        if (!e) throw new BackupError(`Teil ${o.info!.part} („${o.name}“) ist unvollständig: Es fehlt ein Notenbild.`);
        const want = manifest.pageSizes[id];
        if (want !== undefined && e.size !== want) throw new BackupError(`Teil ${o.info!.part} („${o.name}“) ist beschädigt: Ein Notenbild hat die falsche Größe.`);
        imageSource.set(id, o.zip);
      }
    }
  }

  // Pages without image are placeholders by design if the manifest does not list them (share exports, or
  // data imported from one). Older single-file backups have no manifest and must be complete.
  const listed = manifest ? new Set(manifest.parts.flatMap((p) => p.pageIds)) : undefined;
  const missingImages = data.pages.filter((p) => !imageSource.has(p.id) && (!listed || listed.has(p.id)));
  if (missingImages.length) {
    throw new BackupError(`Das Backup ist unvollständig: Bei ${missingImages.length} Seite(n) fehlt das Notenbild. Es wurde nichts verändert.`);
  }
  const placeholderPages = data.pages.filter((p) => !imageSource.has(p.id));
  const sourcesWithoutImages = new Set(placeholderPages.map((p) => p.sourceId)).size;
  return {
    archives: opened.map((o) => ({ name: o.name, zip: o.zip, part: o.info?.part ?? 1 })),
    data, manifest, partCount, imageSource,
    summary: {
      ...summarize(data), parts: partCount, kind: data.exportKind ?? "backup",
      placeholderPages: placeholderPages.length, sourcesWithoutImages,
    },
  };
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
 * Replaces all data with the backup. Order matters for safety: images are added first in small batches
 * (harmless if something fails, and never more than one batch in memory), then ONE transaction swaps all
 * tables, then thumbnails are regenerated. lastBackupAt comes from the backup (the import itself does not
 * change it); the device-specific storage-persistence status is kept.
 */
export async function importBackup(db: UebeHubDB, inspected: InspectedBackup, opts: ImportOptions): Promise<InspectedBackup["summary"]> {
  const { data, imageSource } = inspected;
  const batch = opts.batchSize ?? 10;
  const progress = opts.onProgress ?? (() => {});
  const localSettings = await loadSettings(db);

  const withImage = data.pages.filter((p) => imageSource.has(p.id));
  const isShare = data.exportKind === "share";

  // 1. images, read straight from the files (slices, not whole archives)
  for (let i = 0; i < withImage.length; i += batch) {
    const part = withImage.slice(i, i + batch);
    const images: PageImage[] = await Promise.all(
      part.map(async (p) => {
        const slice = await imageSource.get(p.id)!.readBlob(pageFile(p.id), "image/jpeg");
        // Copy the bytes into a fresh Blob. Storing the slice itself would make WebKit write the WHOLE backing
        // file (up to 100 MB) into IndexedDB for every single page, i.e. tens of GB for a large backup.
        const blob = new Blob([await slice.arrayBuffer()], { type: "image/jpeg" });
        return { id: p.blobId, blob, mime: "image/jpeg" };
      }),
    );
    await db.pageImages.bulkPut(images);
    progress({ phase: "images", done: Math.min(i + batch, withImage.length), total: withImage.length });
    await tick();
  }

  // 2. swap all tables in a single transaction
  progress({ phase: "write", done: 0, total: 1 });
  await db.transaction(
    "rw",
    [db.categories, db.sources, db.pages, db.pageImages, db.pageThumbs, db.exercises, db.programs, db.sessions, db.settings, db.practice, db.annotations, db.auditions, db.calendars, db.calendarBlocks],
    async () => {
      await Promise.all([
        db.categories.clear(), db.sources.clear(), db.pages.clear(), db.pageThumbs.clear(), db.exercises.clear(),
        db.programs.clear(), db.sessions.clear(), db.practice.clear(), db.annotations.clear(), db.auditions.clear(), db.calendars.clear(), db.calendarBlocks.clear(),
        // a share file carries no settings: the recipient keeps their own
        ...(isShare ? [] : [db.settings.clear()]),
      ]);
      const keep = new Set(withImage.map((p) => p.blobId));
      const existing = await db.pageImages.toCollection().primaryKeys();
      await db.pageImages.bulkDelete(existing.filter((k) => !keep.has(k)));

      await db.categories.bulkAdd(data.categories);
      await db.sources.bulkAdd(data.sources);
      await db.pages.bulkAdd(data.pages);
      await db.exercises.bulkAdd(data.exercises);
      await db.programs.bulkAdd(data.programs);
      await db.sessions.bulkAdd(data.sessions);
      await db.annotations.bulkAdd(data.annotations);
      await db.auditions.bulkAdd(data.auditions);
      await db.calendars.bulkAdd(data.calendars);
      await db.calendarBlocks.bulkAdd(data.calendarBlocks);
      const restored = isShare ? undefined : data.settings[0];
      // merge with defaults so settings added in later versions get a value
      if (restored) await db.settings.put({ ...defaultSettings(), ...restored, id: "main", persistStatus: localSettings.persistStatus });
    },
  );
  await loadSettings(db); // creates the record if the backup had none
  progress({ phase: "write", done: 1, total: 1 });

  // 3. thumbnails are not part of the backup
  for (let i = 0; i < withImage.length; i += batch) {
    const part = withImage.slice(i, i + batch);
    const thumbs: PageThumb[] = [];
    for (const p of part) {
      const img = await db.pageImages.get(p.blobId);
      if (!img) continue;
      try {
        thumbs.push({ id: uuid(), pageId: p.id, blob: await opts.makeThumb(img.blob) });
      } catch { /* a broken image just has no thumbnail */ }
    }
    await db.pageThumbs.bulkAdd(thumbs);
    progress({ phase: "thumbs", done: Math.min(i + batch, withImage.length), total: withImage.length });
    await tick();
  }
  return inspected.summary;
}
