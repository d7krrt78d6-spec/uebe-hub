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
  /** The sheet music of this source may be passed on (public domain, own work). Default false. */
  shareable: boolean;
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

/** 0 = muted, 1 = normal, 2 = accent */
export type AccentLevel = 0 | 1 | 2;

export interface MetronomeSettings {
  bpm: number; // 30-300
  beatsPerBar: number; // 1-16
  beatUnit: 2 | 4 | 8 | 16;
  tempoUnit: "quarter" | "eighth" | "dottedQuarter" | "half";
  grouping?: number[]; // e.g. [2,2,3]
  subdivision: "none" | "8" | "triplet" | "16" | "quintuplet" | "sextuplet" | "septuplet" | "32" | "swing";
  accents: AccentLevel[]; // one per subdivision position in the bar
  sound: "click" | "wood" | "beep";
  silentBars?: { mode: "fixed"; play: number; mute: number } | { mode: "random"; probability: number };
  ladder?: {
    from: number; to: number; step: number;
    every: { unit: "bars" | "seconds"; value: number };
    atTarget: "hold" | "stop"; pendulum: boolean;
  };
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
  /** Metronome setup remembered for this exercise (v1.1). */
  metronome?: MetronomeSettings;
  /** Annotation layers shown while practising this exercise; unset = global setting (v1.1). */
  visibleLayers?: (0 | 1 | 2)[];
}

export type ProgramItem =
  | { type: "exercise"; exerciseId: string; durationMin: number; phase: Phase; locked: boolean; note?: string }
  | { type: "pause"; durationMin: number };

export interface Program extends Base {
  name?: string;
  /** 10-180 minutes, multiple of 5 */
  lengthMin: number;
  focusCategoryIds: string[];
  /** Phases the generator was allowed to use; missing = all four (v1 programs). */
  phases?: Phase[];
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

/** A pencil mark on a page (v1.1). Coordinates are normalised 0..1 relative to the page. */
export interface Annotation {
  id: string;
  pageId: string;
  layer: 0 | 1 | 2;
  kind: "stroke" | "highlight" | "text"; // later e.g. "stamp"
  color: string;
  width?: number; // relative to page width
  points?: [number, number, number][]; // x, y, pressure
  text?: string;
  x?: number;
  y?: number;
  fontSize?: 1 | 2 | 3;
  createdAt: string;
  updatedAt: string;
}

export type ThemeSetting = "system" | "light" | "dark";
export type PersistStatus = "unknown" | "granted" | "denied" | "unsupported";

export interface Settings extends Base {
  id: "main";
  theme: ThemeSetting;
  invertScores: boolean;
  defaultLengthMin: number;
  pausesEnabled: boolean;
  transitionSec: number; // gap between exercises in practice mode
  soundEnabled: boolean;
  vibrationEnabled: boolean;
  lastBackupAt?: string;
  persistStatus: PersistStatus;
  /** Last free program length that is not one of the quick buttons (v1.1). */
  lastCustomLengthMin?: number;
  // metronome defaults (v1.1)
  metronomeSound: "click" | "wood" | "beep";
  metronomeVolumeAccent: number; // 0..1
  metronomeVolumeBeat: number;
  metronomeVolumeSub: number;
  metronomeFlash: boolean;
  metronomeFlashBrightness: number; // 0..1
  metronomeSpaceKey: "timer" | "metronome";
  accentPresets: { name: string; beatsPerBar: number; subdivision: MetronomeSettings["subdivision"]; accents: AccentLevel[] }[];
  // annotations (v1.1)
  layerNames: [string, string, string];
  layerColors: [string, string, string];
  layersVisible: [boolean, boolean, boolean];
  annotationsVisible: boolean;
  fingerDrawing: boolean;
}
