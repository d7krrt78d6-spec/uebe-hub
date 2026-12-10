import type { UebeHubDB } from "./db";
import type { Settings } from "./types";
import { nowIso } from "../lib/id";

export function defaultSettings(): Settings {
  const t = nowIso();
  return {
    id: "main",
    createdAt: t,
    updatedAt: t,
    theme: "system",
    invertScores: false,
    defaultLengthMin: 45,
    pausesEnabled: true,
    transitionSec: 10,
    soundEnabled: true,
    vibrationEnabled: true,
    persistStatus: "unknown",
    metronomeSound: "click",
    metronomeVolumeAccent: 1,
    metronomeVolumeBeat: 0.7,
    metronomeVolumeSub: 0.35,
    metronomeFlash: false,
    metronomeFlashBrightness: 0.5,
    metronomeSpaceKey: "timer",
    accentPresets: [],
    layerNames: ["Übe-Notizen", "Orchester", "Probespiel"],
    layerColors: ["#d32f2f", "#1976d2", "#2e7d32"],
    layersVisible: [true, true, true],
    annotationsVisible: true,
    fingerDrawing: false,
    readinessNames: ["Neu", "Unsicher", "Sicher", "Probespielreif"],
    practiceFrom: "08:00",
    practiceTo: "22:00",
    bufferBeforeMin: 60,
    bufferAfterMin: 30,
    dutyFactor: 0.5,
    ignoreWords: ["Übezeit"],
  };
}

export async function loadSettings(db: UebeHubDB): Promise<Settings> {
  const existing = await db.settings.get("main");
  // Merge with defaults so settings added in later versions get a value.
  const merged = { ...defaultSettings(), ...existing };
  if (!existing) await db.settings.put(merged);
  return merged;
}

export async function saveSettings(db: UebeHubDB, patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await loadSettings(db)), ...patch, id: "main" as const, updatedAt: nowIso() };
  await db.settings.put(next);
  return next;
}
