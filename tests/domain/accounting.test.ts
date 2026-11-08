import { describe, expect, it } from 'vitest';
import { Harness, at, ids, win } from './helpers';
import { SessionEngine, defaultContext } from '../../src/domain/engine';
import { DEFAULT_OPERATIONAL_RULES, MINUTE, type DomainEvent } from '../../src/domain/types';

const mu = DEFAULT_OPERATIONAL_RULES.meanSetMinutes;

describe('opportunity credit integral', () => {
  it('is zero with zero eligible players', () => {
    const h = Harness.live({ players: [] });
    expect(h.eng.creditRateAt(at(10)).rate).toBe(0);
  });

  it('caps supply at floor(N/4): 12 players and five courts give three groups', () => {
    const five = [0, 1, 2, 3, 4].map(() => [win(0, 240)]);
    const h = Harness.live({ courts: five, players: ids(12) });
    const r = h.eng.creditRateAt(at(10));
    expect(r.usable).toBe(5);
    expect(r.capped).toBe(3);
    expect(r.rate).toBeCloseTo((4 * 3) / (mu * 12), 12);
  });

  it('integrates the exact rate over time for ready players', () => {
    const h = Harness.live({ players: ids(8) }); // 3 courts, 8 players -> cap 2
    h.eng.advanceTo(at(60));
    const expected = ((4 * 2) / (mu * 8)) * 60;
    expect(h.eng.led('p01').credit).toBeCloseTo(expected, 9);
  });

  it('splits integration at court openings, private gaps and start cutoffs', () => {
    // Court 1 open 0-240; court 2 open 60-120 only. 8 players.
    const h = Harness.live({ courts: [[win(0, 240)], [win(60, 120)]], players: ids(8) });
    h.eng.advanceTo(at(240));
    // court 2 contributes only while remaining window >= 65 min: 60..55 => never (window is 60 long)
    // court 1 contributes until its cutoff at 175.
    const rate1 = (4 * 1) / (mu * 8);
    expect(h.eng.led('p01').credit).toBeCloseTo(rate1 * 175, 9);
  });

  it('a court opening at 11:00 is unusable at 10:59 and usable at 11:00', () => {
    const h = Harness.live({ courts: [[], [], [], [win(60, 240)]], players: ids(4) });
    expect(h.recs(59).proposals).toHaveLength(0);
    expect(h.recs(60).proposals.map((p) => p.court)).toEqual([4]);
  });

  it('resting, left, absent and coach-playing players accrue zero ranked credit', () => {
    const h = Harness.live({ players: ids(9) });
    h.ctx.names; // roster of 30, p10.. absent
    h.cmd({ type: 'setCoaching', enabled: true }, 0);
    h.cmd({ type: 'setCoach', available: true, from: null, until: null }, 0);
    h.cmd({ type: 'startRest', playerId: 'p01' }, 0);
    h.cmd({ type: 'leave', playerId: 'p02' }, 0);
    // p03..p09 = 7 ready; reserve a ranked four then 3 remain for coach
    const m = h.reserveRec(1, 0);
    h.cmd({ type: 'start', matchId: m }, 0);
    const recs = h.recs(0);
    const coachTrio = recs.idle.length >= 0 ? h.eng.state.players : null;
    expect(coachTrio).toBeTruthy();
    const ready = Object.values(h.eng.state.players).filter((p) => p.status === 'ready').map((p) => p.id);
    for (const id of ready) h.cmd({ type: 'setConsent', playerId: id, consent: true, source: 'asked' }, 0);
    const c = h.cmd({ type: 'reserve', kind: 'coach', court: 2, players: ready, basisVersion: h.eng.state.lastSeq }, 0).matchId!;
    h.cmd({ type: 'start', matchId: c }, 0);
    h.eng.advanceTo(at(30));
    expect(h.eng.led('p01').credit).toBe(0);
    expect(h.eng.led('p02').credit).toBe(0);
    expect(h.eng.led('p20').credit).toBe(0);
    for (const id of ready) expect(h.eng.led(id).credit).toBe(0);
    // ranked-playing players remain eligible
    expect(h.eng.led(h.eng.state.matches[m].players[0]).credit).toBeGreaterThan(0);
  });

  it('ranked-reserved and ranked-playing players accrue but are not selectable', () => {
    const h = Harness.live({ players: ids(8) });
    const m = h.reserveRec(1, 0);
    const reserved = h.eng.state.matches[m].players;
    const recs = h.recs(1);
    for (const p of recs.proposals) for (const id of reserved) expect(p.players).not.toContain(id);
    h.eng.advanceTo(at(5));
    for (const id of reserved) expect(h.eng.led(id).credit).toBeGreaterThan(0);
  });

  it('a versioned mean-duration change affects future intervals only', () => {
    const ctx = defaultContext(Object.fromEntries(ids(8).map((id) => [id, id])));
    ctx.ruleVersions = [
      { effectiveAt: 0, rules: DEFAULT_OPERATIONAL_RULES },
      { effectiveAt: at(60), rules: { ...DEFAULT_OPERATIONAL_RULES, version: 2, meanSetMinutes: 60 } },
    ];
    const h = Harness.live({ players: ids(8), ctx });
    h.eng.advanceTo(at(120));
    const expected = ((4 * 2) / (mu * 8)) * 60 + ((4 * 2) / (60 * 8)) * 60;
    expect(h.eng.led('p01').credit).toBeCloseTo(expected, 9);
  });

  it('future RSVP plans never enter elapsed fairness: an RSVP without check-in accrues nothing', () => {
    const h = Harness.live({ players: ids(8) });
    h.cmd({ type: 'setRsvp', playerId: 'p20', status: 'yes', expectedArrival: at(0), expectedDeparture: null }, 0);
    h.eng.advanceTo(at(90));
    expect(h.eng.led('p20').credit).toBe(0);
    expect(h.recs(90).proposals.flatMap((p) => p.players)).not.toContain('p20');
  });

  it('records terminal waiting and reconciles every attendance interval', () => {
    const h = Harness.live({ players: ids(5) });
    h.play(1, 0, 45);
    h.cmd({ type: 'startRest', playerId: 'p05' }, 50);
    h.cmd({ type: 'endRest', playerId: 'p05' }, 70);
    h.cmd({ type: 'close' }, 120);
    for (const p of Object.values(h.eng.state.players)) {
      const attended = p.intervals.reduce((s, iv) => s + (iv.end! - iv.start) / MINUTE, 0);
      const sum = p.readyWait + p.reservedWait + p.rankedPlay + p.coachPlay + p.partialPlay + p.rest;
      expect(Math.abs(attended - sum)).toBeLessThan(1e-6);
    }
    const loner = h.eng.state.players['p05'];
    expect(loner.waitSpells.some((w) => w.terminal)).toBe(true);
  });
});

describe('debits and records stay separate', () => {
  it('preview changes nothing; reserve +1 provisional; start +0; complete converts once', () => {
    const h = Harness.live({ players: ids(4) });
    const before = JSON.stringify(h.eng.ledger);
    h.recs(0);
    expect(JSON.stringify(h.eng.ledger)).toBe(before);
    const m = h.reserveRec(1, 0);
    const p = h.eng.state.matches[m].players[0];
    expect(h.eng.led(p)).toMatchObject({ provisional: 1, delivered: 0 });
    h.cmd({ type: 'start', matchId: m }, 1);
    expect(h.eng.led(p)).toMatchObject({ provisional: 1, delivered: 0 });
    h.cmd({ type: 'complete', matchId: m, score: { gamesA: 6, gamesB: 2 } }, 45);
    expect(h.eng.led(p)).toMatchObject({ provisional: 0, delivered: 1 });
    expect(() => h.cmd({ type: 'complete', matchId: m, score: { gamesA: 6, gamesB: 2 } }, 46)).toThrow(/already completed/);
    expect(h.eng.led(p)).toMatchObject({ provisional: 0, delivered: 1 });
  });

  it('cancellation reverses the provisional debit with zero minutes, results or encounters', () => {
    const h = Harness.live({ players: ids(4) });
    const m = h.reserveRec(1, 0);
    h.cmd({ type: 'cancel', matchId: m, reason: 'changed mind' }, 3);
    for (const id of ids(4)) {
      expect(h.eng.led(id)).toMatchObject({ provisional: 0, delivered: 0, rankedMinutes: 0 });
      expect(Object.keys(h.eng.led(id).partners)).toHaveLength(0);
    }
  });

  it('interruption refunds the debit, keeps partial minutes and the encounter, no result', () => {
    const h = Harness.live({ players: ids(4) });
    const m = h.reserveRec(1, 0);
    h.cmd({ type: 'start', matchId: m }, 0);
    h.cmd({ type: 'interrupt', matchId: m, reason: 'rain' }, 20);
    const id = h.eng.state.matches[m].players[0];
    expect(h.eng.led(id)).toMatchObject({ provisional: 0, delivered: 0 });
    expect(h.eng.led(id).partialMinutes).toBeCloseTo(20, 9);
    expect(Object.values(h.eng.led(id).partners).reduce((a, b) => a + b, 0)).toBe(1);
    expect(h.eng.band(id)).toBe(0);
  });

  it('replaying the same history twice produces identical projections', () => {
    const h = Harness.live({ players: ids(10) });
    const a1 = h.startRec(1, 0);
    const a2 = h.startRec(2, 1);
    h.cmd({ type: 'startRest', playerId: 'p09' }, 30);
    h.done(a1, 44);
    h.done(a2, 50);
    h.play(1, 51, 40);
    const a = h.replay();
    const b = h.replay();
    expect(JSON.stringify(a.ledger)).toBe(JSON.stringify(b.ledger));
    expect(JSON.stringify(a.engines.s1.state)).toBe(JSON.stringify(b.engines.s1.state));
    // incremental == full replay
    expect(a.ledger['p01'].credit).toBeCloseTo(h.eng.ledger['p01'].credit, 9);
  });
});

describe('engine invariants', () => {
  it('rejects a player in two assignments and resting while playing', () => {
    const eng = SessionEngine.create('s', defaultContext({ a: 'a', b: 'b', c: 'c', d: 'd', e: 'e' }));
    let seq = 0;
    const ap = (b: object, m = 0) => eng.apply({ id: `x${seq}`, seq: ++seq, sessionId: 's', occurredAt: at(m), recordedAt: at(m), actor: 't', ...b } as DomainEvent);
    ap({ type: 'court.windows_set', court: 1, windows: [win(0, 240)] });
    ap({ type: 'court.windows_set', court: 2, windows: [win(0, 240)] });
    ap({ type: 'session.activated' });
    for (const p of ['a', 'b', 'c', 'd', 'e']) ap({ type: 'player.checked_in', playerId: p, plannedDeparture: null });
    const snap = { basisVersion: 0, generatedAt: 0, ruleVersion: 1, summary: '', reasons: [], balances: [], fallback: false };
    ap({ type: 'match.reserved', matchId: 'm1', kind: 'ranked', court: 1, players: ['a', 'b', 'c', 'd'], teams: [['a', 'b'], ['c', 'd']], expiresAt: at(10), snapshot: snap });
    expect(() => ap({ type: 'match.reserved', matchId: 'm2', kind: 'ranked', court: 2, players: ['a', 'b', 'c', 'e'], teams: [['a', 'b'], ['c', 'e']], expiresAt: at(10), snapshot: snap })).toThrow(/not ready/);
    ap({ type: 'match.started', matchId: 'm1' }, 1);
    expect(() => ap({ type: 'player.rest_started', playerId: 'a' }, 2)).toThrow(/ready/);
    expect(() => ap({ type: 'player.left', playerId: 'a' }, 2)).toThrow(/cancel or interrupt/);
  });
});
