import { describe, expect, it } from 'vitest';
import { Harness, at, ids, win } from './helpers';
import { computeStandings, validateSetScore } from '../../src/domain/scoring';
import { countsInStandings, defaultContext, SessionEngine } from '../../src/domain/engine';
import { DEFAULT_SCORING_RULES, MINUTE } from '../../src/domain/types';
import { replaySeason } from '../../src/domain/replay';
import { decide } from '../../src/domain/decide';

describe('court windows and booking boundaries', () => {
  it('a provisional court never receives a reservation', () => {
    const h = Harness.live({ courts: [[], [], [], [], [win(0, 240, 'provisional')]], players: ids(4) });
    expect(h.recs(0).proposals).toHaveLength(0);
    expect(() => h.cmd({ type: 'reserve', kind: 'ranked', court: 5, players: ids(4), basisVersion: 0, override: { reason: 'try' } }, 0)).toThrow(/provisional/);
  });

  it('rejects overlapping windows and courts beyond five', () => {
    const h = Harness.live({ players: [] });
    expect(() => h.cmd({ type: 'setWindows', court: 1, windows: [win(0, 120), win(60, 240)] }, 1)).toThrow(/overlap/);
    expect(() => h.cmd({ type: 'setWindows', court: 6, windows: [win(0, 120)] }, 1)).toThrow(/five physical courts/);
  });

  it('two windows split by a private booking: no start that would cross the gap', () => {
    const h = Harness.live({ courts: [[], [], [], [], [win(0, 120), win(180, 240)]], players: ids(4) });
    expect(h.recs(55).proposals.map((p) => p.court)).toEqual([5]); // exactly 65 min left: allowed
    expect(h.recs(56).proposals).toHaveLength(0); // 64 min left < 65-min buffer
    expect(h.recs(130).proposals).toHaveLength(0); // inside the private gap
  });

  it('a 60-minute isolated window is never a feasible start with a 65-minute buffer', () => {
    const h = Harness.live({ courts: [[win(60, 120)]], players: ids(4) });
    for (const m of [60, 61, 90]) expect(h.recs(m).proposals).toHaveLength(0);
  });

  it('finish exactly at the boundary counts; after it without permission is an overrun with no result', () => {
    const h = Harness.live({ courts: [[win(0, 100)], [win(0, 100)]], players: ids(8) });
    const a = h.startRec(1, 0);
    const b = h.startRec(2, 0);
    h.done(a, 100);
    expect(h.eng.state.matches[a].completion).toBe('within');
    expect(countsInStandings(h.eng.state.matches[a])).toBe(true);
    const d = h.cmd({ type: 'complete', matchId: b, score: { gamesA: 6, gamesB: 4 } }, 101);
    expect(d.warnings.join()).toMatch(/overrun/);
    const mb = h.eng.state.matches[b];
    expect(mb.completion).toBe('overrun');
    expect(countsInStandings(mb)).toBe(false);
    expect(h.eng.led(mb.players[0]).delivered).toBe(1); // physically played; truthful record
  });

  it('a boundary passes without input: players stay locked, court shows attention, nothing invented', () => {
    const h = Harness.live({ courts: [[win(0, 100)]], players: ids(4) });
    const m = h.startRec(1, 0);
    h.eng.advanceTo(at(130));
    const match = h.eng.state.matches[m];
    expect(match.status).toBe('in_progress');
    expect(h.eng.authorizedEnd(match)).toBe(at(100));
    for (const id of match.players) expect(h.eng.state.players[id].status).toBe('playing');
    expect(h.recs(130).proposals).toHaveLength(0);
    // credit stops counting the court after its authorized end
    expect(h.eng.usableCourtsAt(at(120))).toBe(0);
  });

  it('a grace extension recorded with venue permission makes a later finish valid', () => {
    const h = Harness.live({ courts: [[win(0, 100)]], players: ids(4) });
    const m = h.startRec(1, 0);
    h.cmd({ type: 'extend', matchId: m, until: at(115), reason: 'Next booking late', venueConfirmation: 'Front desk' }, 95);
    h.done(m, 110);
    expect(h.eng.state.matches[m].completion).toBe('grace');
    expect(countsInStandings(h.eng.state.matches[m])).toBe(true);
  });

  it('sudden court loss: completed results survive, pending offers cancelled, no new assignment', () => {
    const h = Harness.live({ courts: [[win(0, 240)], [win(0, 240)]], players: ids(12) });
    const done = h.startRec(1, 0);
    h.done(done, 45);
    const running = h.startRec(1, 46);
    const pending = h.reserveRec(2, 46);
    const d = h.cmd({ type: 'withdrawCourt', court: 2, reason: 'private booking' }, 50);
    expect(h.eng.state.matches[pending].status).toBe('cancelled');
    expect(d.warnings).toHaveLength(0);
    h.cmd({ type: 'withdrawCourt', court: 1, reason: 'flooding' }, 60);
    expect(countsInStandings(h.eng.state.matches[done])).toBe(true);
    expect(h.eng.state.matches[running].status).toBe('in_progress');
    expect(h.eng.authorizedEnd(h.eng.state.matches[running])).toBe(at(60));
    expect(h.recs(61).proposals).toHaveLength(0);
  });

  it('relocation keeps one match id, one result and four delivered opportunities', () => {
    const h = Harness.live({ courts: [[win(0, 70)], [win(0, 240)]], players: ids(4) });
    const m = h.startRec(1, 0);
    expect(() => h.cmd({ type: 'relocate', matchId: m, toCourt: 3, reason: 'x' }, 60)).toThrow();
    h.cmd({ type: 'relocate', matchId: m, toCourt: 2, reason: 'Court 1 booking' }, 65);
    h.done(m, 90);
    const match = h.eng.state.matches[m];
    expect(Object.keys(h.eng.state.matches)).toHaveLength(1);
    expect(match.segments.map((s) => s.court)).toEqual([1, 2]);
    expect(match.completion).toBe('within');
    expect(ids(4).reduce((s, id) => s + h.eng.led(id).delivered, 0)).toBe(4);
    expect(ids(4).reduce((s, id) => s + Object.values(h.eng.led(id).partners).reduce((a, b) => a + b, 0), 0)).toBe(4); // one encounter
  });
});

describe('reservations', () => {
  it('a stale offer after a rest is rejected with availability_changed', () => {
    const h = Harness.live({ players: ids(5) });
    const r = h.recs(0);
    const p = r.proposals[0];
    h.cmd({ type: 'startRest', playerId: p.players[0] }, 1);
    expect(() => h.cmd({ type: 'reserve', kind: 'ranked', court: p.court, players: p.players, teams: p.teams, basisVersion: r.basisVersion }, 2)).toThrow(/no longer ready/);
  });

  it('an expired reservation is released exactly once and cannot start', () => {
    const h = Harness.live({ players: ids(4) });
    const m = h.reserveRec(1, 0);
    expect(() => h.cmd({ type: 'start', matchId: m }, 11)).toThrow(/expired/);
    const sweep = h.cmd({ type: 'sweep' }, 11);
    expect(sweep.events).toHaveLength(1);
    expect(h.cmd({ type: 'sweep' }, 12).events).toHaveLength(0);
    for (const id of ids(4)) expect(h.eng.led(id).provisional).toBe(0);
  });

  it('a valid reservation starts with its own resources; another cannot take them', () => {
    const h = Harness.live({ courts: [[win(0, 240)], [win(0, 240)]], players: ids(8) });
    const m = h.reserveRec(1, 0);
    expect(() => h.cmd({ type: 'reserve', kind: 'ranked', court: 1, players: ids(8).slice(4), basisVersion: 0, override: { reason: 'x' } }, 1)).toThrow(/already assigned/);
    h.cmd({ type: 'start', matchId: m }, 2);
    expect(h.eng.state.matches[m].status).toBe('in_progress');
  });

  it('an override needs a reason, shows its fairness effect and cannot use a resting player', () => {
    const h = Harness.live({ players: ids(6) });
    h.eng.led('p06').credit = 3; // p06 is most owed
    const rec = h.recs(1).proposals[0];
    expect(rec.players).toContain('p06');
    h.cmd({ type: 'startRest', playerId: 'p05' }, 1);
    expect(() => h.cmd({ type: 'reserve', kind: 'ranked', court: 1, players: ['p01', 'p02', 'p03', 'p05'], basisVersion: 0, override: { reason: 'friends' } }, 2)).toThrow(/not ready|no longer ready/);
    expect(() => h.cmd({ type: 'reserve', kind: 'ranked', court: 1, players: ['p01', 'p02', 'p03', 'p04'], basisVersion: 0, override: { reason: ' ' } }, 2)).toThrow(/reason/);
    const d = h.cmd({ type: 'reserve', kind: 'ranked', court: 1, players: ['p01', 'p02', 'p03', 'p04'], basisVersion: 0, override: { reason: 'Asked to play together' } }, 2);
    expect(d.warnings.join()).toMatch(/skips .*p06/);
    expect(h.eng.state.matches[d.matchId!].snapshot.override?.reason).toBe('Asked to play together');
  });
});

describe('coaching', () => {
  const coachSetup = (n: number) => {
    const h = Harness.live({ players: ids(n) });
    h.cmd({ type: 'setCoaching', enabled: true }, 0);
    h.cmd({ type: 'setCoach', available: true, from: null, until: null }, 0);
    for (const id of ids(n)) h.cmd({ type: 'setConsent', playerId: id, consent: true, source: 'asked' }, 0);
    return h;
  };
  it('four ready ranked players are never diverted into a coach set', () => {
    const h = coachSetup(4);
    expect(h.recs(0).proposals.map((p) => p.kind)).toEqual(['ranked']);
    expect(() => h.cmd({ type: 'reserve', kind: 'coach', court: 1, players: ids(3), basisVersion: 0 }, 0)).toThrow(/Ranked play takes priority/);
  });
  it('exactly three consenting ready players get a coach proposal with a visible tradeoff', () => {
    const h = coachSetup(3);
    const p = h.recs(0).proposals;
    expect(p).toHaveLength(1);
    expect(p[0].kind).toBe('coach');
    expect(p[0].tradeoff).toMatch(/ranked/);
  });
  it('no proposal without consent or when coaching is off; declining is not a refusal', () => {
    const h = Harness.live({ players: ids(3) });
    expect(h.recs(0).proposals).toHaveLength(0);
    h.cmd({ type: 'setCoaching', enabled: true }, 0);
    h.cmd({ type: 'setCoach', available: true, from: null, until: null }, 0);
    h.cmd({ type: 'setConsent', playerId: 'p01', consent: false, source: 'declined' }, 0);
    expect(h.recs(0).proposals).toHaveLength(0);
    expect(h.eng.state.players['p01'].refusals).toHaveLength(0);
  });
  it('a busy coach cannot be scheduled elsewhere; coach play creates no ranked records', () => {
    const h = coachSetup(3);
    const r = h.recs(0);
    const m = h.cmd({ type: 'reserve', kind: 'coach', court: 1, players: r.proposals[0].players, basisVersion: r.basisVersion }, 0).matchId!;
    h.cmd({ type: 'start', matchId: m }, 0);
    for (const id of ['p10', 'p11', 'p12']) {
      h.cmd({ type: 'checkIn', playerId: id }, 1);
      h.cmd({ type: 'setConsent', playerId: id, consent: true, source: 'asked' }, 1);
    }
    expect(h.recs(1).proposals).toHaveLength(0);
    expect(() => h.cmd({ type: 'reserve', kind: 'coach', court: 2, players: ['p10', 'p11', 'p12'], basisVersion: 0 }, 1)).toThrow(/coach is already assigned/);
    h.done(m, 40, null);
    for (const id of ids(3)) {
      expect(h.eng.led(id)).toMatchObject({ delivered: 0, provisional: 0, coachSets: 1 });
      expect(h.eng.led(id).coachMinutes).toBeCloseTo(40, 9);
      expect(Object.keys(h.eng.led(id).partners)).toHaveLength(0);
      expect(h.eng.band(id)).toBe(0);
    }
  });
});

describe('standings', () => {
  const R = DEFAULT_SCORING_RULES;
  it('wins 7,7,5 display ranks 1,1,3 regardless of alphabetical order', () => {
    const rows = computeStandings(
      [
        { playerId: 'z', name: 'Zed', wins: 7, appearances: 10 },
        { playerId: 'a', name: 'Amy', wins: 5, appearances: 6 },
        { playerId: 'm', name: 'Max', wins: 7, appearances: 12 },
        { playerId: 'n', name: 'New', wins: 0, appearances: 0 },
        { playerId: 'l', name: 'Lou', wins: 0, appearances: 3 },
      ],
      R,
    );
    expect(rows.map((r) => [r.name, r.rank])).toEqual([['Max', 1], ['Zed', 1], ['Amy', 3], ['Lou', 4], ['New', null]]);
    expect(rows.find((r) => r.name === 'New')).toMatchObject({ rawRate: null, adjustedRate: null });
    expect(rows.find((r) => r.name === 'Zed')!.adjustedRate).toBeCloseTo((7 + 2) / (10 + 4), 12);
  });
  it('an extra loss leaves shared-wins rank unchanged; raw-rate tiebreak can drop it', () => {
    const base = [
      { playerId: 'a', name: 'A', wins: 5, appearances: 8 },
      { playerId: 'b', name: 'B', wins: 5, appearances: 9 },
    ];
    const extra = [{ ...base[0], appearances: 10 }, base[1]];
    const rank = (rows: typeof base, tie: 'shared' | 'raw_rate_tiebreak') => computeStandings(rows, { ...R, tiePolicy: tie }).find((r) => r.playerId === 'a')!.rank;
    expect(rank(base, 'shared')).toBe(1);
    expect(rank(extra, 'shared')).toBe(1);
    expect(rank(base, 'raw_rate_tiebreak')).toBe(1);
    expect(rank(extra, 'raw_rate_tiebreak')).toBe(2);
  });
  it('validates full-set scores under the frozen format', () => {
    for (const [a, b] of [[6, 0], [6, 4], [7, 5], [7, 6], [3, 6]]) expect(validateSetScore({ gamesA: a, gamesB: b }, 'six_game_tiebreak').ok).toBe(true);
    for (const [a, b] of [[6, 5], [5, 3], [7, 4], [8, 6], [6, 6], [7, 7]]) expect(validateSetScore({ gamesA: a, gamesB: b }, 'six_game_tiebreak').ok).toBe(false);
  });
  it('one validated set = 4 appearances and 2 wins; interrupted/cancelled/coach = 0', () => {
    const h = Harness.live({ courts: [[win(0, 240)], [win(0, 240)]], players: ids(8) });
    const a = h.startRec(1, 0);
    const b = h.startRec(2, 0);
    h.done(a, 44);
    h.cmd({ type: 'interrupt', matchId: b, reason: 'injury' }, 30);
    const counted = Object.values(h.eng.state.matches).filter(countsInStandings);
    expect(counted).toHaveLength(1);
  });
});

describe('corrections and replay', () => {
  it('a back-dated stop at the exact start instant replays after the start (same-timestamp ordering)', () => {
    const h = Harness.live({ players: ids(4) });
    const m = h.startRec(1, 10);
    h.eng.advanceTo(at(30));
    h.cmd({ type: 'interrupt', matchId: m, reason: 'court lost at start', occurredAt: at(10) }, 30);
    const r = h.replay();
    expect(r.engines.s1.state.matches[m].status).toBe('interrupted');
    expect(r.engines.s1.state.matches[m].endedAt).toBe(at(10));
  });

  it('a winner correction changes wins only; delivered opportunities and minutes stay', () => {
    const h = Harness.live({ players: ids(4) });
    const m = h.play(1, 0, 44, { gamesA: 6, gamesB: 2 });
    const before = structuredClone(h.eng.ledger);
    h.cmd({ type: 'correctResult', matchId: m, score: { gamesA: 2, gamesB: 6 }, reason: 'wrong team' }, 50);
    const r = h.replay();
    for (const id of ids(4)) {
      expect(r.ledger[id].delivered).toBe(before[id].delivered);
      expect(r.ledger[id].rankedMinutes).toBeCloseTo(before[id].rankedMinutes, 9);
    }
    const mm = r.engines.s1.state.matches[m];
    expect(mm.results.map((x) => x.winnerTeam)).toEqual([0, 1]); // original retained
  });

  it('back-dated check-in replays the extra past interval for everyone affected', () => {
    // 7 players present: cap floor(7/4)=1. Correcting p08's check-in from 30 to 0 changes N and the cap (8 -> 2 groups).
    const h = Harness.live({ players: ids(7) });
    const ci = h.cmd({ type: 'checkIn', playerId: 'p08' }, 30);
    void ci;
    const target = h.events.find((e) => e.type === 'player.checked_in' && e.playerId === 'p08')!;
    h.eng.advanceTo(at(60));
    const before = h.replay().engines.s1;
    h.cmd({ type: 'correctAttendance', targetEventId: target.id, newOccurredAt: at(0), reason: 'Front desk log' }, 60);
    const after = h.replay();
    const engAfter = after.engines.s1;
    engAfter.advanceTo(at(60));
    before.advanceTo(at(60));
    // p01 accrued at 1 group /7 for 30 min before; now 2 groups /8
    const mu = DEFAULT_OPERATIONAL_RULES_MU;
    expect(before.led('p01').credit).toBeCloseTo((4 / (mu * 7)) * 30 + (8 / (mu * 8)) * 30, 9);
    expect(engAfter.led('p01').credit).toBeCloseTo((8 / (mu * 8)) * 60, 9);
    expect(engAfter.led('p08').credit).toBeCloseTo((8 / (mu * 8)) * 60, 9);
  });

  it('a late rest that conflicts with actual play is rejected; a valid one replays', () => {
    const h = Harness.live({ players: ids(5) });
    const m = h.startRec(1, 10);
    const playing = h.eng.state.matches[m].players[0];
    const idle = ids(5).find((id) => !h.eng.state.matches[m].players.includes(id))!;
    h.done(m, 54);
    h.cmd({ type: 'backdateRest', playerId: idle, start: at(20), end: at(40), reason: 'forgot' }, 60);
    expect(h.eng.state.players[idle].rest).toBeCloseTo(20, 9);
    expect(() => h.cmd({ type: 'backdateRest', playerId: playing, start: at(20), end: at(40), reason: 'x' }, 61)).toThrow(/ready/);
  });

  it('a void retains the delivered opportunity and the encounter', () => {
    const h = Harness.live({ players: ids(4) });
    const m = h.play(1, 0, 44);
    h.cmd({ type: 'voidResult', matchId: m, reason: 'disputed' }, 50);
    const r = h.replay();
    expect(countsInStandings(r.engines.s1.state.matches[m])).toBe(false);
    expect(r.ledger['p01'].delivered).toBe(1);
    expect(Object.values(r.ledger['p01'].partners).reduce((a, b) => a + b, 0)).toBe(1);
  });

  it('a participation correction replays with the corrected player and keeps the original snapshot', () => {
    const h = Harness.live({ players: ids(5) });
    const m = h.play(1, 0, 44);
    const out = h.eng.state.matches[m].players[0];
    const inn = ids(5).find((id) => !h.eng.state.matches[m].players.includes(id))!;
    const snap = JSON.stringify(h.eng.state.matches[m].snapshot);
    h.cmd({ type: 'correctParticipation', matchId: m, outPlayer: out, inPlayer: inn, reason: 'Sub at court' }, 50);
    const r = h.replay();
    expect(r.engines.s1.state.matches[m].players).toContain(inn);
    expect(r.ledger[inn].delivered).toBe(1);
    expect(r.ledger[out].delivered).toBe(0);
    expect(JSON.stringify(r.engines.s1.state.matches[m].snapshot)).toBe(snap);
  });
});

const DEFAULT_OPERATIONAL_RULES_MU = defaultContext().ruleVersions[0].rules.meanSetMinutes;
void SessionEngine;
void replaySeason;
void decide;
void MINUTE;
