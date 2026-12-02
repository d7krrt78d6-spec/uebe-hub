import "fake-indexeddb/auto";
import JSZip from "jszip";
import { beforeEach, describe, expect, it } from "vitest";
import { createBackup } from "../src/backup/export";
import { BackupError, BACKUP_APP, DATA_FILE, backupFileName, pageFile } from "../src/backup/format";
import { importBackup, inspectBackup } from "../src/backup/import";
import { UebeHubDB } from "../src/db/db";
import { appendPage, createSource } from "../src/db/pages";
import { saveDraft, saveAsTemplate } from "../src/db/programs";
import { resetAllData, seedIfEmpty } from "../src/db/seed";
import { saveSettings } from "../src/db/settings";
import { createExercise, emptyDraft } from "../src/db/exercises";
import { uuid } from "../src/lib/id";

const makeThumb = async (b: Blob) => new Blob([`thumb:${b.size}`], { type: "image/jpeg" });
const bytes = (n: number, seed: number) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + seed * 17) & 255);
const bytesOf = async (b: Blob) => [...new Uint8Array(await b.arrayBuffer())];

let db: UebeHubDB;
beforeEach(async () => {
  db = new UebeHubDB(`test-${uuid()}`);
  await db.open();
});

/** A database with every kind of data: seed, pages with images, exercises with crops, programs, sessions, settings. */
async function fill() {
  await seedIfEmpty(db);
  const src = await createSource(db, { title: "Testbuch", kind: "book", author: "Autor" });
  const pages = [];
  for (let i = 0; i < 5; i++) {
    const blob = new Blob([bytes(300 + i * 50, i)], { type: "image/jpeg" });
    pages.push(await appendPage(db, src.id, { blob, thumb: new Blob(["t"], { type: "image/jpeg" }), width: 1000 + i, height: 1400, originFile: `p${i}.jpg`, label: String(10 + i) }));
  }
  await db.sources.update(src.id, { pageCount: 5, coverPageId: pages[0].id });
  const cat = (await db.categories.toArray())[2];
  const ex = await createExercise(db, {
    ...emptyDraft(), title: "Studie ä/ö", categoryIds: [cat.id], sourceId: src.id, tags: ["x"], instructions: "pp",
    pageRefs: [{ pageId: pages[1].id, crop: { x: 0.1, y: 0.2, w: 0.5, h: 0.3 } }, { pageId: pages[3].id }], tempoTarget: 120,
  });
  await db.exercises.update(ex.id, { practiceCount: 4, lastPracticedAt: "2026-11-30T10:00:00.000Z" });
  const program = { id: uuid(), createdAt: "a", updatedAt: "b", lengthMin: 30 as const, focusCategoryIds: [cat.id], saved: false, pausesEnabled: true, warnings: ["w"],
    items: [{ type: "exercise" as const, exerciseId: ex.id, durationMin: 5, phase: "technique" as const, locked: true }, { type: "pause" as const, durationMin: 2 }] };
  await saveDraft(db, program);
  await saveAsTemplate(db, program, "Mein Plan");
  await db.sessions.add({ id: uuid(), createdAt: "c", updatedAt: "c", startedAt: "2026-11-30T09:00:00.000Z", endedAt: "2026-11-30T09:30:00.000Z", plannedMin: 30, actualMin: 29,
    entries: [{ exerciseId: ex.id, plannedMin: 5, actualMin: 6, done: true, tempo: 100, note: "gut" }], rating: 4, note: "ok" });
  await saveSettings(db, { theme: "dark", defaultLengthMin: 60, invertScores: true, persistStatus: "granted" });
  return { src, pages, ex };
}

const snapshot = async (d: UebeHubDB) => ({
  categories: await d.categories.orderBy("id").toArray(),
  sources: await d.sources.orderBy("id").toArray(),
  pages: await d.pages.orderBy("id").toArray(),
  exercises: await d.exercises.orderBy("id").toArray(),
  programs: await d.programs.orderBy("id").toArray(),
  sessions: await d.sessions.orderBy("id").toArray(),
  settings: await d.settings.toArray(),
  images: await Promise.all((await d.pageImages.orderBy("id").toArray()).map(async (i) => [i.id, await bytesOf(i.blob)])),
});

describe("backup roundtrip", () => {
  it("export -> reset -> import gives identical data including the sheet music images", async () => {
    await fill();
    const before = await snapshot(db);
    const exportedAt = new Date("2026-12-02T10:11:12Z");
    const { blob, fileName, summary, missingImages } = await createBackup(db, () => {}, exportedAt);
    expect(fileName).toBe(backupFileName(exportedAt));
    expect(missingImages).toBe(0);
    expect(summary).toMatchObject({ pages: 5, sources: 14, exercises: 1, templates: 1, sessions: 1, categories: 18 });

    await resetAllData(db); // "Daten zurücksetzen"
    expect(await db.pages.count()).toBe(0);
    expect(await db.pageImages.count()).toBe(0);

    const progress: string[] = [];
    const inspected = await inspectBackup(blob);
    expect(inspected.summary.exportedAt).toBe(exportedAt.toISOString());
    await importBackup(db, inspected, { makeThumb, batchSize: 2, onProgress: (p) => progress.push(p.phase) });

    const after = await snapshot(db);
    // only the lastBackupAt differs: the export stamped it into the backup
    const stamped = structuredClone(before);
    stamped.settings[0].lastBackupAt = exportedAt.toISOString();
    stamped.settings[0].persistStatus = "unknown"; // device specific, kept from the device (reset made it "unknown")
    expect(after.categories).toEqual(stamped.categories);
    expect(after.sources).toEqual(stamped.sources);
    expect(after.pages).toEqual(stamped.pages);
    expect(after.exercises).toEqual(stamped.exercises);
    expect(after.programs).toEqual(stamped.programs);
    expect(after.sessions).toEqual(stamped.sessions);
    expect(after.settings).toEqual(stamped.settings);
    expect(after.images).toEqual(stamped.images); // byte-identical notes
    expect(after.images).toHaveLength(5);
    expect(new Set(progress)).toEqual(new Set(["images", "write", "thumbs"]));
  });

  it("does not export thumbnails and stores images uncompressed", async () => {
    await fill();
    const { blob } = await createBackup(db);
    const zip = await JSZip.loadAsync(blob);
    const names = Object.keys(zip.files).filter((n) => !n.endsWith("/")).sort();
    expect(names).toContain(DATA_FILE);
    expect(names.filter((n) => n.startsWith("pages/"))).toHaveLength(5);
    expect(names.some((n) => /thumb/i.test(n))).toBe(false);
    const raw = new Uint8Array(await blob.arrayBuffer());
    // every local file header with a pages/ image uses method 0 (STORE)
    const text = new TextDecoder("latin1").decode(raw);
    for (const m of text.matchAll(/PK\x03\x04/g)) {
      const at = m.index!;
      const nameLen = raw[at + 26] | (raw[at + 27] << 8);
      const name = text.slice(at + 30, at + 30 + nameLen);
      if (name.startsWith("pages/")) expect(raw[at + 8] | (raw[at + 9] << 8)).toBe(0);
    }
  });

  it("regenerates thumbnails for every page and keeps the local storage-persistence status", async () => {
    const { pages } = await fill();
    const { blob } = await createBackup(db);
    await resetAllData(db);
    await saveSettings(db, { persistStatus: "denied" });
    await importBackup(db, await inspectBackup(blob), { makeThumb });
    const thumbs = await db.pageThumbs.toArray();
    expect(thumbs.map((t) => t.pageId).sort()).toEqual(pages.map((p) => p.id).sort());
    expect((await db.settings.get("main"))!.persistStatus).toBe("denied"); // device specific
    expect((await db.settings.get("main"))!.theme).toBe("dark"); // restored from the backup
  });

  it("replaces existing data and removes orphaned images", async () => {
    await fill();
    const { blob } = await createBackup(db);
    // a different state on the device: extra source with a page
    const other = await createSource(db, { title: "Anderes", kind: "own" });
    await appendPage(db, other.id, { blob: new Blob([bytes(100, 9)], { type: "image/jpeg" }), thumb: new Blob(["t"]), width: 10, height: 10 });
    expect(await db.pageImages.count()).toBe(6);
    await importBackup(db, await inspectBackup(blob), { makeThumb });
    expect(await db.sources.count()).toBe(14);
    expect((await db.sources.toArray()).some((x) => x.title === "Anderes")).toBe(false);
    expect(await db.pageImages.count()).toBe(5);
    expect(await db.pageThumbs.count()).toBe(5);
    expect(await db.practice.count()).toBe(0);
  });

  it("works for an empty database and re-importing the same backup twice", async () => {
    await seedIfEmpty(db);
    const { blob } = await createBackup(db);
    const i1 = await inspectBackup(blob);
    await importBackup(db, i1, { makeThumb });
    await importBackup(db, await inspectBackup(blob), { makeThumb });
    expect(await db.categories.count()).toBe(18);
    expect(await db.pages.count()).toBe(0);
  });
});

describe("backup validation and migration", () => {
  const zipOf = async (files: Record<string, string | Uint8Array>) => {
    const z = new JSZip();
    for (const [k, v] of Object.entries(files)) z.file(k, v);
    return z.generateAsync({ type: "blob" });
  };
  const data = (over: Record<string, unknown> = {}) => JSON.stringify({
    app: BACKUP_APP, schemaVersion: 2, exportedAt: "2026-01-01T00:00:00.000Z",
    categories: [], sources: [], pages: [], exercises: [], programs: [], sessions: [], settings: [], ...over,
  });

  it("rejects things that are not a backup, with readable messages", async () => {
    await expect(inspectBackup(new Blob(["no zip"]))).rejects.toThrow(/ZIP/);
    await expect(inspectBackup(await zipOf({ "a.txt": "x" }))).rejects.toThrow(/data\.json fehlt/);
    await expect(inspectBackup(await zipOf({ [DATA_FILE]: "{not json" }))).rejects.toThrow(/beschädigt/);
    await expect(inspectBackup(await zipOf({ [DATA_FILE]: data({ app: "other" }) }))).rejects.toThrow(/kein Übe-Hub-Backup/);
    await expect(inspectBackup(await zipOf({ [DATA_FILE]: data({ sessions: undefined }) }))).rejects.toThrow(/sessions/);
    await expect(inspectBackup(await zipOf({ [DATA_FILE]: data({ schemaVersion: 99 }) }))).rejects.toThrow(/neueren Version/);
    expect(new BackupError("x")).toBeInstanceOf(Error);
  });

  it("rejects an incomplete backup before touching any data", async () => {
    await seedIfEmpty(db);
    const page = { id: "p1", sourceId: "s", index: 0, blobId: "b1", width: 1, height: 1, createdAt: "", updatedAt: "" };
    const blob = await zipOf({ [DATA_FILE]: data({ pages: [page] }) }); // image file missing
    await expect(inspectBackup(blob)).rejects.toThrow(/unvollständig/);
    expect(await db.categories.count()).toBe(18);
  });

  it("migrates an older schema version (v1 backups import fine)", async () => {
    const cat = { id: "c1", name: "Alt", phase: "technique", color: "#000", order: 0, archived: false, createdAt: "", updatedAt: "" };
    const blob = await zipOf({ [DATA_FILE]: data({ schemaVersion: 1, categories: [cat], settings: [{ id: "main", theme: "dark" }] }) });
    const inspected = await inspectBackup(blob);
    expect(inspected.data.schemaVersion).toBe(2);
    await importBackup(db, inspected, { makeThumb });
    expect((await db.categories.toArray()).map((c) => c.name)).toEqual(["Alt"]);
    const s = (await db.settings.get("main"))!;
    expect(s.theme).toBe("dark");
    expect(s.defaultLengthMin).toBe(45); // missing settings are filled with defaults
  });

  it("file name uses the local date", () => {
    expect(backupFileName(new Date(2026, 0, 5, 23, 59))).toBe("uebe-hub-backup-2026-01-05.zip");
  });

  it("keeps the old data intact if the image step fails", async () => {
    await fill();
    const before = await db.exercises.count();
    const { blob } = await createBackup(db);
    const inspected = await inspectBackup(blob);
    // corrupt: drop one image from the zip after inspection (simulates a read failure mid-import)
    inspected.zip.remove(pageFile(inspected.data.pages[3].id));
    await expect(importBackup(db, inspected, { makeThumb, batchSize: 2 })).rejects.toThrow();
    expect(await db.exercises.count()).toBe(before);
    expect(await db.sources.count()).toBe(14);
    expect(await db.pages.count()).toBe(5);
  });
});
