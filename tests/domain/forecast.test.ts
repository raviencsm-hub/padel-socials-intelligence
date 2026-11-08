import { describe, expect, it } from 'vitest';
import { forecast } from '../../src/domain/forecast';
import { SessionEngine, defaultContext } from '../../src/domain/engine';
import { at, ids, win } from './helpers';
import type { CourtWindow, DomainEvent } from '../../src/domain/types';
import { runTrajectory, coinFlipOutcome } from '../../src/domain/runner';
import { rng } from '../../src/domain/rng';

function setup(n: number, courts: CourtWindow[][], opts: { coach?: boolean } = {}) {
  const names = Object.fromEntries(ids(30).map((id) => [id, id]));
  const eng = SessionEngine.create('f', defaultContext(names));
  let seq = 0;
  const ap = (b: object) => eng.apply({ id: `f${seq}`, seq: ++seq, sessionId: 'f', occurredAt: at(-60), recordedAt: at(-60), actor: 't', ...b } as DomainEvent);
  ap({ type: 'session.configured', scheduledStart: at(0), scheduledEnd: at(240), boundaryPolicy: 'interrupt', boundaryPolicyConfirmed: true, demoAssumptions: false });
  courts.forEach((w, i) => w.length && ap({ type: 'court.windows_set', court: i + 1, windows: w }));
  for (const id of ids(n)) ap({ type: 'player.rsvp_set', playerId: id, status: 'yes', expectedArrival: at(0), expectedDeparture: null });
  if (opts.coach) {
    ap({ type: 'session.coaching_set', enabled: true });
    ap({ type: 'coach.availability_set', available: true, from: null, until: null });
    for (const id of ids(n)) ap({ type: 'coach.consent_set', playerId: id, consent: true, source: 't' });
  }
  return eng;
}
const full = (k: number) => Array.from({ length: k }, () => [win(0, 240)]);

describe('forecast', () => {
  it('twelve players can never fill five ranked courts; court-only count overstates', () => {
    const f = forecast({ engine: setup(12, full(5)), now: at(-30), assumptions: { trajectories: 60, restProbability: 0 } });
    expect(f.ranked.p95!).toBeLessThanOrEqual(3 * 6); // at most 3 simultaneous groups
    expect(f.grossCourtOnly.mean!).toBeGreaterThan(f.ranked.mean! + 5);
  });

  it('a 60-minute isolated window contributes no feasible start', () => {
    const f = forecast({ engine: setup(4, [[], [win(60, 120)]]), now: at(-30), assumptions: { trajectories: 30 } });
    expect(f.ranked.p95).toBe(0);
    expect(f.grossCourtOnly.p95).toBe(0);
  });

  it('is seeded and reproducible; a different seed may differ', () => {
    const a = forecast({ engine: setup(20, full(4)), now: at(-30), assumptions: { trajectories: 40, seed: 7 } });
    const b = forecast({ engine: setup(20, full(4)), now: at(-30), assumptions: { trajectories: 40, seed: 7 } });
    expect(JSON.stringify({ ...a, computeMs: 0 })).toBe(JSON.stringify({ ...b, computeMs: 0 }));
  });

  it('does not mutate the live engine (observed and forecast paths are separate)', () => {
    const eng = setup(8, full(2));
    const before = JSON.stringify(eng.state);
    forecast({ engine: eng, now: at(-30), assumptions: { trajectories: 10 } });
    expect(JSON.stringify(eng.state)).toBe(before);
  });

  it('coach policy affects the forecast when enabled', () => {
    const on = forecast({ engine: setup(15, full(4), { coach: true }), now: at(-30), assumptions: { trajectories: 60, restProbability: 0 } });
    const off = forecast({ engine: setup(15, full(4), { coach: true }), now: at(-30), assumptions: { trajectories: 60, restProbability: 0, coachPolicy: 'off' } });
    expect(on.coach.mean!).toBeGreaterThan(0);
    expect(off.coach.mean).toBe(0);
  });

  it('a longer buffer trades output for fewer interruptions on average (not per replicate)', () => {
    const base = setup(25, full(4));
    const mk = (buffer: number) => {
      base.ctx.ruleVersions = [{ effectiveAt: 0, rules: { ...base.ctx.ruleVersions[0].rules, startBufferMinutes: buffer } }];
      return forecast({ engine: base, now: at(-30), assumptions: { trajectories: 120, restProbability: 0 } });
    };
    const short = mk(45);
    const long = mk(80);
    expect(short.ranked.mean!).toBeGreaterThanOrEqual(long.ranked.mean!);
    expect(short.interrupted.mean!).toBeGreaterThan(long.interrupted.mean!);
  });

  it('durations are drawn only after dispatch: the runner never sees future duration at decision time', () => {
    // Indirect proof: identical dispatch decisions (start times, players) regardless of the duration stream
    // up to the first completion, because recommend() has no duration input.
    const e1 = setup(8, full(2));
    e1.apply({ id: 'act', seq: 999, sessionId: 'f', occurredAt: at(0), recordedAt: at(0), actor: 't', type: 'session.activated' } as DomainEvent);
    const log1: string[] = [];
    runTrajectory(e1.clone(), ids(8).map((id) => ({ id, arrival: at(0), departure: null })), { rng: rng(1), endAt: at(240), restProbability: 0, restMinMinutes: 0, restMaxMinutes: 0, transitionMinutes: 0, durationMedian: 42, durationLogSd: 0.32, outcome: coinFlipOutcome, onEvent: (e) => e.type === 'match.reserved' && e.occurredAt === at(0) && log1.push(e.players.join()) });
    const log2: string[] = [];
    runTrajectory(e1.clone(), ids(8).map((id) => ({ id, arrival: at(0), departure: null })), { rng: rng(99), endAt: at(240), restProbability: 0, restMinMinutes: 0, restMaxMinutes: 0, transitionMinutes: 0, durationMedian: 42, durationLogSd: 0.32, outcome: coinFlipOutcome, onEvent: (e) => e.type === 'match.reserved' && e.occurredAt === at(0) && log2.push(e.players.join()) });
    expect(log1).toEqual(log2);
    expect(log1).toHaveLength(2);
  });
});
