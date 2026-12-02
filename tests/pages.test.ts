import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { UebeHubDB } from "../src/db/db";
import {
  appendPage, applyLabelOffset, createSource, deletePages, deleteSource, listPages,
  moveSelected, offsetLabels, reorderPages, setLabel,
} from "../src/db/pages";
import { fitDims } from "../src/import/imaging";
import { naturalCompare, sortFilesNaturally } from "../src/import/natsort";
import { uuid } from "../src/lib/id";

const blob = () => new Blob(["x"], { type: "image/jpeg" });
const np = (name: string) => ({ blob: blob(), thumb: blob(), width: 100, height: 140, originFile: name });

let db: UebeHubDB;
beforeEach(async () => {
  db = new UebeHubDB(`test-${uuid()}`);
  await db.open();
});

async function sourceWith(n: number) {
  const s = await createSource(db, { title: "Test", kind: "book" });
  const pages = [];
  for (let i = 0; i < n; i++) pages.push(await appendPage(db, s.id, np(`p${i}`)));
  return { s, pages };
}

describe("natural sort", () => {
  it("orders numbers numerically and ignores case", () => {
    const names = ["Seite10.png", "seite2.png", "Seite1.png"].map((name) => ({ name }));
    expect(sortFilesNaturally(names).map((f) => f.name)).toEqual(["Seite1.png", "seite2.png", "Seite10.png"]);
    expect(naturalCompare("a9", "a10")).toBeLessThan(0);
  });
});

describe("fitDims", () => {
  it("caps the long edge and never upscales", () => {
    expect(fitDims(4800, 2400, 2400)).toEqual({ width: 2400, height: 1200 });
    expect(fitDims(1000, 500, 2400)).toEqual({ width: 1000, height: 500 });
    expect(fitDims(600, 1200, 300)).toEqual({ width: 150, height: 300 });
  });
});

describe("pages", () => {
  it("appends in order and keeps count and cover in sync", async () => {
    const { s, pages } = await sourceWith(3);
    expect(pages.map((p) => p.index)).toEqual([0, 1, 2]);
    await db.sources.update(s.id, { pageCount: 3, coverPageId: pages[0].id });
    expect(await db.pageImages.count()).toBe(3);
    expect(await db.pageThumbs.count()).toBe(3);
  });

  it("deletes pages, closes gaps and removes blobs and exercise refs", async () => {
    const { s, pages } = await sourceWith(4);
    await db.exercises.add({
      id: uuid(), createdAt: "", updatedAt: "", title: "E", categoryIds: [], sourceId: s.id,
      pageRefs: [{ pageId: pages[1].id }, { pageId: pages[3].id }], difficulty: 1, durationMin: 5,
      tags: [], favorite: false, active: true, practiceCount: 0,
    });
    await deletePages(db, s.id, [pages[1].id, pages[2].id]);
    const rest = await listPages(db, s.id);
    expect(rest.map((p) => [p.id, p.index])).toEqual([[pages[0].id, 0], [pages[3].id, 1]]);
    expect(await db.pageImages.count()).toBe(2);
    expect(await db.pageThumbs.count()).toBe(2);
    const src = await db.sources.get(s.id);
    expect(src).toMatchObject({ pageCount: 2, coverPageId: pages[0].id });
    const ex = (await db.exercises.toArray())[0];
    expect(ex.pageRefs).toEqual([{ pageId: pages[3].id }]);
  });

  it("reorders pages", async () => {
    const { s, pages } = await sourceWith(3);
    const order = [pages[2].id, pages[0].id, pages[1].id];
    await reorderPages(db, s.id, order);
    expect((await listPages(db, s.id)).map((p) => p.id)).toEqual(order);
    expect((await db.sources.get(s.id))!.coverPageId).toBe(pages[2].id);
  });

  it("sets labels and applies an offset from an anchor page", async () => {
    const { s, pages } = await sourceWith(4);
    await setLabel(db, pages[0].id, " 54 ");
    expect((await db.pages.get(pages[0].id))!.label).toBe("54");
    await applyLabelOffset(db, s.id, pages[1].id, 7);
    expect((await listPages(db, s.id)).map((p) => p.label)).toEqual(["6", "7", "8", "9"]);
  });

  it("deleting a source removes pages, blobs and detaches exercises", async () => {
    const { s, pages } = await sourceWith(2);
    await db.exercises.add({
      id: uuid(), createdAt: "", updatedAt: "", title: "E", categoryIds: [], sourceId: s.id,
      pageRefs: [{ pageId: pages[0].id }], difficulty: 1, durationMin: 5,
      tags: [], favorite: false, active: true, practiceCount: 0,
    });
    await deleteSource(db, s.id);
    expect(await db.sources.count()).toBe(0);
    expect(await db.pages.count()).toBe(0);
    expect(await db.pageImages.count()).toBe(0);
    expect(await db.pageThumbs.count()).toBe(0);
    const ex = (await db.exercises.toArray())[0];
    expect(ex.sourceId).toBeUndefined();
    expect(ex.pageRefs).toEqual([]);
  });
});

describe("moveSelected / offsetLabels", () => {
  const ids = ["a", "b", "c", "d", "e"];
  it("moves a block by one step and stops at the edges", () => {
    expect(moveSelected(ids, new Set(["c", "d"]), -1)).toEqual(["a", "c", "d", "b", "e"]);
    expect(moveSelected(ids, new Set(["c", "d"]), 1)).toEqual(["a", "b", "e", "c", "d"]);
    expect(moveSelected(ids, new Set(["a"]), -1)).toEqual(ids);
    expect(moveSelected(ids, new Set(["e"]), 1)).toEqual(ids);
  });
  it("moves to start and end keeping relative order", () => {
    expect(moveSelected(ids, new Set(["d", "b"]), "start")).toEqual(["b", "d", "a", "c", "e"]);
    expect(moveSelected(ids, new Set(["a", "c"]), "end")).toEqual(["b", "d", "e", "a", "c"]);
  });
  it("leaves pages before page 1 unlabeled", () => {
    expect(offsetLabels(4, 2, 1)).toEqual([undefined, undefined, "1", "2"]);
  });
});
