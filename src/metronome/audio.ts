import type { MetronomeSettings } from "../db/types";
import { Scheduler, type Tick } from "./schedule";

export interface Volumes {
  accent: number;
  beat: number;
  sub: number;
}

export interface EngineOptions {
  /** Blink only: no sound. */
  visualOnly?: boolean;
}

const LOOKAHEAD_S = 0.1;
const TIMER_MS = 25;
const START_DELAY_S = 0.06;

/** Silent one-second WAV, looped in an <audio> element to put iOS into "playback" mode (plays despite the silent switch). */
function silentWavUrl(): string {
  const rate = 8000, n = rate;
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); w(8, "WAVE"); w(12, "fmt "); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, n * 2, true);
  return URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
}

/**
 * Web Audio metronome with a look-ahead scheduler: a timer wakes up every 25 ms (in a worker, which is not
 * throttled like page timers) and schedules the clicks of the next 100 ms exactly on the audio clock.
 * The visual callback is driven by the same clock, shifted by the output latency, so blinking and click match.
 */
export class MetronomeEngine {
  volumes: Volumes = { accent: 1, beat: 0.7, sub: 0.35 };
  /** Called (close to the time the click is heard) for every tick, including silent ones. */
  onVisual?: (tick: Tick) => void;
  /** Called when the engine stops by itself (ladder finished, app hidden). */
  onStopped?: () => void;

  private ctx?: AudioContext;
  private scheduler?: Scheduler;
  private timer?: ReturnType<typeof setInterval>;
  private worker?: Worker;
  private t0 = 0;
  private opts: EngineOptions = {};
  private sound: MetronomeSettings["sound"] = "click";
  private queue: { at: number; tick: Tick }[] = [];
  private raf = 0;
  private silentAudio?: HTMLAudioElement;
  private _running = false;
  /** Tempo information for "reached tempo" suggestions. */
  lastBpm?: number;
  maxBpm?: number;

  get running(): boolean {
    return this._running;
  }

  get info() {
    return this.scheduler?.info;
  }

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AC({ latencyHint: "interactive" });
    }
    return this.ctx;
  }

  /** Must be called from a tap (iOS only starts audio after a gesture). */
  async start(settings: MetronomeSettings, opts: EngineOptions = {}): Promise<void> {
    if (this._running) return;
    this.opts = opts;
    this.sound = settings.sound;
    const ctx = this.ensureContext();
    try { (navigator as unknown as { audioSession?: { type: string } }).audioSession && ((navigator as unknown as { audioSession: { type: string } }).audioSession.type = "playback"); } catch { /* not supported */ }
    if (!(navigator as unknown as { audioSession?: unknown }).audioSession && !this.silentAudio) {
      this.silentAudio = new Audio(silentWavUrl());
      this.silentAudio.loop = true;
    }
    void this.silentAudio?.play().catch(() => {});
    if (ctx.state !== "running") await ctx.resume();

    this.scheduler = new Scheduler(settings, { seed: Math.floor(Math.random() * 2 ** 31) });
    this.t0 = ctx.currentTime + START_DELAY_S;
    this.lastBpm = undefined;
    this.maxBpm = undefined;
    this._running = true;
    this.queue = [];
    this.startTimer();
    this.tick();
    this.loop();
    document.addEventListener("visibilitychange", this.onHidden);
  }

  stop(): void {
    if (!this._running) return;
    this._running = false;
    this.stopTimer();
    cancelAnimationFrame(this.raf);
    this.queue = [];
    this.scheduler = undefined;
    this.silentAudio?.pause();
    document.removeEventListener("visibilitychange", this.onHidden);
  }

  /** Tempo, time signature, accents, ... while running (applied without a gap). */
  update(settings: MetronomeSettings): void {
    this.sound = settings.sound;
    this.scheduler?.update(settings);
  }

  setFrozen(v: boolean): void {
    this.scheduler?.setFrozen(v);
  }

  stepBack(): void {
    this.scheduler?.stepBack();
  }

  /** Tempo to suggest as "reached": the highest tempo of a ladder run, otherwise the last tempo played. */
  reached(ladder: boolean): number | undefined {
    return ladder ? this.maxBpm : this.lastBpm;
  }

  destroy(): void {
    this.stop();
    void this.ctx?.close();
    this.ctx = undefined;
  }

  // --- internals -------------------------------------------------------------------------------------------
  private onHidden = () => {
    // iOS pauses audio in the background anyway; do not silently continue when coming back
    if (document.visibilityState === "hidden" && this._running) {
      this.stop();
      this.onStopped?.();
    }
  };

  private startTimer() {
    try {
      const src = `setInterval(() => postMessage(0), ${TIMER_MS});`;
      const url = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
      this.worker = new Worker(url);
      this.worker.onmessage = () => this.tick();
      URL.revokeObjectURL(url);
    } catch {
      this.timer = setInterval(() => this.tick(), TIMER_MS);
    }
  }

  private stopTimer() {
    this.worker?.terminate();
    this.worker = undefined;
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  private tick() {
    if (!this._running || !this.ctx || !this.scheduler) return;
    const ticks = this.scheduler.ticksUntil(this.ctx.currentTime - this.t0 + LOOKAHEAD_S);
    for (const t of ticks) {
      const at = this.t0 + t.time;
      if (t.audible) {
        this.lastBpm = t.bpm;
        this.maxBpm = Math.max(this.maxBpm ?? 0, t.bpm);
        if (!this.opts.visualOnly) this.click(t, at);
      }
      this.queue.push({ at, tick: t });
    }
    if (this.scheduler.done && this.queue.length === 0) {
      this.stop();
      this.onStopped?.();
    }
  }

  private click(t: Tick, at: number) {
    const ctx = this.ctx!;
    const vol = t.role === "accent" ? this.volumes.accent : t.role === "beat" ? this.volumes.beat : this.volumes.sub;
    if (vol <= 0) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const pitch = { accent: 1, beat: 0.75, sub: 1.25 }[t.role];
    let freq = 1000, type: OscillatorType = "sine", decay = 0.06, peak = 0.9;
    if (this.sound === "click") { freq = 1600 * pitch; type = "square"; decay = 0.03; peak = 0.5; }
    else if (this.sound === "wood") { freq = 900 * pitch; type = "triangle"; decay = 0.07; }
    else { freq = 880 * (t.role === "accent" ? 1.5 : t.role === "beat" ? 1 : 2); type = "sine"; decay = 0.11; peak = 0.7; }
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    if (this.sound === "wood") osc.frequency.exponentialRampToValueAtTime(freq * 0.6, at + decay);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.linearRampToValueAtTime(peak * vol, at + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + decay);
    osc.connect(gain).connect(ctx.destination);
    osc.start(at);
    osc.stop(at + decay + 0.02);
  }

  /** Visual events fire when the click is actually heard: audio time + output latency. */
  private loop = () => {
    if (!this._running || !this.ctx) return;
    const latency = (this.ctx as unknown as { outputLatency?: number }).outputLatency ?? this.ctx.baseLatency ?? 0;
    const now = this.ctx.currentTime - latency + 0.008; // half a frame ahead
    while (this.queue.length && this.queue[0].at <= now) this.onVisual?.(this.queue.shift()!.tick);
    this.raf = requestAnimationFrame(this.loop);
  };
}
