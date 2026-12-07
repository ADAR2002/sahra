import type { PromptPack } from '../src/game/content.js';
import type { Actor, RoomEvent } from '../src/game/room.state.js';

/** A small deterministic pack for tests: prompt text says where it came from. */
export const TEST_PACK: PromptPack = {
  id: 'test',
  title: 'Test pack',
  theme: 'mixed',
  source: 'static',
  prompts: Array.from({ length: 20 }, (_, i) => ({ id: `t${i}`, text: `prompt ${i} ___` })),
};

export const startEvent = (actor: Actor, seed = 42): RoomEvent => ({
  type: 'GAME_STARTED',
  actor,
  seed,
  pack: TEST_PACK,
});
