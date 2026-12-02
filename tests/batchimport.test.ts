import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { UebeHubDB } from "../src/db/db";
import { createExercisesFromImport } from "../src/db/exercises";
import { appendPage, createSource } from "../src/db/pages";
import type { Category } from "../src/db/types";
import { categoryKey, parseExerciseFilename, planExercises, stripExtension } from "../src/import/filename";
import { uuid } from "../src/lib/id";

const cat = (id: string, name: string, archived = false): Category => ({ id, name, phase: "technique", color: "#000", order: 0, archived, createdAt: "", updatedAt: "" });
const cats = [cat("c1", "Legato"), cat("c2", "Ansatz / Lippenbindungen"), cat("c3", "Etüden"), cat("c4", "Alt", true)];

describe("filename parser", () => {
  it("splits 'Kategorie - Titel' and ignores case", () => {
    expect(parseExerciseFilename("Legato - Studie 2.pdf", cats)).toEqual({ title: "Studie 2", categoryId: "c1" });
    expect(parseExerciseFilename("legato - Studie 2.PNG", cats)).toEqual({ title: "Studie 2", categoryId: "c1" });
    expect(parseExerciseFilename("LEGATO – Studie 2.png", cats)).toEqual({ title: "Studie 2", categoryId: "c1" }); // en dash
  });
  it("matches umlauts (with or without) and punctuation loosely", () => {
    expect(parseExerciseFilename("ETÜDEN - Nr 5.pdf", cats).categoryId).toBe("c3");
    expect(parseExerciseFilename("Etuden - Nr 6.pdf", cats).categoryId).toBe("c3");
    expect(parseExerciseFilename("Ansatz Lippenbindungen - Übung A.pdf", cats)).toEqual({ title: "Übung A", categoryId: "c2" });
    expect(categoryKey("Ansatz / Lippenbindungen")).toBe("ansatzlippenbindungen");
  });
  it("keeps the whole name as title when the category does not exist, is archived or there is no separator", () => {
    expect(parseExerciseFilename("Unbekannt - Titel.pdf", cats)).toEqual({ title: "Unbekannt - Titel" });
    expect(parseExerciseFilename("Alt - Titel.pdf", cats)).toEqual({ title: "Alt - Titel" });
    expect(parseExerciseFilename("Nur ein Titel.pdf", cats)).toEqual({ title: "Nur ein Titel" });
    expect(parseExerciseFilename("Legato-ohne-Leerzeichen.pdf", cats)).toEqual({ title: "Legato-ohne-Leerzeichen" });
  });
  it("only splits at the first separator, titles may contain dashes", () => {
    expect(parseExerciseFilename("Legato - Studie - Variante 2.pdf", cats)).toEqual({ title: "Studie - Variante 2", categoryId: "c1" });
  });
  it("handles odd names", () => {
    expect(parseExerciseFilename("Legato - .pdf", cats)).toEqual({ title: "Legato -" });
    expect(parseExerciseFilename(".pdf", cats).title).toBe(".pdf");
    expect(stripExtension("a.b.c.pdf")).toBe("a.b.c");
    expect(stripExtension("keine endung")).toBe("keine endung");
  });
  it("plans one exercise per file in natural order", () => {
    const plan = planExercises([{ name: "Legato - S10.png" }, { name: "Legato - S2.png" }, { name: "Foto.png" }], cats);
    expect(plan.map((p) => p.fileName)).toEqual(["Foto.png", "Legato - S2.png", "Legato - S10.png"]);
    expect(plan[0].categoryId).toBeUndefined();
    expect(plan[1]).toEqual({ fileName: "Legato - S2.png", title: "S2", categoryId: "c1" });
  });
});

describe("createExercisesFromImport", () => {
  let db: UebeHubDB;
  beforeEach(async () => {
    db = new UebeHubDB(`test-${uuid()}`);
    await db.open();
  });
  it("creates one exercise per file with all its pages, skipping files without pages or title", async () => {
    const src = await createSource(db, { title: "Eigene", kind: "own" });
    const blob = () => new Blob(["x"], { type: "image/jpeg" });
    const p = async () => (await appendPage(db, src.id, { blob: blob(), thumb: blob(), width: 1, height: 1 })).id;
    const [a1, a2, b1] = [await p(), await p(), await p()];
    const n = await createExercisesFromImport(db, src.id, [
      { title: "Studie 1", categoryId: "c1", pageIds: [a1, a2] },
      { title: "Studie 2", categoryId: "c3", pageIds: [b1] },
      { title: "Fehlgeschlagen", categoryId: "c1", pageIds: [] },
      { title: "  ", categoryId: "c1", pageIds: [b1] },
    ]);
    expect(n).toBe(2);
    const ex = (await db.exercises.toArray()).sort((a, b) => a.title.localeCompare(b.title));
    expect(ex.map((e) => [e.title, e.categoryIds, e.sourceId, e.pageRefs.length])).toEqual([
      ["Studie 1", ["c1"], src.id, 2], ["Studie 2", ["c3"], src.id, 1],
    ]);
    expect(ex[0].pageRefs).toEqual([{ pageId: a1 }, { pageId: a2 }]);
    expect(ex[0]).toMatchObject({ difficulty: 3, durationMin: 5, active: true, practiceCount: 0 });
  });
});
