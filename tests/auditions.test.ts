import "fake-indexeddb/auto";
import Dexie from "dexie";
import { beforeEach, describe, expect, it } from "vitest";
import { parseLine } from "../src/auditions/parse";
import { createBackupParts } from "../src/backup/export";
import { importBackup, inspectBackup } from "../src/backup/import";
import { readZip } from "../src/backup/zip";
import { UebeHubDB } from "../src/db/db";
import {
  activeAudition, addItems, applyPastedRows, createAudition, daysUntil, deleteAudition, duplicateAudition, isoDate, itemFromExercise, moveInList,
  nextAudition, pickCategoryFor, setActiveAudition, updateAudition,
} from "../src/db/auditions";
import { createExercise, deleteExercise, emptyDraft } from "../src/db/exercises";
import { seedIfEmpty } from "../src/db/seed";
import { loadSettings } from "../src/db/settings";
import type { Audition } from "../src/db/types";
import { uuid } from "../src/lib/id";

let db: UebeHubDB;
beforeEach(async () => {
  db = new UebeHubDB(`test-${uuid()}`);
  await db.open();
  await seedIfEmpty(db);
});
const makeThumb = async (b: Blob) => new Blob([`t${b.size}`]);
const NOW = new Date(2026, 11, 10, 12); // 10 Dec 2026

describe("dates and the active audition", () => {
  it("counts calendar days, also across month ends and DST", () => {
    expect(daysUntil("2026-12-10", NOW)).toBe(0);
    expect(daysUntil("2026-12-28", NOW)).toBe(18);
    expect(daysUntil("2027-01-02", NOW)).toBe(23);
    expect(daysUntil("2026-12-09", NOW)).toBe(-1);
    expect(daysUntil("2027-03-29", new Date(2027, 2, 26, 23, 30))).toBe(3); // over the clock change
    expect(isoDate(new Date(2026, 0, 5))).toBe("2026-01-05");
  });

  const mk = (id: string, date: string, status: Audition["status"] = "planned"): Audition => ({
    id, createdAt: "", updatedAt: "", orchestra: id, date, status, items: [], dailyPlayLimitMin: 180, dailyOffInstrumentLimitMin: 120,
  });
  it("the next audition is the earliest planned one that has not passed; the chosen one wins while planned", () => {
    const list = [mk("late", "2027-02-01"), mk("past", "2026-11-01"), mk("soon", "2026-12-20"), mk("cancelled", "2026-12-12", "cancelled"), mk("done", "2026-12-11", "done")];
    expect(nextAudition(list, NOW)?.id).toBe("soon");
    expect(activeAudition(list, "late", NOW)?.id).toBe("late");
    expect(activeAudition(list, "done", NOW)?.id).toBe("soon"); // an audition that is over cannot stay active
    expect(activeAudition(list, undefined, NOW)?.id).toBe("soon");
    expect(nextAudition([mk("past", "2026-11-01")], NOW)).toBeUndefined();
    expect(nextAudition([mk("today", "2026-12-10")], NOW)?.id).toBe("today");
  });
});

describe("auditions and their programme", () => {
  it("creates an audition with the default limits and edits it", async () => {
    const a = await createAudition(db, { orchestra: "  Staatskapelle X ", date: "2026-12-28", position: "2. Trompete" });
    expect(a).toMatchObject({ orchestra: "Staatskapelle X", status: "planned", items: [], dailyPlayLimitMin: 180, dailyOffInstrumentLimitMin: 120 });
    await updateAudition(db, a.id, { time: "10:00", location: "Halle 3", dailyPlayLimitMin: 150 });
    expect(await db.auditions.get(a.id)).toMatchObject({ time: "10:00", location: "Halle 3", dailyPlayLimitMin: 150 });
  });

  it("list helpers: no duplicates, reordering", () => {
    const item = (id: string) => ({ exerciseId: id, kind: "excerpt" as const });
    expect(addItems([item("a")], [item("a"), item("b"), item("b")]).map((i) => i.exerciseId)).toEqual(["a", "b"]);
    expect(moveInList(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(moveInList(["a", "b"], 0, 9)).toEqual(["a", "b"]);
  });

  it("the same excerpt in two auditions is ONE exercise: its readiness and data are shared", async () => {
    const cats = await db.categories.toArray();
    const { items, created } = await applyPastedRows(db, [{ parsed: parseLine("Strauss Heldenleben 4 T. vor 59 bis 6 T. nach 74 (2. Trp)"), include: true }], cats);
    expect(created).toHaveLength(1);
    const a1 = await createAudition(db, { orchestra: "A", date: "2026-12-20" });
    const a2 = await createAudition(db, { orchestra: "B", date: "2027-01-20" });
    await updateAudition(db, a1.id, { items });
    await updateAudition(db, a2.id, { items });
    await db.exercises.update(created[0].id, { readiness: "solid" });
    expect((await db.auditions.get(a1.id))!.items[0].exerciseId).toBe((await db.auditions.get(a2.id))!.items[0].exerciseId);
    expect(await db.exercises.count()).toBe(1);
    expect((await db.exercises.get(created[0].id))!.readiness).toBe("solid");
  });

  it("25 excerpts in a programme", async () => {
    const a = await createAudition(db, { orchestra: "Gross", date: "2026-12-31" });
    const cat = (await db.categories.toArray())[0];
    const items = [];
    for (let i = 0; i < 25; i++) {
      const e = await createExercise(db, { ...emptyDraft(), title: `Stelle ${i}`, categoryIds: [cat.id], composer: "X", work: `W${i}` });
      items.push(itemFromExercise(e, i === 0 ? "required" : "excerpt"));
    }
    await updateAudition(db, a.id, { items });
    expect((await db.auditions.get(a.id))!.items).toHaveLength(25);
  });

  it("duplicating gives a planned copy with the same programme and no result", async () => {
    const a = await createAudition(db, { orchestra: "Alt", date: "2026-10-01" });
    await updateAudition(db, a.id, { status: "done", items: [{ exerciseId: "e1", kind: "excerpt", voice: "2. Trp" }], result: { outcome: "round2", playedItemIds: ["e1"] }, notes: "n" });
    const copy = (await duplicateAudition(db, a.id))!;
    expect(copy.id).not.toBe(a.id);
    expect(copy).toMatchObject({ orchestra: "Alt (Kopie)", status: "planned", notes: "n" });
    expect(copy.result).toBeUndefined();
    expect(copy.items).toEqual([{ exerciseId: "e1", kind: "excerpt", voice: "2. Trp" }]);
    expect(await duplicateAudition(db, "missing")).toBeUndefined();
  });

  it("deleting an audition clears the active choice; deleting an exercise removes it from all programmes", async () => {
    const a = await createAudition(db, { orchestra: "A", date: "2026-12-20" });
    await setActiveAudition(db, a.id);
    expect((await loadSettings(db)).activeAuditionId).toBe(a.id);
    const cat = (await db.categories.toArray())[0];
    const e = await createExercise(db, { ...emptyDraft(), title: "E", categoryIds: [cat.id] });
    const keep = await createExercise(db, { ...emptyDraft(), title: "K", categoryIds: [cat.id] });
    await updateAudition(db, a.id, { items: [{ exerciseId: e.id, kind: "excerpt" }, { exerciseId: keep.id, kind: "excerpt" }] });
    await deleteExercise(db, e.id);
    expect((await db.auditions.get(a.id))!.items.map((i) => i.exerciseId)).toEqual([keep.id]);
    await deleteAudition(db, a.id);
    expect(await db.auditions.count()).toBe(0);
    expect((await loadSettings(db)).activeAuditionId).toBeUndefined();
  });
});

describe("creating exercises from a pasted list", () => {
  it("creates only what was confirmed: excerpts in 'Orchesterstellen', required pieces in 'Solo-Literatur', with all fields and no music", async () => {
    const cats = await db.categories.toArray();
    const rows = [
      { parsed: parseLine("Strauss Heldenleben 4 T. vor 59 bis 6 T. nach 74 (2. Trp in Es)"), include: true },
      { parsed: parseLine("Haydn: Trompetenkonzert Es-Dur, 1. Satz (Pflichtstück)"), include: true },
      { parsed: parseLine("Ravel Bolero"), include: false },
    ];
    const { items, created } = await applyPastedRows(db, rows, cats);
    expect(created).toHaveLength(2);
    expect(await db.exercises.count()).toBe(2); // the excluded row was not created
    const [hl, haydn] = created;
    const catName = (id: string) => cats.find((c) => c.id === id)!.name;
    expect(catName(hl.categoryIds[0])).toBe("Orchesterstellen");
    expect(catName(haydn.categoryIds[0])).toBe("Solo-Literatur");
    expect(hl).toMatchObject({ composer: "Strauss", work: "Heldenleben", passage: "4 T. vor 59 bis 6 T. nach 74", defaultVoice: "2. Trp", defaultInstrument: "Es", readiness: "new" });
    expect(hl.pageRefs).toEqual([]); // "Noten fehlen", linked later
    expect(items.map((i) => [i.kind, i.voice, i.instrument])).toEqual([["excerpt", "2. Trp", "Es"], ["required", undefined, undefined]]);
  });

  it("reuses an existing exercise for a row and takes over voice, instrument and passage from the invitation", async () => {
    const cats = await db.categories.toArray();
    const existing = await createExercise(db, { ...emptyDraft(), title: "Alt", categoryIds: [cats[0].id], composer: "Mahler", work: "5. Sinfonie", defaultVoice: "1. Trp" });
    const { items, created } = await applyPastedRows(db, [{ parsed: parseLine("Mahler 5. Sinfonie, 1. Satz Beginn bis Ziffer 3 (1. Trp in B)"), useExerciseId: existing.id, include: true }], cats);
    expect(created).toEqual([]);
    expect(await db.exercises.count()).toBe(1);
    expect(items[0]).toMatchObject({ exerciseId: existing.id, voice: "1. Trp", instrument: "B", passage: "1. Satz Beginn bis Ziffer 3" });
  });

  it("falls back to a repertoire category if the names were changed", async () => {
    const cats = (await db.categories.toArray()).map((c) => (c.name === "Orchesterstellen" ? { ...c, name: "Stellen" } : c));
    expect(cats.find((c) => c.id === pickCategoryFor("excerpt", cats))!.phase).toBe("repertoire");
    expect(pickCategoryFor("excerpt", [])).toBeUndefined();
  });
});

describe("auditions in backups and share files", () => {
  it("a backup keeps auditions, results and the active choice; a share file never contains them", async () => {
    const a = await createAudition(db, { orchestra: "Backup", date: "2026-12-30", position: "1. Trp" });
    await updateAudition(db, a.id, { items: [{ exerciseId: "x", kind: "excerpt", voice: "2. Trp", instrument: "C", passage: "T. 1-5", note: "leise" }], result: { outcome: "final", playedItemIds: ["x"], notes: "gut" }, status: "done" });
    await setActiveAudition(db, a.id);

    const { parts } = await createBackupParts(db);
    const data = JSON.parse(await (await readZip(parts[0].blob)).readText("data.json"));
    expect(data.auditions).toHaveLength(1);
    const other = new UebeHubDB(`test-${uuid()}`);
    await other.open();
    await importBackup(other, await inspectBackup(parts.map((p) => p.blob)), { makeThumb });
    expect(await other.auditions.toArray()).toEqual(await db.auditions.toArray());
    expect((await loadSettings(other)).activeAuditionId).toBe(a.id);

    const share = await createBackupParts(db, { share: { sourceIdsWithImages: [], includeSessions: true, resetStats: true, includeTemplates: true, annotationLayers: [0, 1, 2] } });
    const shared = JSON.parse(await (await readZip(share.parts[0].blob)).readText("data.json"));
    expect(shared.auditions).toEqual([]);
    expect(JSON.stringify(shared)).not.toContain("Backup");
  });

  it("excerpt fields go with a share file, readiness is reset", async () => {
    const cat = (await db.categories.toArray())[0];
    const e = await createExercise(db, { ...emptyDraft(), title: "S", categoryIds: [cat.id], composer: "Strauss", work: "Heldenleben", defaultVoice: "2. Trp", defaultInstrument: "Es", passage: "T. 1", readiness: "ready", links: [{ title: "Aufnahme", url: "https://example.org/x" }] });
    const { parts } = await createBackupParts(db, { share: { sourceIdsWithImages: [], includeSessions: false, resetStats: true, includeTemplates: true, annotationLayers: [] } });
    const data = JSON.parse(await (await readZip(parts[0].blob)).readText("data.json"));
    const out = data.exercises.find((x: { id: string }) => x.id === e.id);
    expect(out).toMatchObject({ composer: "Strauss", work: "Heldenleben", defaultVoice: "2. Trp", defaultInstrument: "Es", passage: "T. 1", links: [{ title: "Aufnahme", url: "https://example.org/x" }] });
    expect(out.readiness).toBeUndefined();
  });

  it("a backup made by version 1.1 (schema 3, no auditions) imports into 1.2", async () => {
    const { parts } = await createBackupParts(db);
    const raw = JSON.parse(await (await readZip(parts[0].blob)).readText("data.json"));
    delete raw.auditions;
    raw.schemaVersion = 3;
    const { default: JSZip } = await import("jszip");
    const z = new JSZip();
    z.file("data.json", JSON.stringify(raw));
    const old = await z.generateAsync({ type: "blob" });
    const inspected = await inspectBackup(old);
    expect(inspected.data.schemaVersion).toBe(4);
    expect(inspected.data.auditions).toEqual([]);
    const other = new UebeHubDB(`test-${uuid()}`);
    await other.open();
    await importBackup(other, inspected, { makeThumb });
    expect(await other.categories.count()).toBe(18);
    expect(await other.auditions.count()).toBe(0);
  });
});

describe("schema 3 -> 4", () => {
  it("opens an existing 1.1 database and adds the auditions table", async () => {
    const name = `mig-${uuid()}`;
    const old = new Dexie(name);
    old.version(1).stores({
      categories: "id, order, phase, archived", sources: "id, kind", pages: "id, sourceId, [sourceId+index]", pageImages: "id", pageThumbs: "id, pageId",
      exercises: "id, sourceId, *categoryIds, active, favorite, lastPracticedAt", programs: "id, saved", sessions: "id, startedAt", settings: "id",
    });
    old.version(2).stores({ practice: "id" });
    old.version(3).stores({ annotations: "id, pageId" });
    await old.open();
    await old.table("exercises").add({ id: "e", title: "E", categoryIds: [], pageRefs: [], tags: [], favorite: false, active: true, practiceCount: 3 });
    old.close();
    const upgraded = new UebeHubDB(name);
    await upgraded.open();
    expect(upgraded.verno).toBe(4);
    expect((await upgraded.exercises.get("e"))!.practiceCount).toBe(3);
    await upgraded.auditions.add({ id: "a", createdAt: "", updatedAt: "", orchestra: "O", date: "2026-12-01", status: "planned", items: [], dailyPlayLimitMin: 180, dailyOffInstrumentLimitMin: 120 });
    expect(await upgraded.auditions.where("status").equals("planned").count()).toBe(1);
  });
});
