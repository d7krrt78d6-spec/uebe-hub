export type Phase = "warmup" | "technique" | "repertoire" | "cooldown";

interface Base {
  id: string;
  createdAt: string; // ISO
  updatedAt: string; // ISO
}

export interface Category extends Base {
  name: string;
  phase: Phase;
  color: string;
  order: number;
  archived: boolean;
}

export interface Source extends Base {
  title: string;
  author?: string;
  kind: "book" | "collection" | "own";
  notes?: string;
  pageCount: number;
  coverPageId?: string;
}

export interface Page extends Base {
  sourceId: string;
  index: number;
  label?: string;
  blobId: string;
  width: number;
  height: number;
  originFile?: string;
}

export interface PageImage {
  id: string;
  blob: Blob;
  mime: string;
}

export interface PageThumb {
  id: string;
  pageId: string;
  blob: Blob;
}

export interface PageRef {
  pageId: string;
  crop?: { x: number; y: number; w: number; h: number }; // normalised 0..1
}

export interface Exercise extends Base {
  title: string;
  categoryIds: string[]; // first = main category (decides the phase)
  sourceId?: string;
  pageRefs: PageRef[];
  difficulty: 1 | 2 | 3 | 4 | 5;
  durationMin: number;
  minDurationMin?: number;
  tempoTarget?: number;
  tempoCurrent?: number;
  instructions?: string;
  tags: string[];
  favorite: boolean;
  active: boolean;
  lastPracticedAt?: string;
  practiceCount: number;
}

export type ProgramItem =
  | { type: "exercise"; exerciseId: string; durationMin: number; phase: Phase; locked: boolean; note?: string }
  | { type: "pause"; durationMin: number };

export interface Program extends Base {
  name?: string;
  lengthMin: 30 | 45 | 60 | 90;
  focusCategoryIds: string[];
  items: ProgramItem[];
  saved: boolean;
  /** Whether the generator was asked to plan pauses (needed for re-rolling). */
  pausesEnabled?: boolean;
  /** Hints from the generator, e.g. "Keine Übungen für Cool-down vorhanden". */
  warnings?: string[];
}

export interface SessionEntry {
  exerciseId: string;
  plannedMin: number;
  actualMin: number;
  done: boolean;
  tempo?: number;
  note?: string;
}

export interface Session extends Base {
  startedAt: string;
  endedAt: string;
  programId?: string;
  plannedMin: number;
  actualMin: number;
  entries: SessionEntry[];
  rating?: 1 | 2 | 3 | 4 | 5;
  note?: string;
}

export type ThemeSetting = "system" | "light" | "dark";
export type PersistStatus = "unknown" | "granted" | "denied" | "unsupported";

export interface Settings extends Base {
  id: "main";
  theme: ThemeSetting;
  invertScores: boolean;
  defaultLengthMin: 30 | 45 | 60 | 90;
  pausesEnabled: boolean;
  transitionSec: number; // gap between exercises in practice mode
  soundEnabled: boolean;
  vibrationEnabled: boolean;
  lastBackupAt?: string;
  persistStatus: PersistStatus;
}
