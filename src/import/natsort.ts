const collator = new Intl.Collator("de", { numeric: true, sensitivity: "base" });

/** Natural sort order: "seite2" < "seite10". */
export function naturalCompare(a: string, b: string): number {
  return collator.compare(a, b);
}

export function sortFilesNaturally<T extends { name: string }>(files: readonly T[]): T[] {
  return [...files].sort((a, b) => naturalCompare(a.name, b.name));
}
