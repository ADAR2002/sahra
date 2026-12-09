import { ANSWER_MAX_LENGTH, type MeView, type RoomPhase, type RoomView } from '@sahra/shared';
import { afterAll, afterEach, assert, beforeAll, describe, expect, it } from 'vitest';
import { startServer, TestClient, type TestServer } from './helpers.js';

/**
 * Whole games over real sockets + Redis + timers, sped up with GAME_TIME_SCALE.
 * The rules are unit-tested in src/game/flow.test.ts; this proves the wiring:
 * timers fire, private views reach the right phone, nothing leaks, restarts recover.
 */

const FAST = 0.02; // answering 60s → 1.2s, reveal 6s → 120ms

describe('a full game (integration)', () => {
  let server: TestServer;
  let clients: TestClient[] = [];

  beforeAll(async () => {
    server = await startServer({ timeScale: FAST });
  });
  afterEach(() => {
    clients.forEach((c) => c.disconnect());
    clients = [];
  });
  afterAll(async () => {
    await server.close();
  });

  async function connect(url = server.url): Promise<TestClient> {
    const client = await TestClient.connect(url);
    clients.push(client);
    return client;
  }

  async function setup(names: string[], url = server.url) {
    const host = await connect(url);
    const created = await host.send('room:create', {});
    assert(created.ok);
    const code = created.data.room.code;
    const phones = [];
    for (const nickname of names) {
      const phone = await connect(url);
      const joined = await phone.send('room:join', { roomCode: code, nickname });
      assert(joined.ok);
      phones.push({ phone, ...joined.data });
    }
    return { host, code, hostToken: created.data.hostToken, phones };
  }

  /** A bot phone: answers every prompt it is given and votes for the first answer it may. */
  function autoplay(phone: TestClient) {
    const done = new Set<string>();
    const act = (me: MeView) => {
      for (const p of me.prompts) {
        if (p.answer !== null || done.has(p.promptId)) continue;
        done.add(p.promptId);
        void phone.send('answer:submit', { promptId: p.promptId, text: `جواب ${p.promptId}` });
      }
      const matchup = phone.room?.game?.matchup;
      if (me.voting?.canVote && me.voting.myVote === null && matchup) {
        const pick = matchup.answers.find((a) => a.text !== null && a.id !== me.voting!.myAnswerId);
        const key = `vote:${phone.room!.game!.round}:${phone.room!.game!.matchupIndex}`;
        if (pick && !done.has(key)) {
          done.add(key);
          void phone.send('vote:cast', { answerId: pick.id });
        }
      }
    };
    phone.socket.on('me:state', act);
    if (phone.me) act(phone.me); // it may already be holding prompts
  }

  it('4 bots play all 3 rounds to GAME_OVER, then play again', async () => {
    const { host, phones } = await setup(['سامي', 'لينا', 'رامي', 'هبة']);
    phones.forEach(({ phone }) => autoplay(phone));

    expect((await host.send('game:start', {})).ok).toBe(true);
    const final = await host.waitForRoom((r) => r.phase === 'GAME_OVER', 15_000);

    // Went through every phase of every round, in order.
    const seen = host.history.map((r) => `${r.game?.round ?? 0}:${r.phase}`);
    const unique = seen.filter((s, i) => s !== seen[i - 1]);
    for (const round of [1, 2, 3]) {
      for (const phase of [
        'ROUND_INTRO',
        'ANSWERING',
        'VOTING',
        'MATCHUP_REVEAL',
        'ROUND_RESULTS',
      ]) {
        expect(unique).toContain(`${round}:${phase as RoomPhase}`);
      }
    }
    expect(final.deadline).toBeNull();
    expect(final.players.reduce((sum, p) => sum + p.score, 0)).toBeGreaterThan(0);

    // Every phone ends on the very same snapshot as the screen.
    for (const { phone } of phones) {
      await phone.waitForRoom((r) => r.version === final.version);
    }

    // Play again: VIP (first joiner) sends everyone back to the lobby with scores reset.
    expect((await phones[1]!.phone.send('game:restart', {})).ok).toBe(false); // not VIP
    expect((await phones[0]!.phone.send('game:restart', {})).ok).toBe(true);
    const lobby = await host.waitForRoom((r) => r.phase === 'LOBBY');
    expect(lobby.game).toBeNull();
    expect(lobby.players.map((p) => p.score)).toEqual([0, 0, 0, 0]);
  });

  it('«مين الكذّاب؟» mode: 3 bots play three trivia rounds (3, 3, 1 questions) to GAME_OVER', async () => {
    const { host, phones } = await setup(['سامي', 'لينا', 'رامي']);
    const questionsPerRound = new Map<number, number>();
    phones[0]!.phone.socket.on('me:state', (me: MeView) => {
      const game = phones[0]!.phone.room?.game;
      if (game && me.prompts.length > 0) questionsPerRound.set(game.round, me.prompts.length);
    });
    phones.forEach(({ phone }) => autoplay(phone));

    // The VIP picks the mode; everyone's lobby follows.
    expect((await phones[0]!.phone.send('room:mode', { mode: 'LIAR' })).ok).toBe(true);
    await host.waitForRoom((r) => r.mode === 'LIAR');
    expect((await host.send('game:start', {})).ok).toBe(true);
    const final = await host.waitForRoom((r) => r.phase === 'GAME_OVER', 15_000);

    const games = host.history.flatMap((r) => (r.game ? [r.game] : []));
    expect(new Set(games.map((g) => g.roundKind))).toEqual(new Set(['LIAR']));
    expect(new Set(games.map((g) => `${g.round}×${g.multiplier}/${g.roundCount}`))).toEqual(
      new Set(['1×1/3', '2×2/3', '3×3/3']),
    );
    expect([...questionsPerRound.entries()].sort()).toEqual([
      [1, 3],
      [2, 3],
      [3, 1],
    ]);
    expect(final.players.reduce((sum, p) => sum + p.score, 0)).toBeGreaterThan(0);
  });

  it('«مين الكذّاب؟»: players take turns picking categories, and get questions from them', async () => {
    const { host, phones } = await setup(['سامي', 'لينا', 'رامي']);
    const picked: string[] = [];
    for (const { phone, playerId } of phones) {
      autoplay(phone);
      phone.socket.on('room:state', (room: RoomView) => {
        const mine = room.game?.categoryPicks?.find((p) => p.pickerId === playerId && !p.choice);
        if (room.phase !== 'CATEGORY_PICK' || !mine) return;
        const category = mine.options.at(-1)!;
        // Updates can arrive before our pick lands: only count the one the server took.
        void phone.send('category:pick', { category }).then((res) => {
          if (res.ok) picked.push(category);
        });
      });
    }
    assert((await phones[0]!.phone.send('room:mode', { mode: 'LIAR' })).ok);
    await host.waitForRoom((r) => r.mode === 'LIAR');
    assert((await host.send('game:start', {})).ok);

    // Somebody whose turn it isn't can't pick.
    const picking = await host.waitForRoom((r) => r.phase === 'CATEGORY_PICK');
    const idle = phones.find(
      (p) => !picking.game!.categoryPicks!.some((c) => c.pickerId === p.playerId),
    );
    if (idle) {
      const res = await idle.phone.send('category:pick', { category: 'FOOD' });
      expect(res.ok || res.error.code).toMatch(/NOT_ALLOWED|WRONG_PHASE/);
    }

    await host.waitForRoom((r) => r.phase === 'GAME_OVER', 20_000);
    const pickers = host.history
      .filter((r) => r.phase === 'CATEGORY_PICK')
      .flatMap((r) => r.game!.categoryPicks!.map((p) => `${r.game!.round}:${p.pickerId}`));
    // 3 + 3 + 1 picks, everyone at least twice.
    const perRound = new Set(pickers);
    expect(perRound.size).toBe(7);
    // The questions came out in the picked categories, in order.
    const asked: string[] = [];
    let last = '';
    for (const r of host.history) {
      const m = r.game?.matchup;
      const key = `${r.game?.round}:${r.game?.matchupIndex}`;
      if (m && key !== last) {
        asked.push(m.category!);
        last = key;
      }
    }
    expect(asked.sort()).toEqual([...picked].sort());
  });

  it('«مين الكذّاب؟»: a bet on the last question goes over the socket and is settled at the reveal', async () => {
    const { host, phones } = await setup(['سامي', 'لينا', 'رامي']);
    phones.slice(1).forEach(({ phone }) => autoplay(phone));
    const { phone: gambler, playerId } = phones[0]!;
    const acks: string[] = [];
    let myBet = 0;
    const done = new Set<string>();
    gambler.socket.on('me:state', (me: MeView) => {
      for (const p of me.prompts) {
        if (p.answer !== null || done.has(p.promptId)) continue;
        done.add(p.promptId);
        void gambler.send('answer:submit', { promptId: p.promptId, text: `كذبة ${p.promptId}` });
      }
      const room = gambler.room;
      const matchup = room?.game?.matchup;
      const key = `vote:${room?.game?.round}:${room?.game?.matchupIndex}`;
      if (!me.voting?.canVote || me.voting.myVote !== null || !matchup || done.has(key)) return;
      done.add(key);
      const pick = matchup.answers.find((a) => a.text !== null && a.id !== me.voting!.myAnswerId)!;
      if (!matchup.betting) {
        void gambler.send('vote:cast', { answerId: pick.id });
        return;
      }
      // The last question: a bet above my score is refused, then the biggest I can afford goes in.
      const score = room.players.find((p) => p.id === playerId)!.score;
      void (async () => {
        const tooMuch = await gambler.send('vote:cast', { answerId: pick.id, bet: 1_000_000 });
        acks.push(tooMuch.ok ? 'ok' : tooMuch.error.code);
        myBet = [1000, 600, 300].find((b) => b <= score) ?? 0;
        const res = await gambler.send('vote:cast', { answerId: pick.id, bet: myBet });
        acks.push(res.ok ? 'ok' : res.error.code);
      })();
    });

    assert((await gambler.send('room:mode', { mode: 'LIAR' })).ok);
    await host.waitForRoom((r) => r.mode === 'LIAR');
    assert((await host.send('game:start', {})).ok);
    await host.waitForRoom((r) => r.phase === 'GAME_OVER', 20_000);

    expect(acks).toEqual(['NOT_ALLOWED', 'ok']);
    const lastReveal = host.history.filter((r) => r.phase === 'MATCHUP_REVEAL').at(-1)!;
    const settled = lastReveal.game!.matchup!.result!.bets;
    if (myBet > 0) expect(Math.abs(settled[playerId]!)).toBe(myBet);
    else expect(settled).toEqual({});
  });

  it('«سهرة بلا تلفزيون»: a phone opens the room, runs it as VIP, and a whole game plays with no host screen', async () => {
    const creator = await connect();
    const created = await creator.send('room:create-phones', { nickname: 'سامي' });
    assert(created.ok);
    const { room, playerId: vipId } = created.data;
    expect(room.screen).toBe('PHONES');
    expect(room.players.map((p) => p.isVip)).toEqual([true]);

    const others = [];
    for (const nickname of ['لينا', 'رامي', 'هبة']) {
      const phone = await connect();
      const joined = await phone.send('room:join', { roomCode: room.code, nickname });
      assert(joined.ok);
      others.push({ phone, ...joined.data });
    }
    // The VIP runs the lobby: no Mafia without a screen, kicks whoever, picks the game.
    const mafia = await creator.send('room:mode', { mode: 'MAFIA' });
    expect(mafia.ok || mafia.error.code).toBe('NOT_ALLOWED');
    assert((await creator.send('room:kick', { playerId: others[2]!.playerId })).ok);
    const notVip = await others[0]!.phone.send('room:kick', { playerId: vipId });
    expect(notVip.ok || notVip.error.code).toBe('NOT_ALLOWED');
    assert((await creator.send('room:mode', { mode: 'LIAR' })).ok);

    [creator, others[0]!.phone, others[1]!.phone].forEach((p) => autoplay(p));
    assert((await creator.send('game:start', {})).ok);
    const final = await creator.waitForRoom((r) => r.phase === 'GAME_OVER', 20_000);
    expect(final.hostConnected).toBe(false);
    expect(final.players).toHaveLength(3);
    // Every phone saw the reveals (they'd have been on the TV).
    expect(
      creator.history.some((r) => r.phase === 'MATCHUP_REVEAL' && r.game?.matchup?.result),
    ).toBe(true);
  });

  it('«عن الشلّة»: 3 bots write a fact each, then bluff on each other’s facts to GAME_OVER', async () => {
    const { host, phones } = await setup(['سامي', 'لينا', 'رامي']);
    assert((await phones[0]!.phone.send('room:mode', { mode: 'LIAR' })).ok);
    assert((await phones[0]!.phone.send('room:liar-source', { source: 'GROUP' })).ok);
    await host.waitForRoom((r) => r.liarSource === 'GROUP');
    assert((await host.send('game:start', {})).ok);
    await host.waitForRoom((r) => r.phase === 'FACT_WRITING');

    // The word filter covers every part of a fact; a bad one is refused before the rules see it.
    const [first, ...others] = phones.map(({ phone }) => phone);
    const blocked = await first!.send('fact:submit', {
      text: 'أنا عندي 3 قطط',
      hidden: '3',
      fake: 'يا شرموطة',
    });
    expect(blocked.ok || blocked.error.code).toBe('ANSWER_BLOCKED');
    const unclear = await first!.send('fact:submit', {
      text: 'عندي 3 قطط',
      hidden: '4',
      fake: '5',
    });
    expect(unclear.ok || unclear.error.code).toBe('FACT_INVALID');

    phones.forEach(({ phone }) => autoplay(phone));
    for (const [i, phone] of [first!, ...others].entries()) {
      const res = await phone.send('fact:submit', {
        text: `ركبت ${i + 2} جمال بالصحرا`,
        hidden: `${i + 2}`,
        fake: `${i + 10}`,
      });
      expect(res.ok).toBe(true);
    }
    const final = await host.waitForRoom((r) => r.phase === 'GAME_OVER', 15_000);

    const matchups = host.history.flatMap((r) => (r.game?.matchup ? [r.game.matchup] : []));
    const about = new Set(matchups.map((m) => m.aboutPlayerId));
    expect(about).toEqual(new Set(phones.map((p) => p.playerId)));
    expect(new Set(matchups.map((m) => m.prompt))).toEqual(new Set(['ركبت ___ جمال بالصحرا']));
    // Each fact got 2 voters (the owner sits it out).
    expect(new Set(matchups.map((m) => m.voterCount))).toEqual(new Set([2]));
    const games = host.history.flatMap((r) => (r.game && r.game.round > 0 ? [r.game] : []));
    expect(new Set(games.map((g) => `${g.round}×${g.multiplier}/${g.roundCount}`))).toEqual(
      new Set(['1×1/3', '2×2/3', '3×3/3']),
    );
    expect(final.players.reduce((sum, p) => sum + p.score, 0)).toBeGreaterThan(0);
  });

  it('keeps secrets: prompts go only to their two players, authors hidden until the reveal', async () => {
    const { host, phones } = await setup(['a', 'b', 'c', 'd']);
    await host.send('game:start', {});

    // Each phone privately gets exactly its 2 prompts; each prompt goes to exactly 2 phones.
    const mine = await Promise.all(
      phones.map(({ phone }) => phone.waitForMe((me) => me.prompts.length > 0)),
    );
    const owners = new Map<string, number>();
    for (const me of mine) {
      expect(me.prompts).toHaveLength(2);
      for (const p of me.prompts) owners.set(p.promptId, (owners.get(p.promptId) ?? 0) + 1);
    }
    expect([...owners.values()]).toEqual([2, 2, 2, 2]);

    // The shared snapshot never carries prompts during answering…
    expect(JSON.stringify(host.room)).not.toContain(mine[0]!.prompts[0]!.text);

    phones.forEach(({ phone }) => autoplay(phone));
    await host.waitForRoom((r) => r.phase === 'ROUND_RESULTS', 10_000);

    // …and no voting snapshot (sent to everyone) ever said who wrote what.
    const voting = host.history.filter((r) => r.phase === 'VOTING');
    expect(voting.length).toBeGreaterThan(0);
    for (const snapshot of voting) {
      expect(snapshot.game!.matchup!.answers.every((a) => a.reveal === null)).toBe(true);
      expect(JSON.stringify(snapshot)).not.toContain('authorId');
    }
    const reveals = host.history.filter((r) => r.phase === 'MATCHUP_REVEAL');
    expect(reveals.some((r) => r.game!.matchup!.answers.every((a) => a.reveal !== null))).toBe(
      true,
    );
  });

  it('rejects bad answers and intents from the wrong people or at the wrong time', async () => {
    const { host, phones } = await setup(['a', 'b', 'c']);
    const [first] = phones;

    const early = await first!.phone.send('answer:submit', { promptId: 'x', text: 'hi' });
    expect(early).toMatchObject({ ok: false, error: { code: 'WRONG_PHASE' } });

    await host.send('game:start', {});
    const me = await first!.phone.waitForMe((m) => m.prompts.length > 0, 5_000);
    const promptId = me.prompts[0]!.promptId;

    const tooLong = 'ب'.repeat(ANSWER_MAX_LENGTH + 1);
    for (const text of ['   ', tooLong]) {
      const res = await first!.phone.send('answer:submit', { promptId, text });
      expect(res).toMatchObject({ ok: false, error: { code: 'VALIDATION_ERROR' } });
    }
    const fromHost = await host.send('answer:submit', { promptId, text: 'host!' });
    expect(fromHost).toMatchObject({ ok: false, error: { code: 'NOT_ALLOWED' } });

    expect(
      (await first!.phone.send('answer:submit', { promptId, text: '  هلا   والله ' })).ok,
    ).toBe(true);
    const after = await first!.phone.waitForMe((m) => m.prompts[0]!.answer !== null);
    expect(after.prompts[0]!.answer).toBe('هلا والله'); // trimmed + collapsed
    const again = await first!.phone.send('answer:submit', { promptId, text: 'تاني' });
    expect(again).toMatchObject({ ok: false, error: { code: 'ALREADY_SUBMITTED' } });
  });

  it('a server restart mid-round loses nothing: the new instance re-arms the timer', async () => {
    // Instance A, slow enough that we can restart it in the middle of answering.
    const a = await startServer({ timeScale: 0.05 }); // answering = 3s
    const { code, hostToken, phones } = await setup(['a', 'b', 'c'], a.url);
    const hostA = clients[0]!;
    await hostA.send('game:start', {});
    const first = phones[0]!;
    const me = await first.phone.waitForMe((m) => m.prompts.length > 0, 5_000);
    await first.phone.send('answer:submit', { promptId: me.prompts[0]!.promptId, text: 'محفوظ' });
    const answering = await hostA.waitForRoom(
      (r) => r.phase === 'ANSWERING' && r.game!.answeredPlayerIds.length === 0,
    );
    expect(answering.deadline).not.toBeNull();

    await a.close(); // timers die with it; the deadline lives on in Redis

    const b = await startServer({ timeScale: 0.05, prefix: a.prefix });
    try {
      const hostB = await connect(b.url);
      const rejoined = await hostB.send('host:rejoin', { roomCode: code, hostToken });
      assert(rejoined.ok);
      expect(rejoined.data.phase).toBe('ANSWERING');
      expect(rejoined.data.deadline).toBe(answering.deadline); // same deadline, not restarted

      // Nobody else does anything: B's re-armed timer must end answering on its own.
      const moved = await hostB.waitForRoom((r) => r.phase !== 'ANSWERING', 6_000);
      expect(moved.game!.round).toBe(1);
      // The answer sent to A survived: its prompt is a forfeit win for "a".
      const revealed = await hostB.waitForRoom((r) => r.phase === 'MATCHUP_REVEAL', 6_000);
      expect(revealed.game!.matchup!.answers.some((x) => x.text === 'محفوظ')).toBe(true);
    } finally {
      await b.close();
    }
  });
});
