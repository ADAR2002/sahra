import {
  blankFact,
  LIAR_BETS,
  minPlayersFor,
  TRIVIA_CATEGORY_IDS,
  type TriviaCategory,
} from '@sahra/shared';
import type { TriviaCard } from './content.js';
import { type GameError, type GameErrorCode, gameError } from './room.errors.js';
import type {
  Actor,
  CategoryPick,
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
import { groupRounds, LIAR_ROUNDS, type RoundConfig, roundConfig, roundsFor } from './rules.js';
import { scoreLiar, scoreMatchup, settleBets } from './scoring.js';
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
    type:
      | 'GAME_STARTED'
      | 'FACT_SUBMITTED'
      | 'CATEGORY_PICKED'
      | 'ANSWER_SUBMITTED'
      | 'VOTE_CAST'
      | 'DEADLINE_REACHED'
      | 'GAME_RESTARTED';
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
      // «عن الشلّة»: the rounds wait for the players' facts. The built-in
      // questions stay on hand in case nobody writes one.
      const group = mode === 'LIAR' && draft.liarSource === 'GROUP';
      const rounds = group ? [] : [...roundsFor(mode)];
      const usesPrompts = rounds.some((r) => r.kind !== 'LIAR');
      const usesTrivia = group || rounds.some((r) => r.kind === 'LIAR');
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
      const played = [usesPrompts && event.pack.id, usesTrivia && !group && event.trivia.id];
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
        facts: group ? [] : null,
        rounds,
        round: 0,
        prompts: [],
        submissions: [],
        matchups: [],
        matchupIndex: 0,
        roundPoints: {},
        pickerIndex: 0,
        categoryPicks: [],
      };
      if (group) {
        draft.phase = 'FACT_WRITING';
        draft.deadline = ctx.now + t.factWritingMs;
      } else {
        startRound(draft, draft.game, 1, { now: ctx.now, t, rng });
      }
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

    case 'FACT_SUBMITTED':
      return withGame(draft, ctx.now, t, (game, step) => {
        if (draft.phase !== 'FACT_WRITING' || !game.facts) {
          return fail('WRONG_PHASE', 'Not writing facts now');
        }
        if (!draft.players.some((p) => p.id === event.playerId)) {
          return fail('NOT_IN_ROOM', 'Player not in room');
        }
        if (game.facts.some((f) => f.ownerId === event.playerId)) {
          return fail('ALREADY_SUBMITTED', 'Already wrote a fact');
        }
        const blanked = blankFact(event.text, event.hidden);
        if (!blanked.ok) return fail('FACT_INVALID', `Bad fact: ${blanked.reason}`);
        // Their lie must be a lie, or everyone who picks it finds the truth for free.
        if (sameAnswer(event.hidden, event.fake)) {
          return fail('ANSWER_IS_TRUE', 'The lie is the real answer');
        }
        game.facts.push({
          id: step.rng.id(),
          ownerId: event.playerId,
          question: blanked.question,
          answer: event.hidden,
          fake: event.fake,
        });
        maybeFinishFactWriting(draft, game, step);
        return CHANGED;
      });

    case 'CATEGORY_PICKED':
      return withGame(draft, ctx.now, t, (game, step) => {
        if (draft.phase !== 'CATEGORY_PICK') return fail('WRONG_PHASE', 'Not picking now');
        const mine = game.categoryPicks.filter((p) => p.pickerId === event.playerId);
        if (mine.length === 0) return fail('NOT_ALLOWED', 'Not your turn to pick');
        const pick = mine.find((p) => p.choice === null);
        if (!pick) return fail('ALREADY_SUBMITTED', 'Already picked');
        if (!pick.options.includes(event.category)) {
          return fail('NOT_ALLOWED', 'That category was not on offer');
        }
        pick.choice = event.category;
        maybeFinishPicking(draft, game, step);
        return CHANGED;
      });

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
        const bet = event.bet ?? 0;
        if (bet > 0) {
          const score = draft.players.find((p) => p.id === event.playerId)?.score ?? 0;
          if (!matchup.bets) return fail('NOT_ALLOWED', 'No bets on this question');
          if (!(LIAR_BETS as readonly number[]).includes(bet)) {
            return fail('NOT_ALLOWED', 'Not a bet on offer');
          }
          if (bet > score) return fail('NOT_ALLOWED', 'You cannot bet more than you have');
        }
        matchup.votes[event.playerId] = answer.id;
        if (matchup.bets) matchup.bets[event.playerId] = bet;
        maybeFinishVoting(draft, game, step);
        return CHANGED;
      });

    case 'DEADLINE_REACHED':
      // A timer from an earlier phase (or a second server instance) firing late
      // must not skip a phase: only the CURRENT deadline counts.
      if (draft.deadline === null || draft.deadline !== event.deadline) return UNCHANGED;
      return withGame(draft, ctx.now, t, (game, step) => {
        switch (draft.phase) {
          case 'FACT_WRITING':
            endFactWriting(draft, game, step);
            return CHANGED;
          case 'ROUND_INTRO':
            if (willPick(game)) beginPicking(draft, game, step);
            else beginAnswering(draft, game, step);
            return CHANGED;
          case 'CATEGORY_PICK':
            endPicking(draft, game, step);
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
  const before = draft.phase;
  const waits = ['FACT_WRITING', 'CATEGORY_PICK', 'ANSWERING', 'VOTING'];
  if (!waits.includes(before)) return false;
  withGame(draft, ctx.now, ctx.timings ?? DEFAULT_TIMINGS, (game, step) => {
    if (before === 'FACT_WRITING') maybeFinishFactWriting(draft, game, step);
    else if (before === 'CATEGORY_PICK') maybeFinishPicking(draft, game, step);
    else if (before === 'ANSWERING') maybeFinishAnswering(draft, game, step);
    else maybeFinishVoting(draft, game, step);
    return UNCHANGED;
  });
  return draft.phase !== before;
}

// ── steps ──────────────────────────────────────────────────────────────────

function maybeFinishFactWriting(s: RoomState, game: GameState, step: Step): void {
  const facts = game.facts ?? [];
  const wrote = (playerId: string) => facts.some((f) => f.ownerId === playerId);
  if (
    everyConnectedDone(
      s,
      s.players.map((p) => p.id),
      wrote,
    )
  ) {
    endFactWriting(s, game, step);
  }
}

/**
 * The facts are in: one question per fact, shuffled, in rounds sized to fit.
 * Whoever didn't write one in time just has no question about them. If nobody
 * wrote any, the game plays the built-in questions instead of ending empty.
 */
function endFactWriting(s: RoomState, game: GameState, step: Step): void {
  const facts = game.facts ?? [];
  if (facts.length === 0) {
    game.facts = null;
    game.rounds = [...LIAR_ROUNDS];
    if (!s.usedPackIds.includes(game.triviaPackId)) s.usedPackIds.push(game.triviaPackId);
  } else {
    game.rounds = groupRounds(facts.length);
    game.triviaDeck = step.rng.shuffle(
      facts.map((f) => ({
        id: f.id,
        question: f.question,
        answer: f.answer,
        alternates: [],
        decoys: [f.fake],
      })),
    );
    game.triviaIndex = 0;
  }
  startRound(s, game, 1, step);
}

function startRound(s: RoomState, game: GameState, round: number, step: Step): void {
  const config = roundConfig(game, round);
  const playerIds = s.players.map((p) => p.id);
  game.round = round;
  game.submissions = [];
  game.matchups = [];
  game.matchupIndex = 0;
  game.roundPoints = Object.fromEntries(playerIds.map((id) => [id, 0]));
  // «مين الكذّاب؟»: the questions wait until players have picked what they're about.
  game.categoryPicks = [];
  game.prompts = willPick(game) ? [] : roundPrompts(s, config, game, playerIds, step);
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
        ownerId: null,
        category: null,
      }));
    case 'LIAR':
      return Array.from({ length: config.questions ?? 1 }, () =>
        liarPrompt(game, drawTrivia(s, game), playerIds, step),
      );
    case 'FINAL':
      return [
        {
          id: step.rng.id(),
          text: drawPrompt(s, game),
          authorIds: playerIds,
          truth: null,
          ownerId: null,
          category: null,
        },
      ];
  }
}

/** One LIAR question: everyone writes a fake for it, except whoever's fact it is. */
function liarPrompt(
  game: GameState,
  card: TriviaCard,
  playerIds: string[],
  step: Step,
): RoundPrompt {
  const ownerId = game.facts?.find((f) => f.id === card.id)?.ownerId ?? null;
  return {
    id: step.rng.id(),
    text: card.question,
    authorIds: playerIds.filter((id) => id !== ownerId),
    ownerId,
    category: card.category ?? null,
    truth: {
      answer: card.answer,
      alternates: card.alternates,
      decoy: step.rng.pick(card.decoys),
    },
  };
}

// ── picking categories («مين الكذّاب؟») ──────────────────────────────────

/** How many categories a picker chooses from. */
const CATEGORY_OPTIONS = 3;

/**
 * Players pick categories in «مين الكذّاب؟» with built-in questions: every
 * round is trivia and every question has a category (AI-written packs don't),
 * and the players aren't writing their own facts.
 */
function picksCategories(game: GameState): boolean {
  return (
    !game.facts &&
    game.rounds.every((r) => r.kind === 'LIAR') &&
    game.triviaDeck.length > 0 &&
    game.triviaDeck.every((card) => card.category)
  );
}

/** Categories with questions this game hasn't asked yet. */
function categoriesLeft(game: GameState): TriviaCategory[] {
  const left = new Set(game.triviaDeck.slice(game.triviaIndex).map((card) => card.category));
  return TRIVIA_CATEGORY_IDS.filter((c) => left.has(c));
}

/** Does this round start with players picking categories? (Needs at least two to choose from.) */
function willPick(game: GameState): boolean {
  return (
    roundConfig(game).kind === 'LIAR' && picksCategories(game) && categoriesLeft(game).length >= 2
  );
}

/**
 * One pick per question of the round. Pickers take turns around the room
 * (online players first), and each gets up to three categories that still
 * have unplayed questions in this game.
 */
function offerCategories(s: RoomState, game: GameState, step: Step): CategoryPick[] {
  const available = categoriesLeft(game);
  const questions = roundConfig(game).questions ?? 1;
  const picks: CategoryPick[] = [];
  for (let q = 0; q < questions; q++) {
    picks.push({
      pickerId: nextPicker(s, game, new Set(picks.map((p) => p.pickerId))),
      options: step.rng.shuffle(available).slice(0, CATEGORY_OPTIONS),
      choice: null,
    });
  }
  return picks;
}

/** The next player round the table, skipping the offline and anyone already picking this round. */
function nextPicker(s: RoomState, game: GameState, taken: Set<string>): string {
  const n = s.players.length;
  for (const wantOnline of [true, false]) {
    for (let i = 0; i < n; i++) {
      const p = s.players[(game.pickerIndex + i) % n]!;
      if (taken.has(p.id) || (wantOnline && !isConnected(p))) continue;
      game.pickerIndex = (game.pickerIndex + i + 1) % n;
      return p.id;
    }
  }
  // More questions than players: someone picks twice.
  const p = s.players[game.pickerIndex % n]!;
  game.pickerIndex = (game.pickerIndex + 1) % n;
  return p.id;
}

/** Dealt now, not at the round's start, so the turns go to whoever is online. */
function beginPicking(s: RoomState, game: GameState, step: Step): void {
  game.categoryPicks = offerCategories(s, game, step);
  s.phase = 'CATEGORY_PICK';
  s.deadline = step.now + step.t.categoryPickMs;
  maybeFinishPicking(s, game, step); // e.g. every picker is offline
}

function maybeFinishPicking(s: RoomState, game: GameState, step: Step): void {
  const pickerIds = [...new Set(game.categoryPicks.map((p) => p.pickerId))];
  const pickedAll = (id: string) =>
    game.categoryPicks.every((p) => p.pickerId !== id || p.choice !== null);
  if (everyConnectedDone(s, pickerIds, pickedAll)) endPicking(s, game, step);
}

/** Whoever didn't pick in time gets a category at random; then the questions are drawn. */
function endPicking(s: RoomState, game: GameState, step: Step): void {
  const playerIds = s.players.map((p) => p.id);
  game.prompts = game.categoryPicks.map((pick) => {
    pick.choice ??= step.rng.pick(pick.options);
    return liarPrompt(game, drawTrivia(s, game, pick.choice), playerIds, step);
  });
  beginAnswering(s, game, step);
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
        ownerId: null,
        category: null,
        answers: step.rng.shuffle(answers),
        voterIds:
          kind === 'PAIRS' ? playerIds.filter((id) => !prompt.authorIds.includes(id)) : playerIds,
        votes: {},
        bets: null,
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
 *
 * «عن الشلّة»: the owner's lie stands in for the AI's fake, as a player's card
 * of theirs (so they earn from everyone it fools), and the owner doesn't vote.
 */
function liarMatchup(
  game: GameState,
  prompt: RoundPrompt,
  truth: NonNullable<RoundPrompt['truth']>,
  playerIds: string[],
  step: Step,
): MatchupState {
  const fakes = new Map<string, MatchupAnswer>();
  const owner = prompt.ownerId;
  if (owner) {
    fakes.set(answerKey(truth.decoy), {
      id: step.rng.id(),
      authorIds: [owner],
      kind: 'PLAYER',
      text: truth.decoy,
    });
  }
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
    ownerId: owner,
    category: prompt.category,
    answers: step.rng.shuffle(answers),
    voterIds: playerIds.filter((id) => id !== owner),
    votes: {},
    bets: null,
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
  // «مين الكذّاب؟»: the game's last question takes bets, so it gets a little longer.
  matchup.bets = takesBets(s, game) ? {} : null;
  s.phase = 'VOTING';
  s.deadline = step.now + step.t.votingMs + (matchup.bets ? step.t.betVotingExtraMs : 0);
  maybeFinishVoting(s, game, step); // e.g. every voter is offline
}

/** Bets are on in the last round of «مين الكذّاب؟» mode (the ×3 question), not in the party game. */
function takesBets(s: RoomState, game: GameState): boolean {
  return (
    s.mode === 'LIAR' && game.round === game.rounds.length && roundConfig(game).kind === 'LIAR'
  );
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
    for (const [playerId, won] of Object.entries(settleBets(matchup))) {
      playerPoints[playerId] = (playerPoints[playerId] ?? 0) + won;
    }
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
  s.deadline =
    step.now +
    (kind === 'LIAR' ? step.t.liarRevealMs : step.t.revealMs) +
    (matchup.bets ? step.t.betRevealExtraMs : 0);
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

/**
 * The next question in the deck. With a category, the next one of that
 * category is swapped forward first (the rest keep their order); if the
 * category has run out this game, it's simply the next question.
 */
function drawTrivia(s: RoomState, game: GameState, category?: TriviaCategory) {
  const deck = game.triviaDeck;
  if (category) {
    const at = deck.findIndex((c, i) => i >= game.triviaIndex && c.category === category);
    if (at > game.triviaIndex) {
      [deck[game.triviaIndex], deck[at]] = [deck[at]!, deck[game.triviaIndex]!];
    }
  }
  const card = deck[game.triviaIndex % deck.length]!;
  game.triviaIndex++;
  // The players' own facts are one-offs: nothing to remember.
  if (!game.facts) markAsked(s, game.triviaPackId, card.id);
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
