import { minPlayersFor } from '@sahra/shared';
import { type GameError, type GameErrorCode, gameError } from './room.errors.js';
import type {
  Actor,
  GameState,
  MatchupAnswer,
  MatchupState,
  RoomContext,
  RoundPrompt,
  RoomEvent,
  RoomState,
} from './room.state.js';
import { assignPairs } from './assign.js';
import { answerKey, sameAnswer } from './normalize.js';
import { Rng } from './random.js';
import { type RoundConfig, roundConfig, roundsFor } from './rules.js';
import { scoreLiar, scoreMatchup } from './scoring.js';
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
      const mode = draft.mode;
      if (mode === 'MAFIA') return fail('NOT_ALLOWED', 'This room plays Mafia');
      const minPlayers = minPlayersFor(mode);
      if (draft.players.filter(isConnected).length < minPlayers) {
        return fail('NOT_ENOUGH_PLAYERS', `Need at least ${minPlayers} connected players`);
      }
      const rounds = [...roundsFor(mode)];
      const usesPrompts = rounds.some((r) => r.kind !== 'LIAR');
      const usesTrivia = rounds.some((r) => r.kind === 'LIAR');
      if (usesPrompts && event.pack.prompts.length === 0) {
        return fail('NOT_ALLOWED', 'Prompt pack is empty');
      }
      if (
        usesTrivia &&
        (event.trivia.questions.length === 0 ||
          event.trivia.questions.some((q) => q.decoys.length === 0))
      ) {
        return fail('NOT_ALLOWED', 'Trivia pack is empty or a question has no fakes');
      }

      const rng = new Rng(event.seed);
      for (const p of draft.players) p.score = 0;
      // Only what this game actually plays counts as used.
      const played = [usesPrompts && event.pack.id, usesTrivia && event.trivia.id];
      for (const id of played) {
        if (id && !draft.usedPackIds.includes(id)) draft.usedPackIds.push(id);
      }
      draft.game = {
        rngState: 0,
        packId: event.pack.id,
        packTitle: event.pack.title,
        packSource: event.pack.source,
        deck: unaskedFirst(event.pack.id, event.pack.prompts, draft.askedContent, rng),
        deckIndex: 0,
        triviaPackId: event.trivia.id,
        triviaTitle: event.trivia.title,
        triviaSource: event.trivia.source,
        triviaDeck: unaskedFirst(event.trivia.id, event.trivia.questions, draft.askedContent, rng),
        triviaIndex: 0,
        rounds,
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
      draft.mafia = null;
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
        // LIAR: a "fake" that is really the truth would hand everyone free points.
        const truth = prompt.truth;
        if (truth && [truth.answer, ...truth.alternates].some((t) => sameAnswer(t, event.text))) {
          return fail('ANSWER_IS_TRUE', 'That is the real answer: write a fake one');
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
        if (answer.authorIds.includes(event.playerId)) {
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
  const config = roundConfig(game, round);
  const playerIds = s.players.map((p) => p.id);
  game.round = round;
  game.submissions = [];
  game.matchups = [];
  game.matchupIndex = 0;
  game.roundPoints = Object.fromEntries(playerIds.map((id) => [id, 0]));
  game.prompts = roundPrompts(s, config, game, playerIds, step);
  s.phase = 'ROUND_INTRO';
  s.deadline = step.now + step.t.roundIntroMs;
}

function roundPrompts(
  s: RoomState,
  config: RoundConfig,
  game: GameState,
  playerIds: string[],
  step: Step,
): RoundPrompt[] {
  switch (config.kind) {
    case 'PAIRS':
      return assignPairs(playerIds, step.rng).map((pair) => ({
        id: step.rng.id(),
        text: drawPrompt(s, game),
        authorIds: pair,
        truth: null,
      }));
    case 'LIAR':
      // Everyone writes a fake for every question.
      return Array.from({ length: config.questions ?? 1 }, () => {
        const card = drawTrivia(s, game);
        return {
          id: step.rng.id(),
          text: card.question,
          authorIds: playerIds,
          truth: {
            answer: card.answer,
            alternates: card.alternates,
            decoy: step.rng.pick(card.decoys),
          },
        };
      });
    case 'FINAL':
      return [{ id: step.rng.id(), text: drawPrompt(s, game), authorIds: playerIds, truth: null }];
  }
}

function beginAnswering(s: RoomState, game: GameState, step: Step): void {
  const { kind } = roundConfig(game);
  s.phase = 'ANSWERING';
  s.deadline =
    step.now +
    (kind === 'FINAL'
      ? step.t.finalAnsweringMs
      : kind === 'LIAR'
        ? step.t.liarAnsweringBaseMs + step.t.liarAnsweringPerQuestionMs * game.prompts.length
        : step.t.answeringMs);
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
  const { kind } = roundConfig(game);
  const playerIds = s.players.map((p) => p.id);

  game.matchups = game.prompts.flatMap((prompt): MatchupState[] => {
    if (prompt.truth) return [liarMatchup(game, prompt, prompt.truth, playerIds, step)];

    let answers: MatchupAnswer[] = prompt.authorIds.map((authorId) => ({
      id: step.rng.id(),
      authorIds: [authorId],
      kind: 'PLAYER',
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

/**
 * A LIAR question on screen: every player's fake (identical fakes merged into
 * one card with several authors), the AI's fake, and the truth, shuffled.
 * Everyone votes for what they believe is real.
 */
function liarMatchup(
  game: GameState,
  prompt: RoundPrompt,
  truth: NonNullable<RoundPrompt['truth']>,
  playerIds: string[],
  step: Step,
): MatchupState {
  const fakes = new Map<string, MatchupAnswer>();
  for (const authorId of prompt.authorIds) {
    const text = submissionOf(game, authorId, prompt.id);
    if (text === null) continue;
    const key = answerKey(text);
    const same = fakes.get(key);
    if (same) same.authorIds.push(authorId);
    else fakes.set(key, { id: step.rng.id(), authorIds: [authorId], kind: 'PLAYER', text });
  }
  const answers: MatchupAnswer[] = [
    ...fakes.values(),
    { id: step.rng.id(), authorIds: [], kind: 'TRUTH', text: truth.answer },
  ];
  // A player who wrote the AI's fake word for word takes its place (and its points).
  if (!fakes.has(answerKey(truth.decoy))) {
    answers.push({ id: step.rng.id(), authorIds: [], kind: 'DECOY', text: truth.decoy });
  }
  return {
    promptId: prompt.id,
    prompt: prompt.text,
    answers: step.rng.shuffle(answers),
    voterIds: playerIds,
    votes: {},
    result: null,
  };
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
  const { kind, multiplier } = roundConfig(game);
  const playerPoints: Record<string, number> = {};

  if (kind === 'LIAR') {
    const score = scoreLiar(matchup.answers, matchup.votes, multiplier);
    matchup.result = {
      points: score.answerPoints,
      winnerAnswerId: null,
      sweep: false,
      forfeit: false,
    };
    Object.assign(playerPoints, score.playerPoints);
  } else {
    matchup.result = scoreMatchup(matchup.answers, matchup.votes, multiplier);
    for (const answer of matchup.answers) {
      const points = matchup.result.points[answer.id] ?? 0;
      for (const authorId of answer.authorIds) {
        playerPoints[authorId] = (playerPoints[authorId] ?? 0) + points;
      }
    }
  }

  for (const [playerId, points] of Object.entries(playerPoints)) {
    const player = s.players.find((p) => p.id === playerId);
    if (!player || points === 0) continue;
    player.score += points;
    game.roundPoints[player.id] = (game.roundPoints[player.id] ?? 0) + points;
  }
  s.phase = 'MATCHUP_REVEAL';
  s.deadline = step.now + (kind === 'LIAR' ? step.t.liarRevealMs : step.t.revealMs);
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
  if (game.round < game.rounds.length) {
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
export function everyConnectedDone(
  s: RoomState,
  waitingFor: readonly string[],
  isDone: (playerId: string) => boolean,
): boolean {
  if (!s.players.some(isConnected)) return false;
  const connected = new Set(s.players.filter(isConnected).map((p) => p.id));
  return waitingFor.filter((id) => connected.has(id)).every(isDone);
}

function drawPrompt(s: RoomState, game: GameState): string {
  const card = game.deck[game.deckIndex % game.deck.length]!;
  game.deckIndex++;
  markAsked(s, game.packId, card.id);
  return card.text;
}

function drawTrivia(s: RoomState, game: GameState) {
  const card = game.triviaDeck[game.triviaIndex % game.triviaDeck.length]!;
  game.triviaIndex++;
  markAsked(s, game.triviaPackId, card.id);
  return card;
}

/** A long night of replays shouldn't grow the room forever: past this, forget the oldest. */
const ASKED_LIMIT = 400;

function markAsked(s: RoomState, packId: string, itemId: string): void {
  const key = contentKey(packId, itemId);
  if (s.askedContent.includes(key)) return;
  s.askedContent.push(key);
  if (s.askedContent.length > ASKED_LIMIT) s.askedContent.shift();
}

/** Ids are only unique within their pack (q01, s01…), so the key carries both. */
export const contentKey = (packId: string, itemId: string) => `${packId}/${itemId}`;

/**
 * The pack's items shuffled, the ones this room hasn't seen yet first:
 * "play again" on the same pack asks new prompts and questions before repeating any.
 */
function unaskedFirst<T extends { id: string }>(
  packId: string,
  items: readonly T[],
  asked: readonly string[],
  rng: Rng,
): T[] {
  const seen = new Set(asked);
  const isAsked = (item: T) => seen.has(contentKey(packId, item.id));
  return [
    ...rng.shuffle(items.filter((item) => !isAsked(item))),
    ...rng.shuffle(items.filter(isAsked)),
  ];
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

export const isConnected = (p: { socketId: string | null }) => p.socketId !== null;

export function isHostOrVip(s: RoomState, actor: Actor): boolean {
  return actor.role === 'host' || actor.playerId === s.vipId;
}
