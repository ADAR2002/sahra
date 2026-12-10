import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SpeechToggle } from '../components/SpeechToggle';
import { resetSoundForTests, setMuted, unlockAudio } from './sound';
import { pickArabicVoice, resetSpeechForTests, speak, spokenText, stopSpeaking } from './speech';

const v = (name: string, lang: string) => ({ name, lang }) as SpeechSynthesisVoice;

/** Just enough of speechSynthesis to see what was said. */
class FakeSynth extends EventTarget {
  said: { text: string; lang: string }[] = [];
  cancelled = 0;
  constructor(private voices: SpeechSynthesisVoice[]) {
    super();
  }
  getVoices() {
    return this.voices;
  }
  speak(u: { text: string; lang: string }) {
    this.said.push({ text: u.text, lang: u.lang });
  }
  cancel() {
    this.cancelled++;
  }
}

class FakeUtterance {
  voice: unknown = null;
  lang = '';
  rate = 1;
  constructor(public text: string) {}
}

class FakeAudioContext {
  state = 'suspended';
  resume() {
    this.state = 'running';
    return Promise.resolve();
  }
}

const flush = () => new Promise((r) => setTimeout(r, 0));

function install(voices: SpeechSynthesisVoice[]): FakeSynth {
  const synth = new FakeSynth(voices);
  vi.stubGlobal('speechSynthesis', synth);
  vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
  vi.stubGlobal('AudioContext', FakeAudioContext);
  return synth;
}

describe('speech', () => {
  beforeEach(() => {
    localStorage.clear();
    resetSoundForTests();
    resetSpeechForTests();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('prefers a Syrian voice, then a natural Arabic one, and never a non-Arabic one', () => {
    const en = v('Samantha', 'en-US');
    const eg = v('Microsoft Shakir', 'ar-EG');
    const natural = v('Microsoft Hamed Online (Natural)', 'ar-SA');
    const sy = v('Microsoft Laith Online (Natural)', 'ar-SY');
    expect(pickArabicVoice([en, eg, natural, sy])).toBe(sy);
    expect(pickArabicVoice([en, eg, natural])).toBe(natural);
    expect(pickArabicVoice([en, eg])).toBe(eg);
    expect(pickArabicVoice([en, v('Arabic', 'ar_JO')])?.lang).toBe('ar_JO');
    expect(pickArabicVoice([en])).toBeNull();
  });

  it('turns the blank into a pause and drops emoji', () => {
    expect(spokenText('أطيب أكلة ___ 🤥 بالعالم')).toBe('أطيب أكلة … بالعالم');
  });

  it('reads only once the screen was clicked, and not when muted', async () => {
    const synth = install([v('Laith', 'ar-SY')]);
    speak(['سؤال']);
    expect(synth.said).toEqual([]); // nobody clicked yet

    unlockAudio();
    await flush();
    speak(['معلومة عن سامر', 'سؤال ___']);
    expect(synth.said).toEqual([
      { text: 'معلومة عن سامر', lang: 'ar-SY' },
      { text: 'سؤال …', lang: 'ar-SY' },
    ]);

    setMuted(true);
    speak(['تاني']);
    expect(synth.said).toHaveLength(2);
    stopSpeaking();
    expect(synth.cancelled).toBeGreaterThan(0);
  });

  it('is harmless without the Web Speech API', () => {
    expect(() => speak(['سؤال'])).not.toThrow();
    expect(() => stopSpeaking()).not.toThrow();
  });

  it('never throws, even when the speech engine does', async () => {
    const synth = install([v('Laith', 'ar-SY')]);
    synth.speak = () => {
      throw new Error('engine hiccup');
    };
    unlockAudio();
    await flush();
    expect(() => speak(['سؤال'])).not.toThrow();
  });
});

describe('SpeechToggle', () => {
  beforeEach(() => {
    localStorage.clear();
    resetSoundForTests();
    resetSpeechForTests();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('hides itself on a device with no Arabic voice', () => {
    install([v('Samantha', 'en-US')]);
    const { container } = render(<SpeechToggle />);
    expect(container).toBeEmptyDOMElement();
  });

  it('switches off and on (remembered), saying hello when turned on', () => {
    const synth = install([v('Laith', 'ar-SY')]);
    render(<SpeechToggle />);
    const button = screen.getByRole('button', { name: /القراية شغّالة/ });
    expect(button).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(button);
    expect(screen.getByRole('button', { name: /القراية مسكّرة/ })).toBeInTheDocument();
    expect(localStorage.getItem('sahra:speech')).toBe('0');

    fireEvent.click(screen.getByRole('button'));
    expect(localStorage.getItem('sahra:speech')).toBe('1');
    expect(synth.said.at(-1)?.text).toBe('أهلين! رح إقرالكن الأسئلة');
  });
});
