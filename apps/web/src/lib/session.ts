import { characterSchema } from '@sahra/shared';
import { z } from 'zod';

/**
 * Where a seat's credentials live in the browser:
 *
 * - sessionStorage = THIS TAB. Survives refresh (and mobile browsers reloading a
 *   background tab), so we rejoin automatically. Each tab has its own, which is
 *   what lets you test 4 players in 4 tabs of one browser.
 * - localStorage = this BROWSER. Survives closing the tab, but is shared by all
 *   tabs, so we only OFFER it ("rejoin as …") instead of using it automatically.
 */

const playerSessionSchema = z.object({
  roomCode: z.string(),
  playerId: z.string(),
  playerToken: z.string(),
  nickname: z.string(),
});
export type PlayerSession = z.infer<typeof playerSessionSchema>;

const hostSessionSchema = z.object({
  roomCode: z.string(),
  hostToken: z.string(),
});
export type HostSession = z.infer<typeof hostSessionSchema>;

const PLAYER_KEY = 'sahra:player';
const HOST_KEY = 'sahra:host';

export const playerSession = {
  /** This tab's seat: rejoin automatically. */
  current: () => read(sessionStorage, PLAYER_KEY, playerSessionSchema),
  /** Last seat used in this browser: offer a one-tap rejoin. */
  remembered: () => read(localStorage, PLAYER_KEY, playerSessionSchema),
  save(session: PlayerSession) {
    write(sessionStorage, PLAYER_KEY, session);
    write(localStorage, PLAYER_KEY, session);
  },
  /** Another tab took the seat: stop auto-rejoining HERE, but keep the browser-wide memory. */
  forgetInThisTab: () => remove(sessionStorage, PLAYER_KEY),
  /** This seat is gone (left/kicked/expired). */
  clear() {
    const mine = playerSession.current() ?? playerSession.remembered();
    remove(sessionStorage, PLAYER_KEY);
    // localStorage is shared by every tab: only forget it if it's THIS seat,
    // not a seat another tab saved more recently.
    if (playerSession.remembered()?.playerId === mine?.playerId) remove(localStorage, PLAYER_KEY);
  },
};

const CHARACTER_KEY = 'sahra:character';

/** The character last picked in this browser: asked for again on the next join (if free). */
export const favoriteCharacter = {
  load: () => read(localStorage, CHARACTER_KEY, characterSchema) ?? undefined,
  save: (character: number) => write(localStorage, CHARACTER_KEY, character),
};

export const hostSession = {
  /** The host screen is usually the only tab on the TV, so fall back to localStorage automatically. */
  load: () =>
    read(sessionStorage, HOST_KEY, hostSessionSchema) ??
    read(localStorage, HOST_KEY, hostSessionSchema),
  save(session: HostSession) {
    write(sessionStorage, HOST_KEY, session);
    write(localStorage, HOST_KEY, session);
  },
  forgetInThisTab: () => remove(sessionStorage, HOST_KEY),
  clear() {
    remove(sessionStorage, HOST_KEY);
    remove(localStorage, HOST_KEY);
  },
};

// Storage can throw (private mode, quota, disabled) and can hold anything: be defensive.

function read<T>(storage: Storage, key: string, schema: z.ZodType<T>): T | null {
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = schema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function write(storage: Storage, key: string, value: unknown): void {
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // Not fatal: the player just won't be auto-rejoined after a refresh.
  }
}

function remove(storage: Storage, key: string): void {
  try {
    storage.removeItem(key);
  } catch {
    // ignore
  }
}
