import { describe, expect, it } from "vitest";
import { bestAutoMatch, makeTitle, matchExercises, parseLine, parseList, splitLines } from "../src/auditions/parse";
import type { Exercise } from "../src/db/types";

const P = (line: string) => {
  const r = parseLine(line);
  return { composer: r.composer, work: r.work, passage: r.passage, voice: r.voice, instrument: r.instrument, kind: r.kind };
};

describe("splitting a pasted list", () => {
  it("one entry per line or semicolon, list markers and blank lines removed", () => {
    const text = `1. Strauss Heldenleben (2. Trp)
      - Mahler 5. Sinfonie, 1. Satz

      • Haydn Trompetenkonzert; Hummel Trompetenkonzert, 3. Satz
      3) Bruckner 8. Sinfonie`;
    expect(splitLines(text)).toEqual([
      "Strauss Heldenleben (2. Trp)", "Mahler 5. Sinfonie, 1. Satz", "Haydn Trompetenkonzert", "Hummel Trompetenkonzert, 3. Satz", "Bruckner 8. Sinfonie",
    ]);
    expect(splitLines("   \n \n")).toEqual([]);
  });
});

describe("parsing realistic invitation lines", () => {
  it("composer, work, bar numbers and voice", () => {
    expect(P("Strauss Heldenleben 4 T. vor 59 bis 6 T. nach 74 (2. Trp)")).toEqual({
      composer: "Strauss", work: "Heldenleben", passage: "4 T. vor 59 bis 6 T. nach 74", voice: "2. Trp", instrument: undefined, kind: "excerpt",
    });
  });
  it("movement and rehearsal marks form the passage, voice and key are taken out", () => {
    expect(P("Mahler 5. Sinfonie, 1. Satz, Beginn bis Ziffer 3 (1. Trp in B)")).toMatchObject({
      composer: "Mahler", work: "5. Sinfonie", passage: "1. Satz, Beginn bis Ziffer 3", voice: "1. Trp", instrument: "B",
    });
  });
  it("required pieces are recognised and the movement is the passage", () => {
    expect(P("Haydn: Trompetenkonzert Es-Dur, 1. Satz (Pflichtstück)")).toEqual({
      composer: "Haydn", work: "Trompetenkonzert Es-Dur", passage: "1. Satz", voice: undefined, instrument: undefined, kind: "required",
    });
    expect(P("Hummel Trompetenkonzert, 3. Satz")).toMatchObject({ composer: "Hummel", kind: "required", passage: "3. Satz" });
    expect(P("Arutjunjan Konzert").kind).toBe("required");
  });
  it("separators and double-barrelled composers", () => {
    expect(P("Rimsky-Korsakow – Scheherazade, 3. Trp, Satz 3 Z. 20-30")).toMatchObject({
      composer: "Rimsky-Korsakow", work: "Scheherazade", voice: "3. Trp", passage: "Satz 3 Z. 20-30",
    });
    expect(P("Strauss, R.: Don Juan, Ziffer R bis S")).toMatchObject({ composer: "R. Strauss", work: "Don Juan", passage: "Ziffer R bis S" });
    expect(P("Richard Strauss Till Eulenspiegel T. 1-20")).toMatchObject({ composer: "Richard Strauss", work: "Till Eulenspiegel", passage: "T. 1-20" });
  });
  it("instrument: piccolo, crooks, 'Trp. 2 in D'", () => {
    expect(P("Ravel Bolero (Piccolo-Trompete in D) Ziffer 4–6")).toMatchObject({ composer: "Ravel", work: "Bolero", instrument: "Piccolo in D", passage: "Ziffer 4–6" });
    expect(P("Strawinsky Feuervogel, Trp. 2 in D")).toMatchObject({ composer: "Strawinsky", work: "Feuervogel", voice: "2. Trp", instrument: "D" });
    expect(P("Mussorgsky Bilder einer Ausstellung Promenade (C-Trompete)")).toMatchObject({ composer: "Mussorgsky", work: "Bilder einer Ausstellung Promenade", instrument: "C" });
    expect(P("Beethoven Leonore 3 (Deutsche B)").instrument).toBe("Deutsche B");
    expect(P("Bruckner 8. Sinfonie Ziffer A (3. Trompete)")).toMatchObject({ voice: "3. Trp", passage: "Ziffer A", work: "8. Sinfonie" });
    expect(P("Strauss Alpensinfonie (1. Kornett)").voice).toBe("1. Kornett");
  });
  it("English and abbreviated forms", () => {
    expect(P("Shostakovich Symphony No. 5, mvt 1, reh. 45-50")).toMatchObject({ composer: "Shostakovich", work: "Symphony No. 5", passage: "mvt 1, reh. 45-50" });
  });
  it("a key in the work title ('Es-Dur') is not mistaken for an instrument", () => {
    expect(P("Haydn Trompetenkonzert in Es-Dur, 1. Satz").instrument).toBeUndefined();
  });
  it("lines without structure keep the whole text as the work", () => {
    expect(P("Heldenleben")).toMatchObject({ work: "Heldenleben", composer: undefined });
    expect(P("Irgendwas ganz Eigenes mit Titel")).toMatchObject({ composer: "Irgendwas", work: "ganz Eigenes mit Titel" }); // the preview is the safety net
    const empty = parseLine("x");
    expect(empty.raw).toBe("x");
  });
  it("a whole invitation at once", () => {
    const list = parseList(`Programm:
1. Haydn: Trompetenkonzert, 1. Satz (Pflichtstück)
2. Strauss Heldenleben 4 T. vor 59 bis 6 T. nach 74 (2. Trp in Es)
3. Mahler 5. Sinfonie, 1. Satz Beginn bis Ziffer 2; Ravel Bolero Ziffer 1-4 (Piccolo-Trp)
4. Tschaikowsky 5. Sinfonie, 2. Satz, T. 1-20`);
    expect(list.map((l) => l.kind)).toEqual(["excerpt", "required", "excerpt", "excerpt", "excerpt", "excerpt"]); // "Programm:" is a line, too
    expect(list.find((l) => l.composer === "Strauss")).toMatchObject({ voice: "2. Trp", instrument: "Es" });
  });
});

describe("titles", () => {
  it("is unique per work, passage, voice and instrument", () => {
    const a = parseLine("Strauss Heldenleben 4 T. vor 59 bis 6 T. nach 74 (2. Trp)");
    const b = parseLine("Strauss Heldenleben 4 T. vor 59 bis 6 T. nach 74 (2. Trp in Es)");
    expect(makeTitle(a)).toBe("Strauss: Heldenleben, 4 T. vor 59 bis 6 T. nach 74 (2. Trp)");
    expect(makeTitle(b)).toBe("Strauss: Heldenleben, 4 T. vor 59 bis 6 T. nach 74 (2. Trp in Es)");
    expect(makeTitle(parseLine("???"))).toBe("???");
  });
});

describe("matching existing exercises", () => {
  const ex = (id: string, over: Partial<Exercise>): Exercise => ({
    id, createdAt: "", updatedAt: "", title: id, categoryIds: [], pageRefs: [], difficulty: 3, durationMin: 5, tags: [], favorite: false, active: true, practiceCount: 0, ...over,
  });
  const lib = [
    ex("hl-2trp-b", { title: "Strauss: Heldenleben (2. Trp)", composer: "Strauss", work: "Heldenleben", passage: "4 T. vor 59 bis 6 T. nach 74", defaultVoice: "2. Trp", defaultInstrument: "B" }),
    ex("hl-1trp", { title: "Strauss: Heldenleben, Anfang", composer: "Strauss", work: "Heldenleben", passage: "Beginn bis 5", defaultVoice: "1. Trp" }),
    ex("mahler5", { title: "Mahler 5, Beginn", composer: "Mahler", work: "5. Sinfonie", passage: "1. Satz Beginn bis Ziffer 3" }),
    ex("bolero", { title: "Bolero", composer: "Ravel", work: "Bolero" }),
  ];

  it("finds the same passage and pre-selects it", () => {
    const p = parseLine("Strauss Heldenleben 4 T. vor 59 bis 6 T. nach 74 (2. Trp in B)");
    const m = matchExercises(p, lib);
    expect(m[0].exercise.id).toBe("hl-2trp-b");
    expect(m[0].sameVoice && m[0].sameInstrument).toBe(true);
    expect(bestAutoMatch(m)?.exercise.id).toBe("hl-2trp-b");
  });
  it("another voice or key of the same work is flagged and not pre-selected (own exercise)", () => {
    const m = matchExercises(parseLine("Strauss Heldenleben 4 T. vor 59 bis 6 T. nach 74 (2. Trp in Es)"), lib);
    expect(m[0].exercise.id).toBe("hl-2trp-b");
    expect(m[0].sameInstrument).toBe(false);
    expect(bestAutoMatch(m)).toBeUndefined();
    const other = matchExercises(parseLine("Strauss Heldenleben 4 T. vor 59 bis 6 T. nach 74 (3. Trp)"), lib);
    expect(other[0].sameVoice).toBe(false);
  });
  it("a different passage of the same work scores lower", () => {
    const m = matchExercises(parseLine("Strauss Heldenleben Ziffer 100 bis 110 (2. Trp)"), lib);
    expect(m[0].score).toBeLessThan(0.75);
    expect(bestAutoMatch(m)).toBeUndefined();
  });
  it("composer typos in case and umlauts do not matter, unknown works find nothing", () => {
    expect(matchExercises(parseLine("MAHLER 5. Sinfonie Beginn bis Ziffer 3"), lib)[0].exercise.id).toBe("mahler5");
    expect(matchExercises(parseLine("Ravel Bolero"), lib)[0].exercise.id).toBe("bolero");
    expect(matchExercises(parseLine("Wagner Lohengrin Vorspiel"), lib)).toEqual([]);
    expect(matchExercises(parseLine("   "), lib)).toEqual([]);
  });
});
