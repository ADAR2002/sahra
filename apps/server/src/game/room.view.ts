import {
  type GameView,
  GROUP_FACTS_TITLE,
  type MatchupView,
  type MeView,
  type RoomView,
} from '@sahra/shared';
import { toMafiaMeView, toMafiaView } from './mafia.view.js';
import type { GameState, MatchupState, RoomState } from './room.state.js';
import { roundConfig } from './rules.js';
import { settleBets } from './scoring.js';

/**
 * The ONLY way room state leaves the server. Whitelists fields instead of
 * deleting secret ones, so a field added to RoomState later can't leak by accident.
 *
 * This snapshot goes to EVERYONE (host screen and all phones), so it must not
 * say who wrote which answer before the reveal, or who got which prompt.
 */
export function toRoomView(state: RoomState, now: number): RoomView {
  return {
    code: state.code,
    phase: state.phase,
    screen: state.screen,
    players: state.players.map((p) => ({
      id: p.id,
      nickname: p.nickname,
      character: p.character,
      connected: p.socketId !== null,
      isVip: p.id === state.vipId,
      score: p.score,
    })),
    hostConnected: state.hostSocketId !== null,
    version: state.version,
    serverNow: now,
    deadline: state.deadline,
    theme: state.theme,
    mode: state.mode,
    liarSource: state.liarSource,
    game: state.game ? toGameView(state, state.game) : null,
    mafia: state.mafia ? toMafiaView(state, state.mafia) : null,
  };
}

function toGameView(state: RoomState, game: GameState): GameView {
  // «عن الشلّة»: no round yet while the facts are being written.
  const writing = state.phase === 'FACT_WRITING';
  const config = writing ? { kind: 'LIAR' as const, multiplier: 1 } : roundConfig(game);
  const onMatchup = state.phase === 'VOTING' || state.phase === 'MATCHUP_REVEAL';
  const matchup = onMatchup ? game.matchups[game.matchupIndex] : undefined;
  const showRoundPoints = state.phase === 'ROUND_RESULTS' || state.phase === 'GAME_OVER';

  return {
    // A game of trivia only plays no prompt pack: show where its questions come from.
    pack: game.facts
      ? { title: GROUP_FACTS_TITLE, source: 'static' }
      : game.rounds.every((r) => r.kind === 'LIAR')
        ? { title: game.triviaTitle, source: game.triviaSource }
        : { title: game.packTitle, source: game.packSource },
    groupFacts: game.facts !== null,
    round: game.round,
    roundCount: game.rounds.length,
    roundKind: config.kind,
    multiplier: config.multiplier,
    answeredPlayerIds: writing
      ? (game.facts ?? []).map((f) => f.ownerId)
      : answeredPlayerIds(state, game),
    matchup: matchup ? toMatchupView(matchup, state.phase === 'MATCHUP_REVEAL') : null,
    matchupIndex: game.matchupIndex,
    matchupCount: game.matchups.length,
    roundPoints: showRoundPoints ? { ...game.roundPoints } : null,
    categoryPicks:
      state.phase === 'CATEGORY_PICK'
        ? game.categoryPicks.map((p) => ({
            pickerId: p.pickerId,
            options: [...p.options],
            choice: p.choice,
          }))
        : null,
  };
}

/** Players who have answered all their prompts this round. */
function answeredPlayerIds(state: RoomState, game: GameState): string[] {
  return state.players
    .filter((p) => {
      const mine = game.prompts.filter((pr) => pr.authorIds.includes(p.id));
      return (
        mine.length > 0 &&
        mine.every((pr) =>
          game.submissions.some((s) => s.authorId === p.id && s.promptId === pr.id),
        )
      );
    })
    .map((p) => p.id);
}

function toMatchupView(m: MatchupState, revealed: boolean): MatchupView {
  const result = revealed ? m.result : null;
  return {
    prompt: m.prompt,
    aboutPlayerId: m.ownerId,
    category: m.category,
    answers: m.answers.map((a) => ({
      id: a.id,
      text: a.text,
      reveal: result
        ? {
            authorIds: [...a.authorIds],
            kind: a.kind,
            voterIds: Object.keys(m.votes).filter((voter) => m.votes[voter] === a.id),
            points: result.points[a.id] ?? 0,
          }
        : null,
    })),
    votedPlayerIds: Object.keys(m.votes),
    voterCount: m.voterIds.length,
    betting: m.bets !== null,
    result: result
      ? {
          winnerAnswerId: result.winnerAnswerId,
          sweep: result.sweep,
          forfeit: result.forfeit,
          // Bets stay secret until the reveal, so nobody copies the confident ones.
          bets: settleBets(m),
        }
      : null,
  };
}

/** One player's private view: their prompts, and what they may vote for. */
export function toMeView(state: RoomState, playerId: string): MeView {
  const game = state.game;
  const me: MeView = {
    playerId,
    phase: state.phase,
    prompts: [],
    voting: null,
    mafia: state.mafia ? toMafiaMeView(state, state.mafia, playerId) : null,
  };
  if (!game) return me;

  if (state.phase === 'ANSWERING') {
    me.prompts = game.prompts
      .filter((p) => p.authorIds.includes(playerId))
      .map((p) => ({
        promptId: p.id,
        text: p.text,
        answer:
          game.submissions.find((s) => s.authorId === playerId && s.promptId === p.id)?.text ??
          null,
        aboutPlayerId: p.ownerId,
        category: p.category,
      }));
  }
  if (state.phase === 'VOTING') {
    const m = game.matchups[game.matchupIndex];
    if (m) {
      me.voting = {
        canVote: m.voterIds.includes(playerId),
        myVote: m.votes[playerId] ?? null,
        myAnswerId: m.answers.find((a) => a.authorIds.includes(playerId))?.id ?? null,
        myBet: m.bets?.[playerId] ?? 0,
      };
    }
  }
  return me;
}
