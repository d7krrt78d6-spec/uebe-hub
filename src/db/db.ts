import Dexie, { type Table } from "dexie";
import type { PracticeRecord } from "./practice";
import type { Annotation, Audition, CalendarBlock, CalendarSource, Category, Exercise, Page, PageImage, PageThumb, Program, Session, Settings, Source } from "./types";

/**
 * Schema versioning: every structural change gets a NEW `this.version(n)` block
 * (never edit an old one) plus an optional `.upgrade()` for data migration.
 * Keep SCHEMA_VERSION in sync; the backup format (milestone 7) records it.
 */
export const SCHEMA_VERSION = 5;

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
  practice!: Table<PracticeRecord, string>;
  annotations!: Table<Annotation, string>;
  auditions!: Table<Audition, string>;
  calendars!: Table<CalendarSource, string>;
  calendarBlocks!: Table<CalendarBlock, string>;

  constructor(name = "uebe-hub") {
    super(name);
    this.version(1).stores({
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
    // v2: the running practice session (one record) so it survives reloads and app restarts.
    this.version(2).stores({ practice: "id" });
    // v3 (app version 1.1): pencil annotations; sources get the `shareable` flag (default false).
    this.version(3)
      .stores({ annotations: "id, pageId" })
      .upgrade((tx) =>
        tx.table("sources").toCollection().modify((s: { shareable?: boolean }) => {
          if (s.shareable === undefined) s.shareable = false;
        }),
      );
    // v4 (app version 1.2): auditions with their programme
    this.version(4).stores({ auditions: "id, date, status" });
    // v5 (app version 1.2): imported calendars (time blocks only) for the available practice time
    this.version(5).stores({ calendars: "id, fileName", calendarBlocks: "id, calendarId, start" });
  }
}

export const db = new UebeHubDB();
