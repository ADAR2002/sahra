import { assert, afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { LLM_PROVIDER } from '../src/ai/llm.types.js';
import type { MockLlmProvider } from '../src/ai/mock.provider.js';
import { ContentService } from '../src/content/content.service.js';
import { PackStore } from '../src/content/pack-store.js';
import { RoomStore } from '../src/rooms/room.store.js';
import { startServer, TestClient, type TestServer, waitUntil } from './helpers.js';

/**
 * AI packs over real sockets and Redis, with the mock model (free, offline).
 * Proves the wiring: theme choice triggers writing, games read ready packs,
 * a room never replays a pack, failures fall back to the static pack, and
 * blocked answers bounce back to the phone.
 */

const FAST = 0.02;

function suite(llm: 'off' | 'mock') {
  let server: TestServer;
  let clients: TestClient[] = [];

  beforeAll(async () => {
    server = await startServer({ timeScale: FAST, llm, packsPerTheme: 1 });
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

  async function setup(names = ['سامي', 'لينا', 'رامي']) {
    const host = await connect();
    const created = await host.send('room:create', {});
    assert(created.ok);
    const phones = [];
    for (const nickname of names) {
      const phone = await connect();
      assert((await phone.send('room:join', { roomCode: created.data.room.code, nickname })).ok);
      phones.push(phone);
    }
    return { host, phones, code: created.data.room.code, hostToken: created.data.hostToken };
  }

  /** Plays a whole game with nobody answering, and returns the host's finished lines. */
  async function playSilentGame(host: TestClient) {
    assert((await host.send('game:start', {})).ok);
    await host.waitForRoom((r) => r.phase === 'GAME_OVER', 15_000);
    await waitUntil(() => host.lines.filter((l) => l.done).length === 4, 5_000);
    return host.lines.filter((l) => l.done);
  }

  return {
    setup,
    connect,
    playSilentGame,
    metrics: async () => (await fetch(`${server.url}/api/metrics`)).text(),
    content: () => server.app.get(ContentService),
    store: () => server.app.get(PackStore),
    mock: () => server.app.get<symbol, MockLlmProvider>(LLM_PROVIDER),
    rooms: () => server.app.get(RoomStore),
  };
}

describe('AI packs (integration, mock model)', () => {
  const t = suite('mock');

  it('picking a theme writes a pack in the background; the game then plays it', async () => {
    const { host } = await t.setup();
    assert((await host.send('room:theme', { theme: 'kitchen' })).ok);
    await host.waitForRoom((r) => r.theme === 'kitchen');
    await t.content().whenIdle();
    expect(await t.store().count('kitchen')).toBe(1);

    assert((await host.send('game:start', {})).ok);
    const room = await host.waitForRoom((r) => r.phase === 'ROUND_INTRO');
    expect(room.game?.pack).toEqual({ title: 'تجريبي: المطبخ الشامي', source: 'ai' });
  });

  it('a room never replays a pack: the second game gets a new one', async () => {
    const { host, code } = await t.setup();
    assert((await host.send('room:theme', { theme: 'school' })).ok);
    await t.content().whenIdle();

    assert((await host.send('game:start', {})).ok);
    // Nobody answers: everything forfeits and the game races to the end.
    await host.waitForRoom((r) => r.phase === 'GAME_OVER', 15_000);
    expect(host.room?.game?.pack.source).toBe('ai');

    // The room used the only school pack, so the server wrote one more meanwhile.
    await t.content().whenIdle();
    const shelf = (await t.store().list('school')).map((p) => p.id);
    expect(shelf).toHaveLength(2);

    assert((await host.send('game:restart', {})).ok);
    await host.waitForRoom((r) => r.phase === 'LOBBY');
    assert((await host.send('game:start', {})).ok);
    await host.waitForRoom((r) => r.phase === 'ROUND_INTRO');
    expect(host.room?.game?.pack.source).toBe('ai');

    const state = await t.rooms().get(code);
    const schoolPacks = state!.usedPackIds.filter((id) => id.startsWith('ai-school-'));
    expect(new Set(schoolPacks)).toEqual(new Set(shelf));
    // "مين الكذّاب" questions follow the same rule: two games, two different
    // trivia packs, and by the second game the AI ones are ready.
    const triviaPacks = state!.usedPackIds.filter((id) => id.includes('trivia'));
    expect(new Set(triviaPacks).size).toBe(2);
    expect(state!.game!.triviaPackId).toMatch(/^ai-trivia-/);
  }, 20_000);

  it('falls back to the static pack when writing fails (and the game still starts)', async () => {
    // Earlier tests may still be writing packs; they'd eat the scripted failure.
    await t.content().whenIdle();
    t.mock().enqueue('moderator', { error: 'API' });
    const { host } = await t.setup();
    assert((await host.send('room:theme', { theme: 'work' })).ok);
    await t.content().whenIdle();
    expect(await t.store().count('work')).toBe(0);

    assert((await host.send('game:start', {})).ok);
    const room = await host.waitForRoom((r) => r.phase === 'ROUND_INTRO');
    expect(room.game?.pack.source).toBe('static');
  });

  it('only the host or the VIP can change the theme', async () => {
    const { host, phones } = await t.setup();
    const res = await phones[1]!.send('room:theme', { theme: 'family' });
    expect(res.ok || res.error.code).toBe('NOT_ALLOWED');
    assert((await phones[0]!.send('room:theme', { theme: 'family' })).ok);
    await host.waitForRoom((r) => r.theme === 'family');
  });

  it('a blocked answer bounces back, and a clean one goes through', async () => {
    const { host, phones } = await t.setup();
    assert((await host.send('game:start', {})).ok);
    const phone = phones[0]!;
    const me = await phone.waitForMe((m) => m.prompts.length > 0, 3_000);
    const promptId = me.prompts[0]!.promptId;

    const blocked = await phone.send('answer:submit', { promptId, text: 'يا شرموطة' });
    expect(blocked.ok || blocked.error.code).toBe('ANSWER_BLOCKED');
    expect((await phone.send('answer:submit', { promptId, text: 'يا حمار 😂' })).ok).toBe(true);
  });
});

describe('AI host «الحكواتي» (integration, mock model)', () => {
  const t = suite('mock');

  it('streams a line after each round and one at game over, to the host screen', async () => {
    const { host } = await t.setup();
    const done = await t.playSilentGame(host);
    expect(done.map((l) => `${l.moment}:${l.round}:${l.source}`).sort()).toEqual([
      'GAME_OVER:3:ai',
      'ROUND_END:1:ai',
      'ROUND_END:2:ai',
      'ROUND_END:3:ai',
    ]);
    // Streamed: the screen saw the line grow before it was done.
    const first = done.find((l) => l.round === 1)!;
    const growing = host.lines.filter((l) => l.id === first.id && !l.done).map((l) => l.text);
    expect(growing[0]).toBe('');
    expect(growing.length).toBeGreaterThan(2);
    expect(first.text.startsWith(growing.at(-1)!)).toBe(true);
    expect(first.text).toContain('تجريبي');
  }, 20_000);

  it('counts games and host lines in /api/metrics', async () => {
    const { host } = await t.setup();
    await t.playSilentGame(host);
    const text = await t.metrics();
    const value = (name: string) =>
      Number(
        text
          .split('\n')
          .find((line) => line.startsWith(`${name} `))
          ?.slice(name.length + 1),
      );
    expect(value('sahra_games_started_total')).toBeGreaterThanOrEqual(1);
    expect(value('sahra_host_lines_total{source="ai"}')).toBeGreaterThanOrEqual(4);
    expect(value('sahra_llm_calls_total')).toBeGreaterThanOrEqual(4);
  }, 20_000);

  it('a reloaded host screen gets the last line back', async () => {
    const { host, code, hostToken } = await t.setup();
    const done = await t.playSilentGame(host);
    const last = done.find((l) => l.moment === 'GAME_OVER')!;

    host.disconnect();
    const screen = await t.connect();
    assert((await screen.send('host:rejoin', { roomCode: code, hostToken })).ok);
    await waitUntil(() => screen.lines.length > 0);
    expect(screen.lines).toEqual([last]);
  }, 20_000);

  it('a failing model never stalls the game: the host says a ready-made line', async () => {
    t.mock().enqueue('host', { error: 'API' }, { hang: true });
    const { host } = await t.setup();
    const done = await t.playSilentGame(host);
    expect(done.filter((l) => l.source === 'fallback')).toHaveLength(2);
  }, 20_000);
});

describe('AI packs off (integration)', () => {
  const t = suite('off');

  it('every game plays the static pack and nothing is written', async () => {
    const { host } = await t.setup();
    assert((await host.send('room:theme', { theme: 'kitchen' })).ok);
    assert((await host.send('game:start', {})).ok);
    const room = await host.waitForRoom((r) => r.phase === 'ROUND_INTRO');
    expect(room.game?.pack.source).toBe('static');
    expect(await t.store().count('kitchen')).toBe(0);
  });

  it('the host still speaks, with ready-made lines', async () => {
    const { host } = await t.setup();
    const done = await t.playSilentGame(host);
    expect(done.every((l) => l.source === 'fallback')).toBe(true);
    // No "thinking…" step without a model: each line arrives finished.
    expect(host.lines).toHaveLength(4);
  }, 20_000);
});
