import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { play, resetSoundForTests, setMuted, unlockAudio } from './sound';

/** Just enough of the Web Audio API to count the notes played. */
class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  state = 'suspended';
  currentTime = 0;
  destination = {};
  oscillators = 0;
  constructor() {
    FakeAudioContext.instances.push(this);
  }
  resume() {
    this.state = 'running';
    return Promise.resolve();
  }
  createOscillator() {
    this.oscillators++;
    const param = { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() };
    return {
      type: '',
      frequency: param,
      connect: (n: unknown) => n,
      start: vi.fn(),
      stop: vi.fn(),
    };
  }
  createGain() {
    const param = { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() };
    return { gain: param, connect: (n: unknown) => n };
  }
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('sound', () => {
  beforeEach(() => {
    localStorage.clear();
    FakeAudioContext.instances = [];
    resetSoundForTests();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('is silent (and harmless) before the page was clicked, or without Web Audio', () => {
    expect(() => play('win')).not.toThrow();
    unlockAudio(); // jsdom has no AudioContext
    expect(() => play('win')).not.toThrow();
  });

  it('plays notes once unlocked', async () => {
    vi.stubGlobal('AudioContext', FakeAudioContext);
    unlockAudio();
    await flush();
    play('start');
    expect(FakeAudioContext.instances[0]!.oscillators).toBe(3);
  });

  it('stays quiet when muted, and remembers it', async () => {
    vi.stubGlobal('AudioContext', FakeAudioContext);
    unlockAudio();
    await flush();
    setMuted(true);
    play('win');
    expect(FakeAudioContext.instances[0]!.oscillators).toBe(0);
    expect(localStorage.getItem('sahra:muted')).toBe('1');
  });
});
