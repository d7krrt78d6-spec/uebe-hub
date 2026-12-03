import "fake-indexeddb/auto";
import JSZip from "jszip";
import { beforeEach, describe, expect, it } from "vitest";
import { checkImages } from "../src/backup/check";
import { buildPart, createBackupParts, planBackup } from "../src/backup/export";
import {
  BACKUP_APP, BackupError, DATA_FILE, MANIFEST_FILE, PART_FILE, backupFileName, pageFile, partFileName, planParts,
} from "../src/backup/format";
import { importBackup, inspectBackup } from "../src/backup/import";
import { readZip } from "../src/backup/zip";
import { UebeHubDB } from "../src/db/db";
import { createExercise, emptyDraft } from "../src/db/exercises";
import { appendPage, createSource } from "../src/db/pages";
import { saveAsTemplate, saveDraft } from "../src/db/programs";
import { resetAllData, seedIfEmpty } from "../src/db/seed";
import { loadSettings, saveSettings } from "../src/db/settings";
import { uuid } from "../src/lib/id";

const makeThumb = async (b: Blob) => new Blob([`thumb:${b.size}`], { type: "image/jpeg" });
/** A fake JPEG: valid signature (FF D8 FF) followed by deterministic bytes. */
const jpeg = (n: number, seed: number) => Uint8Array.from({ length: n }, (_, i) => (i < 3 ? [0xff, 0xd8, 0xff][i] : (i * 31 + seed * 17) & 255));
const bytesOf = async (b: Blob) => [...new Uint8Array(await b.arrayBuffer())];

let db: UebeHubDB;
beforeEach(async () => {
  db = new UebeHubDB(`test-${uuid()}`);
  await db.open();
});

async function addPages(sourceId: string, count: number, size = 300) {
  const pages = [];
  for (let i = 0; i < count; i++) {
    const blob = new Blob([jpeg(size + i * 50, i)], { type: "image/jpeg" });
    pages.push(await appendPage(db, sourceId, { blob, thumb: new Blob(["t"], { type: "image/jpeg" }), width: 1000 + i, height: 1400, originFile: `p${i}.jpg`, label: String(10 + i) }));
  }
  return pages;
}

/** A database with every kind of data: seed, pages with images, exercises with crops, programs, sessions, settings. */
async function fill(pageCount = 5, size = 300) {
  await seedIfEmpty(db);
  const src = await createSource(db, { title: "Testbuch", kind: "book", author: "Autor" });
  const pages = await addPages(src.id, pageCount, size);
  await db.sources.update(src.id, { pageCount, coverPageId: pages[0].id });
  const cat = (await db.categories.toArray())[2];
  const ex = await createExercise(db, {
    ...emptyDraft(), title: "Studie ä/ö", categoryIds: [cat.id], sourceId: src.id, tags: ["x"], instructions: "pp",
    pageRefs: [{ pageId: pages[Math.min(1, pageCount - 1)].id, crop: { x: 0.1, y: 0.2, w: 0.5, h: 0.3 } }, { pageId: pages[Math.min(3, pageCount - 1)].id }], tempoTarget: 120,
  });
  await db.exercises.update(ex.id, {
    practiceCount: 4, lastPracticedAt: "2026-11-30T10:00:00.000Z",
    metronome: { bpm: 96, beatsPerBar: 7, beatUnit: 8, tempoUnit: "eighth", grouping: [2, 2, 3], subdivision: "8", accents: [2, 1, 1, 1, 2, 1, 1, 1, 2, 1, 1, 1, 1, 1], sound: "wood", silentBars: { mode: "fixed", play: 2, mute: 2 }, ladder: { from: 80, to: 100, step: 4, every: { unit: "bars", value: 4 }, atTarget: "hold", pendulum: true } },
  });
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
  annotations: await d.annotations.orderBy("id").toArray(),
  images: await Promise.all((await d.pageImages.orderBy("id").toArray()).map(async (i) => [i.id, await bytesOf(i.blob)])),
});

describe("part planning", () => {
  const items = (sizes: number[]) => sizes.map((size, i) => ({ id: `p${i}`, size }));

  it("respects the limit, keeps page order, and puts every page in exactly one part", () => {
    const parts = planParts(items([40, 40, 40, 40, 40, 40, 40]), 100);
    expect(parts).toEqual([["p0", "p1"], ["p2", "p3"], ["p4", "p5"], ["p6"]]);
    expect(parts.flat()).toEqual(["p0", "p1", "p2", "p3", "p4", "p5", "p6"]);
  });
  it("never exceeds the limit except for a single page larger than the limit", () => {
    const sizes = [30, 500, 20, 60, 60, 10];
    const parts = planParts(items(sizes), 100);
    for (const part of parts) {
      const total = part.reduce((a, id) => a + sizes[Number(id.slice(1))], 0);
      expect(part.length === 1 || total <= 100).toBe(true);
    }
    expect(parts.flat()).toHaveLength(sizes.length);
    expect(parts).toContainEqual(["p1"]);
  });
  it("reserves room for data.json in the first part and handles empty input", () => {
    expect(planParts(items([40, 40, 40]), 100, 70)).toEqual([["p0"], ["p1", "p2"]]);
    expect(planParts([], 100)).toEqual([[]]);
  });
  it("names files for single and multi-part backups", () => {
    const d = new Date(2026, 11, 3);
    expect(partFileName(d, 1, 1)).toBe("uebe-hub-backup-2026-12-03.zip");
    expect(partFileName(d, 2, 5)).toBe("uebe-hub-backup-2026-12-03-teil-2-von-5.zip");
    expect(backupFileName(d)).toBe("uebe-hub-backup-2026-12-03.zip");
  });
});

describe("export in parts", () => {
  it("splits at the limit; every part is non-empty and valid; manifest matches the parts", async () => {
    const { pages } = await fill(9, 1000); // ~ 9 x 1.2 KB
    const { plan, parts } = await createBackupParts(db, { limitBytes: 3500 }); // data.json reserve is added: forces several parts
    expect(plan.partCount).toBeGreaterThan(2);
    expect(parts).toHaveLength(plan.partCount);

    const seen: string[] = [];
    for (const [i, part] of parts.entries()) {
      expect(part.blob.size).toBeGreaterThan(0);
      expect(part.fileName).toBe(partFileName(plan.exportedAt, i + 1, plan.partCount));
      const zip = await readZip(part.blob);
      const info = JSON.parse(await zip.readText(PART_FILE));
      expect(info).toEqual({ app: BACKUP_APP, backupId: plan.backupId, part: i + 1, partCount: plan.partCount });
      expect(zip.has(DATA_FILE)).toBe(i === 0);
      expect(zip.has(MANIFEST_FILE)).toBe(i === 0);
      const images = zip.names().filter((n) => n.startsWith("pages/"));
      expect(images.sort()).toEqual(plan.manifest.parts[i].pageIds.map(pageFile).sort());
      for (const n of images) expect(zip.entries.get(n)!.size).toBe(plan.manifest.pageSizes[n.slice(6, -4)]);
      seen.push(...plan.manifest.parts[i].pageIds);
    }
    expect(seen.sort()).toEqual(pages.map((p) => p.id).sort()); // each page in exactly one part
    const sizeSum = Object.values(plan.manifest.pageSizes).reduce((a, b) => a + b, 0);
    expect(plan.totalImageBytes).toBe(sizeSum);
  });

  it("the standard limit gives a single plainly named file for small backups", async () => {
    await fill(3);
    const { plan, parts } = await createBackupParts(db, { now: new Date(2026, 11, 3) });
    expect(plan.partCount).toBe(1);
    expect(parts[0].fileName).toBe("uebe-hub-backup-2026-12-03.zip");
  });

  it("stores images uncompressed and JSZip can read the parts (independent check of the format)", async () => {
    await fill(4);
    const { parts } = await createBackupParts(db);
    const js = await JSZip.loadAsync(parts[0].blob, { checkCRC32: true });
    expect(Object.keys(js.files).filter((n) => n.startsWith("pages/"))).toHaveLength(4);
    expect(JSON.parse(await js.file(DATA_FILE)!.async("string")).app).toBe(BACKUP_APP);
  });

  it("does not export thumbnails", async () => {
    await fill(3);
    const { parts } = await createBackupParts(db);
    expect((await readZip(parts[0].blob)).names().some((n) => /thumb/i.test(n))).toBe(false);
  });
});

describe("roundtrip", () => {
  it("export (several parts) -> reset -> import gives identical data including the sheet music images", async () => {
    await fill(9, 1000);
    const before = await snapshot(db);
    const exportedAt = new Date("2026-12-02T10:11:12Z");
    const { plan, parts } = await createBackupParts(db, { limitBytes: 3500, now: exportedAt });
    expect(plan.partCount).toBeGreaterThan(1);

    await resetAllData(db);
    expect(await db.pages.count()).toBe(0);
    expect(await db.pageImages.count()).toBe(0);

    const progress: string[] = [];
    const inspected = await inspectBackup(parts.map((p) => p.blob).reverse()); // order of selection does not matter
    expect(inspected.summary).toMatchObject({ parts: plan.partCount, pages: 9, exportedAt: exportedAt.toISOString() });
    await importBackup(db, inspected, { makeThumb, batchSize: 2, onProgress: (p) => progress.push(p.phase) });

    const after = await snapshot(db);
    const stamped = structuredClone(before);
    stamped.settings[0].lastBackupAt = exportedAt.toISOString(); // the export stamped it into the backup
    stamped.settings[0].persistStatus = "unknown"; // device specific, kept from the device (reset made it "unknown")
    for (const k of ["categories", "sources", "pages", "exercises", "programs", "sessions", "settings", "annotations"] as const) expect(after[k]).toEqual(stamped[k]);
    expect(after.images).toEqual(stamped.images); // byte-identical notes
    expect(after.images).toHaveLength(9);
    expect(new Set(progress)).toEqual(new Set(["images", "write", "thumbs"]));
    expect(await db.pageThumbs.count()).toBe(9);
  });

  it("keeps the local storage-persistence status and restores the other settings", async () => {
    await fill(2);
    const { parts } = await createBackupParts(db);
    await resetAllData(db);
    await saveSettings(db, { persistStatus: "denied" });
    await importBackup(db, await inspectBackup(parts.map((p) => p.blob)), { makeThumb });
    const s = (await db.settings.get("main"))!;
    expect(s.persistStatus).toBe("denied");
    expect(s.theme).toBe("dark");
  });

  it("replaces existing data and removes orphaned images", async () => {
    await fill(3);
    const { parts } = await createBackupParts(db);
    const other = await createSource(db, { title: "Anderes", kind: "own" });
    await addPages(other.id, 1, 100);
    expect(await db.pageImages.count()).toBe(4);
    await importBackup(db, await inspectBackup(parts.map((p) => p.blob)), { makeThumb });
    expect((await db.sources.toArray()).some((x) => x.title === "Anderes")).toBe(false);
    expect(await db.pageImages.count()).toBe(3);
    expect(await db.pageThumbs.count()).toBe(3);
    expect(await db.practice.count()).toBe(0);
  });

  it("works for an empty database and re-importing the same backup twice", async () => {
    await seedIfEmpty(db);
    const { parts } = await createBackupParts(db);
    await importBackup(db, await inspectBackup(parts[0].blob), { makeThumb });
    await importBackup(db, await inspectBackup(parts[0].blob), { makeThumb });
    expect(await db.categories.count()).toBe(18);
    expect(await db.pages.count()).toBe(0);
  });
});

describe("import checks before anything is deleted", () => {
  it("a missing part aborts with a message naming the part, and the existing data stays unchanged", async () => {
    await fill(9, 1000);
    const { parts, plan } = await createBackupParts(db, { limitBytes: 3500 });
    expect(plan.partCount).toBeGreaterThanOrEqual(3);
    const before = await snapshot(db);
    const withoutPart2 = parts.filter((p) => p.index !== 1).map((p) => p.blob);
    await expect(inspectBackup(withoutPart2)).rejects.toThrow(/Teil 2 fehlt/);
    await expect(inspectBackup(parts.slice(1).map((p) => p.blob))).rejects.toThrow(/Teil 1 fehlt/);
    expect(await snapshot(db)).toEqual(before);
  });

  it("reports duplicates and mixed backups", async () => {
    await fill(9, 1000);
    const a = await createBackupParts(db, { limitBytes: 3500 });
    const b = await createBackupParts(db, { limitBytes: 3500 }); // another backup id
    await expect(inspectBackup([...a.parts.map((p) => p.blob), a.parts[1].blob])).rejects.toThrow(/doppelt/);
    await expect(inspectBackup([a.parts[0].blob, b.parts[1].blob, ...a.parts.slice(2).map((p) => p.blob)])).rejects.toThrow(/verschiedenen Backups/);
  });

  it("detects a truncated part before importing (size check against the manifest)", async () => {
    await fill(3, 2000);
    const { parts } = await createBackupParts(db);
    const bad = parts[0].blob.slice(0, parts[0].blob.size - 300);
    await expect(inspectBackup([bad])).rejects.toThrow(BackupError);
    const before = await snapshot(db);
    expect(await snapshot(db)).toEqual(before);
  });

  it("rejects things that are not a backup, with readable messages", async () => {
    const z = async (files: Record<string, string>) => {
      const zip = new JSZip();
      for (const [k, v] of Object.entries(files)) zip.file(k, v);
      return zip.generateAsync({ type: "blob" });
    };
    const data = (over: Record<string, unknown> = {}) => JSON.stringify({
      app: BACKUP_APP, schemaVersion: 2, exportedAt: "2026-01-01T00:00:00.000Z",
      categories: [], sources: [], pages: [], exercises: [], programs: [], sessions: [], settings: [], ...over,
    });
    await expect(inspectBackup(new Blob(["no zip"]))).rejects.toThrow(/kein gültiges Backup-Archiv/);
    await expect(inspectBackup([])).rejects.toThrow(/keine Datei/);
    await expect(inspectBackup(await z({ "a.txt": "x" }))).rejects.toThrow(/data\.json fehlt/);
    await expect(inspectBackup(await z({ [DATA_FILE]: "{not json" }))).rejects.toThrow(/beschädigt/);
    await expect(inspectBackup(await z({ [DATA_FILE]: data({ app: "other" }) }))).rejects.toThrow(/kein Übe-Hub-Backup/);
    await expect(inspectBackup(await z({ [DATA_FILE]: data({ sessions: undefined }) }))).rejects.toThrow(/sessions/);
    await expect(inspectBackup(await z({ [DATA_FILE]: data({ schemaVersion: 99 }) }))).rejects.toThrow(/neueren Version/);
    const page = { id: "p1", sourceId: "s", index: 0, blobId: "b1", width: 1, height: 1, createdAt: "", updatedAt: "" };
    await expect(inspectBackup(await z({ [DATA_FILE]: data({ pages: [page] }) }))).rejects.toThrow(/unvollständig/);
  });
});

describe("older single-file backups stay importable", () => {
  it("imports a backup made by version 1.0 (JSZip, data.json deflated, pages/<id>.jpg) and migrates it", async () => {
    const cat = { id: "c1", name: "Alt", phase: "technique", color: "#000", order: 0, archived: false, createdAt: "", updatedAt: "" };
    const page = { id: "p1", sourceId: "s1", index: 0, blobId: "b1", width: 10, height: 10, createdAt: "", updatedAt: "" };
    const src = { id: "s1", title: "Altes Buch", kind: "book", pageCount: 1, createdAt: "", updatedAt: "" };
    const zip = new JSZip();
    zip.file(DATA_FILE, JSON.stringify({
      app: BACKUP_APP, schemaVersion: 1, exportedAt: "2026-01-01T00:00:00.000Z", categories: [cat], sources: [src], pages: [page],
      exercises: [], programs: [], sessions: [], settings: [{ id: "main", theme: "dark" }],
    }), { compression: "DEFLATE" });
    zip.file(pageFile("p1"), jpeg(500, 3), { compression: "STORE" });
    const blob = await zip.generateAsync({ type: "blob", streamFiles: true });

    const inspected = await inspectBackup(blob);
    expect(inspected.data.schemaVersion).toBeGreaterThanOrEqual(2);
    expect(inspected.partCount).toBe(1);
    await importBackup(db, inspected, { makeThumb });
    expect((await db.categories.toArray()).map((c) => c.name)).toEqual(["Alt"]);
    expect(await bytesOf((await db.pageImages.get("b1"))!.blob)).toEqual([...jpeg(500, 3)]);
    const s = (await db.settings.get("main"))!;
    expect(s.theme).toBe("dark");
    expect(s.defaultLengthMin).toBe(45); // missing settings are filled with defaults
  });
});

describe("export never hands over bad data", () => {
  it("an unreadable image aborts the export with a clear message and leaves lastBackupAt unchanged", async () => {
    const { pages } = await fill(4);
    await db.pageImages.update(pages[2].blobId, { blob: new Blob([]) }); // simulates an unreadable/empty stored blob
    const before = (await loadSettings(db)).lastBackupAt;
    await expect(planBackup(db)).rejects.toThrow(/nicht lesbar|leer/);
    expect((await loadSettings(db)).lastBackupAt).toBe(before);
  });

  it("a failing part build (simulated error) throws and does not change settings", async () => {
    await fill(4);
    const plan = await planBackup(db);
    const spy = db.pageImages.get.bind(db.pageImages);
    db.pageImages.get = (async () => { throw new Error("Out of memory"); }) as unknown as typeof db.pageImages.get;
    await expect(buildPart(db, plan, 0)).rejects.toThrow(/Out of memory/);
    db.pageImages.get = spy;
    expect((await loadSettings(db)).lastBackupAt).toBeUndefined();
  });

  it("detects a stored image whose size changed between planning and building", async () => {
    const { pages } = await fill(3);
    const plan = await planBackup(db);
    await db.pageImages.update(pages[1].blobId, { blob: new Blob([jpeg(50, 1)]) });
    await expect(buildPart(db, plan, 0)).rejects.toThrow(/verändert/);
  });
});

describe("data check", () => {
  it("reports all pages readable for a healthy database", async () => {
    await fill(5);
    const r = await checkImages(db);
    expect(r).toMatchObject({ total: 5, readable: 5 });
    expect(r.problems).toEqual([]);
    expect(r.sizes.size).toBe(5);
  });

  it("finds deliberately damaged pages and names source and page", async () => {
    const { pages } = await fill(6);
    await db.pageImages.update(pages[1].blobId, { blob: new Blob([]) }); // empty
    await db.pageImages.update(pages[3].blobId, { blob: new Blob([new Uint8Array([1, 2, 3, 4, 5, 6])]) }); // not a JPEG
    await db.pageImages.delete(pages[4].blobId); // no image at all: a placeholder page, not an error
    const r = await checkImages(db);
    expect(r.readable).toBe(3);
    expect(r.placeholders).toBe(1);
    expect(r.problems.map((p) => [p.sourceTitle, p.pageNumber, p.label, p.reason])).toEqual([
      ["Testbuch", 2, "11", "Bild ist leer"],
      ["Testbuch", 4, "13", "Bild ist kein gültiges JPEG"],
    ]);
  });

  it("an unreadable blob (reading throws) is reported instead of crashing", async () => {
    const { pages } = await fill(2);
    const broken = { size: 100, slice: () => ({ arrayBuffer: async () => { throw new Error("NotReadableError"); } }) } as unknown as Blob;
    const original = db.pageImages.get.bind(db.pageImages);
    db.pageImages.get = (async (k: string) => (k === pages[0].blobId ? { id: k, blob: broken, mime: "image/jpeg" } : original(k))) as unknown as typeof db.pageImages.get;
    const r = await checkImages(db);
    db.pageImages.get = original;
    expect(r.problems).toHaveLength(1);
    expect(r.problems[0].reason).toMatch(/nicht lesbar/);
  });
});
