import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { champions, inPeriod, monthKey, performanceBoard, pointsBoard, weekKey, type BoardRow, type CompMatch, type Period } from '../../src/domain/competition';

// Parity with the Python reference (reference-engine/v2/mmc_ref/competition.py).
const cases = JSON.parse(readFileSync('fixtures/competition_vectors.json', 'utf8')) as {
  seed: number;
  players: string[];
  matches: CompMatch[];
  boards: Record<string, { kind: string; key: string | [string, string]; points: any[]; unranked: string[]; performance: any[]; performance_loose: any[] }>;
}[];

const shape = (rows: BoardRow[]) =>
  rows.map((r) => ({ player: r.player, rank: r.rank, played: r.played, wins: r.wins, losses: r.losses, points: r.points, games_for: r.gamesFor, games_against: r.gamesAgainst, sessions: r.sessions, win_rate: r.winRate, avg_differential: r.avgDifferential, tie_break_skipped: r.tieBreakSkipped }));
const refShape = (rows: any[]) => rows.map(({ opposition: _o, ...rest }) => rest);
const period = (kind: string, key: string | [string, string]): Period => (kind === 'all' ? { kind: 'all' } : kind === 'season' ? { kind: 'season', start: key[0], end: key[1] } : ({ kind, key } as Period));

describe('competition engine V2: parity with the reference', () => {
  for (const c of cases)
    for (const [name, b] of Object.entries(c.boards))
      it(`seed ${c.seed} ${name}`, () => {
        const sel = c.matches.filter((m) => inPeriod(m, period(b.kind, b.key)));
        const pts = pointsBoard(sel, c.players);
        expect(shape(pts.rows)).toEqual(refShape(b.points));
        expect(pts.unranked).toEqual(b.unranked);
        expect(shape(performanceBoard(sel))).toEqual(refShape(b.performance));
        expect(shape(performanceBoard(sel, 4, 2))).toEqual(refShape(b.performance_loose));
        for (const [i, r] of pts.rows.entries()) {
          if (b.points[i].opposition === null) expect(r.opposition).toBeNull();
          else expect(r.opposition).toBeCloseTo(b.points[i].opposition, 12);
        }
      });
});

const M = (id: number, a: string, b: string, gamesA: number, gamesB: number, sessionId = 's1', date = '2026-12-07'): CompMatch => ({ id: String(id), sessionId, date, teams: [a.split(''), b.split('')], gamesA, gamesB });

describe('competition engine V2: locked rules (COMP-T02)', () => {
  it('gives one point to each winning player and nothing for the margin', () => {
    const { rows, unranked } = pointsBoard([M(1, 'ab', 'cd', 6, 0), M(2, 'ac', 'bd', 7, 6)], ['a', 'b', 'c', 'd', 'e']);
    const by = Object.fromEntries(rows.map((r) => [r.player, r.points]));
    expect(by).toEqual({ a: 2, b: 1, c: 1, d: 0 });
    expect(rows.reduce((s, r) => s + r.points, 0)).toBe(4);
    expect(unranked).toEqual(['e']);
  });

  it('shares places and skips the next number', () => {
    const { rows } = pointsBoard([M(1, 'ab', 'cd', 6, 3)]);
    expect(rows.map((r) => r.rank)).toEqual([1, 1, 3, 3]);
    expect(champions(rows)).toEqual(['a', 'b']);
  });

  it('resets points each session and treats a season end date as exclusive', () => {
    const ms = [M(1, 'ab', 'cd', 6, 3, 's1', '2026-12-07'), M(2, 'cd', 'ab', 6, 3, 's2', '2026-12-14')];
    expect(champions(pointsBoard(ms.filter((m) => inPeriod(m, { kind: 'session', key: 's2' }))).rows)).toEqual(['c', 'd']);
    expect(ms.filter((m) => inPeriod(m, { kind: 'season', start: '2026-12-01', end: '2026-12-14' }))).toHaveLength(1);
  });

  it('starts weeks on Monday and uses calendar months', () => {
    expect(weekKey('2026-12-13')).toBe('2026-12-07');
    expect(weekKey('2026-12-14')).toBe('2026-12-14');
    expect(monthKey('2026-12-07')).toBe('2026-12');
  });

  it('has no qualified performance champion when nobody meets the minimum', () => {
    expect(performanceBoard([M(1, 'ab', 'cd', 6, 3)])).toEqual([]);
  });

  it('rejects the same match counted twice', () => {
    expect(() => pointsBoard([M(1, 'ab', 'cd', 6, 3), M(1, 'ab', 'cd', 6, 3)])).toThrow(/duplicate/);
  });
});
