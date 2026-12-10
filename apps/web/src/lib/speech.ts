import { useSyncExternalStore } from 'react';
import { isMuted, soundIsOn, useSoundState } from './sound';

/**
 * The host screen reads questions aloud with the browser's own speech
 * (Web Speech API): free, no audio files, no server. It only offers itself
 * when the device has an Arabic voice: Arabic read by an English voice is
 * worse than silence. It obeys the 🔊 switch, and has its own on/off.
 */
const SPEECH_KEY = 'sahra:speech';
const BLANK = '___';

interface SpeechState {
  /** The device can read Arabic. */
  supported: boolean;
  /** The players want it (remembered). */
  enabled: boolean;
}

let voice: SpeechSynthesisVoice | null = null;
let watching = false;
let state: SpeechState = { supported: false, enabled: readEnabled() };
const listeners = new Set<() => void>();

function setState(patch: Partial<SpeechState>): void {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function readEnabled(): boolean {
  try {
    return localStorage.getItem(SPEECH_KEY) !== '0';
  } catch {
    return true;
  }
}

function synth(): SpeechSynthesis | undefined {
  return (globalThis as { speechSynthesis?: SpeechSynthesis }).speechSynthesis;
}

/** Syrian first, then any natural-sounding Arabic, then any Arabic. Null: none. */
export function pickArabicVoice(
  voices: readonly SpeechSynthesisVoice[],
): SpeechSynthesisVoice | null {
  const lang = (v: SpeechSynthesisVoice) => v.lang.toLowerCase().replace('_', '-');
  const arabic = voices.filter((v) => lang(v) === 'ar' || lang(v).startsWith('ar-'));
  return (
    arabic.find((v) => lang(v) === 'ar-sy') ??
    arabic.find((v) => /natural|online|google/i.test(v.name)) ??
    arabic[0] ??
    null
  );
}

/** Browsers load voices lazily (and Chrome announces them later): keep looking. */
function watchVoices(): void {
  const s = synth();
  if (watching || !s) return;
  watching = true;
  const refresh = () => {
    voice = pickArabicVoice(s.getVoices());
    setState({ supported: voice !== null });
  };
  refresh();
  s.addEventListener('voiceschanged', refresh);
}

export function setSpeechEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SPEECH_KEY, enabled ? '1' : '0');
  } catch {
    // Private mode: the choice just isn't remembered.
  }
  if (!enabled) stopSpeaking();
  setState({ enabled });
}

export function useSpeechState(): SpeechState & { soundOn: boolean } {
  const s = useSyncExternalStore(
    (l) => {
      watchVoices();
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
  const sound = useSoundState();
  return { ...s, soundOn: sound.unlocked && !sound.muted };
}

/**
 * What a line sounds like: the blank becomes a pause, and emoji go
 * (a voice would read "🤥" as "face with a long nose").
 */
export function spokenText(text: string): string {
  return text
    .replaceAll(BLANK, '…')
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Reads the lines in order, cutting off anything still being read. */
export function speak(lines: readonly string[], { evenIfLocked = false } = {}): void {
  const s = synth();
  watchVoices();
  if (!s || !voice || !state.enabled) return;
  // A click handler may speak before the audio unlock settles; nothing else may.
  if (evenIfLocked ? isMuted() : !soundIsOn()) return;
  try {
    s.cancel();
    for (const line of lines) {
      const text = spokenText(line);
      if (!text) continue;
      const u = new SpeechSynthesisUtterance(text);
      u.voice = voice;
      u.lang = voice.lang;
      u.rate = 0.95;
      s.speak(u);
    }
  } catch {
    // A quirky speech engine must never take the game screen down with it.
  }
}

export function stopSpeaking(): void {
  synth()?.cancel();
}

/** For tests. */
export function resetSpeechForTests(): void {
  voice = null;
  watching = false;
  state = { supported: false, enabled: readEnabled() };
}
