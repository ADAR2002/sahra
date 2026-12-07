import { MAFIA_NOBODY, type RoomView } from '@sahra/shared';
import { afterAll, afterEach, assert, beforeAll, describe, expect, it } from 'vitest';
import { startServer, TestClient, type TestServer } from './helpers.js';

/**
 * «مافيا الحارة» over real sockets and Redis: the mode switch, a whole game
 * played by bot phones, and the one rule that matters most: a living player's
 * role never reaches anyone else.
 */

const FAST = 0.05;

describe('Mafia (integration)', () => {
  let server: TestServer;
  let clients: TestClient[] = [];

  beforeAll(async () => {
    server = await startServer({ timeScale: FAST, llm: 'off' });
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

  async function setup(count: number) {
    const host = await connect();
    const created = await host.send('room:create', {});
    assert(created.ok);
    const code = created.data.room.code;
    const phones: { client: TestClient; id: string }[] = [];
    for (let i = 0; i < count; i++) {
      const client = await connect();
      const joined = await client.send('room:join', { roomCode: code, nickname: `p${i}` });
      assert(joined.ok);
      phones.push({ client, id: joined.data.playerId });
    }
    return { host, phones };
  }

  /** Fire and forget: a test may end (and disconnect) while an ack is still on its way. */
  const quietly = (promise: Promise<unknown>) => void promise.catch(() => {});

  /** A bot phone: looks at its role, picks the first allowed target, votes the first suspect. */
  function autoplay(client: TestClient): void {
    client.socket.on('me:state', (me) => {
      const m = me.mafia;
      if (!m) return;
      if (!m.ready && client.room?.phase === 'MAFIA_ROLES') quietly(client.send('mafia:ready', {}));
      // Mafia bots all go for the first target, so they agree.
      if (m.night && m.night.myPick === null) {
        quietly(client.send('mafia:night', { targetId: m.night.targetIds[0]! }));
      }
      if (m.vote && m.vote.myVote === null) {
        quietly(client.send('mafia:vote', { targetId: m.vote.targetIds[0] ?? MAFIA_NOBODY }));
      }
    });
  }

  it('the mode is picked in the lobby, and the party start is refused in Mafia mode', async () => {
    const { host, phones } = await setup(3);
    const res = await phones[1]!.client.send('room:mode', { mode: 'MAFIA' });
    expect(res.ok || res.error.code).toBe('NOT_ALLOWED');
    assert((await host.send('room:mode', { mode: 'MAFIA' })).ok);
    await host.waitForRoom((r) => r.mode === 'MAFIA');
    // 3 players are enough for the party game, not for Mafia.
    const start = await host.send('game:start', {});
    expect(start.ok || start.error.code).toBe('NOT_ENOUGH_PLAYERS');
  });

  it('plays a whole game to a winner, and never shows a living player’s role', async () => {
    const { host, phones } = await setup(6);
    phones.forEach((p) => autoplay(p.client));
    // Bots don't argue: the host screen cuts every discussion short.
    host.socket.on('room:state', (room) => {
      if (room.phase === 'MAFIA_DISCUSSION') quietly(host.send('mafia:skip', {}));
    });
    assert((await host.send('room:mode', { mode: 'MAFIA' })).ok);
    assert((await host.send('game:start', {})).ok);

    const over = await host.waitForRoom((r) => r.phase === 'GAME_OVER', 30_000);
    expect(over.mafia?.winner).toMatch(/^(MAFIA|TOWN)$/);
    expect(Object.keys(over.mafia!.revealedRoles)).toHaveLength(6);

    const phases = new Set(host.history.map((r) => r.phase));
    for (const phase of [
      'MAFIA_ROLES',
      'MAFIA_NIGHT',
      'MAFIA_DAWN',
      'MAFIA_VOTE',
      'MAFIA_VERDICT',
    ]) {
      expect(phases).toContain(phase);
    }

    // Every snapshot anyone received: only the dead's roles, until the end.
    const snapshots: RoomView[] = [host, ...phones.map((p) => p.client)].flatMap((c) => c.history);
    for (const room of snapshots) {
      if (!room.mafia || room.phase === 'GAME_OVER') continue;
      for (const id of Object.keys(room.mafia.revealedRoles)) {
        expect(room.mafia.aliveIds).not.toContain(id);
      }
    }

    // The narrator spoke (ready-made lines: the AI is off in this suite).
    await host.waitForRoom(() => host.lines.some((l) => l.moment === 'MAFIA_OVER'));
    expect(host.lines.some((l) => l.moment === 'MAFIA_DAWN')).toBe(true);
    expect(host.lines.every((l) => l.source === 'fallback')).toBe(true);

    // Each phone knew only its own role; the host screen never got a private view.
    expect(host.me).toBeNull();
    for (const { client, id } of phones) {
      expect(client.me?.playerId).toBe(id);
      expect(client.me?.mafia?.role).toBe(over.mafia!.revealedRoles[id]);
    }
  }, 40_000);

  it('the VIP ends the talk early', async () => {
    const { host, phones } = await setup(5);
    phones.forEach((p) => autoplay(p.client));
    assert((await host.send('room:mode', { mode: 'MAFIA' })).ok);
    assert((await host.send('game:start', {})).ok);
    const room = await host.waitForRoom(
      (r) => r.phase === 'MAFIA_DISCUSSION' || r.phase === 'GAME_OVER',
      15_000,
    );
    if (room.phase === 'GAME_OVER') return; // the night already decided it
    const vip = phones.find((p) => p.id === room.players.find((q) => q.isVip)?.id)!;
    assert((await vip.client.send('mafia:skip', {})).ok);
    await host.waitForRoom((r) => r.phase !== 'MAFIA_DISCUSSION');
  }, 20_000);
});
