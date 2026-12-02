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
