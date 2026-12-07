import { describe, expect, it } from 'vitest';
import type { MafiaFacts, PartyFacts } from '../game/commentary.js';
import { fallbackLine } from './fallback-lines.js';

const facts = (over: Partial<PartyFacts> = {}): PartyFacts => ({
  moment: 'ROUND_END',
  round: 1,
  totalRounds: 3,
  roundKind: 'PAIRS',
  multiplier: 1,
  standings: [
    { name: 'سامي', score: 500, rank: 1, roundPoints: 500 },
    { name: 'ليلى', score: 500, rank: 1, roundPoints: 500 },
    { name: 'رامي', score: 100, rank: 3, roundPoints: 100 },
  ],
  highlight: null,
  truthFound: null,
  ...over,
});

const every = (f: PartyFacts) => Array.from({ length: 12 }, (_, i) => fallbackLine(f, i));

describe('fallbackLine', () => {
  it('names everyone tied for first', () => {
    for (const line of every(facts())) {
      if (line.includes('رامي')) continue; // the "next round is yours" line
      expect(line).toContain('سامي وليلى');
    }
  });

  it('crowns the winner at game over', () => {
    for (const line of every(facts({ moment: 'GAME_OVER', round: 3 }))) {
      expect(line).toContain('سامي وليلى');
      expect(line).toMatch(/مبروك|البطولة/);
    }
  });

  it('never promises "more rounds" after the last one', () => {
    for (const line of every(facts({ round: 3 }))) expect(line).not.toContain('لسّا في جولات');
  });

  it('does not single out a "last place" when everyone is tied', () => {
    const tied = facts({
      standings: [
        { name: 'سامي', score: 0, rank: 1, roundPoints: 0 },
        { name: 'ليلى', score: 0, rank: 1, roundPoints: 0 },
      ],
    });
    for (const line of every(tied)) expect(line).not.toContain('الجولة الجاية إلك');
  });

  it('stays short enough for the TV', () => {
    for (const f of [facts(), facts({ round: 3 }), facts({ moment: 'GAME_OVER' })]) {
      for (const line of every(f)) expect(line.length).toBeLessThanOrEqual(160);
    }
  });
});

describe('fallbackLine (Mafia)', () => {
  const mafia = (over: Partial<MafiaFacts>): MafiaFacts => ({
    moment: 'MAFIA_DAWN',
    round: 1,
    outcome: null,
    out: null,
    votes: [],
    alive: ['سامي', 'ليلى', 'رامي', 'هبة'],
    mafiaLeft: 1,
    winner: null,
    mafia: [],
    ...over,
  });
  const all = (f: MafiaFacts) => Array.from({ length: 6 }, (_, i) => fallbackLine(f, i));

  it('dawn: names the victim and their role, or says nobody died', () => {
    for (const line of all(mafia({ outcome: 'KILLED', out: { name: 'رامي', role: 'DOCTOR' } }))) {
      expect(line).toContain('رامي');
      expect(line).toContain('دكتور');
    }
    for (const line of all(mafia({ outcome: 'SAVED' }))) expect(line).toContain('الدكتور');
    for (const line of all(mafia({ outcome: 'NO_KILL' }))) expect(line).toMatch(/ما حدا|كاملة/);
  });

  it('verdict: cheers a caught mafia, laments an innocent, teases a no-decision', () => {
    const caught = mafia({ moment: 'MAFIA_VERDICT', out: { name: 'هبة', role: 'MAFIA' } });
    for (const line of all(caught)) expect(line).toContain('من المافيا');
    const innocent = mafia({ moment: 'MAFIA_VERDICT', out: { name: 'هبة', role: 'VILLAGER' } });
    for (const line of all(innocent)) expect(line).toContain('أهل الحارة');
    for (const line of all(mafia({ moment: 'MAFIA_VERDICT' })))
      expect(line).not.toContain('undefined');
  });

  it('the end names the winners and the mafia', () => {
    const over = mafia({ moment: 'MAFIA_OVER', winner: 'TOWN', mafia: ['هبة', 'رامي'] });
    for (const line of all(over)) expect(line).toContain('هبة ورامي');
    for (const line of all({ ...over, winner: 'MAFIA' })) expect(line).toContain('مافيا');
  });
});
