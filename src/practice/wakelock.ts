/** Keeps the screen on while practice mode is open (Screen Wake Lock API, where available). */
export function keepAwake(): () => void {
  if (!("wakeLock" in navigator)) return () => {};
  let lock: WakeLockSentinel | undefined;
  let active = true;

  const acquire = async () => {
    if (!active || document.visibilityState !== "visible") return;
    try { lock = await navigator.wakeLock.request("screen"); } catch { /* denied, e.g. low battery */ }
  };
  // The lock is released automatically when the page is hidden, so ask again when it returns.
  const onVisible = () => { if (document.visibilityState === "visible") void acquire(); };
  document.addEventListener("visibilitychange", onVisible);
  void acquire();

  return () => {
    active = false;
    document.removeEventListener("visibilitychange", onVisible);
    void lock?.release().catch(() => {});
  };
}
