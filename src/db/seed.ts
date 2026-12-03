import type { UebeHubDB } from "./db";
import type { Category, Phase, Source } from "./types";
import { nowIso, uuid } from "../lib/id";
import { loadSettings } from "./settings";

// Name, phase, colour. No sheet music is shipped, only the structure.
export const SEED_CATEGORIES: ReadonlyArray<readonly [string, Phase, string]> = [
  ["Einblasen", "warmup", "#e0a83c"],
  ["Ansatz / Lippenbindungen", "technique", "#c8553d"],
  ["Klang / Töne halten", "technique", "#d9822b"],
  ["Flexibilität", "technique", "#b5a226"],
  ["Legato", "technique", "#7fa83b"],
  ["Artikulation / Zungenstoß", "technique", "#3f9e6b"],
  ["Doppel- / Tripelzunge", "technique", "#2f9aa0"],
  ["Skalen / Arpeggien", "technique", "#3a7fc1"],
  ["Intervalle", "technique", "#5568c9"],
  ["Höhe", "technique", "#7c5bc7"],
  ["Tiefe / Pedaltöne", "technique", "#a152b3"],
  ["Ausdauer", "technique", "#c24e8f"],
  ["Dynamik", "technique", "#cf5a6c"],
  ["Transposition", "technique", "#8a7968"],
  ["Etüden", "repertoire", "#2e6f95"],
  ["Orchesterstellen", "repertoire", "#7a4b94"],
  ["Solo-Literatur", "repertoire", "#9a5b3b"],
  ["Cool-down", "cooldown", "#5f8f8b"],
];

export const SEED_SOURCES: ReadonlyArray<readonly [string, Source["kind"], string?]> = [
  ["Arban – Complete Conservatory Method", "book", "J.-B. Arban"],
  ["H. L. Clarke – Technical Studies", "book", "H. L. Clarke"],
  ["M. Schlossberg – Daily Drills and Technical Studies", "book", "M. Schlossberg"],
  ["E. Irons – 27 Groups of Exercises", "book", "E. Irons"],
  ["J. Stamp – Warm-ups + Studies", "book", "J. Stamp"],
  ["C. Colin – Advanced Lip Flexibilities", "book", "C. Colin"],
  ["Bai Lin – Lip Flexibilities", "book", "Bai Lin"],
  ["O. Kopprasch – 60 Etüden", "book", "O. Kopprasch"],
  ["G. Concone – Lyrical Studies", "book", "G. Concone"],
  ["T. Charlier – 36 Études transcendantes", "book", "T. Charlier"],
  ["Orchesterstellen (Sammlung)", "collection"],
  ["Lose Blätter", "collection"],
  ["Eigene Übungen", "own"],
];

/** Seeds categories and sources, but only into a completely empty database. */
export async function seedIfEmpty(db: UebeHubDB): Promise<boolean> {
  const seeded = await db.transaction("rw", db.categories, db.sources, async () => {
    if ((await db.categories.count()) > 0 || (await db.sources.count()) > 0) return false;
    const t = nowIso();
    const categories: Category[] = SEED_CATEGORIES.map(([name, phase, color], order) => ({
      id: uuid(), createdAt: t, updatedAt: t, name, phase, color, order, archived: false,
    }));
    const sources: Source[] = SEED_SOURCES.map(([title, kind, author]) => ({
      id: uuid(), createdAt: t, updatedAt: t, title, kind, author, pageCount: 0, shareable: false,
    }));
    await db.categories.bulkAdd(categories);
    await db.sources.bulkAdd(sources);
    return true;
  });
  await loadSettings(db); // creates the settings record if missing
  return seeded;
}

/** Danger zone: wipes every table, then seeds again. */
export async function resetAllData(db: UebeHubDB): Promise<void> {
  await db.transaction("rw", db.tables, async () => {
    await Promise.all(db.tables.map((t) => t.clear()));
  });
  await seedIfEmpty(db);
}
