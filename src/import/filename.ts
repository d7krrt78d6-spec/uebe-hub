import type { Category } from "../db/types";
import { normalizeText } from "../lib/exerciseQuery";
import { sortFilesNaturally } from "./natsort";

/** "Kategorie - Titel.pdf" -> category and title. Used by the batch import of own Sibelius exercises. */

export function stripExtension(name: string): string {
  return name.replace(/\.[A-Za-z0-9]{1,5}$/, "");
}

/** Lowercase, no diacritics, only letters and digits: "Ansatz / Lippenbindungen" matches "ansatz_lippenbindungen". */
export const categoryKey = (s: string): string => normalizeText(s).replace(/[^a-z0-9]+/g, "");

export interface ParsedName {
  title: string;
  categoryId?: string;
}

export function parseExerciseFilename(fileName: string, categories: readonly Category[]): ParsedName {
  const base = stripExtension(fileName).trim();
  const m = /^(.+?)\s+[-–—]\s+(.+)$/.exec(base);
  if (m) {
    const key = categoryKey(m[1]);
    const cat = key ? categories.find((c) => !c.archived && categoryKey(c.name) === key) : undefined;
    if (cat) return { title: m[2].trim(), categoryId: cat.id };
  }
  return { title: base || fileName };
}

export interface PlannedExercise {
  fileName: string;
  title: string;
  categoryId?: string;
}

/** One planned exercise per file, in natural filename order (the same order the import uses). */
export function planExercises(files: readonly { name: string }[], categories: readonly Category[]): PlannedExercise[] {
  return sortFilesNaturally(files).map((f) => ({ fileName: f.name, ...parseExerciseFilename(f.name, categories) }));
}
