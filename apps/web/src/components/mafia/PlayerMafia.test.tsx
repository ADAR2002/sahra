import {
  MAFIA_NOBODY,
  type MafiaMeView,
  type MafiaView,
  type MeView,
  type RoomView,
} from '@sahra/shared';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mafiaNight, mafiaReady, mafiaVote } from '../../lib/room-actions';
import { PlayerMafia } from './PlayerMafia';

vi.mock('../../lib/room-actions', () => {
  const ok = () => Promise.resolve({ ok: true, data: null });
  return {
    mafiaReady: vi.fn(ok),
    mafiaNight: vi.fn(ok),
    mafiaVote: vi.fn(ok),
    mafiaSkip: vi.fn(ok),
    restartGame: vi.fn(ok),
  };
});

const ids = ['a', 'b', 'c', 'd', 'e'];
const names: Record<string, string> = { a: 'سامي', b: 'ليلى', c: 'رامي', d: 'هبة', e: 'نور' };

function room(phase: RoomView['phase'], mafia: Partial<MafiaView> = {}): RoomView {
  return {
    code: 'BCDF',
    phase,
    players: ids.map((id, i) => ({
      id,
      nickname: names[id]!,
      character: i,
      connected: true,
      isVip: id === 'a',
      score: 0,
    })),
    hostConnected: true,
    screen: 'TV',
    version: 3,
    serverNow: Date.now(),
    deadline: Date.now() + 30_000,
    theme: 'random',
    mode: 'MAFIA',
    liarSource: 'BUILTIN',
    game: null,
    mafia: {
      night: 1,
      aliveIds: ids,
      revealedRoles: {},
      roleCounts: { MAFIA: 1, DOCTOR: 1, DETECTIVE: 1, VILLAGER: 2 },
      readyIds: [],
      dawn: null,
      votedIds: [],
      verdict: null,
      winner: null,
      ...mafia,
    },
  };
}

function me(mafia: Partial<MafiaMeView>): MeView {
  return {
    playerId: 'a',
    phase: 'MAFIA_NIGHT',
    prompts: [],
    voting: null,
    mafia: {
      role: 'VILLAGER',
      alive: true,
      partnerIds: [],
      ready: false,
      night: null,
      checks: [],
      vote: null,
      ...mafia,
    },
  };
}

describe('PlayerMafia', () => {
  beforeEach(() => vi.clearAllMocks());

  it('the role stays hidden until the card is held, and hides again on release', () => {
    render(
      <PlayerMafia
        room={room('MAFIA_ROLES')}
        me={me({ role: 'MAFIA', partnerIds: ['d'] })}
        meId="a"
      />,
    );
    const card = screen.getByRole('button', { name: 'اضغط مطوّل لتشوف دورك' });
    expect(screen.queryByText('مافيا')).not.toBeInTheDocument();
    fireEvent.pointerDown(card);
    expect(screen.getByText('مافيا')).toBeInTheDocument();
    expect(screen.getByText(/معك بالمافيا: هبة/)).toBeInTheDocument();
    fireEvent.pointerUp(card);
    expect(screen.queryByText('مافيا')).not.toBeInTheDocument();
  });

  it('"I\'ve seen it" tells the server once', async () => {
    const { rerender } = render(<PlayerMafia room={room('MAFIA_ROLES')} me={me({})} meId="a" />);
    fireEvent.click(screen.getByRole('button', { name: /شفت دوري/ }));
    await waitFor(() => expect(mafiaReady).toHaveBeenCalledTimes(1));
    rerender(<PlayerMafia room={room('MAFIA_ROLES')} me={me({ ready: true })} meId="a" />);
    expect(screen.getByText(/ناطرين الباقيين/)).toBeInTheDocument();
  });

  it('the night shows the role’s question and its allowed targets', async () => {
    render(
      <PlayerMafia
        room={room('MAFIA_NIGHT')}
        me={me({
          role: 'DOCTOR',
          night: { action: 'SAVE', targetIds: ['a', 'c'], myPick: null, partnerPicks: {} },
        })}
        meId="a"
      />,
    );
    expect(screen.getByText(/مين بدك تحمي/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /ليلى/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /رامي/ }));
    await waitFor(() => expect(mafiaNight).toHaveBeenCalledWith('c'));
  });

  it('the mafia see each other’s pick and may still change theirs', () => {
    render(
      <PlayerMafia
        room={room('MAFIA_NIGHT')}
        me={me({
          role: 'MAFIA',
          partnerIds: ['d'],
          night: { action: 'KILL', targetIds: ['b', 'c'], myPick: 'b', partnerPicks: { d: 'c' } },
        })}
        meId="a"
      />,
    );
    expect(screen.getByRole('button', { name: /ليلى/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /رامي/ })).toHaveTextContent('هبة اختار هيك');
    expect(screen.getByText(/لازم تتفقوا/)).toBeInTheDocument();
  });

  it('the detective reads the answer right after asking', () => {
    render(
      <PlayerMafia
        room={room('MAFIA_NIGHT')}
        me={me({
          role: 'DETECTIVE',
          night: { action: 'CHECK', targetIds: ['b', 'c'], myPick: 'c', partnerPicks: {} },
          checks: [{ targetId: 'c', isMafia: true }],
        })}
        meId="a"
      />,
    );
    expect(screen.getByText('رامي من المافيا!')).toBeInTheDocument();
  });

  it('votes for a player or for nobody', async () => {
    render(
      <PlayerMafia
        room={room('MAFIA_VOTE')}
        me={me({ vote: { targetIds: ['b', 'c', MAFIA_NOBODY], myVote: null } })}
        meId="a"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /ما حدا/ }));
    await waitFor(() => expect(mafiaVote).toHaveBeenCalledWith(MAFIA_NOBODY));
  });

  it('the dead watch in silence', () => {
    render(<PlayerMafia room={room('MAFIA_VOTE')} me={me({ alive: false })} meId="a" />);
    expect(screen.getByText('إنت برّا اللعبة')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /ما حدا/ })).not.toBeInTheDocument();
  });

  it('the end says whether your side won', () => {
    render(
      <PlayerMafia
        room={room('GAME_OVER', { winner: 'TOWN' })}
        me={me({ role: 'DOCTOR' })}
        meId="a"
      />,
    );
    expect(screen.getByText('ربحنا!')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /نلعب كمان/ })).toBeInTheDocument();
  });
});
