import { SCHEMA_VERSION } from "../db/db";
import type { Annotation, Audition, CalendarBlock, CalendarSource, Category, Exercise, Page, Program, Session, Settings, Source } from "../db/types";

export const BACKUP_APP = "uebe-hub";
export const DATA_FILE = "data.json";
export const MANIFEST_FILE = "manifest.json";
export const PART_FILE = "part.json";
export const pageFile = (pageId: string) => `pages/${pageId}.jpg`;

/** Parts are split at about this many bytes of images (easy to change; iPad memory is the limit). */
export const DEFAULT_PART_LIMIT_BYTES = 100 * 1024 * 1024;
export const FORMAT_VERSION = 2;

/** Part 1 only: describes the whole backup so that import can check completeness before touching any data. */
export interface BackupManifest {
  app: typeof BACKUP_APP;
  formatVersion: number;
  backupId: string;
  exportedAt: string;
  exportKind?: "backup" | "share";
  partCount: number;
  /** Only pages that have an image are listed; the other pages are placeholders. */
  parts: { part: number; pageIds: string[]; imageBytes: number }[];
  /** Size of every stored image, to detect truncated files. */
  pageSizes: Record<string, number>;
}

/** Every part: which backup it belongs to. */
export interface PartInfo {
  app: typeof BACKUP_APP;
  backupId: string;
  part: number;
  partCount: number;
}

/** Everything in data.json. Images live in pages/<pageId>.jpg, thumbnails are not exported. */
export interface BackupData {
  app: typeof BACKUP_APP;
  schemaVersion: number;
  exportedAt: string;
  categories: Category[];
  sources: Source[];
  pages: Page[];
  exercises: Exercise[];
  programs: Program[];
  sessions: Session[];
  settings: Settings[];
  /** Pencil marks (schema 3). Older backups have none. */
  annotations: Annotation[];
  /** Auditions (schema 4). Older backups have none; share exports never contain them. */
  auditions: Audition[];
  /** Imported calendars with their time blocks (schema 5). Older backups have none; share exports never contain them. */
  calendars: CalendarSource[];
  calendarBlocks: CalendarBlock[];
  /** "share" = made for passing on: some sources come without images ("placeholder pages"). Default "backup". */
  exportKind?: "backup" | "share";
  /** Share export only: ids of the sources whose images are included. */
  pagesIncluded?: string[];
}

export const TABLE_KEYS = ["categories", "sources", "pages", "exercises", "programs", "sessions", "settings"] as const;

export class BackupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BackupError";
  }
}

/**
 * Step-by-step migrations of the backup data: key N upgrades data of schema N to N+1.
 * The DB schema changed 1 -> 2 only by adding the (not exported) practice table, so the data is identical.
 * When a future schema changes exported data, add the transformation here.
 */
const MIGRATIONS: Record<number, (d: BackupData) => BackupData> = {
  1: (d) => d,
  // 2 -> 3 (version 1.1): sources get `shareable = false`, annotations table appears
  2: (d) => ({
    ...d,
    sources: d.sources.map((s) => ({ ...s, shareable: s.shareable ?? false })),
    annotations: d.annotations ?? [],
  }),
  // 3 -> 4 (version 1.2): the auditions table appears
  3: (d) => ({ ...d, auditions: d.auditions ?? [] }),
  // 4 -> 5 (version 1.2): calendars appear
  4: (d) => ({ ...d, calendars: d.calendars ?? [], calendarBlocks: d.calendarBlocks ?? [] }),
};

export function migrateBackup(data: BackupData): BackupData {
  if (data.schemaVersion > SCHEMA_VERSION) {
    throw new BackupError("Dieses Backup stammt aus einer neueren Version der App. Bitte aktualisiere die App und versuche es erneut.");
  }
  let d = data;
  for (let v = d.schemaVersion; v < SCHEMA_VERSION; v++) {
    const step = MIGRATIONS[v];
    if (!step) throw new BackupError(`Backup-Version ${v} wird nicht unterstützt.`);
    d = { ...step(d), schemaVersion: v + 1 };
  }
  return d;
}

/** Checks the shape of parsed data.json; throws a readable BackupError. */
export function parseBackupData(text: string): BackupData {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new BackupError("Die Datei data.json im Backup ist beschädigt.");
  }
  const d = raw as Partial<BackupData> | null;
  if (!d || typeof d !== "object" || d.app !== BACKUP_APP) throw new BackupError("Das ist kein Übe-Hub-Backup.");
  if (typeof d.schemaVersion !== "number" || typeof d.exportedAt !== "string") throw new BackupError("Das Backup hat kein gültiges Format.");
  for (const k of TABLE_KEYS) {
    if (!Array.isArray(d[k])) throw new BackupError(`Im Backup fehlt der Bereich „${k}“.`);
  }
  const data = d as BackupData;
  data.annotations ??= [];
  data.auditions ??= [];
  data.calendars ??= [];
  data.calendarBlocks ??= [];
  return data;
}

export interface BackupSummary {
  exportedAt: string;
  schemaVersion: number;
  categories: number;
  sources: number;
  pages: number;
  exercises: number;
  templates: number;
  sessions: number;
}

export function summarize(d: BackupData): BackupSummary {
  return {
    exportedAt: d.exportedAt, schemaVersion: d.schemaVersion, categories: d.categories.length, sources: d.sources.length,
    pages: d.pages.length, exercises: d.exercises.length, templates: d.programs.filter((p) => p.saved).length, sessions: d.sessions.length,
  };
}

const dateStamp = (now: Date) => {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
};

export function backupFileName(now: Date, kind: "backup" | "share" = "backup"): string {
  return `uebe-hub-${kind === "share" ? "teilen" : "backup"}-${dateStamp(now)}.zip`;
}

/** Single file for small backups, otherwise "...-teil-2-von-5.zip". */
export function partFileName(now: Date, part: number, partCount: number, kind: "backup" | "share" = "backup"): string {
  const base = backupFileName(now, kind);
  return partCount <= 1 ? base : base.replace(/\.zip$/, `-teil-${part}-von-${partCount}.zip`);
}

/**
 * Splits pages into parts of at most `limitBytes` of images (greedy, in page order). A page larger than the
 * limit gets a part of its own. `firstPartReserve` makes room for data.json and the manifest in part 1.
 * Returns the page ids per part; every page is in exactly one part.
 */
export function planParts(items: readonly { id: string; size: number }[], limitBytes: number, firstPartReserve = 0): string[][] {
  const parts: string[][] = [[]];
  let used = firstPartReserve;
  for (const it of items) {
    const current = parts[parts.length - 1];
    if (current.length > 0 && used + it.size > limitBytes) {
      parts.push([]);
      used = 0;
    }
    parts[parts.length - 1].push(it.id);
    used += it.size;
  }
  return parts;
}
