import { CHARACTERS, type PlayerView, type RoomView } from '@sahra/shared';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pickCharacter } from '../lib/room-actions';
import { CharacterPicker } from './CharacterPicker';
import { CHARACTER_COLORS } from './PlayerAvatar';

vi.mock('../lib/room-actions', () => ({
  pickCharacter: vi.fn(() =>
    Promise.resolve({ ok: false, error: { code: 'CHARACTER_TAKEN', message: '' } }),
  ),
}));

const player = (id: string, character: number): PlayerView => ({
  id,
  nickname: id.toUpperCase(),
  character,
  connected: true,
  isVip: false,
  score: 0,
});

const room = { players: [player('a', 0), player('b', 3)] } as RoomView;

describe('CharacterPicker', () => {
  beforeEach(() => vi.clearAllMocks());

  it('has a colour for every character', () => {
    expect(CHARACTER_COLORS).toHaveLength(CHARACTERS.length);
  });

  it('shows who I am, and the grid on tap: taken ones are locked and name their owner', () => {
    render(<CharacterPicker room={room} meId="a" />);
    expect(screen.getByText(`إنت «${CHARACTERS[0]!.name}»`)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'غيّر شخصيتك 🎭' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(CHARACTERS.length);
    expect(screen.getByRole('button', { name: `${CHARACTERS[3]!.name} (مع B)` })).toBeDisabled();
    expect(screen.getByRole('button', { name: CHARACTERS[0]!.name })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('asks the server for a free one, and says so if someone beat me to it', async () => {
    render(<CharacterPicker room={room} meId="a" />);
    fireEvent.click(screen.getByRole('button', { name: 'غيّر شخصيتك 🎭' }));
    fireEvent.click(screen.getByRole('button', { name: CHARACTERS[5]!.name }));
    expect(pickCharacter).toHaveBeenCalledWith(5);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('أخد هالشخصية'));
  });
});
