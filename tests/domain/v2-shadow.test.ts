// Shadow evaluation of the rating candidate: aggregate accuracy only, frozen predictions, no player ratings.
import { describe, expect, it } from 'vitest';
import type { CompMatch } from '../../src/domain/competition';
import { Rng } from '../../src/domain/v2/det';
import { LEGAL_SCORES, matchLoglik } from '../../src/domain/v2/likelihood';
import { shadowEvaluation } from '../../src/domain/v2/shadow';

function league(seed: number, sessions: number, spread: number) {
  const rng = new Rng(seed);
  const u = () => (rng.nextU32() + 0.5) / 4294967296;
  const ids = Array.from({ length: 12 }, (_, i) => `player-${i}`);
  const skill: Record<string, number> = {};
  ids.forEach((p, i) => (skill[p] = spread * ((i / 11) * 2 - 1)));
  const out: CompMatch[] = [];
  const order: string[] = [];
  for (let s = 0; s < sessions; s++) {
    const sid = `s${String(s).padStart(2, '0')}`;
    order.push(sid);
    const date = new Date(Date.UTC(2026, 0, 5 + 7 * s)).toISOString().slice(0, 10);
    for (let k = 0; k < 18; k++) {
      const four = rng.sample(ids, 4);
      const d = skill[four[0]] + skill[four[1]] - skill[four[2]] - skill[four[3]];
      const probs = LEGAL_SCORES.map(([a, b]) => Math.exp(matchLoglik(d, a, b, 0.25).logL));
      let x = u() * probs.reduce((p, q) => p + q, 0);
      let pick = LEGAL_SCORES[LEGAL_SCORES.length - 1];
      for (let i = 0; i < probs.length; i++) {
        x -= probs[i];
        if (x <= 0) {
          pick = LEGAL_SCORES[i];
          break;
        }
      }
      out.push({ id: `${sid}-m${k}`, sessionId: sid, date, teams: [[four[0], four[1]], [four[2], four[3]]], gamesA: pick[0], gamesB: pick[1], preSkill: null });
    }
  }
  return { matches: out, order };
}

describe('V2 shadow evaluation', () => {
  it('contains no player, no rating and no rank: aggregates only', () => {
    const { matches, order } = league(7, 6, 0.6);
    const text = JSON.stringify(shadowEvaluation(matches, order));
    expect(text).not.toMatch(/player-\d/);
    expect(text).not.toMatch(/"(rating|x|sigma|rank|interval|skill)"/);
    expect(text).toMatch(/Not an official rating/);
  });

  it('the first session is predicted from identical priors: exactly even, log loss ln 2', () => {
    const { matches, order } = league(3, 1, 0.6);
    const r = shadowEvaluation(matches, order);
    expect(r.scoredSets).toBe(18);
    expect(r.priorOnlySets).toBe(18);
    expect(r.meanLogLoss).toBeCloseTo(Math.log(2), 12);
    expect(r.informativeSets).toBe(0);
    expect(r.favouriteWinRate).toBeNull();
    expect(r.enoughData).toBe(false);
  });

  it('predictions are frozen: changing a later session does not change how an earlier one was scored', () => {
    const { matches, order } = league(11, 5, 0.6);
    const a = shadowEvaluation(matches, order);
    const flipped = matches.map((m) => (m.sessionId === 's04' ? { ...m, gamesA: m.gamesB, gamesB: m.gamesA } : m));
    const b = shadowEvaluation(flipped, order);
    expect(b.sessions.slice(0, 4)).toEqual(a.sessions.slice(0, 4));
    expect(b.sessions[4].meanLogLoss).not.toBe(a.sessions[4].meanLogLoss);
  });

  it('a corrected earlier result changes later predictions (evidence is the current revision)', () => {
    const { matches, order } = league(11, 5, 0.6);
    const a = shadowEvaluation(matches, order);
    const corrected = matches.map((m) => (m.sessionId === 's00' ? { ...m, gamesA: m.gamesB, gamesB: m.gamesA } : m));
    const b = shadowEvaluation(corrected, order);
    expect(b.sessions[1].meanLogLoss).not.toBe(a.sessions[1].meanLogLoss);
  });

  it('with real skill differences in the data it beats a coin flip; with none it does not pretend to', () => {
    const strong = league(21, 16, 0.8);
    const r = shadowEvaluation(strong.matches, strong.order);
    expect(r.meanLogLoss!).toBeLessThan(Math.log(2) - 0.03);
    expect(r.favouriteWinRate!).toBeGreaterThan(0.6);
    const flat = league(22, 16, 0);
    const f = shadowEvaluation(flat.matches, flat.order);
    expect(f.meanLogLoss!).toBeGreaterThan(Math.log(2) - 0.02);
    expect(Math.abs(f.favouriteWinRate! - 0.5)).toBeLessThan(0.1);
  });

  it('says plainly when there is too little data to judge', () => {
    const { matches, order } = league(5, 3, 0.6);
    expect(shadowEvaluation(matches, order).enoughData).toBe(false);
  });
});
