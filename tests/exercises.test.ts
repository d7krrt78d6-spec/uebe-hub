import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { UebeHubDB } from "../src/db/db";
import { createCategory, deleteCategory, moveCategory, soleCategoryExercises } from "../src/db/categories";
import { cleanDraft, createExercise, deleteExercise, emptyDraft, updateExercise, validateDraft } from "../src/db/exercises";
import { enforceMin, hitCorner, insideRect, moveRect, rectFromPoints, resizeRect } from "../src/lib/crop";
import {
  defaultFilters, filtersActive, matchesFilters, normalizeText, phaseOf, sortExercises, type QueryContext,
} from "../src/lib/exerciseQuery";
import { uuid } from "../src/lib/id";
import type { Exercise } from "../src/db/types";

let db: UebeHubDB;
beforeEach(async () => {
  db = new UebeHubDB(`test-${uuid()}`);
  await db.open();
});

const draft = (over: Partial<ReturnType<typeof emptyDraft>> = {}) => ({ ...emptyDraft(), title: "Studie", categoryIds: ["c1"], ...over });

describe("exercise drafts", () => {
  it("validates title and category", () => {
    expect(validateDraft(emptyDraft())).toMatch(/Titel/);
    expect(validateDraft({ ...emptyDraft(), title: "x" })).toMatch(/Kategorie/);
    expect(validateDraft(draft())).toBeUndefined();
  });

  it("cleans numbers, tags and min duration", () => {
    const c = cleanDraft(draft({ title: "  A  ", durationMin: 4.6, minDurationMin: 9, tempoTarget: 0, tags: [" x", "x", "", "y "], instructions: "  " }));
    expect(c).toMatchObject({ title: "A", durationMin: 5, minDurationMin: 5, tags: ["x", "y"] });
    expect(c.tempoTarget).toBeUndefined();
    expect(c.instructions).toBeUndefined();
  });

  it("empty excerpt fields are dropped, filled ones are trimmed", () => {
    const c = cleanDraft(draft({ composer: "  Strauss ", work: " ", passage: "", defaultVoice: "2. Trp ", defaultInstrument: undefined }));
    expect(c).toMatchObject({ composer: "Strauss", defaultVoice: "2. Trp" });
    expect(c.work).toBeUndefined();
    expect(c.passage).toBeUndefined();
  });

  it("creates, updates and deletes (also from saved programs)", async () => {
    const ex = await createExercise(db, draft());
    expect(ex.practiceCount).toBe(0);
    await updateExercise(db, ex.id, { ...draft(), title: "Neu", favorite: true });
    expect(await db.exercises.get(ex.id)).toMatchObject({ title: "Neu", favorite: true, createdAt: ex.createdAt });
    await db.programs.add({
      id: uuid(), createdAt: "", updatedAt: "", lengthMin: 30, focusCategoryIds: [], saved: true,
      items: [{ type: "exercise", exerciseId: ex.id, durationMin: 5, phase: "technique", locked: false }, { type: "pause", durationMin: 1 }],
    });
    await deleteExercise(db, ex.id);
    expect(await db.exercises.count()).toBe(0);
    expect((await db.programs.toArray())[0].items).toEqual([{ type: "pause", durationMin: 1 }]);
  });
});

describe("categories", () => {
  it("appends, reorders and renumbers", async () => {
    const a = await createCategory(db, { name: "A", phase: "technique", color: "#111" });
    const b = await createCategory(db, { name: " B ", phase: "warmup", color: "#222" });
    const c = await createCategory(db, { name: "C", phase: "cooldown", color: "#333" });
    expect(b.name).toBe("B");
    await moveCategory(db, c.id, -1);
    await moveCategory(db, a.id, -1); // already first: no-op
    expect((await db.categories.orderBy("order").toArray()).map((x) => [x.name, x.order])).toEqual([["A", 0], ["C", 1], ["B", 2]]);
  });

  it("refuses to delete a category that is the only one of an exercise, unless a target is given", async () => {
    const a = await createCategory(db, { name: "A", phase: "technique", color: "#111" });
    const b = await createCategory(db, { name: "B", phase: "technique", color: "#222" });
    const solo = await createExercise(db, draft({ categoryIds: [a.id] }));
    const multi = await createExercise(db, draft({ title: "M", categoryIds: [a.id, b.id] }));
    expect((await soleCategoryExercises(db, a.id)).map((e) => e.id)).toEqual([solo.id]);
    await expect(deleteCategory(db, a.id)).rejects.toThrow(/Zielkategorie/);
    await expect(deleteCategory(db, a.id, a.id)).rejects.toThrow();
    await deleteCategory(db, a.id, b.id);
    expect((await db.exercises.get(solo.id))!.categoryIds).toEqual([b.id]);
    expect((await db.exercises.get(multi.id))!.categoryIds).toEqual([b.id]);
    expect(await db.categories.get(a.id)).toBeUndefined();
  });

  it("deletes a category nobody needs without a target", async () => {
    const a = await createCategory(db, { name: "A", phase: "technique", color: "#111" });
    await deleteCategory(db, a.id);
    expect(await db.categories.count()).toBe(0);
  });
});

describe("filters and sorting", () => {
  const now = new Date("2026-12-02T12:00:00Z");
  const day = (n: number) => new Date(now.getTime() - n * 86_400_000).toISOString();
  const ex = (o: Partial<Exercise>): Exercise => ({
    id: uuid(), createdAt: "", updatedAt: "", title: "T", categoryIds: ["c1"], pageRefs: [], difficulty: 3, durationMin: 5,
    tags: [], favorite: false, active: true, practiceCount: 0, ...o,
  });
  const ctx: QueryContext = {
    now,
    sources: new Map([["s1", { title: "Arban" }], ["s2", { title: "Clarke" }]]),
    pageIndex: new Map([["p1", 10], ["p2", 3], ["p3", 50]]),
  };
  const f = (o: Partial<ReturnType<typeof defaultFilters>>) => ({ ...defaultFilters(), ...o });

  it("full-text search ignores case/diacritics and covers title, source, tags and hints", () => {
    const e = ex({ title: "Étude Nr. 2", sourceId: "s1", tags: ["Staccato"], instructions: "in allen Tonarten" });
    expect(normalizeText("Übung")).toBe("ubung");
    for (const q of ["etude", "arban", "staccato", "tonarten", "arban STACC"]) expect(matchesFilters(e, f({ search: q }), ctx)).toBe(true);
    expect(matchesFilters(e, f({ search: "clarke" }), ctx)).toBe(false);
  });

  it("combines category (any), source, difficulty, favourite, active and stale filters", () => {
    const a = ex({ categoryIds: ["c1", "c2"], sourceId: "s1", difficulty: 2, favorite: true, lastPracticedAt: day(20) });
    const b = ex({ categoryIds: ["c3"], active: false, lastPracticedAt: day(1) });
    const never = ex({});
    expect(matchesFilters(a, f({ categoryIds: ["c2", "c9"] }), ctx)).toBe(true);
    expect(matchesFilters(b, f({ categoryIds: ["c2"] }), ctx)).toBe(false);
    expect(matchesFilters(a, f({ sourceId: "s2" }), ctx)).toBe(false);
    expect(matchesFilters(a, f({ difficulty: 2, favoritesOnly: true }), ctx)).toBe(true);
    expect(matchesFilters(b, f({ activeState: "active" }), ctx)).toBe(false);
    expect(matchesFilters(b, f({ activeState: "inactive" }), ctx)).toBe(true);
    expect([a, b, never].filter((e) => matchesFilters(e, f({ staleOnly: true }), ctx))).toEqual([a, never]);
    expect(filtersActive(f({}))).toBe(false);
    expect(filtersActive(f({ favoritesOnly: true }))).toBe(true);
  });

  it("sorts by title (natural), source+page, last practiced and difficulty", () => {
    const e1 = ex({ title: "Studie 10", sourceId: "s2", pageRefs: [{ pageId: "p1" }], difficulty: 4, lastPracticedAt: day(5) });
    const e2 = ex({ title: "Studie 2", sourceId: "s1", pageRefs: [{ pageId: "p3" }], difficulty: 1, lastPracticedAt: day(1) });
    const e3 = ex({ title: "Studie 3", sourceId: "s1", pageRefs: [{ pageId: "p2" }], difficulty: 4 });
    const e4 = ex({ title: "Ohne Quelle" });
    const ids = (l: Exercise[]) => l.map((e) => e.title);
    expect(ids(sortExercises([e1, e2, e3, e4], "title", ctx))).toEqual(["Ohne Quelle", "Studie 2", "Studie 3", "Studie 10"]);
    expect(ids(sortExercises([e1, e2, e3, e4], "source", ctx))).toEqual(["Studie 3", "Studie 2", "Studie 10", "Ohne Quelle"]);
    expect(ids(sortExercises([e1, e2, e3, e4], "lastPracticed", ctx))).toEqual(["Studie 2", "Studie 10", "Ohne Quelle", "Studie 3"]);
    expect(ids(sortExercises([e1, e2, e3, e4], "difficulty", ctx))).toEqual(["Studie 2", "Ohne Quelle", "Studie 3", "Studie 10"]);
  });

  it("derives the phase from the main category", () => {
    const cats = [{ id: "c1", phase: "warmup" }, { id: "c2", phase: "cooldown" }] as never[];
    expect(phaseOf({ categoryIds: ["c2", "c1"] }, cats)).toBe("cooldown");
    expect(phaseOf({ categoryIds: [] }, cats)).toBeUndefined();
  });
});

describe("crop geometry", () => {
  it("builds a rect from two points in any direction, clamped to the page", () => {
    expect(rectFromPoints({ x: 0.6, y: 0.8 }, { x: 0.2, y: 0.1 })).toEqual({ x: 0.2, y: 0.1, w: expect.closeTo(0.4), h: expect.closeTo(0.7) });
    expect(rectFromPoints({ x: -1, y: 0.5 }, { x: 2, y: 0.6 })).toMatchObject({ x: 0, w: 1 });
  });
  it("moves within bounds", () => {
    expect(moveRect({ x: 0.5, y: 0.5, w: 0.4, h: 0.4 }, 0.5, -1)).toEqual({ x: 0.6, y: 0, w: 0.4, h: 0.4 });
  });
  it("resizes by corner with the opposite one fixed and keeps a minimum size", () => {
    const r = { x: 0.2, y: 0.2, w: 0.4, h: 0.4 };
    expect(resizeRect(r, "se", { x: 0.9, y: 0.7 })).toMatchObject({ x: 0.2, y: 0.2, w: expect.closeTo(0.7), h: expect.closeTo(0.5) });
    expect(resizeRect(r, "nw", { x: 0.1, y: 0.0 })).toMatchObject({ x: 0.1, y: 0, w: expect.closeTo(0.5), h: expect.closeTo(0.6) });
    const tiny = resizeRect(r, "se", { x: 0.2, y: 0.2 });
    expect(tiny.w).toBeGreaterThanOrEqual(0.03);
    expect(enforceMin({ x: 0.99, y: 0, w: 0, h: 0.5 }).x + 0.03).toBeLessThanOrEqual(1.0000001);
  });
  it("hit-tests corners and inside", () => {
    const r = { x: 0.2, y: 0.2, w: 0.4, h: 0.4 };
    expect(hitCorner(r, { x: 0.61, y: 0.59 }, 0.05)).toBe("se");
    expect(hitCorner(r, { x: 0.4, y: 0.4 }, 0.05)).toBeUndefined();
    expect(insideRect(r, { x: 0.4, y: 0.4 })).toBe(true);
  });
});

import { DRAFT_ID, deleteTemplate, listTemplates, loadDraft, openTemplateAsDraft, saveAsTemplate, saveDraft } from "../src/db/programs";
import type { Program } from "../src/db/types";

describe("program draft and templates", () => {
  const prog = (): Program => ({
    id: uuid(), createdAt: "x", updatedAt: "x", lengthMin: 30, focusCategoryIds: [], saved: false,
    items: [{ type: "pause", durationMin: 1 }],
  });

  it("keeps one draft, saves templates as copies, lists them sorted and deletes them", async () => {
    expect(await loadDraft(db)).toBeUndefined();
    await saveDraft(db, prog());
    await saveDraft(db, { ...prog(), lengthMin: 60 });
    expect(await db.programs.count()).toBe(1);
    const draft = (await loadDraft(db))!;
    expect(draft).toMatchObject({ id: DRAFT_ID, lengthMin: 60, saved: false });

    const b = await saveAsTemplate(db, draft, " B-Plan ");
    await saveAsTemplate(db, draft, "A-Plan");
    expect((await listTemplates(db)).map((t) => t.name)).toEqual(["A-Plan", "B-Plan"]);
    expect(b.id).not.toBe(DRAFT_ID);

    await db.programs.update(DRAFT_ID, { lengthMin: 30 });
    const opened = (await openTemplateAsDraft(db, b.id))!;
    expect(opened).toMatchObject({ id: DRAFT_ID, lengthMin: 60, saved: false });
    expect((await db.programs.get(b.id))!.lengthMin).toBe(60);

    await deleteTemplate(db, b.id);
    expect((await listTemplates(db)).map((t) => t.name)).toEqual(["A-Plan"]);
  });
});
