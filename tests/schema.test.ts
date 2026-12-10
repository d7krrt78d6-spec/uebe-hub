import "fake-indexeddb/auto";
import Dexie from "dexie";
import { describe, expect, it } from "vitest";
import { SCHEMA_VERSION, UebeHubDB } from "../src/db/db";
import { uuid } from "../src/lib/id";

const V1 = {
  categories: "id, order, phase, archived", sources: "id, kind", pages: "id, sourceId, [sourceId+index]", pageImages: "id",
  pageThumbs: "id, pageId", exercises: "id, sourceId, *categoryIds, active, favorite, lastPracticedAt",
  programs: "id, saved", sessions: "id, startedAt", settings: "id",
};

describe("schema migrations up to the current version", () => {
  it("is at schema 4", () => expect(SCHEMA_VERSION).toBe(4));

  it("v2 database: existing sources get shareable = false, nothing else is lost, annotations table exists", async () => {
    const name = `mig-${uuid()}`;
    const old = new Dexie(name);
    old.version(1).stores(V1);
    old.version(2).stores({ practice: "id" });
    await old.open();
    await old.table("sources").bulkAdd([{ id: "a", title: "A", kind: "book", pageCount: 3 }, { id: "b", title: "B", kind: "own", pageCount: 0 }]);
    await old.table("exercises").add({ id: "e", title: "E", categoryIds: [], pageRefs: [], tags: [], favorite: false, active: true, practiceCount: 2 });
    old.close();

    const db = new UebeHubDB(name);
    await db.open();
    expect(db.verno).toBe(4);
    const sources = await db.sources.orderBy("id").toArray();
    expect(sources.map((s) => [s.id, s.title, s.shareable])).toEqual([["a", "A", false], ["b", "B", false]]);
    expect((await db.exercises.get("e"))!.practiceCount).toBe(2);
    await db.annotations.add({ id: "x", pageId: "p", layer: 0, kind: "stroke", color: "#000", createdAt: "", updatedAt: "", points: [[0, 0, 1]] });
    expect((await db.annotations.where("pageId").equals("p").toArray())).toHaveLength(1);
  });

  it("v1 database upgrades through all steps", async () => {
    const name = `mig-${uuid()}`;
    const old = new Dexie(name);
    old.version(1).stores(V1);
    await old.open();
    await old.table("sources").add({ id: "s", title: "S", kind: "book", pageCount: 0 });
    old.close();
    const db = new UebeHubDB(name);
    await db.open();
    expect((await db.sources.get("s"))!.shareable).toBe(false);
  });
});
