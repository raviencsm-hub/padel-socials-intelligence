// Experimental Performance Index: parity with the Python reference and the roadmap's worked examples.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { PI_VERSION, PiInputError, performanceIndex, type PiMatch } from '../../src/domain/v2/performance';

const fx = JSON.parse(fs.readFileSync('fixtures/pi_vectors.json', 'utf8')) as { version: string; scenarios: { seed: number; players: string[]; matches: PiMatch[]; rows: any[] }[] };
const m = (i: number, a: string[], b: string[], ga: number, gb: number, q: number | null): PiMatch => ({ id: `m${i}`, teams: [a, b], gamesA: ga, gamesB: gb, qA: q });

describe('Performance Index (experimental candidate)', () => {
  it('has the same version as the reference', () => expect(fx.version).toBe(PI_VERSION));
  for (const s of fx.scenarios)
    it(`matches the Python reference, scenario seed ${s.seed}`, () => {
      const rows = performanceIndex(s.matches, s.players);
      expect(rows.length).toBe(s.rows.length);
      rows.forEach((r, i) => {
        const e = s.rows[i];
        expect(r.player).toBe(e.player);
        expect([r.available, r.n, r.missing, r.wins]).toEqual([e.available, e.n, e.missing, e.wins]);
        for (const k of ['expectedWins', 'actualMinusExpected', 'pi', 'se'] as const) {
          if (e[k] === null) expect(r[k]).toBeNull();
          else expect(r[k]).toBeCloseTo(e[k], 12);
        }
        expect(r.perMatch.map((x) => [x.id, x.y])).toEqual(e.perMatch.map((x: any) => [x.id, x.y]));
      });
    });
  it('roadmap examples: 6 wins when 8 expected gives -0.20; 5 wins when 3 expected gives +0.20', () => {
    const a = Array.from({ length: 10 }, (_, i) => m(i, ['x', 'p'], ['y', 'z'], i < 6 ? 6 : 3, i < 6 ? 3 : 6, 0.8));
    expect(performanceIndex(a).find((r) => r.player === 'x')!.pi).toBeCloseTo(-0.2, 12);
    const b = Array.from({ length: 10 }, (_, i) => m(i, ['x', 'p'], ['y', 'z'], i < 5 ? 6 : 3, i < 5 ? 3 : 6, 0.3));
    expect(performanceIndex(b).find((r) => r.player === 'x')!.pi).toBeCloseTo(0.2, 12);
  });
  it('is unavailable, never zero, without a frozen prediction; missing sets are counted', () => {
    const rows = performanceIndex([m(1, ['a', 'b'], ['c', 'd'], 6, 2, null)], ['e']);
    expect(rows.every((r) => !r.available && r.pi === null && r.se === null)).toBe(true);
    expect(rows.map((r) => r.missing)).toEqual([1, 1, 1, 1, 0]);
  });
  it('residuals of the four players of a set sum to zero', () => {
    const rows = performanceIndex([m(1, ['a', 'b'], ['c', 'd'], 6, 2, 0.7), m(2, ['a', 'c'], ['b', 'd'], 4, 6, 0.4)]);
    expect(rows.reduce((s, r) => s + r.actualMinusExpected, 0)).toBeCloseTo(0, 12);
  });
  it('rejects an invalid probability and a duplicate set', () => {
    expect(() => performanceIndex([m(1, ['a', 'b'], ['c', 'd'], 6, 2, 1.2)])).toThrow(PiInputError);
    expect(() => performanceIndex([m(1, ['a', 'b'], ['c', 'd'], 6, 2, 0.5), m(1, ['a', 'b'], ['c', 'd'], 6, 2, 0.5)])).toThrow(PiInputError);
  });
});
