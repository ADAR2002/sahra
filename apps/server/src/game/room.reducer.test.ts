import { MAX_PLAYERS } from '@sahra/shared';
import { describe, expect, it } from 'vitest';
import { createRoom, reduce, type ReduceResult } from './room.reducer.js';
import type { RoomEvent, RoomState } from './room.state.js';
import { toRoomView } from './room.view.js';
import { startEvent } from '../../test/game-fixtures.js';

// ── test helpers ───────────────────────────────────────────────────────────
// The reducer is pure, so tests are just: build a state, apply events, assert.
// No sockets, no Redis, no mocks.

const ctx = { now: 1_000 };
const HOST = { role: 'host' } as const;
const asPlayer = (playerId: string) => ({ role: 'player', playerId }) as const;

function newRoom(): RoomState {
  return createRoom({ code: 'BCDF', hostTokenHash: 'host-hash', hostSocketId: 'host-sock' }, ctx);
}

function apply(state: RoomState, ...events: RoomEvent[]): RoomState {
  return events.reduce((s, e) => expectOk(reduce(s, e, ctx)).state, state);
}

function expectOk(result: ReduceResult) {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}`);
  return result;
}

function expectError(result: ReduceResult, code: string) {
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error.code).toBe(code);
}

const join = (id: string, nickname = id): RoomEvent => ({
  type: 'PLAYER_JOINED',
  playerId: id,
  nickname,
  tokenHash: `hash-${id}`,
  socketId: `sock-${id}`,
});

function roomWith(...ids: string[]): RoomState {
  return apply(newRoom(), ...ids.map((id) => join(id)));
}

// ── tests ──────────────────────────────────────────────────────────────────

describe('createRoom', () => {
  it('starts an empty lobby with the host connected', () => {
    const view = toRoomView(newRoom(), ctx.now);
    expect(view).toEqual({
      code: 'BCDF',
      phase: 'LOBBY',
      screen: 'TV',
      players: [],
      hostConnected: true,
      version: 1,
      serverNow: 1_000,
      deadline: null,
      theme: 'random',
      mode: 'PARTY',
      liarSource: 'BUILTIN',
      game: null,
      mafia: null,
    });
  });
});

describe('joining', () => {
  it('adds players in order; the first one is VIP', () => {
    const view = toRoomView(roomWith('a', 'b', 'c'), ctx.now);
    expect(view.players.map((p) => [p.id, p.isVip])).toEqual([
      ['a', true],
      ['b', false],
      ['c', false],
    ]);
  });

  it('gives every player a distinct character, reusing freed ones', () => {
    let state = roomWith('a', 'b', 'c');
    state = apply(state, { type: 'PLAYER_LEFT', playerId: 'b' }, join('d'));
    expect(state.players.map((p) => p.character)).toEqual([0, 2, 1]);
  });

  it('gives a returning phone its old character if nobody has it, else the first free one', () => {
    const state = apply(
      newRoom(),
      { ...join('a'), character: 7 } as RoomEvent,
      {
        ...join('b'),
        character: 7,
      } as RoomEvent,
    );
    expect(state.players.map((p) => p.character)).toEqual([7, 0]);
  });

  it('lets a player switch to a free character in the lobby, and only there', () => {
    const state = roomWith('a', 'b');
    const pick = (playerId: string, character: number) =>
      ({ type: 'CHARACTER_PICKED', playerId, character }) as const;
    const moved = expectOk(reduce(state, pick('a', 5), ctx)).state;
    expect(moved.players.find((p) => p.id === 'a')?.character).toBe(5);
    expectError(reduce(moved, pick('b', 5), ctx), 'CHARACTER_TAKEN');
    expectError(reduce(moved, pick('b', 99), ctx), 'NOT_ALLOWED');
    expectError(reduce(moved, pick('zz', 3), ctx), 'NOT_IN_ROOM');
    expect(reduce(moved, pick('a', 5), ctx)).toMatchObject({ ok: true, state: moved });
    const started = { ...moved, phase: 'ANSWERING' as const };
    expectError(reduce(started, pick('a', 3), ctx), 'WRONG_PHASE');
  });

  it('rejects a nickname already taken, ignoring case', () => {
    const state = apply(newRoom(), join('a', 'Sami'));
    expectError(reduce(state, join('b', 'sAMI'), ctx), 'NAME_TAKEN');
  });

  it(`rejects the ${MAX_PLAYERS + 1}th player`, () => {
    const ids = Array.from({ length: MAX_PLAYERS }, (_, i) => `p${i}`);
    expectError(reduce(roomWith(...ids), join('late'), ctx), 'ROOM_FULL');
  });

  it('rejects joining after the game started', () => {
    const state = apply(roomWith('a', 'b', 'c'), startEvent(HOST));
    expectError(reduce(state, join('late'), ctx), 'GAME_ALREADY_STARTED');
  });

  it('bumps version and updatedAt, and never mutates the input', () => {
    const before = newRoom();
    const snapshot = structuredClone(before);
    const after = expectOk(reduce(before, join('a'), { now: 5_000 })).state;
    expect(before).toEqual(snapshot);
    expect(after.version).toBe(before.version + 1);
    expect(after.updatedAt).toBe(5_000);
  });
});

describe('disconnect & rejoin', () => {
  it('marks a player offline but keeps their seat', () => {
    const state = apply(roomWith('a', 'b'), { type: 'SOCKET_DISCONNECTED', socketId: 'sock-a' });
    expect(toRoomView(state, ctx.now).players[0]).toMatchObject({
      id: 'a',
      connected: false,
      isVip: true,
    });
  });

  it('puts a player back in the same seat with the right token', () => {
    const state = apply(
      roomWith('a', 'b'),
      { type: 'SOCKET_DISCONNECTED', socketId: 'sock-a' },
      { type: 'PLAYER_REJOINED', playerId: 'a', tokenHash: 'hash-a', socketId: 'new-sock' },
    );
    expect(state.players[0]).toMatchObject({ id: 'a', socketId: 'new-sock', character: 0 });
  });

  it('rejects a wrong token and an unknown player with the same error', () => {
    const state = roomWith('a');
    const wrongToken: RoomEvent = {
      type: 'PLAYER_REJOINED',
      playerId: 'a',
      tokenHash: 'nope',
      socketId: 'x',
    };
    const unknown: RoomEvent = { ...wrongToken, playerId: 'ghost', tokenHash: 'hash-a' };
    expectError(reduce(state, wrongToken, ctx), 'INVALID_SESSION');
    expectError(reduce(state, unknown, ctx), 'INVALID_SESSION');
  });

  it('ends the old socket when the seat is opened somewhere else', () => {
    const result = expectOk(
      reduce(
        roomWith('a'),
        { type: 'PLAYER_REJOINED', playerId: 'a', tokenHash: 'hash-a', socketId: 'tab-2' },
        ctx,
      ),
    );
    expect(result.effects).toEqual([
      { type: 'END_SESSION', socketId: 'sock-a', reason: 'REPLACED' },
    ]);
  });

  it('ignores a LATE disconnect from a replaced socket (the race)', () => {
    // Tab 2 takes the seat, THEN tab 1's disconnect finally arrives.
    const state = apply(roomWith('a'), {
      type: 'PLAYER_REJOINED',
      playerId: 'a',
      tokenHash: 'hash-a',
      socketId: 'tab-2',
    });
    const result = expectOk(
      reduce(state, { type: 'SOCKET_DISCONNECTED', socketId: 'sock-a' }, ctx),
    );
    expect(result.state).toBe(state); // same object: nothing changed
    expect(toRoomView(result.state, ctx.now).players[0]?.connected).toBe(true);
  });

  it('treats rejoining from the same socket as a no-op', () => {
    const state = roomWith('a');
    const result = expectOk(
      reduce(
        state,
        { type: 'PLAYER_REJOINED', playerId: 'a', tokenHash: 'hash-a', socketId: 'sock-a' },
        ctx,
      ),
    );
    expect(result.state).toBe(state);
  });

  it('lets the host screen disconnect and come back', () => {
    let state = apply(newRoom(), { type: 'SOCKET_DISCONNECTED', socketId: 'host-sock' });
    expect(toRoomView(state, ctx.now).hostConnected).toBe(false);
    expectError(
      reduce(state, { type: 'HOST_REJOINED', tokenHash: 'wrong', socketId: 'h2' }, ctx),
      'INVALID_SESSION',
    );
    state = apply(state, { type: 'HOST_REJOINED', tokenHash: 'host-hash', socketId: 'h2' });
    expect(toRoomView(state, ctx.now).hostConnected).toBe(true);
  });
});

describe('leaving & kicking', () => {
  it('passes the VIP crown to the earliest-joined CONNECTED player', () => {
    const state = apply(
      roomWith('a', 'b', 'c'),
      { type: 'SOCKET_DISCONNECTED', socketId: 'sock-b' },
      { type: 'PLAYER_LEFT', playerId: 'a' },
    );
    expect(state.vipId).toBe('c');
  });

  it('clears the VIP when the last player leaves', () => {
    expect(apply(roomWith('a'), { type: 'PLAYER_LEFT', playerId: 'a' }).vipId).toBeNull();
  });

  it('lets only the host kick, and ends the kicked socket', () => {
    const state = roomWith('a', 'b');
    expectError(
      reduce(state, { type: 'PLAYER_KICKED', actor: asPlayer('a'), playerId: 'b' }, ctx),
      'NOT_ALLOWED',
    );
    const result = expectOk(
      reduce(state, { type: 'PLAYER_KICKED', actor: HOST, playerId: 'b' }, ctx),
    );
    expect(result.state.players.map((p) => p.id)).toEqual(['a']);
    expect(result.effects).toEqual([{ type: 'END_SESSION', socketId: 'sock-b', reason: 'KICKED' }]);
  });

  it('can kick an offline "ghost" seat (no socket to end)', () => {
    const state = apply(roomWith('a', 'b'), { type: 'SOCKET_DISCONNECTED', socketId: 'sock-b' });
    const result = expectOk(
      reduce(state, { type: 'PLAYER_KICKED', actor: HOST, playerId: 'b' }, ctx),
    );
    expect(result.effects).toEqual([]);
  });

  it('rejects leaving/kicking once the game started', () => {
    const state = apply(roomWith('a', 'b', 'c'), startEvent(HOST));
    expectError(reduce(state, { type: 'PLAYER_LEFT', playerId: 'a' }, ctx), 'NOT_ALLOWED');
    expectError(
      reduce(state, { type: 'PLAYER_KICKED', actor: HOST, playerId: 'a' }, ctx),
      'NOT_ALLOWED',
    );
  });
});

describe('«سهرة بلا تلفزيون»: a room with no host screen', () => {
  const phonesRoom = (...ids: string[]) =>
    apply(
      createRoom({ code: 'BCDF', hostTokenHash: 'h', hostSocketId: null, screen: 'PHONES' }, ctx),
      ...ids.map((id) => join(id)),
    );

  it('has no host, and its first player is the VIP', () => {
    const view = toRoomView(phonesRoom('a', 'b'), ctx.now);
    expect(view.screen).toBe('PHONES');
    expect(view.hostConnected).toBe(false);
    expect(view.players.find((p) => p.isVip)?.id).toBe('a');
  });

  it('the VIP sets the game up and kicks (not themselves); others can’t', () => {
    const state = phonesRoom('a', 'b', 'c');
    expectError(
      reduce(state, { type: 'PLAYER_KICKED', actor: asPlayer('b'), playerId: 'c' }, ctx),
      'NOT_ALLOWED',
    );
    expectError(
      reduce(state, { type: 'PLAYER_KICKED', actor: asPlayer('a'), playerId: 'a' }, ctx),
      'NOT_ALLOWED',
    );
    const kicked = expectOk(
      reduce(state, { type: 'PLAYER_KICKED', actor: asPlayer('a'), playerId: 'c' }, ctx),
    );
    expect(kicked.state.players.map((p) => p.id)).toEqual(['a', 'b']);
    const liar = expectOk(
      reduce(state, { type: 'MODE_SELECTED', actor: asPlayer('a'), mode: 'LIAR' }, ctx),
    );
    expect(liar.state.mode).toBe('LIAR');
  });

  it('offers no Mafia: it needs a screen', () => {
    expectError(
      reduce(phonesRoom('a'), { type: 'MODE_SELECTED', actor: asPlayer('a'), mode: 'MAFIA' }, ctx),
      'NOT_ALLOWED',
    );
  });

  it('a room with a screen still lets only the host kick', () => {
    expectError(
      reduce(
        roomWith('a', 'b'),
        { type: 'PLAYER_KICKED', actor: asPlayer('a'), playerId: 'b' },
        ctx,
      ),
      'NOT_ALLOWED',
    );
  });
});

describe('starting the game', () => {
  it('lets the VIP start with 3 connected players', () => {
    const state = apply(roomWith('a', 'b', 'c'), startEvent(asPlayer('a')));
    expect(state.phase).toBe('ROUND_INTRO');
  });

  it('lets the host start', () => {
    expect(apply(roomWith('a', 'b', 'c'), startEvent(HOST)).phase).toBe('ROUND_INTRO');
  });

  it('rejects a non-VIP player', () => {
    expectError(reduce(roomWith('a', 'b', 'c'), startEvent(asPlayer('b')), ctx), 'NOT_ALLOWED');
  });

  it('counts only CONNECTED players towards the minimum', () => {
    const state = apply(roomWith('a', 'b', 'c'), {
      type: 'SOCKET_DISCONNECTED',
      socketId: 'sock-c',
    });
    expectError(reduce(state, startEvent(HOST), ctx), 'NOT_ENOUGH_PLAYERS');
  });

  it('rejects starting twice', () => {
    const state = apply(roomWith('a', 'b', 'c'), startEvent(HOST));
    expectError(reduce(state, startEvent(HOST), ctx), 'GAME_ALREADY_STARTED');
  });
});

describe('choosing a theme', () => {
  const pick = (actor: string, theme: 'kitchen' | 'random') =>
    ({
      type: 'THEME_SELECTED',
      actor: actor === 'host' ? HOST : asPlayer(actor),
      theme,
    }) as const;

  it('lets the host or the VIP pick, and shows it to everyone', () => {
    const byHost = apply(roomWith('a', 'b', 'c'), pick('host', 'kitchen'));
    expect(toRoomView(byHost, ctx.now).theme).toBe('kitchen');
    expect(apply(byHost, pick('a', 'random')).theme).toBe('random');
  });

  it('rejects other players', () => {
    expectError(reduce(roomWith('a', 'b'), pick('b', 'kitchen'), ctx), 'NOT_ALLOWED');
  });

  it('only in the lobby', () => {
    const playing = apply(roomWith('a', 'b', 'c'), startEvent(HOST));
    expectError(reduce(playing, pick('host', 'kitchen'), ctx), 'WRONG_PHASE');
  });

  it('picking the same theme again changes nothing (no broadcast)', () => {
    const state = roomWith('a');
    expect(expectOk(reduce(state, pick('host', 'random'), ctx)).state).toBe(state);
  });

  it('remembers which packs the room has played', () => {
    const state = apply(roomWith('a', 'b', 'c'), startEvent(HOST));
    expect(state.usedPackIds).toEqual(['test', 'test-trivia']);
    expect(toRoomView(state, ctx.now).game?.pack).toEqual({ title: 'Test pack', source: 'static' });
  });
});

describe('toRoomView', () => {
  it('never exposes tokens or socket ids', () => {
    const json = JSON.stringify(toRoomView(roomWith('a', 'b'), ctx.now));
    expect(json).not.toMatch(/hash|sock/);
  });
});
