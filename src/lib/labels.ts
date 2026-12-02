import type { Source } from "../db/types";

export const kindLabel: Record<Source["kind"], string> = {
  book: "Buch",
  collection: "Lose Blätter",
  own: "Eigene Übungen",
};
