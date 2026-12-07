import { MIN_PLAYERS } from '@sahra/shared';
import { type GameError, type GameErrorCode, gameError } from './room.errors.js';
import type {
  Actor,
  GameState,
  MatchupState,
  RoomContext,
  RoomEvent,
  RoomState,
} from './room.state.js';
import { assignPairs } from './assign.js';
import { Rng } from './random.js';
import { roundConfig, ROUNDS } from './rules.js';
import { scoreMatchup } from './scoring.js';
import { DEFAULT_TIMINGS, type Timings } from './timings.js';

/**
 * The game's flow, step by step.
 *
 * Every function here MUTATES the `RoomState` it is given. That's safe because
 * the reducer only ever hands in a fresh structuredClone() of the stored state:
 * the caller's object is never touched (same idea as Immer's "draft").
 * Mutating a private copy keeps these multi-step transitions readable.
 */

export type GameEvent = Extract<
  RoomEvent,
  {
    type: 'GAME_STARTED' | 'ANSWER_SUBMITTED' | 'VOTE_CAST' | 'DEADLINE_REACHED' | 'GAME_RESTARTED';
  }
>;

export type FlowResult = { ok: true; changed: boolean } | { ok: false; error: GameError };

const CHANGED: FlowResult = { ok: true, changed: true };
const UNCHANGED: FlowResult = { ok: true, changed: false };
const fail = (code: GameErrorCode, message: string): FlowResult => ({
  ok: false,
  error: gameError(code, message),
});

/** What every step needs: the clock, the timings and the seeded generator. */
interface Step {
  now: number;
  t: Timings;
  rng: Rng;
}

export function applyGameEvent(draft: RoomState, event: GameEvent, ctx: RoomContext): FlowResult {
  const t = ctx.timings ?? DEFAULT_TIMINGS;

  switch (event.type) {
    case 'GAME_STARTED': {
      if (!isHostOrVip(draft, event.actor)) {
        return fail('NOT_ALLOWED', 'Only the host or VIP can start');
      }
      if (draft.phase !== 'LOBBY') return fail('GAME_ALREADY_STARTED', 'Game already started');
      if (draft.players.filter(isConnected).length < MIN_PLAYERS) {
        return fail('NOT_ENOUGH_PLAYERS', `Need at least ${MIN_PLAYERS} connected players`);
      }
      if (event.pack.prompts.length === 0) return fail('NOT_ALLOWED', 'Prompt pack is empty');

      const rng = new Rng(event.seed);
      for (const p of draft.players) p.score = 0;
      if (!draft.usedPackIds.includes(event.pack.id)) draft.usedPackIds.push(event.pack.id);
      draft.game = {
        rngState: 0,
        packId: event.pack.id,
        packTitle: event.pack.title,
        packSource: event.pack.source,
        deck: rng.shuffle(event.pack.prompts),
        deckIndex: 0,
        round: 0,
        prompts: [],
        submissions: [],
        matchups: [],
        matchupIndex: 0,
        roundPoints: {},
      };
      startRound(draft, draft.game, 1, { now: ctx.now, t, rng });
      draft.game.rngState = rng.state;
      return CHANGED;
    }

    case 'GAME_RESTARTED': {
      if (!isHostOrVip(draft, event.actor)) {
        return fail('NOT_ALLOWED', 'Only the host or VIP can restart');
      }
      if (draft.phase !== 'GAME_OVER') return fail('WRONG_PHASE', 'The game is not over yet');
      draft.phase = 'LOBBY';
      draft.game = null;
      draft.deadline = null;
      for (const p of draft.players) p.score = 0;
      return CHANGED;
    }

    case 'ANSWER_SUBMITTED':
      return withGame(draft, ctx.now, t, (game, step) => {
        if (draft.phase !== 'ANSWERING') return fail('WRONG_PHASE', 'Not answering now');
        const prompt = game.prompts.find((p) => p.id === event.promptId);
        if (!prompt?.authorIds.includes(event.playerId)) {
          return fail('NOT_ALLOWED', 'That prompt is not yours');
        }
        if (hasSubmitted(game, event.playerId, prompt.id)) {
          return fail('ALREADY_SUBMITTED', 'Already answered');
        }
        game.submissions.push({ promptId: prompt.id, authorId: event.playerId, text: event.text });
        maybeFinishAnswering(draft, game, step);
        return CHANGED;
      });

    case 'VOTE_CAST':
      return withGame(draft, ctx.now, t, (game, step) => {
        if (draft.phase !== 'VOTING') return fail('WRONG_PHASE', 'Not voting now');
        const matchup = currentMatchup(game);
        if (!matchup.voterIds.includes(event.playerId)) {
          return fail('NOT_ALLOWED', 'You cannot vote on this one');
        }
        if (matchup.votes[event.playerId] !== undefined) {
          return fail('ALREADY_SUBMITTED', 'Already voted');
        }
        const answer = matchup.answers.find((a) => a.id === event.answerId);
        if (!answer || answer.text === null) return fail('NOT_ALLOWED', 'No such answer');
        if (answer.authorId === event.playerId) {
          return fail('NOT_ALLOWED', 'You cannot vote for yourself');
        }
        matchup.votes[event.playerId] = answer.id;
        maybeFinishVoting(draft, game, step);
        return CHANGED;
      });

    case 'DEADLINE_REACHED':
      // A timer from an earlier phase (or a second server instance) firing late
      // must not skip a phase: only the CURRENT deadline counts.
      if (draft.deadline === null || draft.deadline !== event.deadline) return UNCHANGED;
      return withGame(draft, ctx.now, t, (game, step) => {
        switch (draft.phase) {
          case 'ROUND_INTRO':
            beginAnswering(draft, game, step);
            return CHANGED;
          case 'ANSWERING':
            endAnswering(draft, game, step);
            return CHANGED;
          case 'VOTING':
            reveal(draft, game, step);
            return CHANGED;
          case 'MATCHUP_REVEAL':
            nextMatchup(draft, game, step);
            return CHANGED;
          case 'ROUND_RESULTS':
            nextRound(draft, game, step);
            return CHANGED;
          default:
            return UNCHANGED;
        }
      });
  }
}

/**
 * Re-checks "is everyone done?" after someone's connection changed. If the last
 * player we were waiting for disconnects, the phase shouldn't hang until the timer.
 */
export function settleAfterConnectionChange(draft: RoomState, ctx: RoomContext): boolean {
  if (draft.phase !== 'ANSWERING' && draft.phase !== 'VOTING') return false;
  const before = draft.phase;
  withGame(draft, ctx.now, ctx.timings ?? DEFAULT_TIMINGS, (game, step) => {
    if (draft.phase === 'ANSWERING') maybeFinishAnswering(draft, game, step);
    else maybeFinishVoting(draft, game, step);
    return UNCHANGED;
  });
  return draft.phase !== before;
}

// ── steps ──────────────────────────────────────────────────────────────────

function startRound(s: RoomState, game: GameState, round: number, step: Step): void {
  const config = roundConfig(round);
  const playerIds = s.players.map((p) => p.id);
  game.round = round;
  game.submissions = [];
  game.matchups = [];
  game.matchupIndex = 0;
  game.roundPoints = Object.fromEntries(playerIds.map((id) => [id, 0]));
  game.prompts =
    config.kind === 'PAIRS'
      ? assignPairs(playerIds, step.rng).map((pair) => ({
          id: step.rng.id(),
          text: drawPrompt(game),
          authorIds: pair,
        }))
      : [{ id: step.rng.id(), text: drawPrompt(game), authorIds: playerIds }];
  s.phase = 'ROUND_INTRO';
  s.deadline = step.now + step.t.roundIntroMs;
}

function beginAnswering(s: RoomState, game: GameState, step: Step): void {
  const isFinal = roundConfig(game.round).kind === 'FINAL';
  s.phase = 'ANSWERING';
  s.deadline = step.now + (isFinal ? step.t.finalAnsweringMs : step.t.answeringMs);
}

function maybeFinishAnswering(s: RoomState, game: GameState, step: Step): void {
  const answeredAll = (playerId: string) =>
    game.prompts
      .filter((p) => p.authorIds.includes(playerId))
      .every((p) => hasSubmitted(game, playerId, p.id));
  if (
    everyConnectedDone(
      s,
      s.players.map((p) => p.id),
      answeredAll,
    )
  ) {
    endAnswering(s, game, step);
  }
}

/** Turns prompts + submissions into matchups to vote on. */
function endAnswering(s: RoomState, game: GameState, step: Step): void {
  const { kind } = roundConfig(game.round);
  const playerIds = s.players.map((p) => p.id);

  game.matchups = game.prompts.flatMap((prompt): MatchupState[] => {
    let answers = prompt.authorIds.map((authorId) => ({
      id: step.rng.id(),
      authorId,
      text: submissionOf(game, authorId, prompt.id),
    }));
    // In the final, a missing answer is simply not on screen.
    if (kind === 'FINAL') answers = answers.filter((a) => a.text !== null);
    if (!answers.some((a) => a.text !== null)) return []; // nobody answered: drop it

    return [
      {
        promptId: prompt.id,
        prompt: prompt.text,
        answers: step.rng.shuffle(answers),
        voterIds:
          kind === 'PAIRS' ? playerIds.filter((id) => !prompt.authorIds.includes(id)) : playerIds,
        votes: {},
        result: null,
      },
    ];
  });
  game.matchupIndex = 0;

  if (game.matchups.length === 0) toRoundResults(s, step);
  else enterMatchup(s, game, step);
}

function enterMatchup(s: RoomState, game: GameState, step: Step): void {
  const matchup = currentMatchup(game);
  // Only one answer: nothing to vote on, it wins by forfeit.
  if (matchup.answers.filter((a) => a.text !== null).length < 2) {
    reveal(s, game, step);
    return;
  }
  s.phase = 'VOTING';
  s.deadline = step.now + step.t.votingMs;
  maybeFinishVoting(s, game, step); // e.g. every voter is offline
}

function maybeFinishVoting(s: RoomState, game: GameState, step: Step): void {
  const matchup = currentMatchup(game);
  if (everyConnectedDone(s, matchup.voterIds, (id) => matchup.votes[id] !== undefined)) {
    reveal(s, game, step);
  }
}

function reveal(s: RoomState, game: GameState, step: Step): void {
  const matchup = currentMatchup(game);
  const { multiplier } = roundConfig(game.round);
  matchup.result = scoreMatchup(matchup.answers, matchup.votes, multiplier);

  for (const answer of matchup.answers) {
    const points = matchup.result.points[answer.id] ?? 0;
    const player = s.players.find((p) => p.id === answer.authorId);
    if (!player || points === 0) continue;
    player.score += points;
    game.roundPoints[player.id] = (game.roundPoints[player.id] ?? 0) + points;
  }
  s.phase = 'MATCHUP_REVEAL';
  s.deadline = step.now + step.t.revealMs;
}

function nextMatchup(s: RoomState, game: GameState, step: Step): void {
  if (game.matchupIndex + 1 < game.matchups.length) {
    game.matchupIndex++;
    enterMatchup(s, game, step);
  } else {
    toRoundResults(s, step);
  }
}

function toRoundResults(s: RoomState, step: Step): void {
  s.phase = 'ROUND_RESULTS';
  s.deadline = step.now + step.t.roundResultsMs;
}

function nextRound(s: RoomState, game: GameState, step: Step): void {
  if (game.round < ROUNDS.length) {
    startRound(s, game, game.round + 1, step);
  } else {
    s.phase = 'GAME_OVER';
    s.deadline = null;
  }
}

// ── helpers ────────────────────────────────────────────────────────────────

/** Runs a step that needs the game and its generator, then saves the generator's state. */
function withGame(
  s: RoomState,
  now: number,
  t: Timings,
  fn: (game: GameState, step: Step) => FlowResult,
): FlowResult {
  const game = s.game;
  if (!game) return fail('WRONG_PHASE', 'No game in progress');
  const rng = new Rng(game.rngState);
  const result = fn(game, { now, t, rng });
  game.rngState = rng.state;
  return result;
}

/**
 * "Everyone we're waiting for is done", counting only connected players: an
 * offline player can't hold up the room. But if NOBODY is connected, never
 * advance early: the room would race through every phase with nobody watching.
 */
function everyConnectedDone(
  s: RoomState,
  waitingFor: readonly string[],
  isDone: (playerId: string) => boolean,
): boolean {
  if (!s.players.some(isConnected)) return false;
  const connected = new Set(s.players.filter(isConnected).map((p) => p.id));
  return waitingFor.filter((id) => connected.has(id)).every(isDone);
}

function drawPrompt(game: GameState): string {
  const card = game.deck[game.deckIndex % game.deck.length]!;
  game.deckIndex++;
  return card.text;
}

function currentMatchup(game: GameState): MatchupState {
  const matchup = game.matchups[game.matchupIndex];
  if (!matchup) throw new Error(`No matchup at index ${game.matchupIndex}`);
  return matchup;
}

function hasSubmitted(game: GameState, playerId: string, promptId: string): boolean {
  return submissionOf(game, playerId, promptId) !== null;
}

function submissionOf(game: GameState, playerId: string, promptId: string): string | null {
  return (
    game.submissions.find((sub) => sub.authorId === playerId && sub.promptId === promptId)?.text ??
    null
  );
}

const isConnected = (p: { socketId: string | null }) => p.socketId !== null;

export function isHostOrVip(s: RoomState, actor: Actor): boolean {
  return actor.role === 'host' || actor.playerId === s.vipId;
}
