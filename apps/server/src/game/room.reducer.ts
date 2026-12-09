import type { RoomScreen } from '@sahra/shared';
import { CHARACTERS, MAX_PLAYERS } from '@sahra/shared';
import { commentaryEffects } from './commentary.js';
import {
  applyGameEvent,
  type FlowResult,
  isHostOrVip,
  settleAfterConnectionChange,
} from './flow.js';
import { applyMafiaEvent, settleMafia } from './mafia.js';
import { type GameError, gameError } from './room.errors.js';
import {
  type PlayerState,
  ROOM_SCHEMA,
  type RoomContext,
  type RoomEffect,
  type RoomEvent,
  type RoomState,
} from './room.state.js';

export type ReduceResult =
  { ok: true; state: RoomState; effects: RoomEffect[] } | { ok: false; error: GameError };

export interface CreateRoomInput {
  code: string;
  hostTokenHash: string;
  /** Null for «سهرة بلا تلفزيون»: no host screen. */
  hostSocketId: string | null;
  screen?: RoomScreen;
}

export function createRoom(input: CreateRoomInput, ctx: RoomContext): RoomState {
  return {
    schema: ROOM_SCHEMA,
    code: input.code,
    phase: 'LOBBY',
    players: [],
    vipId: null,
    hostTokenHash: input.hostTokenHash,
    hostSocketId: input.hostSocketId,
    screen: input.screen ?? 'TV',
    deadline: null,
    mode: 'PARTY',
    liarSource: 'BUILTIN',
    game: null,
    mafia: null,
    theme: 'random',
    usedPackIds: [],
    askedContent: [],
    createdAt: ctx.now,
    updatedAt: ctx.now,
    version: 1,
  };
}

/**
 * The whole room rulebook: (state, event) => new state. Pure: no I/O, no clock,
 * no randomness (ids and time come in via the event and ctx). Never mutates `state`.
 *
 * If nothing changed, the SAME state object is returned, so callers can skip
 * the Redis write and the broadcast with a cheap `next === prev` check.
 */
export function reduce(state: RoomState, event: RoomEvent, ctx: RoomContext): ReduceResult {
  switch (event.type) {
    case 'PLAYER_JOINED': {
      if (state.phase !== 'LOBBY') return err('GAME_ALREADY_STARTED', 'Game already started');
      if (state.players.length >= MAX_PLAYERS) return err('ROOM_FULL', 'Room is full');
      const wanted = normalizeName(event.nickname);
      if (state.players.some((p) => normalizeName(p.nickname) === wanted)) {
        return err('NAME_TAKEN', 'Nickname already taken');
      }
      const player: PlayerState = {
        id: event.playerId,
        nickname: event.nickname,
        character: characterFor(state.players, event.character),
        tokenHash: event.tokenHash,
        socketId: event.socketId,
        joinedAt: ctx.now,
        score: 0,
      };
      return done(
        { ...state, players: [...state.players, player], vipId: state.vipId ?? player.id },
        ctx,
      );
    }

    case 'PLAYER_REJOINED': {
      const player = state.players.find((p) => p.id === event.playerId);
      // Same error for "no such player" and "wrong token": don't tell a guesser which it was.
      // Comparing hashes (not raw tokens) also makes a timing attack pointless.
      if (!player || player.tokenHash !== event.tokenHash) {
        return err('INVALID_SESSION', 'Unknown player or wrong token');
      }
      if (player.socketId === event.socketId) return unchanged(state);
      const effects: RoomEffect[] = player.socketId
        ? [{ type: 'END_SESSION', socketId: player.socketId, reason: 'REPLACED' }]
        : [];
      return done(updatePlayer(state, player.id, { socketId: event.socketId }), ctx, effects);
    }

    case 'HOST_REJOINED': {
      if (state.hostTokenHash !== event.tokenHash) {
        return err('INVALID_SESSION', 'Wrong host token');
      }
      if (state.hostSocketId === event.socketId) return unchanged(state);
      const effects: RoomEffect[] = state.hostSocketId
        ? [{ type: 'END_SESSION', socketId: state.hostSocketId, reason: 'REPLACED' }]
        : [];
      return done({ ...state, hostSocketId: event.socketId }, ctx, effects);
    }

    case 'SOCKET_DISCONNECTED': {
      // Only the socket that CURRENTLY holds a seat can mark it offline. A late
      // disconnect from a replaced socket (old tab) must not kick the new one offline.
      if (state.hostSocketId === event.socketId) {
        return done({ ...state, hostSocketId: null }, ctx);
      }
      const player = state.players.find((p) => p.socketId === event.socketId);
      if (!player) return unchanged(state);
      // If we were only waiting for this player, the phase can move on now.
      const next = settle(updatePlayer(state, player.id, { socketId: null }), ctx);
      return done(next, ctx, commentaryEffects(state, next));
    }

    case 'PLAYER_LEFT': {
      if (state.phase !== 'LOBBY') return err('NOT_ALLOWED', 'Can only leave from the lobby');
      if (!state.players.some((p) => p.id === event.playerId)) {
        return err('NOT_IN_ROOM', 'Player not in room');
      }
      return done(removePlayer(state, event.playerId), ctx);
    }

    case 'PLAYER_KICKED': {
      // No screen: the VIP runs the room, so they can kick (anyone but themselves).
      const vipKicks =
        state.screen === 'PHONES' &&
        event.actor.role === 'player' &&
        event.actor.playerId === state.vipId &&
        event.playerId !== state.vipId;
      if (event.actor.role !== 'host' && !vipKicks) {
        return err('NOT_ALLOWED', 'Only the host can kick');
      }
      if (state.phase !== 'LOBBY') return err('NOT_ALLOWED', 'Can only kick in the lobby');
      const target = state.players.find((p) => p.id === event.playerId);
      if (!target) return err('NOT_IN_ROOM', 'Player not in room');
      const effects: RoomEffect[] = target.socketId
        ? [{ type: 'END_SESSION', socketId: target.socketId, reason: 'KICKED' }]
        : [];
      return done(removePlayer(state, target.id), ctx, effects);
    }

    case 'CHARACTER_PICKED': {
      const me = state.players.find((p) => p.id === event.playerId);
      if (!me) return err('NOT_IN_ROOM', 'Not in this room');
      if (state.phase !== 'LOBBY') return err('WRONG_PHASE', 'Pick your character in the lobby');
      if (event.character < 0 || event.character >= CHARACTERS.length) {
        return err('NOT_ALLOWED', 'No such character');
      }
      if (me.character === event.character) return unchanged(state);
      if (state.players.some((p) => p.character === event.character)) {
        return err('CHARACTER_TAKEN', 'Someone else is that character');
      }
      return done(updatePlayer(state, me.id, { character: event.character }), ctx);
    }

    case 'THEME_SELECTED': {
      if (!isHostOrVip(state, event.actor)) {
        return err('NOT_ALLOWED', 'Only the host or VIP can pick the theme');
      }
      if (state.phase !== 'LOBBY') return err('WRONG_PHASE', 'Pick the theme in the lobby');
      if (state.theme === event.theme) return unchanged(state);
      return done({ ...state, theme: event.theme }, ctx);
    }

    case 'MODE_SELECTED': {
      if (!isHostOrVip(state, event.actor)) {
        return err('NOT_ALLOWED', 'Only the host or VIP can pick the game');
      }
      if (state.phase !== 'LOBBY') return err('WRONG_PHASE', 'Pick the game in the lobby');
      // The Mafia needs a screen for the narrator and the discussion.
      if (state.screen === 'PHONES' && event.mode === 'MAFIA') {
        return err('NOT_ALLOWED', 'The Mafia needs a host screen');
      }
      if (state.mode === event.mode) return unchanged(state);
      return done({ ...state, mode: event.mode }, ctx);
    }

    case 'LIAR_SOURCE_SELECTED': {
      if (!isHostOrVip(state, event.actor)) {
        return err('NOT_ALLOWED', 'Only the host or VIP can pick the questions');
      }
      if (state.phase !== 'LOBBY') return err('WRONG_PHASE', 'Pick the questions in the lobby');
      if (state.liarSource === event.source) return unchanged(state);
      return done({ ...state, liarSource: event.source }, ctx);
    }

    // The games themselves live in flow.ts (party) and mafia.ts. Both work on a
    // private copy (see there).
    case 'GAME_STARTED':
    case 'GAME_RESTARTED':
    case 'ANSWER_SUBMITTED':
    case 'FACT_SUBMITTED':
    case 'CATEGORY_PICKED':
    case 'VOTE_CAST':
      return applyOnCopy(state, ctx, (draft) => applyGameEvent(draft, event, ctx));

    case 'MAFIA_STARTED':
    case 'MAFIA_READY':
    case 'MAFIA_NIGHT_PICK':
    case 'MAFIA_VOTE_CAST':
    case 'MAFIA_DISCUSSION_SKIPPED':
      return applyOnCopy(state, ctx, (draft) => applyMafiaEvent(draft, event, ctx));

    case 'DEADLINE_REACHED':
      return applyOnCopy(state, ctx, (draft) =>
        draft.mafia ? applyMafiaEvent(draft, event, ctx) : applyGameEvent(draft, event, ctx),
      );
  }
}

// ── helpers ────────────────────────────────────────────────────────────────

function applyOnCopy(
  state: RoomState,
  ctx: RoomContext,
  apply: (draft: RoomState) => FlowResult,
): ReduceResult {
  const draft = structuredClone(state);
  const result = apply(draft);
  if (!result.ok) return { ok: false, error: result.error };
  return result.changed ? done(draft, ctx, commentaryEffects(state, draft)) : unchanged(state);
}

function done(next: RoomState, ctx: RoomContext, effects: RoomEffect[] = []): ReduceResult {
  return { ok: true, state: { ...next, updatedAt: ctx.now, version: next.version + 1 }, effects };
}

function unchanged(state: RoomState): ReduceResult {
  return { ok: true, state, effects: [] };
}

function err(code: GameError['code'], message: string): ReduceResult {
  return { ok: false, error: gameError(code, message) };
}

/** Copy-on-write wrapper around the games' "is everyone we wait for done?" checks. */
function settle(state: RoomState, ctx: RoomContext): RoomState {
  const waits =
    state.phase === 'FACT_WRITING' ||
    state.phase === 'CATEGORY_PICK' ||
    state.phase === 'ANSWERING' ||
    state.phase === 'VOTING' ||
    state.phase === 'MAFIA_ROLES' ||
    state.phase === 'MAFIA_NIGHT' ||
    state.phase === 'MAFIA_VOTE';
  if (!waits) return state;
  const draft = structuredClone(state);
  const moved = draft.mafia ? settleMafia(draft, ctx) : settleAfterConnectionChange(draft, ctx);
  return moved ? draft : state;
}

/** Case-insensitive comparison so "Sami" and "sami" can't both join. */
export function normalizeName(name: string): string {
  return name.toLocaleLowerCase();
}

/** The wanted character if nobody has it, else the first free one (MAX_PLAYERS < CHARACTERS). */
function characterFor(players: PlayerState[], wanted?: number): number {
  const used = new Set(players.map((p) => p.character));
  if (wanted !== undefined && wanted >= 0 && wanted < CHARACTERS.length && !used.has(wanted)) {
    return wanted;
  }
  let character = 0;
  while (used.has(character)) character++;
  return character;
}

function updatePlayer(state: RoomState, id: string, patch: Partial<PlayerState>): RoomState {
  return { ...state, players: state.players.map((p) => (p.id === id ? { ...p, ...patch } : p)) };
}

/** Removes a player; if they were VIP, the crown passes to the earliest-joined connected player. */
function removePlayer(state: RoomState, id: string): RoomState {
  const players = state.players.filter((p) => p.id !== id);
  const vipId =
    state.vipId !== id
      ? state.vipId
      : ((players.find((p) => p.socketId !== null) ?? players[0])?.id ?? null);
  return { ...state, players, vipId };
}
