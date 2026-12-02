// Parity of the TypeScript rating engine with the Python reference (reference-engine/v2/mmc_ref/acr.py).
// The port is a shadow candidate: these tests establish that it computes the same thing as the reference,
// not that the model is validated for release.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AcrInputError, DEFAULT_ACR_CONFIG, PublicationRefused, fit, publish, sessionChallengeIndex, type AcrMatch } from '../../src/domain/v2/acr';

const cases = JSON.parse(readFileSync('fixtures/acr_vectors.json', 'utf8')) as any[];
const close = (a: number, b: number, tol = 2e-7) => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol * Math.max(1, Math.abs(b)));

describe('V2 rating engine: TypeScript equals the Python reference', () => {
  for (const [i, c] of cases.entries())
    it(`scenario ${i} (${c.kind}): ${c.matches.length} sets, as of week ${c.as_of}`, () => {
      const r = fit(c.matches as AcrMatch[], c.as_of, DEFAULT_ACR_CONFIG, c.entry);
      const w = c.expect;
      expect(r.converged).toBe(w.converged);
      expect(r.covarianceValid).toBe(w.covariance_valid);
      expect(r.components).toEqual(w.components);
      expect(r.comparableGlobally).toBe(w.comparable);
      expect(r.diagnostics.states).toBe(w.diagnostics.states);
      expect(r.diagnostics.matches).toBe(w.diagnostics.matches);
      close(r.diagnostics.objective, w.diagnostics.objective, 1e-9);
      expect(r.diagnostics.gradientInfNorm).toBeLessThanOrEqual(DEFAULT_ACR_CONFIG.gradientTol);
      if (w.diagnostics.hessian_min_eigenvalue !== null) close(r.diagnostics.hessianMinEigenvalue!, w.diagnostics.hessian_min_eigenvalue, 1e-6);
      if (w.diagnostics.hessian_condition !== null) close(r.diagnostics.hessianCondition!, w.diagnostics.hessian_condition, 1e-6);
      expect(Object.keys(r.players).sort()).toEqual(Object.keys(w.players).sort());
      for (const [p, e] of Object.entries<any>(w.players)) {
        const g = r.players[p];
        close(g.x, e.x);
        close(g.rating, Math.exp(e.x));
        if (e.sigma === null) expect(g.sigma).toBeNull();
        else {
          close(g.sigma!, e.sigma);
          close(g.interval![0], e.interval[0]);
          close(g.interval![1], e.interval[1]);
        }
        expect([g.sets, g.partners, g.opponents, g.component, g.weakContrast, g.status]).toEqual([e.sets, e.partners, e.opponents, e.component, e.weak, e.status]);
        expect(g.statusReasons).toEqual(e.reasons);
        expect(g.history.map((h) => h[0])).toEqual(e.history.map((h: number[]) => h[0]));
        g.history.forEach((h, k) => close(h[1], e.history[k][1]));
      }
      for (const pr of w.probes) {
        const got = r.contrast(pr.teams[0], pr.teams[1]);
        close(got.mean, pr.mean);
        if (pr.var === null) expect(got.variance).toBeNull();
        else close(got.variance!, pr.var);
        close(r.predictSetWin(pr.teams[0], pr.teams[1]), pr.p_win);
      }
      for (const [p, wk, x] of w.states) close(r.state(p, wk), x);
    });
});

describe('V2 rating engine: locked rules hold in the port', () => {
  const M = (id: string, week: number, a: [string, string], b: [string, string], ga: number, gb: number): AcrMatch => ({ id, week, teamA: a, teamB: b, gamesA: ga, gamesB: gb });
  it('everyone starts at 1.00 with the same prior, and a player with no sets stays there', () => {
    const r = fit([], 0, DEFAULT_ACR_CONFIG, { a: 0, b: 0 });
    expect(r.players.a.rating).toBe(1);
    expect(r.players.b.rating).toBe(1);
    expect(r.players.a.sigma).toBeCloseTo(0.5, 12);
    expect(r.players.a.status).toBe('provisional');
  });
  it('ratings may fall below 1 and have no ceiling', () => {
    const ms = Array.from({ length: 12 }, (_, i) => M(`m${i}`, 0, ['a', 'b'], ['c', 'd'], 6, 0));
    const r = fit(ms, 0);
    expect(r.players.a.rating).toBeGreaterThan(1);
    expect(r.players.c.rating).toBeLessThan(1);
  });
  it('uses no future evidence: a fit as of week 1 ignores week 2', () => {
    const early = [M('m1', 1, ['a', 'b'], ['c', 'd'], 6, 3)];
    const later = [...early, M('m2', 2, ['c', 'd'], ['a', 'b'], 6, 0)];
    expect(fit(later, 1).players.a.x).toBe(fit(early, 1).players.a.x);
  });
  it('refuses duplicate results, illegal scores and repeated players', () => {
    expect(() => fit([M('m1', 0, ['a', 'b'], ['c', 'd'], 6, 3), M('m1', 0, ['a', 'b'], ['c', 'd'], 6, 3)], 0)).toThrow(AcrInputError);
    expect(() => fit([M('m1', 0, ['a', 'b'], ['c', 'd'], 6, 5)], 0)).toThrow(AcrInputError);
    expect(() => fit([M('m1', 0, ['a', 'a'], ['c', 'd'], 6, 3)], 0)).toThrow(AcrInputError);
  });
  it('the score matters, not only the win: 6-0 moves more than 7-6', () => {
    const big = fit([M('m1', 0, ['a', 'b'], ['c', 'd'], 6, 0)], 0).players.a.x;
    const small = fit([M('m1', 0, ['a', 'b'], ['c', 'd'], 7, 6)], 0).players.a.x;
    expect(big).toBeGreaterThan(small);
    expect(small).toBeGreaterThan(0);
  });
  it('publication is refused for a stale run and never rewrites earlier snapshots', () => {
    const r = fit([M('m1', 0, ['a', 'b'], ['c', 'd'], 6, 3)], 0);
    expect(() => publish([], r, 3, 4)).toThrow(PublicationRefused);
    const h1 = publish([], r, 4, 4);
    const h2 = publish(h1, r, 5, 5);
    expect(h2).toHaveLength(2);
    expect(h2[0]).toBe(h1[0]);
  });
  it('session challenge index is capped and only moves for players who played', () => {
    expect(sessionChallengeIndex(0.1, 1.5, true)).toBeCloseTo(0.4, 12);
    expect(sessionChallengeIndex(0.1, 1.5, false)).toBe(0.1);
    expect(sessionChallengeIndex(0.1, 0.3, true)).toBeCloseTo(0.2, 12);
  });
});
