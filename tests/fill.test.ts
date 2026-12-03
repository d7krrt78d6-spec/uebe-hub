import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { UebeHubDB } from "../src/db/db";
import { appendPage, createSource, listPages, missingPageIds, replacePageImage, sourcePresence } from "../src/db/pages";
import { planFill, planSingle } from "../src/import/fill";
import { uuid } from "../src/lib/id";

const ph = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, index: i, label: String(54 + i) }));

describe("planFill", () => {
  it("maps file pages onto placeholder pages in order", () => {
    const rows = planFill(ph(4), 4, 0);
    expect(rows.map((r) => r.itemIndex)).toEqual([0, 1, 2, 3]);
  });
  it("offset +1: the file has one extra page (cover) at the start", () => {
    const rows = planFill(ph(4), 5, 1);
    expect(rows.map((r) => [r.pageId, r.itemIndex])).toEqual([["p0", 1], ["p1", 2], ["p2", 3], ["p3", 4]]);
  });
  it("offset -1: the file starts one page later in the book; the first page gets nothing", () => {
    const rows = planFill(ph(4), 3, -1);
    expect(rows.map((r) => r.itemIndex)).toEqual([null, 0, 1, 2]);
  });
  it("pages beyond the end of the file stay empty, and only the given placeholders are mapped", () => {
    expect(planFill(ph(4), 2, 0).map((r) => r.itemIndex)).toEqual([0, 1, null, null]);
    const some = [{ id: "a", index: 3, label: undefined }, { id: "b", index: 1, label: undefined }];
    expect(planFill(some, 10, 0).map((r) => [r.pageId, r.pageIndex, r.itemIndex])).toEqual([["b", 1, 1], ["a", 3, 3]]);
  });
  it("single mode picks one file page", () => {
    expect(planSingle(ph(1)[0], 5, 3)).toEqual([{ pageId: "p0", pageIndex: 0, label: "54", itemIndex: 2 }]);
    expect(planSingle(ph(1)[0], 5, 9)[0].itemIndex).toBeNull();
  });
});

describe("placeholders in the database", () => {
  let db: UebeHubDB;
  beforeEach(async () => {
    db = new UebeHubDB(`test-${uuid()}`);
    await db.open();
  });
  it("detects missing images, keeps ids and exercises when an image is filled in later", async () => {
    const src = await createSource(db, { title: "Buch", kind: "book" });
    const blob = () => new Blob(["x"], { type: "image/jpeg" });
    const a = await appendPage(db, src.id, { blob: blob(), thumb: blob(), width: 1, height: 1 });
    const b = await appendPage(db, src.id, { blob: blob(), thumb: blob(), width: 1, height: 1 });
    await db.pageImages.delete(b.blobId); // as after importing a share file
    await db.pageThumbs.where("pageId").equals(b.id).delete();
    await db.exercises.add({ id: "e", createdAt: "", updatedAt: "", title: "E", categoryIds: [], sourceId: src.id, pageRefs: [{ pageId: b.id, crop: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 } }], difficulty: 3, durationMin: 5, tags: [], favorite: false, active: true, practiceCount: 0 });
    await db.annotations.add({ id: "n", pageId: b.id, layer: 0, kind: "stroke", color: "#000", createdAt: "", updatedAt: "", points: [[0.1, 0.1, 1]] });

    expect([...(await missingPageIds(db, src.id))]).toEqual([b.id]);
    expect(await sourcePresence(db)).toEqual({ [src.id]: { present: 1, total: 2 } });

    await replacePageImage(db, b.id, { blob: new Blob(["new"], { type: "image/jpeg" }), thumb: blob(), width: 800, height: 1100 });
    expect((await missingPageIds(db, src.id)).size).toBe(0);
    const pages = await listPages(db, src.id);
    expect(pages.map((p) => p.id)).toEqual([a.id, b.id]); // ids unchanged
    expect(pages[1]).toMatchObject({ width: 800, height: 1100, blobId: b.blobId });
    expect((await db.exercises.get("e"))!.pageRefs[0]).toEqual({ pageId: b.id, crop: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 } }); // crop kept
    expect(await db.annotations.get("n")).toBeDefined(); // annotations kept
    expect(await db.pageThumbs.where("pageId").equals(b.id).count()).toBe(1);
  });
});
