import type { UebeHubDB } from "../db/db";
import { SCHEMA_VERSION } from "../db/db";
import { loadSettings } from "../db/settings";
import { uuid } from "../lib/id";
import { checkImages, describeProblems } from "./check";
import {
  BACKUP_APP, BackupError, DATA_FILE, DEFAULT_PART_LIMIT_BYTES, FORMAT_VERSION, MANIFEST_FILE, PART_FILE, pageFile, partFileName,
  planParts, summarize, type BackupData, type BackupManifest, type BackupSummary, type PartInfo,
} from "./format";
import { ZipBuilder, readZip, storedZipSize, crc32 } from "./zip";

export interface ExportProgress {
  phase: "check" | "build";
  /** 1-based part currently built (build phase) */
  part?: number;
  partCount?: number;
  done: number;
  total: number;
}

/** Options of the "Zum Teilen exportieren" dialog (v1.1). */
export interface ShareOptions {
  /** Sources whose sheet music goes along. Each one must be marked shareable. */
  sourceIdsWithImages: string[];
  /** The history is personal: default off. */
  includeSessions: boolean;
  /** Reset lastPracticedAt, practiceCount and tempoCurrent of the exercises: default on. */
  resetStats: boolean;
  includeTemplates: boolean;
  /** Which annotation layers go along (only for sources with images). Empty = no annotations. */
  annotationLayers: (0 | 1 | 2)[];
}

export interface BackupPlan {
  backupId: string;
  kind: "backup" | "share";
  exportedAt: Date;
  partCount: number;
  summary: BackupSummary;
  totalImageBytes: number;
  fileNames: string[];
  partPages: { pageId: string; blobId: string; size: number }[][];
  dataText: string;
  manifest: BackupManifest;
  /** Pages stored without image (placeholders), listed for information. */
  placeholderPages: number;
  /** Number of annotations that go along, per layer. */
  annotationCounts: [number, number, number];
}

export interface BuiltPart {
  index: number;
  fileName: string;
  blob: Blob;
  entries: number;
  imageCount: number;
}

const encoder = new TextEncoder();

/** Developer override for tests: localStorage "uebe-hub.partLimitBytes" lets a small data set produce several parts. */
function limitFromStorage(): number | undefined {
  try {
    const v = Number(localStorage.getItem("uebe-hub.partLimitBytes"));
    return v > 0 ? v : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Step 1 of the export: checks that every image is really readable, then decides how to split the
 * backup into parts. Nothing is written yet. Throws a BackupError with an explanation if images are unreadable.
 * A normal backup carries lastBackupAt = now in its settings (a restore then knows this backup is the latest);
 * a share export carries no settings at all.
 */
export async function planBackup(
  db: UebeHubDB,
  opts: { limitBytes?: number; now?: Date; onProgress?: (p: ExportProgress) => void; share?: ShareOptions } = {},
): Promise<BackupPlan> {
  const now = opts.now ?? new Date();
  const progress = opts.onProgress ?? (() => {});
  const limit = opts.limitBytes ?? limitFromStorage() ?? DEFAULT_PART_LIMIT_BYTES;
  const share = opts.share;
  const kind = share ? "share" : "backup";

  const sources = await db.sources.toArray();
  if (share) {
    const notShareable = sources.filter((s) => share.sourceIdsWithImages.includes(s.id) && !s.shareable);
    if (notShareable.length) {
      throw new BackupError(`Die Noten dieser Quellen dürfen nicht weitergegeben werden: ${notShareable.map((s) => s.title).join(", ")}.`);
    }
  }
  const allPages = await db.pages.toArray();
  const included = share ? new Set(share.sourceIdsWithImages) : undefined;
  const imagePageIds = new Set(allPages.filter((p) => !included || included.has(p.sourceId)).map((p) => p.id));

  const check = await checkImages(db, (done, total) => progress({ phase: "check", done, total }), imagePageIds);
  if (check.problems.length) {
    throw new BackupError(
      `Das Backup wurde abgebrochen: ${check.problems.length} von ${check.total} Notenbildern sind nicht lesbar.\n${describeProblems(check)}\n` +
        "Bitte diese Seiten in der Quelle löschen und neu importieren, oder die App einmal vollständig beenden und neu starten.",
    );
  }

  const settings = await loadSettings(db);
  let exercises = await db.exercises.toArray();
  let programs = await db.programs.toArray();
  let sessions = await db.sessions.toArray();
  let annotations = await db.annotations.toArray();
  const auditions = share ? [] : await db.auditions.toArray(); // auditions never go along when sharing
  const calendars = share ? [] : await db.calendars.toArray(); // neither do calendars
  const calendarBlocks = share ? [] : await db.calendarBlocks.toArray();

  if (share) {
    if (share.resetStats) {
      exercises = exercises.map((e) => ({
        ...e, practiceCount: 0, lastPracticedAt: undefined, tempoCurrent: undefined, readiness: undefined, readinessUpdatedAt: undefined,
      }));
    }
    programs = share.includeTemplates ? programs.filter((p) => p.saved) : [];
    // work without the instrument and audition simulations are personal preparation and never go along
    sessions = share.includeSessions ? sessions.filter((x) => x.kind !== "offInstrument" && x.kind !== "simulation") : [];
    const layers = new Set(share.annotationLayers);
    annotations = annotations.filter((a) => layers.has(a.layer) && imagePageIds.has(a.pageId));
  }
  const annotationCounts: [number, number, number] = [0, 0, 0];
  for (const a of annotations) annotationCounts[a.layer]++;

  const data: BackupData = {
    app: BACKUP_APP,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    categories: await db.categories.toArray(),
    sources: share ? sources.map((s) => ({ ...s, shareable: included!.has(s.id) })) : sources,
    pages: allPages,
    exercises,
    programs,
    sessions,
    settings: share ? [] : [{ ...settings, lastBackupAt: now.toISOString() }],
    annotations,
    auditions,
    calendars,
    calendarBlocks,
    ...(share ? { exportKind: "share" as const, pagesIncluded: share.sourceIdsWithImages } : {}),
  };
  const dataText = JSON.stringify(data, null, 1);

  // only pages that really have an image are split into parts; the others are placeholder pages
  const items = data.pages.filter((p) => check.sizes.has(p.id)).map((p) => ({ id: p.id, size: check.sizes.get(p.id)! }));
  const ids = planParts(items, limit, encoder.encode(dataText).length + 200_000);
  const byId = new Map(data.pages.map((p) => [p.id, p]));
  const partPages = ids.map((part) => part.map((id) => ({ pageId: id, blobId: byId.get(id)!.blobId, size: check.sizes.get(id)! })));
  const backupId = uuid();
  const manifest: BackupManifest = {
    app: BACKUP_APP, formatVersion: FORMAT_VERSION, backupId, exportedAt: data.exportedAt, exportKind: kind, partCount: partPages.length,
    parts: partPages.map((part, i) => ({ part: i + 1, pageIds: part.map((x) => x.pageId), imageBytes: part.reduce((a, x) => a + x.size, 0) })),
    pageSizes: Object.fromEntries(items.map((i) => [i.id, i.size])),
  };

  return {
    backupId, kind, exportedAt: now, partCount: partPages.length, summary: summarize(data),
    totalImageBytes: items.reduce((a, i) => a + i.size, 0),
    fileNames: partPages.map((_, i) => partFileName(now, i + 1, partPages.length, kind)),
    partPages, dataText, manifest,
    placeholderPages: data.pages.length - items.length, annotationCounts,
  };
}

/**
 * Step 2: builds one part (0-based). Images are added as blobs without compression. The result is
 * checked before it is returned: exact size, readable directory, all expected entries with the right sizes.
 * An empty or truncated archive (iOS can silently produce one when memory runs out) never reaches the user.
 */
export async function buildPart(
  db: UebeHubDB, plan: BackupPlan, index: number, onProgress: (p: ExportProgress) => void = () => {},
): Promise<BuiltPart> {
  const pages = plan.partPages[index];
  if (!pages) throw new BackupError(`Teil ${index + 1} gibt es nicht.`);
  const zb = new ZipBuilder();
  const expected: { name: string; size: number }[] = [];
  const addText = async (name: string, text: string) => {
    const bytes = encoder.encode(text);
    await zb.add(name, bytes);
    expected.push({ name, size: bytes.length });
  };

  const partInfo: PartInfo = { app: BACKUP_APP, backupId: plan.backupId, part: index + 1, partCount: plan.partCount };
  await addText(PART_FILE, JSON.stringify(partInfo));
  if (index === 0) {
    await addText(MANIFEST_FILE, JSON.stringify(plan.manifest, null, 1));
    await addText(DATA_FILE, plan.dataText);
  }

  for (const [i, p] of pages.entries()) {
    const img = await db.pageImages.get(p.blobId);
    if (!img) throw new BackupError(`Das Notenbild einer Seite fehlt (${p.pageId}).`);
    if (img.blob.size !== p.size) throw new BackupError(`Ein Notenbild hat sich während des Backups verändert (${p.pageId}).`);
    await zb.add(pageFile(p.pageId), img.blob); // reads the bytes once for the checksum, so unreadable data fails here
    expected.push({ name: pageFile(p.pageId), size: p.size });
    if (i % 5 === 0 || i === pages.length - 1) {
      onProgress({ phase: "build", part: index + 1, partCount: plan.partCount, done: i + 1, total: pages.length });
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  const blob = zb.finish();
  await selfCheck(blob, expected, zb.expectedSize, index === 0 ? plan.dataText : undefined);
  return { index, fileName: plan.fileNames[index], blob, entries: expected.length, imageCount: pages.length };
}

async function selfCheck(blob: Blob, expected: { name: string; size: number }[], expectedSize: number, dataText?: string) {
  if (blob.size === 0) throw new BackupError("Das Archiv ist leer. Vermutlich reicht der Arbeitsspeicher nicht aus.");
  const sizeByFormula = storedZipSize(expected);
  if (blob.size !== expectedSize || blob.size !== sizeByFormula) {
    throw new BackupError(`Das Archiv hat die falsche Größe (${blob.size} statt ${expectedSize} Byte). Vermutlich reicht der Arbeitsspeicher nicht aus.`);
  }
  const zip = await readZip(blob).catch((e) => { throw new BackupError(`Das Archiv ist nicht lesbar: ${e instanceof Error ? e.message : e}`); });
  if (zip.entries.size !== expected.length) {
    throw new BackupError(`Das Archiv ist unvollständig (${zip.entries.size} statt ${expected.length} Einträge).`);
  }
  for (const e of expected) {
    const got = zip.entries.get(e.name);
    if (!got || got.size !== e.size) throw new BackupError(`Eintrag „${e.name}“ fehlt oder hat die falsche Größe.`);
  }
  if (dataText !== undefined) {
    const bytes = await zip.readBytes(DATA_FILE);
    if (crc32(bytes) !== crc32(encoder.encode(dataText))) throw new BackupError("data.json im Archiv stimmt nicht mit den Daten überein.");
  }
}

/** Convenience for tests and small backups: plans and builds all parts in memory. */
export async function createBackupParts(
  db: UebeHubDB, opts: { limitBytes?: number; now?: Date; onProgress?: (p: ExportProgress) => void; share?: ShareOptions } = {},
): Promise<{ plan: BackupPlan; parts: BuiltPart[] }> {
  const plan = await planBackup(db, opts);
  const parts: BuiltPart[] = [];
  for (let i = 0; i < plan.partCount; i++) parts.push(await buildPart(db, plan, i, opts.onProgress));
  return { plan, parts };
}
