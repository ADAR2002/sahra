import type { MeView, RoomView } from '@sahra/shared';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { castVote, pickCategory, submitAnswer, submitFact } from '../../lib/room-actions';
import { PlayerGame } from './PlayerGame';

vi.mock('../../lib/room-actions', () => ({
  submitAnswer: vi.fn(() => Promise.resolve({ ok: true, data: null })),
  castVote: vi.fn(() => Promise.resolve({ ok: true, data: null })),
  submitFact: vi.fn(() => Promise.resolve({ ok: true, data: null })),
  pickCategory: vi.fn(() => Promise.resolve({ ok: true, data: null })),
  restartGame: vi.fn(() => Promise.resolve({ ok: true, data: null })),
}));

const player = (id: string, isVip = false) => ({
  id,
  nickname: id.toUpperCase(),
  character: 0,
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
    screen: 'TV',
    version: 5,
    theme: 'random',
    mode: 'PARTY',
    liarSource: 'BUILTIN',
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
      groupFacts: false,
      categoryPicks: null,
    },
    ...patch,
  };
}

const me = (patch: Partial<MeView>): MeView => ({
  playerId: 'a',
  phase: 'ANSWERING',
  mafia: null,
  prompts: [],
  voting: null,
  ...patch,
});

describe('PlayerGame: answering', () => {
  beforeEach(() => vi.clearAllMocks());

  const prompts = [
    { promptId: 'p1', text: 'الجار قبل ___', answer: null, aboutPlayerId: null, category: null },
    {
      promptId: 'p2',
      text: 'اسم مسلسل شامي جديد: ___',
      answer: null,
      aboutPlayerId: null,
      category: null,
    },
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
    // The private view still dates from the round intro.
    render(<PlayerGame room={room({})} me={me({ phase: 'ROUND_INTRO', prompts: [] })} meId="a" />);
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
    aboutPlayerId: null,
    category: null,
    answers: [
      { id: 'x1', text: 'الدار', reveal: null },
      { id: 'x2', text: 'الغاز', reveal: null },
    ],
    votedPlayerIds: [],
    voterCount: 1,
    betting: false,
    result: null,
  };
  const votingRoom = room({ phase: 'VOTING', game: { ...room({}).game!, matchup } });

  it('a voter gets one button per answer and votes with a tap', async () => {
    render(
      <PlayerGame
        room={votingRoom}
        me={me({ voting: { canVote: true, myVote: null, myAnswerId: null, myBet: 0 } })}
        meId="a"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'الغاز' }));
    await waitFor(() => expect(castVote).toHaveBeenCalledWith('x2', 0));
  });

  it("an author can't vote on their own prompt", () => {
    render(
      <PlayerGame
        room={votingRoom}
        me={me({ voting: { canVote: false, myVote: null, myAnswerId: 'x1', myBet: 0 } })}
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
        me={me({ voting: { canVote: true, myVote: null, myAnswerId: 'x1', myBet: 0 } })}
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
        me={me({ voting: { canVote: true, myVote: 'x2', myAnswerId: null, myBet: 0 } })}
        meId="a"
      />,
    );
    expect(screen.getByText(/صوّتت/)).toBeInTheDocument();
  });
});

describe('PlayerGame: مين الكذّاب', () => {
  beforeEach(() => vi.clearAllMocks());

  const liarGame = { ...room({}).game!, round: 2, roundKind: 'LIAR' as const, multiplier: 2 };
  const prompts = [
    {
      promptId: 'q1',
      text: 'الأخطبوط عندو ___ قلوب',
      answer: null,
      aboutPlayerId: null,
      category: null,
    },
  ];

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
      aboutPlayerId: null,
      category: null,
      answers: [
        { id: 'm1', text: '3', reveal: null },
        { id: 'm2', text: '5', reveal: null },
        { id: 'm3', text: '8', reveal: null },
      ],
      votedPlayerIds: [],
      voterCount: 3,
      betting: false,
      result: null,
    };
    render(
      <PlayerGame
        room={room({ phase: 'VOTING', game: { ...liarGame, matchup } })}
        me={me({ voting: { canVote: true, myVote: null, myAnswerId: 'm3', myBet: 0 } })}
        meId="a"
      />,
    );
    expect(screen.getByText(/وين الجواب الصح/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '8' })).not.toBeInTheDocument(); // my own fake
    fireEvent.click(screen.getByRole('button', { name: '3' }));
    await waitFor(() => expect(castVote).toHaveBeenCalledWith('m1', 0));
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
      aboutPlayerId: null,
      category: null,
      answers: [
        { id: 'm1', text: '3', reveal: reveal('TRUTH', [], ['a'], 400) },
        { id: 'm2', text: '5', reveal: reveal('PLAYER', ['a'], ['b'], 200) },
        { id: 'm3', text: '8', reveal: reveal('DECOY', [], ['c'], 0) },
      ],
      votedPlayerIds: ['a', 'b', 'c'],
      voterCount: 3,
      betting: false,
      result: { winnerAnswerId: null, sweep: false, forfeit: false, bets: {} },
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

describe('PlayerGame: «عن الشلّة»', () => {
  beforeEach(() => vi.clearAllMocks());

  const writing = (answeredPlayerIds: string[] = []) =>
    room({
      phase: 'FACT_WRITING',
      mode: 'LIAR',
      liarSource: 'GROUP',
      game: {
        ...room({}).game!,
        round: 0,
        roundCount: 0,
        roundKind: 'LIAR',
        groupFacts: true,
        answeredPlayerIds,
      },
    });

  it('writes a fact: tap the word to hide, see the question, send it with a lie', async () => {
    render(<PlayerGame room={writing()} me={me({ phase: 'FACT_WRITING' })} meId="a" />);
    fireEvent.change(screen.getByPlaceholderText(/أكلت 12 صحن فول/), {
      target: { value: '  ركبت جمل  3 مرات ' },
    });
    fireEvent.click(screen.getByRole('button', { name: '3' }));
    expect(screen.getByText('هيك رح يشوفوها الباقيين:')).toBeInTheDocument();
    expect(screen.getByLabelText('فراغ')).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('مثلاً: 7'), { target: { value: ' 5 ' } });
    fireEvent.click(screen.getByRole('button', { name: /ابعت/ }));
    await waitFor(() => expect(submitFact).toHaveBeenCalledWith('ركبت جمل 3 مرات', '3', '5'));
  });

  it('explains a hidden part that is not in the sentence, and a "lie" that is the truth', () => {
    render(<PlayerGame room={writing()} me={me({ phase: 'FACT_WRITING' })} meId="a" />);
    fireEvent.change(screen.getByPlaceholderText(/أكلت 12 صحن فول/), {
      target: { value: 'بخاف من البسينات' },
    });
    fireEvent.change(screen.getByLabelText('الشي المخبّى'), { target: { value: 'الكلاب' } });
    expect(screen.getByText(/لازم يكون مكتوب بالجملة/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('الشي المخبّى'), { target: { value: 'البسينات' } });
    fireEvent.change(screen.getByPlaceholderText('مثلاً: 7'), { target: { value: 'البسينات' } });
    fireEvent.click(screen.getByRole('button', { name: /ابعت/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('هاد الجواب الصح');
    expect(submitFact).not.toHaveBeenCalled();
  });

  it('once written, waits for the others', () => {
    render(<PlayerGame room={writing(['a'])} me={me({ phase: 'FACT_WRITING' })} meId="a" />);
    expect(screen.getByText('تمام! وصلت معلومتك')).toBeInTheDocument();
  });

  it('says whose fact a question is, and has nothing to write for my own', () => {
    const answering = room({
      mode: 'LIAR',
      game: { ...room({}).game!, roundKind: 'LIAR', groupFacts: true },
    });
    const { rerender } = render(
      <PlayerGame
        room={answering}
        me={me({
          prompts: [
            {
              promptId: 'q',
              text: 'B ركب جمل ___ مرات',
              answer: null,
              aboutPlayerId: 'b',
              category: null,
            },
          ],
        })}
        meId="a"
      />,
    );
    expect(screen.getByText(/معلومة عن «B»/)).toBeInTheDocument();
    rerender(<PlayerGame room={answering} me={me({ prompts: [] })} meId="a" />);
    expect(screen.getByText('هالسؤال عنك!')).toBeInTheDocument();
  });

  it('sits out the vote on its own fact', () => {
    const voting = room({
      phase: 'VOTING',
      mode: 'LIAR',
      game: {
        ...room({}).game!,
        roundKind: 'LIAR',
        groupFacts: true,
        matchup: {
          prompt: 'A ركب جمل ___ مرات',
          aboutPlayerId: 'a',
          category: null,
          answers: [],
          votedPlayerIds: [],
          voterCount: 2,
          betting: false,
          result: null,
        },
      },
    });
    render(
      <PlayerGame
        room={voting}
        me={me({
          phase: 'VOTING',
          voting: { canVote: false, myVote: null, myAnswerId: 'x', myBet: 0 },
        })}
        meId="a"
      />,
    );
    expect(screen.getByText('هاد السؤال عنك!')).toBeInTheDocument();
  });
});

describe('PlayerGame: picking a category', () => {
  beforeEach(() => vi.clearAllMocks());

  const picking = (choiceOfA: 'FOOD' | null = null) =>
    room({
      phase: 'CATEGORY_PICK',
      mode: 'LIAR',
      game: {
        ...room({}).game!,
        roundKind: 'LIAR',
        categoryPicks: [
          { pickerId: 'a', options: ['ANIMALS', 'FOOD', 'WORLD'], choice: choiceOfA },
          { pickerId: 'b', options: ['BODY', 'FOOD', 'SCIENCE'], choice: null },
        ],
      },
    });

  it('my turn: three big buttons, and a tap picks', async () => {
    render(<PlayerGame room={picking()} me={me({ phase: 'CATEGORY_PICK' })} meId="a" />);
    expect(screen.getByText(/دورك/)).toBeInTheDocument();
    const buttons = screen.getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual([
      expect.stringContaining('حيوانات'),
      expect.stringContaining('أكل ونباتات'),
      expect.stringContaining('العالم'),
    ]);
    fireEvent.click(buttons[1]!);
    await waitFor(() => expect(pickCategory).toHaveBeenCalledWith('FOOD'));
  });

  it('after picking, or when it is not my turn: who we are waiting for', () => {
    const { rerender } = render(
      <PlayerGame room={picking('FOOD')} me={me({ phase: 'CATEGORY_PICK' })} meId="a" />,
    );
    expect(screen.getByText('اخترت: أكل ونباتات')).toBeInTheDocument();
    expect(screen.getByText(/ناطرين B/)).toBeInTheDocument();
    rerender(<PlayerGame room={picking()} me={me({ phase: 'CATEGORY_PICK' })} meId="c" />);
    expect(screen.getByText('عم يختاروا نوع الأسئلة')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows the category over the question', () => {
    const answering = room({ mode: 'LIAR', game: { ...room({}).game!, roundKind: 'LIAR' } });
    render(
      <PlayerGame
        room={answering}
        me={me({
          prompts: [
            {
              promptId: 'q',
              text: 'الأخطبوط عندو ___ قلوب',
              answer: null,
              aboutPlayerId: null,
              category: 'ANIMALS',
            },
          ],
        })}
        meId="a"
      />,
    );
    expect(screen.getByText('🦁 حيوانات')).toBeInTheDocument();
  });
});

describe('PlayerGame: betting on the last question', () => {
  beforeEach(() => vi.clearAllMocks());

  const matchup = {
    prompt: 'الأخطبوط عندو ___ قلوب',
    aboutPlayerId: null,
    category: null,
    answers: [
      { id: 'x1', text: '3', reveal: null },
      { id: 'x2', text: '2', reveal: null },
    ],
    votedPlayerIds: [],
    voterCount: 3,
    betting: true,
    result: null,
  };
  const betRoom = (score: number) => {
    const r = room({
      phase: 'VOTING',
      mode: 'LIAR',
      game: { ...room({}).game!, roundKind: 'LIAR', matchup },
    });
    return { ...r, players: r.players.map((p) => (p.id === 'a' ? { ...p, score } : p)) };
  };
  const voting = { canVote: true, myVote: null, myAnswerId: null, myBet: 0 };

  it('picks a bet, then votes with it; bets above my score are off', async () => {
    render(<PlayerGame room={betRoom(700)} me={me({ voting })} meId="a" />);
    expect(screen.getByRole('radio', { name: 'بلا رهان' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: /1000/ })).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: /600/ }));
    fireEvent.click(screen.getByRole('button', { name: '3' }));
    await waitFor(() => expect(castVote).toHaveBeenCalledWith('x1', 600));
  });

  it('no bets on other questions', () => {
    render(
      <PlayerGame
        room={{
          ...betRoom(700),
          game: { ...betRoom(700).game!, matchup: { ...matchup, betting: false } },
        }}
        me={me({ voting })}
        meId="a"
      />,
    );
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  });

  it('after voting it says what I bet; at the reveal, what I lost', () => {
    const { rerender } = render(
      <PlayerGame
        room={betRoom(700)}
        me={me({ voting: { ...voting, myVote: 'x2', myBet: 600 } })}
        meId="a"
      />,
    );
    expect(screen.getByText(/راهنت بـ 600/)).toBeInTheDocument();
    const revealed = {
      ...matchup,
      answers: [
        {
          id: 'x1',
          text: '3',
          reveal: { authorIds: [], kind: 'TRUTH' as const, voterIds: [], points: 0 },
        },
        {
          id: 'x2',
          text: '2',
          reveal: { authorIds: ['b'], kind: 'PLAYER' as const, voterIds: ['a'], points: 300 },
        },
      ],
      result: { winnerAnswerId: null, sweep: false, forfeit: false, bets: { a: -600 } },
    };
    rerender(
      <PlayerGame
        room={{
          ...betRoom(100),
          phase: 'MATCHUP_REVEAL',
          game: { ...betRoom(100).game!, matchup: revealed },
        }}
        me={me({})}
        meId="a"
      />,
    );
    expect(screen.getByText('−600')).toBeInTheDocument();
    expect(screen.getByText(/راحوا عليك/)).toBeInTheDocument();
  });
});

describe('PlayerGame: «سهرة بلا تلفزيون» (no host screen)', () => {
  beforeEach(() => vi.clearAllMocks());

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
  const liarGame = { ...room({}).game!, roundKind: 'LIAR' as const };
  const matchup = (revealed: boolean) => ({
    prompt: 'الأخطبوط عندو ___ قلوب',
    aboutPlayerId: null,
    category: 'ANIMALS' as const,
    answers: [
      { id: 'm1', text: '3', reveal: revealed ? reveal('TRUTH', [], ['a'], 200) : null },
      { id: 'm2', text: '5', reveal: revealed ? reveal('PLAYER', ['b'], ['c'], 100) : null },
    ],
    votedPlayerIds: ['a'],
    voterCount: 3,
    betting: false,
    result: revealed ? { winnerAnswerId: null, sweep: false, forfeit: false, bets: {} } : null,
  });
  const phones = (patch: Partial<RoomView>) =>
    room({ screen: 'PHONES', hostConnected: false, mode: 'LIAR', ...patch });

  it('after voting, the phone shows the answers and who has voted, not "look at the screen"', () => {
    render(
      <PlayerGame
        room={phones({ phase: 'VOTING', game: { ...liarGame, matchup: matchup(false) } })}
        me={me({
          phase: 'VOTING',
          voting: { canVote: true, myVote: 'm1', myAnswerId: null, myBet: 0 },
        })}
        meId="a"
      />,
    );
    expect(screen.queryByText(/اطّلع عالشاشة/)).not.toBeInTheDocument();
    expect(screen.getByText('صوّتت!', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('5')).toBeInTheDocument();
    expect(screen.getByText('صوّتوا 1/3', { exact: false })).toBeInTheDocument();
  });

  it('the reveal: the truth, whose lie it was, who fell for it, and my points', () => {
    render(
      <PlayerGame
        room={phones({ phase: 'MATCHUP_REVEAL', game: { ...liarGame, matchup: matchup(true) } })}
        me={me({})}
        meId="a"
      />,
    );
    expect(screen.getByText('✅ الجواب الصح')).toBeInTheDocument();
    expect(screen.getByText('🤥 B')).toBeInTheDocument();
    expect(screen.getByText('وقعوا فيها:')).toBeInTheDocument();
    expect(screen.getByText('🦁 حيوانات')).toBeInTheDocument();
    expect(screen.getAllByText('+200').length).toBeGreaterThan(0);
  });

  it('results: everyone’s standing, not just mine', () => {
    const scored = phones({
      phase: 'ROUND_RESULTS',
      players: [{ ...player('a', true), score: 300 }, { ...player('b'), score: 500 }, player('c')],
      game: { ...liarGame, roundPoints: { a: 300, b: 500, c: 0 } },
    });
    render(<PlayerGame room={scored} me={me({})} meId="a" />);
    const rows = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(rows[0]).toContain('B');
    expect(rows[1]).toContain('A');
    expect(rows[2]).toContain('C');
  });

  it('with a TV, the phone still points at the screen', () => {
    render(
      <PlayerGame
        room={room({
          phase: 'MATCHUP_REVEAL',
          mode: 'LIAR',
          game: { ...liarGame, matchup: matchup(true) },
        })}
        me={me({})}
        meId="a"
      />,
    );
    expect(screen.getByText('اطّلع عالشاشة')).toBeInTheDocument();
    expect(screen.queryByText('✅ الجواب الصح')).not.toBeInTheDocument();
  });
});
