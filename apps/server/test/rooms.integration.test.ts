import { MAX_PLAYERS, type RoomView } from '@sahra/shared';
import { afterAll, afterEach, assert, beforeAll, describe, expect, it } from 'vitest';
import type { Redis } from 'ioredis';
import { REDIS } from '../src/redis/redis.module.js';
import { startServer, TestClient, type TestServer, waitUntil } from './helpers.js';

/**
 * End-to-end lobby flows over real sockets + real Redis, exactly as phones would
 * do them. The rules themselves are unit-tested in src/game/room.reducer.test.ts;
 * these tests prove the wiring: validation, identity, broadcasting, persistence.
 */
describe('rooms & lobby (integration)', () => {
  let server: TestServer;
  let clients: TestClient[] = [];

  beforeAll(async () => {
    server = await startServer();
  });
  afterEach(() => {
    clients.forEach((c) => c.disconnect());
    clients = [];
  });
  afterAll(async () => {
    await server.close();
  });

  async function connect(): Promise<TestClient> {
    const client = await TestClient.connect(server.url);
    clients.push(client);
    return client;
  }

  async function createRoom() {
    const host = await connect();
    const res = await host.send('room:create', {});
    assert(res.ok, 'room:create failed');
    return { host, code: res.data.room.code, hostToken: res.data.hostToken };
  }

  async function joinAs(code: string, nickname: string) {
    const phone = await connect();
    const res = await phone.send('room:join', { roomCode: code, nickname });
    assert(res.ok, `join failed: ${JSON.stringify(res)}`);
    return { phone, playerId: res.data.playerId, playerToken: res.data.playerToken };
  }

  const nicknames = (room: RoomView) => room.players.map((p) => p.nickname);

  it('creates a room with a valid code', async () => {
    const { code } = await createRoom();
    expect(code).toMatch(/^[BCDFGHJKMNPQRSTVWXYZ]{4}$/);
  });

  it('4 players join and everyone sees the same live lobby', async () => {
    const { host, code } = await createRoom();
    const names = ['سامي', 'لينا', 'أبو صطيف', 'Rami'];
    const phones = [];
    for (const name of names) phones.push((await joinAs(code, name)).phone);

    for (const client of [host, ...phones]) {
      const room = await client.waitForRoom((r) => r.players.length === 4);
      expect(nicknames(room)).toEqual(names);
      expect(room.players[0]?.isVip).toBe(true);
      expect(new Set(room.players.map((p) => p.character)).size).toBe(4);
    }
  });

  it('characters: a phone asks for its old one, switches in the lobby, and can’t take a taken one', async () => {
    const { host, code } = await createRoom();
    const sami = await connect();
    const joined = await sami.send('room:join', { roomCode: code, nickname: 'سامي', character: 6 });
    assert(joined.ok);
    expect(joined.data.room.players[0]?.character).toBe(6);
    const lina = await joinAs(code, 'لينا');

    const taken = await lina.phone.send('player:character', { character: 6 });
    expect(taken.ok || taken.error.code).toBe('CHARACTER_TAKEN');
    const bogus = await lina.phone.send('player:character', { character: 42 });
    expect(bogus.ok || bogus.error.code).toBe('VALIDATION_ERROR');
    assert((await lina.phone.send('player:character', { character: 9 })).ok);

    const room = await host.waitForRoom((r) => r.players.some((p) => p.character === 9));
    expect(room.players.map((p) => p.character)).toEqual([6, 9]);
  });

  // A slow server can answer after the client gave up waiting; the client then asks again.
  it('asking again for a seat you already got returns that same seat, not ALREADY_IN_ROOM', async () => {
    const host = await connect();
    const created = await host.send('room:create', {});
    const createdAgain = await host.send('room:create', {});
    assert(created.ok && createdAgain.ok);
    expect(createdAgain.data.hostToken).toBe(created.data.hostToken);
    expect(createdAgain.data.room.code).toBe(created.data.room.code);
    const code = created.data.room.code;

    const phone = await connect();
    const joined = await phone.send('room:join', { roomCode: code, nickname: 'سامي' });
    const joinedAgain = await phone.send('room:join', {
      roomCode: code.toLowerCase(),
      nickname: 'سامي',
    });
    assert(joined.ok && joinedAgain.ok);
    expect(joinedAgain.data.playerId).toBe(joined.data.playerId);
    expect(joinedAgain.data.playerToken).toBe(joined.data.playerToken);
    expect(joinedAgain.data.room.players).toHaveLength(1);

    const phonesVip = await connect();
    const opened = await phonesVip.send('room:create-phones', { nickname: 'لينا' });
    const openedAgain = await phonesVip.send('room:create-phones', { nickname: 'لينا' });
    assert(opened.ok && openedAgain.ok);
    expect(openedAgain.data.playerId).toBe(opened.data.playerId);
    expect(openedAgain.data.room.code).toBe(opened.data.room.code);
    expect(openedAgain.data.room.players).toHaveLength(1);
  });

  it('a seated socket still can’t take a different seat', async () => {
    const { code } = await createRoom();
    const other = await createRoom();
    const phone = await connect();
    assert((await phone.send('room:join', { roomCode: code, nickname: 'سامي' })).ok);
    const elsewhere = await phone.send('room:join', { roomCode: other.code, nickname: 'سامي' });
    expect(elsewhere.ok || elsewhere.error.code).toBe('ALREADY_IN_ROOM');
    const newRoom = await phone.send('room:create-phones', { nickname: 'سامي' });
    expect(newRoom.ok || newRoom.error.code).toBe('ALREADY_IN_ROOM');
    const asHost = await phone.send('room:create', {});
    expect(asHost.ok || asHost.error.code).toBe('ALREADY_IN_ROOM');
  });

  it('accepts a lowercase room code from the phone keyboard', async () => {
    const { code } = await createRoom();
    const phone = await connect();
    const res = await phone.send('room:join', { roomCode: code.toLowerCase(), nickname: 'x' });
    expect(res.ok).toBe(true);
  });

  it('returns clear error codes', async () => {
    const { code } = await createRoom();
    await joinAs(code, 'Sami');
    const phone = await connect();
    expect(await phone.send('room:join', { roomCode: code, nickname: 'SAMI' })).toMatchObject({
      ok: false,
      error: { code: 'NAME_TAKEN' },
    });
    expect(await phone.send('room:join', { roomCode: 'ZZZZ', nickname: 'x' })).toMatchObject({
      ok: false,
      error: { code: 'ROOM_NOT_FOUND' },
    });
    expect(await phone.send('room:join', { roomCode: 'AAAA', nickname: 'x' })).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_ERROR' },
    });
    expect(await phone.send('game:start', {})).toMatchObject({
      ok: false,
      error: { code: 'NOT_IN_ROOM' },
    });
  });

  it('puts a player back in the same seat after a disconnect', async () => {
    const { host, code } = await createRoom();
    const { phone, playerId, playerToken } = await joinAs(code, 'Lina');

    phone.disconnect();
    await host.waitForRoom((r) => r.players[0]?.connected === false);

    const again = await connect(); // e.g. the page was refreshed
    const res = await again.send('player:rejoin', { roomCode: code, playerId, playerToken });
    assert(res.ok, 'rejoin failed');
    const room = await host.waitForRoom((r) => r.players[0]?.connected === true);
    expect(room.players).toHaveLength(1);
    expect(room.players[0]).toMatchObject({ id: playerId, nickname: 'Lina', isVip: true });
  });

  it('rejects a rejoin with a wrong token', async () => {
    const { code } = await createRoom();
    const { playerId } = await joinAs(code, 'Lina');
    const thief = await connect();
    const res = await thief.send('player:rejoin', {
      roomCode: code,
      playerId,
      playerToken: 'x'.repeat(43),
    });
    expect(res).toMatchObject({ ok: false, error: { code: 'INVALID_SESSION' } });
  });

  it('second tab takes over the seat; the old tab is told and its late disconnect is ignored', async () => {
    const { host, code } = await createRoom();
    const { phone: tab1, playerId, playerToken } = await joinAs(code, 'Lina');

    const tab2 = await connect();
    const res = await tab2.send('player:rejoin', { roomCode: code, playerId, playerToken });
    assert(res.ok, 'takeover failed');
    await waitUntil(() => tab1.endedReason === 'REPLACED');

    tab1.disconnect(); // the race: old tab's disconnect arrives AFTER the takeover
    await new Promise((r) => setTimeout(r, 100));
    expect(host.room?.players[0]?.connected).toBe(true);
  });

  it('the host screen can refresh and get its room back', async () => {
    const { host, code, hostToken } = await createRoom();
    const { phone } = await joinAs(code, 'Lina');
    host.disconnect();
    await phone.waitForRoom((r) => !r.hostConnected);

    const host2 = await connect();
    const res = await host2.send('host:rejoin', { roomCode: code, hostToken });
    assert(res.ok, 'host rejoin failed');
    expect(nicknames(res.data)).toEqual(['Lina']);
    await phone.waitForRoom((r) => r.hostConnected);
  });

  it('VIP starts the game; non-VIPs cannot; nobody can join afterwards', async () => {
    const { host, code } = await createRoom();
    const vip = await joinAs(code, 'a');
    const other = await joinAs(code, 'b');

    expect(await vip.phone.send('game:start', {})).toMatchObject({
      ok: false,
      error: { code: 'NOT_ENOUGH_PLAYERS' },
    });
    await joinAs(code, 'c');
    expect(await other.phone.send('game:start', {})).toMatchObject({
      ok: false,
      error: { code: 'NOT_ALLOWED' },
    });

    expect(await vip.phone.send('game:start', {})).toEqual({ ok: true, data: null });
    for (const client of [host, vip.phone, other.phone]) {
      await client.waitForRoom((r) => r.phase === 'ROUND_INTRO');
    }

    const late = await connect();
    expect(await late.send('room:join', { roomCode: code, nickname: 'late' })).toMatchObject({
      ok: false,
      error: { code: 'GAME_ALREADY_STARTED' },
    });
  });

  it(`${MAX_PLAYERS + 1} simultaneous joins: exactly ${MAX_PLAYERS} get in (no lost writes)`, async () => {
    const { host, code } = await createRoom();
    const phones = await Promise.all(Array.from({ length: MAX_PLAYERS + 1 }, () => connect()));

    // All fired at once. Without the per-room queue, concurrent read→write would lose players.
    const results = await Promise.all(
      phones.map((p, i) => p.send('room:join', { roomCode: code, nickname: `p${i}` })),
    );

    expect(results.filter((r) => r.ok)).toHaveLength(MAX_PLAYERS);
    expect(results.filter((r) => !r.ok).map((r) => !r.ok && r.error.code)).toEqual(['ROOM_FULL']);
    const room = await host.waitForRoom((r) => r.players.length === MAX_PLAYERS);
    expect(room.version).toBe(1 + MAX_PLAYERS); // every join was a separate, sequential write
  });

  it('host kicks a player: they are told, removed, and lose their powers', async () => {
    const { host, code } = await createRoom();
    const kicked = await joinAs(code, 'a');
    const stays = await joinAs(code, 'b');

    expect(await kicked.phone.send('room:kick', { playerId: stays.playerId })).toMatchObject({
      ok: false,
      error: { code: 'NOT_ALLOWED' },
    });
    expect(await host.send('room:kick', { playerId: kicked.playerId })).toEqual({
      ok: true,
      data: null,
    });

    await waitUntil(() => kicked.phone.endedReason === 'KICKED');
    const room = await stays.phone.waitForRoom((r) => r.players.length === 1);
    expect(room.players[0]).toMatchObject({ nickname: 'b', isVip: true }); // crown passed on
    expect(await kicked.phone.send('game:start', {})).toMatchObject({
      ok: false,
      error: { code: 'NOT_IN_ROOM' },
    });
  });

  it('a player can leave the lobby and join another room', async () => {
    const first = await createRoom();
    const second = await createRoom();
    const { phone } = await joinAs(first.code, 'a');

    expect(await phone.send('room:leave', {})).toEqual({ ok: true, data: null });
    await first.host.waitForRoom((r) => r.players.length === 0);
    expect((await phone.send('room:join', { roomCode: second.code, nickname: 'a' })).ok).toBe(true);
  });

  it('a room saved by an older server version counts as gone, so the screen makes a new one', async () => {
    // What a Phase 1 server left in Redis: no schema, no game, already "started".
    const redis = server.app.get<Redis>(REDIS);
    await redis.set(
      'room:BCDF',
      JSON.stringify({ code: 'BCDF', phase: 'ROUND_INTRO', players: [] }),
    );
    const host = await connect();
    const res = await host.send('host:rejoin', { roomCode: 'BCDF', hostToken: 'x'.repeat(43) });
    expect(res).toMatchObject({ ok: false, error: { code: 'ROOM_NOT_FOUND' } });
  });
});
