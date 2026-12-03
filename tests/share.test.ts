import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { createBackupParts, planBackup, type ShareOptions } from "../src/backup/export";
import { importBackup, inspectBackup } from "../src/backup/import";
import { readZip } from "../src/backup/zip";
import { UebeHubDB } from "../src/db/db";
import { createExercise, emptyDraft } from "../src/db/exercises";
import { appendPage, createSource, missingPageIds, sourcePresence } from "../src/db/pages";
import { saveAsTemplate, saveDraft } from "../src/db/programs";
import { loadSettings, saveSettings } from "../src/db/settings";
import { uuid } from "../src/lib/id";

const makeThumb = async (b: Blob) => new Blob([`t${b.size}`]);
const jpeg = (n: number, seed: number) => Uint8Array.from({ length: n }, (_, i) => (i < 3 ? [0xff, 0xd8, 0xff][i] : (i + seed) & 255));

let db: UebeHubDB;
beforeEach(async () => {
  db = new UebeHubDB(`test-${uuid()}`);
  await db.open();
});

/** Source A is shareable (public domain), source B is not (protected). */
async function setup() {
  const a = await createSource(db, { title: "Gemeinfrei", kind: "book" });
  const b = await createSource(db, { title: "Geschützt", kind: "book" });
  await db.sources.update(a.id, { shareable: true });
  const pa: string[] = [], pb: string[] = [];
  for (let i = 0; i < 3; i++) pa.push((await appendPage(db, a.id, { blob: new Blob([jpeg(400 + i, i)]), thumb: new Blob(["t"]), width: 10, height: 10, label: String(i + 1) })).id);
  for (let i = 0; i < 2; i++) pb.push((await appendPage(db, b.id, { blob: new Blob([jpeg(500 + i, 9 + i)]), thumb: new Blob(["t"]), width: 10, height: 10 })).id);
  const exA = await createExercise(db, { ...emptyDraft(), title: "Studie A", categoryIds: ["c"], sourceId: a.id, pageRefs: [{ pageId: pa[1], crop: { x: 0.1, y: 0.2, w: 0.5, h: 0.4 } }] });
  const exB = await createExercise(db, { ...emptyDraft(), title: "Etüde B", categoryIds: ["c"], sourceId: b.id, pageRefs: [{ pageId: pb[0] }] });
  await db.exercises.update(exA.id, { practiceCount: 7, lastPracticedAt: "2026-11-01T00:00:00.000Z", tempoCurrent: 90, metronome: { bpm: 90, beatsPerBar: 4, beatUnit: 4, tempoUnit: "quarter", subdivision: "none", accents: [2, 1, 1, 1], sound: "click" } });
  const prog = { id: uuid(), createdAt: "", updatedAt: "", lengthMin: 30, focusCategoryIds: [], saved: false, items: [] };
  await saveDraft(db, prog);
  await saveAsTemplate(db, prog, "Vorlage");
  await db.sessions.add({ id: uuid(), createdAt: "", updatedAt: "", startedAt: "2026-11-30T09:00:00.000Z", endedAt: "2026-11-30T09:30:00.000Z", plannedMin: 30, actualMin: 29, entries: [] });
  const ann = (pageId: string, layer: 0 | 1 | 2, kind: "stroke" | "text" = "stroke") => ({
    id: uuid(), pageId, layer, kind, color: "#d00", createdAt: "", updatedAt: "", ...(kind === "stroke" ? { points: [[0.1, 0.1, 1], [0.2, 0.2, 1]] as [number, number, number][] } : { text: "persönlich", x: 0.5, y: 0.5, fontSize: 2 as const }),
  });
  await db.annotations.bulkAdd([ann(pa[0], 0), ann(pa[1], 1), ann(pa[2], 2, "text"), ann(pb[0], 0)]);
  await saveSettings(db, { theme: "dark" });
  return { a, b, pa, pb, exA, exB };
}

const opts = (sourceIdsWithImages: string[], over: Partial<ShareOptions> = {}): ShareOptions => ({
  sourceIdsWithImages, includeSessions: false, resetStats: true, includeTemplates: true, annotationLayers: [], ...over,
});

describe("share export", () => {
  it("contains NO image files of sources that are not shareable", async () => {
    const { a, pa, pb } = await setup();
    const { plan, parts } = await createBackupParts(db, { share: opts([a.id]) });
    expect(plan.kind).toBe("share");
    const names = new Set<string>();
    for (const p of parts) for (const n of (await readZip(p.blob)).names()) names.add(n);
    for (const id of pb) expect(names.has(`pages/${id}.jpg`)).toBe(false);
    for (const id of pa) expect(names.has(`pages/${id}.jpg`)).toBe(true);
    expect([...names].filter((n) => n.startsWith("pages/"))).toHaveLength(3);
    expect(plan.placeholderPages).toBe(2);
    expect(parts[0].fileName).toMatch(/^uebe-hub-teilen-\d{4}-\d{2}-\d{2}\.zip$/);
  });

  it("refuses to include the music of a source that is not marked shareable", async () => {
    const { a, b } = await setup();
    await expect(planBackup(db, { share: opts([a.id, b.id]) })).rejects.toThrow(/dürfen nicht weitergegeben werden: Geschützt/);
  });

  it("structure goes along (all sources, pages without images, exercises with crops); personal data does not", async () => {
    const { a, pb, exA } = await setup();
    const { parts } = await createBackupParts(db, { share: opts([a.id]) });
    const data = JSON.parse(await (await readZip(parts[0].blob)).readText("data.json"));
    expect(data.exportKind).toBe("share");
    expect(data.pagesIncluded).toEqual([a.id]);
    expect(data.sources).toHaveLength(2);
    expect(data.sources.find((s: { title: string }) => s.title === "Geschützt").shareable).toBe(false);
    expect(data.pages).toHaveLength(5); // all page records, protected ones just have no image
    expect(data.pages.some((p: { id: string }) => p.id === pb[0])).toBe(true);
    expect(data.exercises).toHaveLength(2);
    expect(data.exercises.find((e: { id: string }) => e.id === exA.id).pageRefs[0].crop).toEqual({ x: 0.1, y: 0.2, w: 0.5, h: 0.4 });
    expect(data.exercises.find((e: { id: string }) => e.id === exA.id).metronome.bpm).toBe(90); // metronome settings go along
    expect(data.sessions).toEqual([]); // history is personal
    expect(data.settings).toEqual([]); // so are the settings
    expect(data.programs.map((p: { name: string }) => p.name)).toEqual(["Vorlage"]); // the draft is not shared
    expect(data.annotations).toEqual([]); // off by default
  });

  it("resets the exercise statistics by default, keeps them when asked", async () => {
    const { a, exA } = await setup();
    const reset = JSON.parse(await (await readZip((await createBackupParts(db, { share: opts([a.id]) })).parts[0].blob)).readText("data.json"));
    const e1 = reset.exercises.find((e: { id: string }) => e.id === exA.id);
    expect([e1.practiceCount, e1.lastPracticedAt, e1.tempoCurrent]).toEqual([0, undefined, undefined]);
    const keep = JSON.parse(await (await readZip((await createBackupParts(db, { share: opts([a.id], { resetStats: false }) })).parts[0].blob)).readText("data.json"));
    expect(keep.exercises.find((e: { id: string }) => e.id === exA.id)).toMatchObject({ practiceCount: 7, tempoCurrent: 90 });
    expect((await db.exercises.get(exA.id))!.practiceCount).toBe(7); // the local data is never touched
  });

  it("history and templates are optional", async () => {
    const { a } = await setup();
    const data = JSON.parse(await (await readZip((await createBackupParts(db, { share: opts([a.id], { includeSessions: true, includeTemplates: false }) })).parts[0].blob)).readText("data.json"));
    expect(data.sessions).toHaveLength(1);
    expect(data.programs).toEqual([]);
  });

  it("annotations: only the chosen layers, and only for pages whose music goes along", async () => {
    const { a, pa } = await setup();
    const only = async (layers: (0 | 1 | 2)[], ids: string[]) =>
      JSON.parse(await (await readZip((await createBackupParts(db, { share: opts(ids, { annotationLayers: layers }) })).parts[0].blob)).readText("data.json")).annotations;
    expect((await only([], [a.id])).length).toBe(0);
    const l0 = await only([0], [a.id]);
    expect(l0).toHaveLength(1); // page B's layer-0 mark does not go along: its source has no music in the file
    expect(l0[0].pageId).toBe(pa[0]);
    expect((await only([0, 1, 2], [a.id])).map((x: { layer: number }) => x.layer).sort()).toEqual([0, 1, 2]);
    const plan = await planBackup(db, { share: opts([a.id], { annotationLayers: [0, 2] }) });
    expect(plan.annotationCounts).toEqual([1, 0, 1]);
    expect(await only([0, 1, 2], [])).toEqual([]); // no source with music: no marks
  });
});

describe("importing a share file", () => {
  it("creates all exercises, shows missing music as placeholders, keeps the recipient's own settings", async () => {
    const { a, pb, exA, exB } = await setup();
    const { parts } = await createBackupParts(db, { share: opts([a.id], { annotationLayers: [0, 1, 2] }) });

    const other = new UebeHubDB(`test-${uuid()}`);
    await other.open();
    await saveSettings(other, { theme: "light", defaultLengthMin: 90 });
    const inspected = await inspectBackup(parts.map((p) => p.blob));
    expect(inspected.summary).toMatchObject({ kind: "share", sourcesWithoutImages: 1, placeholderPages: 2 });
    await importBackup(other, inspected, { makeThumb });

    expect((await other.exercises.toArray()).map((e) => e.title).sort()).toEqual(["Etüde B", "Studie A"]);
    expect((await other.exercises.get(exA.id))!.pageRefs[0].crop).toBeDefined();
    expect((await other.exercises.get(exB.id))!.pageRefs[0].pageId).toBe(pb[0]);
    expect([...(await missingPageIds(other))].sort()).toEqual([...pb].sort());
    expect(Object.values(await sourcePresence(other)).map((v) => [v.present, v.total]).sort()).toEqual([[0, 2], [3, 3]]);
    expect(await other.pageImages.count()).toBe(3);
    expect(await other.pageThumbs.count()).toBe(3);
    expect(await other.annotations.count()).toBe(3); // layers of the music pages only
    const s = await loadSettings(other);
    expect(s).toMatchObject({ theme: "light", defaultLengthMin: 90 }); // untouched
    expect(await other.sessions.count()).toBe(0);
  });

  it("a normal backup of such a database works (placeholders are not errors) and restores the placeholders", async () => {
    const { a, pb } = await setup();
    const share = await createBackupParts(db, { share: opts([a.id]) });
    const other = new UebeHubDB(`test-${uuid()}`);
    await other.open();
    await importBackup(other, await inspectBackup(share.parts.map((p) => p.blob)), { makeThumb });

    const backup = await createBackupParts(other);
    expect(backup.plan.kind).toBe("backup");
    expect(backup.plan.placeholderPages).toBe(2);
    const third = new UebeHubDB(`test-${uuid()}`);
    await third.open();
    const inspected = await inspectBackup(backup.parts.map((p) => p.blob));
    await importBackup(third, inspected, { makeThumb });
    expect([...(await missingPageIds(third))].sort()).toEqual([...pb].sort());
    expect(await third.pageImages.count()).toBe(3);
  });

  it("a normal backup without any marking behaves as before: no placeholders, flags intact", async () => {
    const { a } = await setup();
    const { plan, parts } = await createBackupParts(db);
    expect(plan.placeholderPages).toBe(0);
    const other = new UebeHubDB(`test-${uuid()}`);
    await other.open();
    await importBackup(other, await inspectBackup(parts.map((p) => p.blob)), { makeThumb });
    expect((await other.sources.get(a.id))!.shareable).toBe(true);
    expect(await other.pageImages.count()).toBe(5);
    expect(await other.sessions.count()).toBe(1);
  });
});
