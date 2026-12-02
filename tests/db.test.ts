import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { UebeHubDB, SCHEMA_VERSION } from "../src/db/db";
import { SEED_CATEGORIES, SEED_SOURCES, resetAllData, seedIfEmpty } from "../src/db/seed";
import { defaultSettings, loadSettings, saveSettings } from "../src/db/settings";
import { uuid } from "../src/lib/id";

let db: UebeHubDB;
beforeEach(async () => {
  db = new UebeHubDB(`test-${uuid()}`);
  await db.open();
});

describe("seed", () => {
  it("fills an empty database exactly once", async () => {
    expect(await seedIfEmpty(db)).toBe(true);
    expect(await db.categories.count()).toBe(SEED_CATEGORIES.length);
    expect(await db.sources.count()).toBe(SEED_SOURCES.length);
    expect(await seedIfEmpty(db)).toBe(false);
    expect(await db.categories.count()).toBe(SEED_CATEGORIES.length);
  });

  it("does not seed over user data", async () => {
    await db.categories.add({
      id: uuid(), createdAt: "x", updatedAt: "x", name: "Eigene", phase: "technique", color: "#000", order: 0, archived: false,
    });
    expect(await seedIfEmpty(db)).toBe(false);
    expect(await db.categories.count()).toBe(1);
  });

  it("covers all four phases and the expected sources", async () => {
    await seedIfEmpty(db);
    const phases = new Set((await db.categories.toArray()).map((c) => c.phase));
    expect([...phases].sort()).toEqual(["cooldown", "repertoire", "technique", "warmup"]);
    const kinds = (await db.sources.toArray()).map((s) => s.kind);
    expect(kinds.filter((k) => k === "own")).toHaveLength(1);
    expect(await db.sources.where("kind").equals("collection").count()).toBe(2);
  });

  it("reset wipes and reseeds", async () => {
    await seedIfEmpty(db);
    await db.sources.clear();
    await resetAllData(db);
    expect(await db.sources.count()).toBe(SEED_SOURCES.length);
  });
});

describe("settings", () => {
  it("creates defaults and persists patches", async () => {
    const s = await loadSettings(db);
    expect(s).toMatchObject({ theme: "system", defaultLengthMin: 45, pausesEnabled: true });
    await saveSettings(db, { theme: "dark" });
    expect((await loadSettings(db)).theme).toBe("dark");
    expect(await db.settings.count()).toBe(1);
  });

  it("fills in settings added in later versions", async () => {
    const { persistStatus: _drop, ...old } = defaultSettings();
    await db.settings.put(old as never);
    expect((await loadSettings(db)).persistStatus).toBe("unknown");
  });
});

describe("schema", () => {
  it("opens at the declared version", () => {
    expect(db.verno).toBe(SCHEMA_VERSION);
  });
});

describe("uuid", () => {
  it("works without crypto.randomUUID (insecure http context)", () => {
    const orig = globalThis.crypto.randomUUID;
    // @ts-expect-error simulate insecure context
    globalThis.crypto.randomUUID = undefined;
    try {
      const id = uuid();
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    } finally {
      globalThis.crypto.randomUUID = orig;
    }
  });
});
