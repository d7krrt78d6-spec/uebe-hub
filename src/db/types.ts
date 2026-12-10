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
  // v1.2: orchestral excerpts and audition pieces are normal exercises with these extra fields
  composer?: string;
  work?: string;
  /** e.g. "2. Trp" */
  defaultVoice?: string;
  /** e.g. "B", "C", "Es", "Deutsche B" */
  defaultInstrument?: string;
  /** e.g. "4 T. vor 59 bis 6 T. nach 74" */
  passage?: string;
  /** How ready the piece is for an audition, global per exercise. */
  readiness?: "new" | "shaky" | "solid" | "ready";
  readinessUpdatedAt?: string;
  /** Links to recordings (https only), opened externally. */
  links?: { title: string; url: string }[];
}

export type ProgramItem =
  | { type: "exercise"; exerciseId: string; durationMin: number; phase: Phase; locked: boolean; note?: string; instrument?: string }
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
  /** v1.2: repertoire drawn from the upcoming auditions (needed for re-rolling). */
  auditionPrep?: boolean;
  /** v1.2: "taper" = day before an audition, "auditionDay" = warm-up only. */
  dayMode?: "normal" | "taper" | "auditionDay";
}

export interface AuditionItem {
  /** The excerpt or required piece is an exercise in the database. */
  exerciseId: string;
  kind: "required" | "excerpt";
  voice?: string;
  instrument?: string;
  passage?: string;
  /** only for this audition */
  note?: string;
}

export interface AuditionResult {
  outcome: "won" | "final" | "round2" | "out" | "cancelled";
  /** items that were actually asked for */
  playedItemIds: string[];
  notes?: string;
  /** readiness of the programme pieces when the result was entered (the level itself stays global) */
  readinessAtDate?: Record<string, "new" | "shaky" | "solid" | "ready">;
  decidedAt?: string;
}

/** An imported calendar file (v1.2). Only its time blocks and titles are stored. */
export interface CalendarSource extends Base {
  name: string;
  /** file name, used to replace the blocks on re-import */
  fileName: string;
  importedAt: string;
  /** All-day events: "ignore" (e.g. holidays), "block" the day, or mark the day as "free". */
  allDay: "ignore" | "block" | "free";
  /** ISO dates of the first and last block */
  from: string;
  to: string;
  eventCount: number;
  blockCount: number;
}

export interface CalendarBlock {
  id: string;
  calendarId: string;
  /** timed: ISO instant; all-day: "YYYY-MM-DD" */
  start: string;
  end: string;
  title: string;
  allDay: boolean;
}

export interface Audition extends Base {
  orchestra: string;
  position?: string;
  /** ISO date, YYYY-MM-DD */
  date: string;
  /** "10:00" */
  time?: string;
  location?: string;
  status: "planned" | "done" | "cancelled";
  /** programme in the order of the invitation */
  items: AuditionItem[];
  notes?: string;
  result?: AuditionResult;
  dailyPlayLimitMin: number;
  dailyOffInstrumentLimitMin: number;
}

export interface SessionEntry {
  exerciseId: string;
  plannedMin: number;
  actualMin: number;
  done: boolean;
  tempo?: number;
  note?: string;
  /** simulation result for this item (v1.2) */
  result?: "clean" | "shaky" | "miss";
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
  /** v1.2: practice (default), audition simulation, or work without the instrument */
  kind?: "practice" | "simulation" | "offInstrument";
  auditionId?: string;
  /** offInstrument only: study, listen, mental, visualize, other */
  activity?: "study" | "listen" | "mental" | "visualize" | "other";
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
  /** v1.2: the audition the generator and the start page focus on (default: the next one). */
  activeAuditionId?: string;
  /** Names of the four readiness levels (new, shaky, solid, ready). */
  readinessNames: [string, string, string, string];
  // available practice time from the calendar (v1.2)
  practiceFrom: string;
  practiceTo: string;
  bufferBeforeMin: number;
  bufferAfterMin: number;
  dutyFactor: number;
  ignoreWords: string[];
}
