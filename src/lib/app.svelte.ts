import { registerSW } from "virtual:pwa-register";
import { db } from "../db/db";
import { seedIfEmpty } from "../db/seed";
import { loadSettings, saveSettings } from "../db/settings";
import { readStorageInfo, requestPersistence } from "../db/storage";
import type { Settings } from "../db/types";

export const app = $state({
  ready: false,
  error: null as string | null,
  settings: null as Settings | null,
  updateReady: false,
  offlineReady: false,
});

const darkQuery = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : undefined;
const env = $state({ systemDark: darkQuery?.matches ?? false });
darkQuery?.addEventListener("change", (e) => { env.systemDark = e.matches; });

/** True when the UI is currently rendered in the dark theme (reactive). */
export function isDarkTheme(): boolean {
  const t = app.settings?.theme ?? "system";
  return t === "dark" || (t === "system" && env.systemDark);
}

let updateSW: ((reload?: boolean) => Promise<void>) | undefined;

export function applyTheme(s: Pick<Settings, "theme" | "invertScores">): void {
  const el = document.documentElement;
  if (s.theme === "system") el.removeAttribute("data-theme");
  else el.setAttribute("data-theme", s.theme);
  el.toggleAttribute("data-invert-scores", s.invertScores);
}

export async function updateSettings(patch: Partial<Settings>): Promise<void> {
  const next = await saveSettings(db, patch);
  app.settings = next;
  applyTheme(next);
}

export async function reloadSettings(): Promise<void> {
  app.settings = await loadSettings(db);
  applyTheme(app.settings);
}

export function applyUpdate(): void {
  void updateSW?.(true);
}

export async function initApp(): Promise<void> {
  try {
    await seedIfEmpty(db);
    await reloadSettings();

    // Ask for persistent storage once; otherwise just refresh the displayed status.
    const current = app.settings!.persistStatus;
    if (current === "unknown") {
      await updateSettings({ persistStatus: await requestPersistence() });
    } else {
      const info = await readStorageInfo();
      if (info.persisted !== current) await updateSettings({ persistStatus: info.persisted });
    }
  } catch (e) {
    console.error(e);
    app.error = e instanceof Error ? e.message : String(e);
  } finally {
    app.ready = true;
  }

  updateSW = registerSW({
    onNeedRefresh: () => { app.updateReady = true; },
    onOfflineReady: () => { app.offlineReady = true; },
  });
}
