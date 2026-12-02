// Parity of the TypeScript Adaptive Matchmaking Engine with the Python reference
// (reference-engine/v2/mmc_ref/ame.py, fixtures from make_ame_vectors.py).
// The chosen quartets, teams, courts, objective, relaxations, alternatives and explanations must be identical;
// floating-point quantities must agree to 1e-9. The time budget is lifted on both sides so the search is a
// pure function of its inputs.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_AME_PARAMS, approve, fallback, propose, tables, type History, type MatchQuality, type Skills } from '../../src/domain/v2/ame';
import { FairnessError, FreSession } from '../../src/domain/v2/fre';
import { matchLoglik, setWinProbability } from '../../src/domain/v2/likelihood';

const fx = JSON.parse(readFileSync('fixtures/ame_vectors.json', 'utf8')) as any;
const P = { ...DEFAULT_AME_PARAMS, solverBudgetMs: 1e10 };
const MIN = 60_000;
const close = (a: number, b: number, tol = 1e-9) => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol * Math.max(1, Math.abs(b)));

describe('V2 likelihood: TypeScript equals the Python reference', () => {
  it(`exact-score log-likelihood and derivatives (${fx.likelihood.length} points)`, () => {
    for (const [d, a, b, ll, d1, d2] of fx.likelihood) {
      const r = matchLoglik(d, a, b, 0.25, 24);
      close(r.logL, ll);
      close(r.d1, d1);
      close(r.d2, d2);
    }
  });
  it('set-win probability with rating uncertainty', () => {
    for (const [d, v, q] of fx.set_win) close(setWinProbability(d, v, 0.25), q);
  });
  it('tabulated set-win and Fisher information', () => {
    const T = tables(P);
    for (const [d, q, info] of fx.tables) {
      close(T.q(d), q);
      close(T.info(d), info);
    }
  });
});

describe('V2 Adaptive Matchmaking Engine: TypeScript equals the Python reference', () => {
  let proposals = 0;
  let bounded = 0;
  for (const [i, c] of (fx.scenarios as any[]).entries())
    it(`scenario ${i}: ${c.setup.players.length} players, ${c.setup.courts} courts, skills ${c.setup.skills.version}`, () => {
      const s = new FreSession({ seed: c.setup.seed });
      for (let k = 1; k <= c.setup.courts; k++) s.addCourt(`c${k}`, [[0, 240 * MIN]]);
      for (const p of c.setup.players) s.addPlayer(p);
      const skills: Skills = { ...c.setup.skills, defaultVar: 0.25 };
      const hist: History = c.setup.history;
      let last: ReturnType<typeof propose> | null = null;
      for (const st of c.steps) {
        const a = st.args;
        if (st.op === 'propose') {
          s.advance(a[0]); // the reference advances the session it is given
          const got = propose(s, a[0], skills, hist, P, a[1]);
          const want = st.proposal;
          proposals++;
          if (!want.exact) bounded++;
          expect(got.assignments.map((x) => [x.court, x.team_a, x.team_b])).toEqual(want.assignments.map((x: any) => [x.court, x.team_a, x.team_b]));
          expect(got.exact).toBe(want.exact);
          expect(got.approximate_reason).toBe(want.approximate_reason);
          expect(got.evaluated).toBe(want.evaluated);
          expect(got.input_version).toBe(want.input_version);
          expect(got.expires_at).toBe(want.expires_at);
          expect(got.mandatory).toEqual(want.mandatory);
          expect(got.boundary_tier_pool).toEqual(want.boundary_tier_pool);
          expect(got.relaxations).toEqual(want.relaxations);
          expect(got.waiting_reason).toBe(want.waiting_reason);
          expect(got.protected_unserved).toEqual(want.protected_unserved);
          expect(got.explanation).toEqual(want.explanation);
          expect(Object.keys(got.fairness)).toEqual(Object.keys(want.fairness));
          for (const q of Object.keys(want.fairness)) expect([...got.fairness[q]]).toEqual(want.fairness[q]);
          expect(got.objective.length).toBe(want.objective.length);
          got.objective.forEach((v, j) => (j === 3 ? close(v, want.objective[j]) : expect(v + 0).toBe(want.objective[j] + 0)));
          got.assignments.forEach((x, j) => {
            const g = x.quality as MatchQuality;
            const w = want.assignments[j].quality;
            close(g.Q, w.Q);
            for (const term of ['B', 'S', 'K', 'P', 'I', 'V'] as const) close(g.terms[term], w.terms[term]);
            close(g.d, w.d);
            close(g.d_var, w.d_var);
            close(g.set_win_a, w.set_win_a);
            expect(g.sides).toEqual(w.sides);
            expect(g.info_available).toBe(w.info_available);
          });
          if (JSON.stringify(got.alternatives.map((x) => x.matches.map((m) => [m.team_a, m.team_b]))) !== JSON.stringify(want.alternatives.map((x: any) => x.matches.map((m: any) => [m.team_a, m.team_b])))) console.log(JSON.stringify({ got: got.alternatives, want: want.alternatives, obj: got.objective, exact: got.exact }));
          expect(got.alternatives.map((x) => x.matches.map((m) => [m.team_a, m.team_b]))).toEqual(want.alternatives.map((x: any) => x.matches.map((m: any) => [m.team_a, m.team_b])));
          expect(fallback(s, a[0], skills, P).assignments.map((x) => [x.team_a, x.team_b, x.court])).toEqual(st.fallback_teams);
          last = got;
        } else if (st.op === 'approve') approve(s, last!, a[0], a[1]);
        else {
          let err: string | null = null;
          try {
            if (st.op === 'check_in') s.checkIn(a[0], a[1]);
            else if (st.op === 'rest') s.rest(a[0], a[1]);
            else if (st.op === 'return_') s.returnFromRest(a[0], a[1]);
            else if (st.op === 'start') s.start(a[0], a[1]);
            else if (st.op === 'finish') s.finish(a[0], a[1], a[2], a[3]);
            else throw new Error(`unknown op ${st.op}`);
          } catch (e) {
            if (!(e instanceof FairnessError)) throw e;
            err = 'FairnessError';
          }
          expect(err !== null).toBe(st.error !== undefined);
        }
      }
    });
  it('covers exhaustive and bounded searches', () => {
    expect(proposals).toBe(309);
    expect(bounded).toBeGreaterThan(40);
  });
});
