import type { MeView, RoomView } from '@sahra/shared';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { castVote, submitAnswer } from '../../lib/room-actions';
import { PlayerGame } from './PlayerGame';

vi.mock('../../lib/room-actions', () => ({
  submitAnswer: vi.fn(() => Promise.resolve({ ok: true, data: null })),
  castVote: vi.fn(() => Promise.resolve({ ok: true, data: null })),
  restartGame: vi.fn(() => Promise.resolve({ ok: true, data: null })),
}));

const player = (id: string, isVip = false) => ({
  id,
  nickname: id.toUpperCase(),
  color: 0,
  connected: true,
  isVip,
  score: 0,
});

function room(patch: Partial<RoomView>): RoomView {
  return {
    code: 'BCDF',
    phase: 'ANSWERING',
    players: [player('a', true), player('b'), player('c')],
    hostConnected: true,
    version: 5,
    theme: 'random',
    mode: 'PARTY',
    mafia: null,
    serverNow: Date.now(),
    deadline: Date.now() + 30_000,
    game: {
      round: 1,
      roundCount: 3,
      roundKind: 'PAIRS',
      multiplier: 1,
      answeredPlayerIds: [],
      matchup: null,
      matchupIndex: 0,
      matchupCount: 3,
      roundPoints: null,
      pack: { title: 'TEST', source: 'static' },
    },
    ...patch,
  };
}

const me = (patch: Partial<MeView>): MeView => ({
  playerId: 'a',
  mafia: null,
  prompts: [],
  voting: null,
  ...patch,
});

describe('PlayerGame: answering', () => {
  beforeEach(() => vi.clearAllMocks());

  const prompts = [
    { promptId: 'p1', text: 'الجار قبل ___', answer: null },
    { promptId: 'p2', text: 'اسم مسلسل شامي جديد: ___', answer: null },
  ];

  it('shows the first unanswered prompt and sends the trimmed answer', async () => {
    render(<PlayerGame room={room({})} me={me({ prompts })} meId="a" />);
    expect(screen.getByText('سؤال 1 من 2')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('جوابك'), { target: { value: '  الدار   طبعاً ' } });
    fireEvent.click(screen.getByRole('button', { name: /ابعت/ }));
    await waitFor(() => expect(submitAnswer).toHaveBeenCalledWith('p1', 'الدار طبعاً'));
  });

  it('Enter sends the answer; Shift+Enter is just a new line', async () => {
    render(<PlayerGame room={room({})} me={me({ prompts })} meId="a" />);
    const box = screen.getByLabelText('جوابك');
    fireEvent.change(box, { target: { value: 'الدار' } });
    fireEvent.keyDown(box, { key: 'Enter', shiftKey: true });
    expect(submitAnswer).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(submitAnswer).toHaveBeenCalledWith('p1', 'الدار'));
  });

  it('buzzes when it becomes your turn, not on every update', () => {
    const vibrate = vi.fn();
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
    const { rerender } = render(
      <PlayerGame room={room({ phase: 'ROUND_INTRO' })} me={me({ prompts })} meId="a" />,
    );
    expect(vibrate).not.toHaveBeenCalled();
    rerender(<PlayerGame room={room({})} me={me({ prompts })} meId="a" />);
    rerender(<PlayerGame room={room({ version: 6 })} me={me({ prompts })} meId="a" />);
    expect(vibrate).toHaveBeenCalledTimes(1);
  });

  it('keeps the text and asks for a nicer answer when the filter blocks it', async () => {
    vi.mocked(submitAnswer).mockResolvedValueOnce({
      ok: false,
      error: { code: 'ANSWER_BLOCKED', message: 'blocked' },
    });
    render(<PlayerGame room={room({})} me={me({ prompts })} meId="a" />);
    fireEvent.change(screen.getByLabelText('جوابك'), { target: { value: 'شي مو لطيف' } });
    fireEvent.click(screen.getByRole('button', { name: /ابعت/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('جرّب جواب ألطف');
    expect(screen.getByLabelText('جوابك')).toHaveValue('شي مو لطيف');
  });

  it('waits for its prompts instead of saying "all sent" when the room update arrives first', () => {
    render(<PlayerGame room={room({})} me={me({ prompts: [] })} meId="a" />);
    expect(screen.getByText('لحظة…')).toBeInTheDocument();
    expect(screen.queryByText(/بعتت كل أجوبتك/)).not.toBeInTheDocument();
  });

  it("won't send an empty answer", () => {
    render(<PlayerGame room={room({})} me={me({ prompts })} meId="a" />);
    fireEvent.click(screen.getByRole('button', { name: /ابعت/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('اكتب شي');
    expect(submitAnswer).not.toHaveBeenCalled();
  });

  it('moves to the second prompt once the first is answered, then says done', () => {
    const { rerender } = render(
      <PlayerGame
        room={room({})}
        me={me({ prompts: [{ ...prompts[0]!, answer: 'x' }, prompts[1]!] })}
        meId="a"
      />,
    );
    expect(screen.getByText('سؤال 2 من 2')).toBeInTheDocument();
    rerender(
      <PlayerGame
        room={room({})}
        me={me({ prompts: prompts.map((p) => ({ ...p, answer: 'x' })) })}
        meId="a"
      />,
    );
    expect(screen.getByText(/بعتت كل أجوبتك/)).toBeInTheDocument();
  });
});

describe('PlayerGame: voting', () => {
  beforeEach(() => vi.clearAllMocks());

  const matchup = {
    prompt: 'الجار قبل ___',
    answers: [
      { id: 'x1', text: 'الدار', reveal: null },
      { id: 'x2', text: 'الغاز', reveal: null },
    ],
    votedPlayerIds: [],
    voterCount: 1,
    result: null,
  };
  const votingRoom = room({ phase: 'VOTING', game: { ...room({}).game!, matchup } });

  it('a voter gets one button per answer and votes with a tap', async () => {
    render(
      <PlayerGame
        room={votingRoom}
        me={me({ voting: { canVote: true, myVote: null, myAnswerId: null } })}
        meId="a"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'الغاز' }));
    await waitFor(() => expect(castVote).toHaveBeenCalledWith('x2'));
  });

  it("an author can't vote on their own prompt", () => {
    render(
      <PlayerGame
        room={votingRoom}
        me={me({ voting: { canVote: false, myVote: null, myAnswerId: 'x1' } })}
        meId="a"
      />,
    );
    expect(screen.getByText('هاد سؤالك!')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'الدار' })).not.toBeInTheDocument();
  });

  it('in the final, your own answer is not on your ballot', () => {
    render(
      <PlayerGame
        room={votingRoom}
        me={me({ voting: { canVote: true, myVote: null, myAnswerId: 'x1' } })}
        meId="a"
      />,
    );
    expect(screen.queryByRole('button', { name: 'الدار' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'الغاز' })).toBeInTheDocument();
  });

  it('after voting it points you at the screen', () => {
    render(
      <PlayerGame
        room={votingRoom}
        me={me({ voting: { canVote: true, myVote: 'x2', myAnswerId: null } })}
        meId="a"
      />,
    );
    expect(screen.getByText(/صوّتت/)).toBeInTheDocument();
  });
});

describe('PlayerGame: مين الكذّاب', () => {
  beforeEach(() => vi.clearAllMocks());

  const liarGame = { ...room({}).game!, round: 2, roundKind: 'LIAR' as const, multiplier: 2 };
  const prompts = [{ promptId: 'q1', text: 'الأخطبوط عندو ___ قلوب', answer: null }];

  it('asks for a believable fake, and says so when it is the truth', async () => {
    vi.mocked(submitAnswer).mockResolvedValueOnce({
      ok: false,
      error: { code: 'ANSWER_IS_TRUE', message: 'true' },
    });
    render(<PlayerGame room={room({ game: liarGame })} me={me({ prompts })} meId="a" />);
    const box = screen.getByLabelText('جوابك');
    expect(box).toHaveAttribute('placeholder', expect.stringContaining('كذّاب'));
    fireEvent.change(box, { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: /ابعت/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('هاد الجواب الصح');
  });

  it('votes for what you believe is the truth', async () => {
    const matchup = {
      prompt: 'الأخطبوط عندو ___ قلوب',
      answers: [
        { id: 'm1', text: '3', reveal: null },
        { id: 'm2', text: '5', reveal: null },
        { id: 'm3', text: '8', reveal: null },
      ],
      votedPlayerIds: [],
      voterCount: 3,
      result: null,
    };
    render(
      <PlayerGame
        room={room({ phase: 'VOTING', game: { ...liarGame, matchup } })}
        me={me({ voting: { canVote: true, myVote: null, myAnswerId: 'm3' } })}
        meId="a"
      />,
    );
    expect(screen.getByText(/وين الجواب الصح/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '8' })).not.toBeInTheDocument(); // my own fake
    fireEvent.click(screen.getByRole('button', { name: '3' }));
    await waitFor(() => expect(castVote).toHaveBeenCalledWith('m1'));
  });

  it('at the reveal, adds up points from finding the truth and from fooling others', () => {
    const reveal = (
      kind: 'PLAYER' | 'TRUTH' | 'DECOY',
      authorIds: string[],
      voterIds: string[],
      points: number,
    ) => ({
      kind,
      authorIds,
      voterIds,
      points,
    });
    const matchup = {
      prompt: 'الأخطبوط عندو ___ قلوب',
      answers: [
        { id: 'm1', text: '3', reveal: reveal('TRUTH', [], ['a'], 400) },
        { id: 'm2', text: '5', reveal: reveal('PLAYER', ['a'], ['b'], 200) },
        { id: 'm3', text: '8', reveal: reveal('DECOY', [], ['c'], 0) },
      ],
      votedPlayerIds: ['a', 'b', 'c'],
      voterCount: 3,
      result: { winnerAnswerId: null, sweep: false, forfeit: false },
    };
    render(
      <PlayerGame
        room={room({ phase: 'MATCHUP_REVEAL', game: { ...liarGame, matchup } })}
        me={me({})}
        meId="a"
      />,
    );
    expect(screen.getByText('+600')).toBeInTheDocument();
  });
});
