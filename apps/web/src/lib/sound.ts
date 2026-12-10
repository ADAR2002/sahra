import { useSyncExternalStore } from 'react';

/**
 * Host-screen sound effects, synthesised with the Web Audio API: no audio
 * files to license, download or cache. Browsers only allow sound after the
 * user touched the page, so the context starts "locked" until unlockAudio()
 * runs inside a click.
 */
export type Cue = 'join' | 'start' | 'tick' | 'reveal' | 'truth' | 'win' | 'night' | 'dawn';

const MUTE_KEY = 'sahra:muted';

interface SoundState {
  muted: boolean;
  /** The browser allowed sound (a click happened). */
  unlocked: boolean;
}

let ctx: AudioContext | null = null;
let state: SoundState = { muted: readMuted(), unlocked: false };
const listeners = new Set<() => void>();

function setState(patch: Partial<SoundState>): void {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function readMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setMuted(muted: boolean): void {
  try {
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    // Private mode: the choice just isn't remembered.
  }
  setState({ muted });
}

export function useSoundState(): SoundState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

/** Whether the screen may make noise right now: clicked once, and not muted. */
export function soundIsOn(): boolean {
  return state.unlocked && !state.muted;
}

export function isMuted(): boolean {
  return state.muted;
}

/** Call from a click/tap handler: creates or resumes the audio context. */
export function unlockAudio(): void {
  const Ctor = globalThis.AudioContext as typeof AudioContext | undefined;
  if (!Ctor) return;
  ctx ??= new Ctor();
  void ctx.resume().then(() => setState({ unlocked: ctx?.state === 'running' }));
}

/** Plays a cue now (or after `delayS`). Silently does nothing when muted or locked. */
export function play(cue: Cue, delayS = 0): void {
  if (state.muted || !ctx || ctx.state !== 'running') return;
  const at = ctx.currentTime + delayS;
  for (const note of CUES[cue]) tone(ctx, at, note);
}

interface Note {
  /** Seconds after the cue starts. */
  t: number;
  freq: number;
  /** Seconds. */
  dur: number;
  type?: OscillatorType;
  gain?: number;
  /** Slide to this frequency over the note. */
  to?: number;
}

// Notes (Hz): C5 523, E5 659, G5 784, C6 1047, E6 1319.
const CUES: Record<Cue, Note[]> = {
  // Mafia: a low, slow fall as the lights go out…
  night: [
    { t: 0, freq: 392, dur: 0.5, type: 'sine', gain: 0.1 },
    { t: 0.45, freq: 311, dur: 0.5, type: 'sine', gain: 0.1 },
    { t: 0.9, freq: 196, dur: 1.1, type: 'sine', gain: 0.1 },
  ],
  // …and a bright rise when the sun comes up.
  dawn: [
    { t: 0, freq: 392, dur: 0.15, type: 'triangle' },
    { t: 0.15, freq: 523, dur: 0.15, type: 'triangle' },
    { t: 0.3, freq: 659, dur: 0.15, type: 'triangle' },
    { t: 0.45, freq: 1047, dur: 0.4, type: 'triangle' },
  ],
  join: [
    { t: 0, freq: 659, dur: 0.08 },
    { t: 0.08, freq: 988, dur: 0.12 },
  ],
  start: [
    { t: 0, freq: 523, dur: 0.12, type: 'triangle' },
    { t: 0.12, freq: 659, dur: 0.12, type: 'triangle' },
    { t: 0.24, freq: 784, dur: 0.25, type: 'triangle' },
  ],
  tick: [{ t: 0, freq: 1200, dur: 0.04, type: 'square', gain: 0.05 }],
  reveal: [{ t: 0, freq: 300, to: 900, dur: 0.3, type: 'sine', gain: 0.12 }],
  truth: [
    { t: 0, freq: 1047, dur: 0.5 },
    { t: 0.05, freq: 1319, dur: 0.6 },
  ],
  win: [
    { t: 0, freq: 523, dur: 0.15, type: 'triangle' },
    { t: 0.15, freq: 659, dur: 0.15, type: 'triangle' },
    { t: 0.3, freq: 784, dur: 0.15, type: 'triangle' },
    { t: 0.45, freq: 1047, dur: 0.7, type: 'triangle' },
    { t: 0.45, freq: 659, dur: 0.7, type: 'triangle', gain: 0.1 },
  ],
};

function tone(audio: AudioContext, at: number, n: Note): void {
  const osc = audio.createOscillator();
  const amp = audio.createGain();
  const start = at + n.t;
  const end = start + n.dur;
  osc.type = n.type ?? 'sine';
  osc.frequency.setValueAtTime(n.freq, start);
  if (n.to) osc.frequency.exponentialRampToValueAtTime(n.to, end);
  // Quick fade in and out: no clicks.
  amp.gain.setValueAtTime(0.0001, start);
  amp.gain.exponentialRampToValueAtTime(n.gain ?? 0.2, start + 0.01);
  amp.gain.exponentialRampToValueAtTime(0.0001, end);
  osc.connect(amp).connect(audio.destination);
  osc.start(start);
  osc.stop(end + 0.02);
}

/** For tests. */
export function resetSoundForTests(): void {
  ctx = null;
  state = { muted: readMuted(), unlocked: false };
}
