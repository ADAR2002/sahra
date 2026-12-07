import { z } from 'zod';

/**
 * «مافيا الحارة»: the hidden-role game. Everyone gets a secret role on their
 * phone; at night the mafia picks a victim, the doctor protects someone and
 * the detective asks about someone; by day the whole room argues out loud and
 * votes someone out. The town wins when the mafia is gone, the mafia when it
 * is as many as everyone else.
 */
export type MafiaRole = 'MAFIA' | 'DOCTOR' | 'DETECTIVE' | 'VILLAGER';
export type MafiaTeam = 'MAFIA' | 'TOWN';

export const MAFIA_MIN_PLAYERS = 5;

/** The "nobody" choice in the day vote (player ids are uuids, so it can't clash). */
export const MAFIA_NOBODY = 'nobody';

export function mafiaTeam(role: MafiaRole): MafiaTeam {
  return role === 'MAFIA' ? 'MAFIA' : 'TOWN';
}

/** How many of each role a game with `players` players deals. */
export function mafiaRoleCounts(players: number): Record<MafiaRole, number> {
  const mafia = players >= 7 ? 2 : 1;
  return { MAFIA: mafia, DOCTOR: 1, DETECTIVE: 1, VILLAGER: Math.max(0, players - mafia - 2) };
}

/** What a role does at night. Villagers "guess" so every phone looks busy. */
export type NightAction = 'KILL' | 'SAVE' | 'CHECK' | 'GUESS';

export const NIGHT_ACTION: Record<MafiaRole, NightAction> = {
  MAFIA: 'KILL',
  DOCTOR: 'SAVE',
  DETECTIVE: 'CHECK',
  VILLAGER: 'GUESS',
};

/** How the night ended, as announced at dawn. */
export type DawnOutcome = 'KILLED' | 'SAVED' | 'NO_KILL';

/** Public: goes to every screen and phone. Never holds a living player's role. */
export interface MafiaView {
  /** 1-based: night N is followed by day N. */
  night: number;
  /** Ids of players still in the game. */
  aliveIds: string[];
  /** Roles everyone may see: the dead's (and everyone's at GAME_OVER). */
  revealedRoles: Record<string, MafiaRole>;
  /** How many of each role this game dealt (public, like in the real game). */
  roleCounts: Record<MafiaRole, number>;
  /** MAFIA_ROLES: who has looked at their role. */
  readyIds: string[];
  /** MAFIA_DAWN onwards: what happened last night. */
  dawn: { outcome: DawnOutcome; killedId: string | null } | null;
  /** MAFIA_VOTE: who has voted (not for whom). */
  votedIds: string[];
  /** MAFIA_VERDICT: the open vote. */
  verdict: {
    /** Voted out, or null (tie, or most chose nobody). */
    outId: string | null;
    /** Voter id → player id or MAFIA_NOBODY. */
    votes: Record<string, string>;
  } | null;
  /** GAME_OVER: who won. */
  winner: MafiaTeam | null;
}

/** Private: only this player's phone gets it. */
export interface MafiaMeView {
  role: MafiaRole;
  alive: boolean;
  /** MAFIA: the other mafia players. Empty for everyone else. */
  partnerIds: string[];
  /** MAFIA_ROLES: tapped "شفت". */
  ready: boolean;
  /** MAFIA_NIGHT (alive only): what this player may do tonight. */
  night: {
    action: NightAction;
    targetIds: string[];
    myPick: string | null;
    /** MAFIA: the partners' picks so far (partner id → target id). */
    partnerPicks: Record<string, string>;
  } | null;
  /** DETECTIVE: everything learned so far, newest last. */
  checks: { targetId: string; isMafia: boolean }[];
  /** MAFIA_VOTE (alive only). */
  vote: { targetIds: string[]; myVote: string | null } | null;
}

export const gameModeSchema = z.enum(['PARTY', 'MAFIA']);
export type GameMode = z.infer<typeof gameModeSchema>;

export const roomModePayloadSchema = z.object({ mode: gameModeSchema });
export type RoomModePayload = z.input<typeof roomModePayloadSchema>;

export const mafiaNightPayloadSchema = z.object({ targetId: z.uuid() });
export type MafiaNightPayload = z.input<typeof mafiaNightPayloadSchema>;

export const mafiaVotePayloadSchema = z.object({
  targetId: z.union([z.uuid(), z.literal(MAFIA_NOBODY)]),
});
export type MafiaVotePayload = z.input<typeof mafiaVotePayloadSchema>;
