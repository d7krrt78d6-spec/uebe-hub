import Dexie, { type Table } from "dexie";
import type { Category, Exercise, Page, PageImage, PageThumb, Program, Session, Settings, Source } from "./types";

/**
 * Schema versioning: every structural change gets a NEW `this.version(n)` block
 * (never edit an old one) plus an optional `.upgrade()` for data migration.
 * Keep SCHEMA_VERSION in sync; the backup format (milestone 7) records it.
 */
export const SCHEMA_VERSION = 1;

export class UebeHubDB extends Dexie {
  categories!: Table<Category, string>;
  sources!: Table<Source, string>;
  pages!: Table<Page, string>;
  pageImages!: Table<PageImage, string>;
  pageThumbs!: Table<PageThumb, string>;
  exercises!: Table<Exercise, string>;
  programs!: Table<Program, string>;
  sessions!: Table<Session, string>;
  settings!: Table<Settings, string>;

  constructor(name = "uebe-hub") {
    super(name);
    this.version(SCHEMA_VERSION).stores({
      categories: "id, order, phase, archived",
      sources: "id, kind",
      pages: "id, sourceId, [sourceId+index]",
      pageImages: "id",
      pageThumbs: "id, pageId",
      exercises: "id, sourceId, *categoryIds, active, favorite, lastPracticedAt",
      programs: "id, saved",
      sessions: "id, startedAt",
      settings: "id",
    });
  }
}

export const db = new UebeHubDB();
