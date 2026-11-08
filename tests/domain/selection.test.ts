import { describe, expect, it } from 'vitest';
import { chooseTeams, orderCandidates, selectFour, type Candidate } from '../../src/domain/selection';
import { Harness, ids } from './helpers';
import { SessionEngine } from '../../src/domain/engine';

const c = (id: string, balance: number, extra: Partial<Candidate> = {}): Candidate => ({ id, balance, readySince: 0, band: 0, partners: {}, opponents: {}, lastPartner: null, form: { w: 0, m: 0 }, ...extra });

describe('select four', () => {
  it('always includes the most-owed eligible player', () => {
    const cands = [c('a', 0.5), c('b', -2), c('c', 0), c('d', 0.1), c('e', -0.5)];
    const r = selectFour(cands, 0, 1, 9)!;
    expect(r.anchor.id).toBe('b');
    expect(r.four.map((p) => p.id)).toContain('b');
  });

  it('selects alternatives within tolerance, else strict fallback with explanation', () => {
    const r = selectFour([c('a', -3), c('b', -2.5), c('c', 0), c('d', 0.5), c('e', 1)], 0, 1, 9)!;
    expect(r.fallback).toBe(true);
    expect(r.four.map((p) => p.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(r.reasons.some((x) => x.code === 'strict_fallback')).toBe(true);
    const ok = selectFour([c('a', -1), c('b', -0.5), c('c', -0.2), c('d', 0), c('e', 0.5)], 0, 1, 9)!;
    expect(ok.fallback).toBe(false);
    for (const p of ok.four) expect(p.balance).toBeLessThanOrEqual(-1 + 1 + 1e-9);
  });

  it('prefers a same-result group, then fewer partner repeats', () => {
    const cands = [c('a', -1, { band: 1 }), c('b', -0.9, { band: -1 }), c('c', -0.8, { band: 1 }), c('d', -0.7, { band: -1 }), c('e', -0.6, { band: 1 }), c('f', -0.5, { band: 1 })];
    const r = selectFour(cands, 0, 1, 9)!;
    expect(r.four.map((p) => p.id).sort()).toEqual(['a', 'c', 'e', 'f']);
    expect(r.sameBand).toBe(true);
    // no same-band group possible: minimise partner repeats
    const r2 = selectFour([c('a', 0, { partners: { b: 1, c: 1, d: 1 } }), c('b', 0, { partners: { a: 1 } }), c('c', 0, { partners: { a: 1 } }), c('d', 0, { partners: { a: 1 } }), c('e', 0), c('f', 0)], 0, 1, 9)!;
    expect(r2.partnerRepeats).toBe(0);
  });

  it('is deterministic regardless of input order (exact ties broken by stable IDs)', () => {
    const cands = ['z', 'y', 'x', 'w', 'v', 'u'].map((id) => c(id, 0));
    const a = selectFour(cands, 0, 1, 9)!.four.map((p) => p.id);
    const b = selectFour([...cands].reverse(), 0, 1, 9)!.four.map((p) => p.id);
    expect(a).toEqual(b);
    expect(orderCandidates(cands)[0].id).toBe('u');
  });

  it('returns null with fewer than four eligible players', () => {
    expect(selectFour([c('a', 0), c('b', 0), c('c', 0)], 0, 1, 9)).toBeNull();
  });
});

describe('team split', () => {
  it('two winners and two losers with otherwise equal costs: one of each per team', () => {
    const t = chooseTeams([c('a', 0, { band: 1 }), c('b', 0, { band: 1 }), c('c', 0, { band: -1 }), c('d', 0, { band: -1 })]);
    for (const team of t.teams) {
      const bands = team.map((id) => (id === 'a' || id === 'b' ? 1 : -1));
      expect(bands.sort()).toEqual([-1, 1]);
    }
  });

  it('four winners from two prior teams: immediate former partners are split', () => {
    const t = chooseTeams([c('a', 0, { band: 1, lastPartner: 'b' }), c('b', 0, { band: 1, lastPartner: 'a' }), c('c', 0, { band: 1, lastPartner: 'd' }), c('d', 0, { band: 1, lastPartner: 'c' })]);
    expect(t.immediateRepeats).toBe(0);
    for (const [x, y] of t.teams) expect([x, y].sort().join()).not.toMatch(/^(a,b|c,d)$/);
  });

  it('avoids seasonal partner repeats when a valid partition exists', () => {
    const t = chooseTeams([c('a', 0, { partners: { b: 2 } }), c('b', 0, { partners: { a: 2 } }), c('c', 0), c('d', 0)]);
    expect(t.seasonRepeats).toBe(0);
  });
});

describe('progression with the live engine', () => {
  it('result bands start empty, come only from validated results and reset each Monday', () => {
    const h = Harness.live({ players: ids(8) });
    for (const id of ids(8)) expect(h.eng.band(id)).toBe(0);
    const m = h.play(1, 0, 44, { gamesA: 6, gamesB: 1 });
    const match = h.eng.state.matches[m];
    expect(h.eng.band(match.teams![0][0])).toBe(1);
    expect(h.eng.band(match.teams![1][0])).toBe(-1);
    // a new Monday: bands reset but partner history persists via the shared ledger
    const next = SessionEngine.create('s2', h.ctx, h.eng.ledger);
    expect(next.band(match.teams![0][0])).toBe(0);
    expect(Object.keys(next.led(match.teams![0][0]).partners)).toHaveLength(1);
  });

  it('a pending result supplies no band; a void removes the band', () => {
    const h = Harness.live({ players: ids(4) });
    const m = h.reserveRec(1, 0);
    h.cmd({ type: 'start', matchId: m }, 0);
    h.cmd({ type: 'complete', matchId: m, score: null }, 44);
    const p = h.eng.state.matches[m].players[0];
    expect(h.eng.band(p)).toBe(0);
    h.cmd({ type: 'recordResult', matchId: m, score: { gamesA: 6, gamesB: 4 } }, 45);
    expect(h.eng.band(p)).not.toBe(0);
    h.cmd({ type: 'voidResult', matchId: m, reason: 'disputed' }, 46);
    expect(h.eng.band(p)).toBe(0);
    expect(h.eng.led(p).delivered).toBe(1);
  });

  it('identical history gives identical recommendations', () => {
    const run = () => {
      const h = Harness.live({ players: ids(13) });
      const a = h.startRec(1, 0);
      const b = h.startRec(2, 0);
      const c3 = h.startRec(3, 0);
      h.done(a, 40);
      h.done(b, 47);
      h.done(c3, 51);
      return JSON.stringify(h.recs(52).proposals.map((p) => [p.court, p.players, p.teams, p.summary]));
    };
    expect(run()).toBe(run());
  });
});
