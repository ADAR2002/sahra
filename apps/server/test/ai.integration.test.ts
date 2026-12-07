import { assert, afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { LLM_PROVIDER } from '../src/ai/llm.types.js';
import type { MockLlmProvider } from '../src/ai/mock.provider.js';
import { ContentService } from '../src/content/content.service.js';
import { PackStore } from '../src/content/pack-store.js';
import { RoomStore } from '../src/rooms/room.store.js';
import { startServer, TestClient, type TestServer } from './helpers.js';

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
    return { host, phones, code: created.data.room.code };
  }

  return {
    setup,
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
});
