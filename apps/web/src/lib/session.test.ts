import { beforeEach, describe, expect, it } from 'vitest';
import { hostSession, playerSession } from './session';

const seat = { roomCode: 'BCDF', playerId: 'p1', playerToken: 't'.repeat(43), nickname: 'لينا' };

describe('playerSession', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  it('save() makes the seat auto-resumable in this tab AND remembered in the browser', () => {
    playerSession.save(seat);
    expect(playerSession.current()).toEqual(seat);
    expect(playerSession.remembered()).toEqual(seat);
  });

  it('a new tab only sees the remembered seat, so it does not auto-steal it', () => {
    playerSession.save(seat);
    sessionStorage.clear(); // simulate a different tab
    expect(playerSession.current()).toBeNull();
    expect(playerSession.remembered()).toEqual(seat);
  });

  it('forgetInThisTab() stops auto-resume here but keeps the browser memory', () => {
    playerSession.save(seat);
    playerSession.forgetInThisTab();
    expect(playerSession.current()).toBeNull();
    expect(playerSession.remembered()).toEqual(seat);
  });

  it('ignores corrupted or tampered storage instead of crashing', () => {
    sessionStorage.setItem('sahra:player', '{not json');
    localStorage.setItem('sahra:player', JSON.stringify({ roomCode: 42 }));
    expect(playerSession.current()).toBeNull();
    expect(playerSession.remembered()).toBeNull();
  });

  it("clear() in one tab doesn't erase a seat another tab saved more recently", () => {
    playerSession.save(seat); // this tab
    const otherTabSeat = { ...seat, playerId: 'p2', nickname: 'سامي' };
    localStorage.setItem('sahra:player', JSON.stringify(otherTabSeat)); // another tab saved later
    playerSession.clear(); // e.g. this tab got kicked
    expect(playerSession.current()).toBeNull();
    expect(playerSession.remembered()).toEqual(otherTabSeat);
  });

  it('clear() forgets the browser-wide seat when it is this one', () => {
    playerSession.save(seat);
    playerSession.clear();
    expect(playerSession.remembered()).toBeNull();
  });
});

describe('hostSession', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  it('falls back to localStorage so a reopened TV tab gets its room back', () => {
    hostSession.save({ roomCode: 'BCDF', hostToken: 'h'.repeat(43) });
    sessionStorage.clear();
    expect(hostSession.load()).toEqual({ roomCode: 'BCDF', hostToken: 'h'.repeat(43) });
  });
});
