import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetSoundForTests, unlockAudio } from '../lib/sound';
import { SoundToggle } from './SoundToggle';

class FakeAudioContext {
  state = 'suspended';
  resume() {
    this.state = 'running';
    return Promise.resolve();
  }
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('SoundToggle', () => {
  beforeEach(() => {
    localStorage.clear();
    resetSoundForTests();
    vi.stubGlobal('AudioContext', FakeAudioContext);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('the first press turns sound on, even though the page unlocked audio on pointerdown', async () => {
    render(<SoundToggle />);
    const button = screen.getByRole('button', { name: /شغّل الصوت/ });

    fireEvent.pointerDown(button);
    unlockAudio(); // what HostPage's window listener does on the same pointerdown
    await flush();
    fireEvent.click(button);
    await flush();

    expect(screen.getByRole('button', { name: /الصوت شغّال/ })).toBeInTheDocument();
    expect(localStorage.getItem('sahra:muted')).toBe('0');
  });

  it('then mutes and unmutes, by mouse or keyboard', async () => {
    render(<SoundToggle />);
    fireEvent.click(screen.getByRole('button')); // keyboard-style: no pointerdown
    await flush();
    expect(screen.getByRole('button', { name: /الصوت شغّال/ })).toBeInTheDocument();

    fireEvent.pointerDown(screen.getByRole('button'));
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByRole('button', { name: /الصوت مسكّر/ })).toBeInTheDocument();
    expect(localStorage.getItem('sahra:muted')).toBe('1');
  });
});
