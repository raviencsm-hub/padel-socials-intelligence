import { describe, expect, it } from 'vitest';
import { LEVEL_RULES, computeLevels, expectedScore, levelRanks, type RatedSet } from '../../src/domain/rating';

const set = (sessionId: string, at: number, a: string[], b: string[], winner: 0 | 1): RatedSet => ({ sessionId, at, teams: [a, b], winner });
const P = ['a', 'b', 'c', 'd', 'e'];

describe('player level', () => {
  it('everyone starts at 1.00 and is unrated until a set counts', () => {
    const l = computeLevels(P, [], []);
    for (const id of P) expect(l[id]).toMatchObject({ level: 1, sets: 0, status: 'unrated', lastChange: null, history: [] });
    expect(levelRanks(l).a).toBeNull();
  });

  it('between equal teams the winners gain exactly what the losers lose', () => {
    const l = computeLevels(P, [set('s1', 1, ['a', 'b'], ['c', 'd'], 0)], ['s1']);
    expect(l.a.level).toBeCloseTo(1 + LEVEL_RULES.kProvisional / 2, 10);
    expect(l.b.level).toBeCloseTo(l.a.level, 10);
    expect(l.c.level).toBeCloseTo(1 - LEVEL_RULES.kProvisional / 2, 10);
    expect(l.a.status).toBe('provisional');
    expect(l.e.status).toBe('unrated');
    expect(l.a.lastChange).toBeCloseTo(0.04, 10);
  });

  it('beating a stronger team earns more than beating a weaker one', () => {
    expect(expectedScore(1, 1)).toBeCloseTo(0.5, 10);
    expect(expectedScore(1.5, 1)).toBeCloseTo(10 / 11, 10);
    // a and b win three times to move ahead, then lose once to c and d.
    const sets = [1, 2, 3].map((i) => set('s1', i, ['a', 'b'], ['c', 'd'], 0));
    const before = computeLevels(P, sets, ['s1']);
    const after = computeLevels(P, [...sets, set('s1', 4, ['a', 'b'], ['c', 'd'], 1)], ['s1']);
    const upsetGain = after.c.level - before.c.level;
    expect(upsetGain).toBeGreaterThan(LEVEL_RULES.kProvisional / 2);
    expect(before.a.level - after.a.level).toBeCloseTo(upsetGain, 10);
  });

  it('a level becomes established after eight counted sets and then moves more slowly', () => {
    const sets = Array.from({ length: 8 }, (_, i) => set('s1', i, ['a', 'b'], ['c', 'd'], (i % 2) as 0 | 1));
    const l = computeLevels(P, sets, ['s1']);
    expect(l.a.status).toBe('established');
    const next = computeLevels(P, [...sets, set('s1', 99, ['a', 'b'], ['c', 'd'], 0)], ['s1']);
    const e = expectedScore((l.a.level + l.b.level) / 2, (l.c.level + l.d.level) / 2);
    expect(next.a.level - l.a.level).toBeCloseTo(LEVEL_RULES.kEstablished * (1 - e), 10);
  });

  it('keeps one history point per session and reports the change in the latest one', () => {
    const l = computeLevels(P, [set('s1', 1, ['a', 'b'], ['c', 'd'], 0), set('s2', 1, ['a', 'c'], ['b', 'd'], 0), set('s2', 2, ['a', 'd'], ['b', 'c'], 0)], ['s1', 's2']);
    expect(l.a.history.map((h) => h.sessionId)).toEqual(['s1', 's2']);
    expect(l.a.history[1].level).toBeCloseTo(l.a.level, 10);
    expect(l.a.lastChange).toBeCloseTo(l.a.level - l.a.history[0].level, 10);
    expect(l.a.history[1].sets).toBe(3);
  });

  it('does not depend on the order the sets are supplied in, and a removed result is simply not counted', () => {
    const sets = [set('s1', 1, ['a', 'b'], ['c', 'd'], 0), set('s1', 2, ['a', 'c'], ['b', 'd'], 1), set('s2', 1, ['a', 'd'], ['b', 'c'], 0)];
    const x = computeLevels(P, sets, ['s1', 's2']);
    const y = computeLevels(P, [...sets].reverse(), ['s1', 's2']);
    expect(y).toEqual(x);
    const voided = computeLevels(P, sets.slice(0, 2), ['s1', 's2']);
    expect(voided.a.sets).toBe(2);
  });

  it('equal levels share a place', () => {
    const l = computeLevels(P, [set('s1', 1, ['a', 'b'], ['c', 'd'], 0)], ['s1']);
    expect(levelRanks(l)).toEqual({ a: 1, b: 1, c: 3, d: 3, e: null });
  });
});
