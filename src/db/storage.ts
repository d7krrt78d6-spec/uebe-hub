import type { PersistStatus } from "./types";

export interface StorageInfo {
  persisted: PersistStatus;
  usage?: number;
  quota?: number;
}

export async function requestPersistence(): Promise<PersistStatus> {
  if (!navigator.storage?.persist) return "unsupported";
  try {
    return (await navigator.storage.persist()) ? "granted" : "denied";
  } catch {
    return "unsupported";
  }
}

export async function readStorageInfo(): Promise<StorageInfo> {
  let persisted: PersistStatus = "unsupported";
  if (navigator.storage?.persisted) {
    try {
      persisted = (await navigator.storage.persisted()) ? "granted" : "denied";
    } catch { /* keep unsupported */ }
  }
  let usage: number | undefined, quota: number | undefined;
  if (navigator.storage?.estimate) {
    try {
      ({ usage, quota } = await navigator.storage.estimate());
    } catch { /* ignore */ }
  }
  return { persisted, usage, quota };
}

export function formatBytes(n?: number): string {
  if (n === undefined) return "–";
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}
