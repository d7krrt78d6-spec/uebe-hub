/** End-of-step signal: a short double beep (Web Audio) and vibration, where available. */
let ctx: AudioContext | undefined;

/** Browsers only allow audio after a user gesture, so call this from a tap inside practice mode. */
export function unlockAudio(): void {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx ??= new AC();
    if (ctx.state === "suspended") void ctx.resume();
  } catch { /* no audio, fine */ }
}

export function signal(opts: { sound: boolean; vibration: boolean }): void {
  if (opts.vibration) {
    try { navigator.vibrate?.([200, 120, 200]); } catch { /* ignore */ }
  }
  if (!opts.sound || !ctx || ctx.state !== "running") return;
  const t0 = ctx.currentTime;
  for (const [i, freq] of [880, 1175].entries()) {
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    const start = t0 + i * 0.28;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.25, start + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.24);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.26);
  }
}
