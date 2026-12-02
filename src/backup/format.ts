import { SCHEMA_VERSION } from "../db/db";
import type { Category, Exercise, Page, Program, Session, Settings, Source } from "../db/types";

export const BACKUP_APP = "uebe-hub";
export const DATA_FILE = "data.json";
export const pageFile = (pageId: string) => `pages/${pageId}.jpg`;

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
  return d as BackupData;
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

export function backupFileName(now: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `uebe-hub-backup-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}.zip`;
}
