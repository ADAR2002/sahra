import type {
  Ack,
  AckErrorCode,
  GameMode,
  LiarSource,
  ThemeChoice,
  TriviaCategory,
} from '@sahra/shared';
import { setRoom } from './room-store';
import { favoriteCharacter, hostSession, type PlayerSession, playerSession } from './session';
import { request, TIMED_OUT } from './socket';

/** Errors that mean "this saved session is dead, forget it". */
const DEAD_SESSION: AckErrorCode[] = ['INVALID_SESSION', 'ROOM_NOT_FOUND'];

/**
 * Wraps an async function so concurrent calls share one in-flight run.
 * Needed because React StrictMode (dev) runs effects twice, and 'connect' can fire
 * while a previous attempt is still pending. Without it: two rooms get created.
 */
function singleFlight<T>(fn: () => Promise<T>): () => Promise<T> {
  let inFlight: Promise<T> | null = null;
  return () => (inFlight ??= fn().finally(() => (inFlight = null)));
}

/**
 * Taking a seat (create/join) is safe to repeat: the server hands the same
 * socket the seat it already gave it. So when the reply is lost (a slow server
 * after a restart), ask once more instead of showing an error.
 */
async function seatRequest<T>(send: () => Promise<Ack<T>>): Promise<Ack<T>> {
  const res = await send();
  if (!res.ok && res.error.message === TIMED_OUT) return send();
  return res;
}

// ── host screen ────────────────────────────────────────────────────────────

/** Get this screen a room: resume the saved one if it still exists, otherwise create one. */
export const ensureHostRoom = singleFlight(async (): Promise<Ack<null>> => {
  const saved = hostSession.load();
  if (saved) {
    const res = await request('host:rejoin', saved);
    if (res.ok) {
      hostSession.save(saved); // re-save so it's in THIS tab's sessionStorage too
      setRoom(res.data);
      return { ok: true, data: null };
    }
    if (!DEAD_SESSION.includes(res.error.code)) return res;
    hostSession.clear();
  }
  const res = await seatRequest(() => request('room:create', {}));
  if (!res.ok) return res;
  hostSession.save({ roomCode: res.data.room.code, hostToken: res.data.hostToken });
  setRoom(res.data.room);
  return { ok: true, data: null };
});

// ── phone ──────────────────────────────────────────────────────────────────

export async function joinRoom(roomCode: string, nickname: string): Promise<Ack<null>> {
  const res = await seatRequest(() =>
    request('room:join', { roomCode, nickname, character: favoriteCharacter.load() }),
  );
  if (!res.ok) return res;
  playerSession.save({
    roomCode: res.data.room.code,
    playerId: res.data.playerId,
    playerToken: res.data.playerToken,
    nickname,
  });
  setRoom(res.data.room);
  return { ok: true, data: null };
}

/** «سهرة بلا تلفزيون»: open a room with no host screen and sit in it first (as the VIP). */
export async function createPhonesRoom(nickname: string): Promise<Ack<null>> {
  const res = await seatRequest(() =>
    request('room:create-phones', { nickname, character: favoriteCharacter.load() }),
  );
  if (!res.ok) return res;
  playerSession.save({
    roomCode: res.data.room.code,
    playerId: res.data.playerId,
    playerToken: res.data.playerToken,
    nickname,
  });
  setRoom(res.data.room);
  return { ok: true, data: null };
}

/** Lobby: become another (free) character; this browser remembers it for next time. */
export async function pickCharacter(character: number): Promise<Ack> {
  const res = await request('player:character', { character });
  if (res.ok) favoriteCharacter.save(character);
  return res;
}

export async function rejoinAsPlayer(session: PlayerSession): Promise<Ack<null>> {
  const { roomCode, playerId, playerToken } = session;
  const res = await request('player:rejoin', { roomCode, playerId, playerToken });
  if (!res.ok) {
    if (DEAD_SESSION.includes(res.error.code)) playerSession.clear();
    return res;
  }
  playerSession.save(session);
  setRoom(res.data);
  return { ok: true, data: null };
}

/** Auto-rejoin with THIS tab's saved seat (after a refresh or reconnect), if any. */
export const resumeThisTab = singleFlight(async (): Promise<Ack<null> | null> => {
  const session = playerSession.current();
  return session ? rejoinAsPlayer(session) : null;
});

export async function leaveRoom(): Promise<Ack<null>> {
  const res = await request('room:leave', {});
  if (res.ok) {
    playerSession.clear();
    setRoom(null);
  }
  return res;
}

export const startGame = () => request('game:start', {});
export const restartGame = () => request('game:restart', {});
export const submitAnswer = (promptId: string, text: string) =>
  request('answer:submit', { promptId, text });
export const castVote = (answerId: string, bet = 0) =>
  request('vote:cast', bet > 0 ? { answerId, bet } : { answerId });
/** «مين الكذّاب؟»: what my question this round is about. */
export const pickCategory = (category: TriviaCategory) => request('category:pick', { category });
export const kickPlayer = (playerId: string) => request('room:kick', { playerId });
export const selectTheme = (theme: ThemeChoice) => request('room:theme', { theme });
export const selectMode = (mode: GameMode) => request('room:mode', { mode });
export const selectLiarSource = (source: LiarSource) => request('room:liar-source', { source });
/** «عن الشلّة»: the whole true sentence, the part of it to hide, and this player's lie for it. */
export const submitFact = (text: string, hidden: string, fake: string) =>
  request('fact:submit', { text, hidden, fake });

// «مافيا الحارة»
export const mafiaReady = () => request('mafia:ready', {});
export const mafiaNight = (targetId: string) => request('mafia:night', { targetId });
/** A player id, or MAFIA_NOBODY. */
export const mafiaVote = (targetId: string) => request('mafia:vote', { targetId });
export const mafiaSkip = () => request('mafia:skip', {});
