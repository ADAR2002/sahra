import type { PromptPack, TriviaPack } from '../src/game/content.js';
import type { Actor, RoomEvent } from '../src/game/room.state.js';

/** A small deterministic pack for tests: prompt text says where it came from. */
export const TEST_PACK: PromptPack = {
  id: 'test',
  title: 'Test pack',
  theme: 'mixed',
  source: 'static',
  prompts: Array.from({ length: 20 }, (_, i) => ({ id: `t${i}`, text: `prompt ${i} ___` })),
};

/** Trivia for the LIAR round: question i's answer is "truth i", its AI fake "decoy i". */
export const TEST_TRIVIA: TriviaPack = {
  id: 'test-trivia',
  title: 'Test trivia',
  source: 'static',
  questions: Array.from({ length: 10 }, (_, i) => ({
    id: `q${i}`,
    question: `question ${i} ___`,
    answer: `truth ${i}`,
    alternates: [`real ${i}`],
    decoys: [`decoy ${i}`],
  })),
};

export const startEvent = (actor: Actor, seed = 42): RoomEvent => ({
  type: 'GAME_STARTED',
  actor,
  seed,
  pack: TEST_PACK,
  trivia: TEST_TRIVIA,
});
