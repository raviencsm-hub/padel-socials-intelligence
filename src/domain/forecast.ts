// Seeded Monte Carlo capacity forecast for courts AND people. Each trajectory
// runs the production decider/recommender through the session with hidden,
// post-dispatch durations. Outputs are empirical prediction ranges, not
// confidence intervals and not guaranteed match counts.

import { SessionEngine } from './engine';
import { coinFlipOutcome, runTrajectory, type PlanPlayer } from './runner';
import { lognormal, mix, quantile, rng, mean } from './rng';
import { MINUTE, type DomainEvent, type Instant, type MatchId, type PlayerId } from './types';

export interface ForecastAssumptions {
  trajectories: number;
  seed: number;
  restProbability: number;
  restMinMinutes: number;
  restMaxMinutes: number;
  transitionMinutes: number;
  includeProvisional: boolean;
  coachPolicy: 'as_configured' | 'off';
  includeMaybe: boolean;
  lateArrivalGraceMinutes: number;
}

export const DEFAULT_FORECAST_ASSUMPTIONS: ForecastAssumptions = {
  trajectories: 200,
  seed: 20261110,
  restProbability: 0.15,
  restMinMinutes: 10,
  restMaxMinutes: 30,
  transitionMinutes: 0,
  includeProvisional: false,
  coachPolicy: 'as_configured',
  includeMaybe: false,
  lateArrivalGraceMinutes: 15,
};

export interface Range {
  mean: number | null;
  p05: number | null;
  p50: number | null;
  p95: number | null;
}

export interface ForecastResult {
  generatedAt: Instant;
  from: Instant;
  until: Instant;
  mode: 'pre_session' | 'live';
  scenario: 'confirmed' | 'with_provisional';
  trajectories: number;
  seed: number;
  computeMs: number;
  completedSoFar: number;
  ranked: Range; // additional completed ranked sets from `from`
  coach: Range;
  interrupted: Range;
  grossCourtOnly: Range; // naive court-minute benchmark (ignores players)
  playerCount: number;
  perPlayer: { playerId: PlayerId; current: number; p10: number | null; p50: number | null; p90: number | null }[];
  assumptions: string[];
  durationModel: { medianMinutes: number; logSd: number; label: string };
}

const range = (xs: number[]): Range => ({ mean: mean(xs), p05: quantile(xs, 0.05), p50: quantile(xs, 0.5), p95: quantile(xs, 0.95) });

export interface ForecastInput {
  engine: SessionEngine; // live engine advanced to `now`, or the setup engine before activation
  now: Instant;
  form?: Record<PlayerId, { w: number; m: number }>;
  assumptions?: Partial<ForecastAssumptions>;
  /** Optional what-if applied before the run (e.g. a proposed coach set). */
  whatIf?: (eng: SessionEngine, now: Instant) => void;
}

interface Prepared {
  base: SessionEngine;
  plan: PlanPlayer[];
  from: Instant;
  until: Instant;
  mode: 'pre_session' | 'live';
  completedSoFar: number;
  current: Record<PlayerId, number>;
  a: ForecastAssumptions;
}

function prepare(input: ForecastInput): Prepared {
  const a = { ...DEFAULT_FORECAST_ASSUMPTIONS, ...(input.assumptions ?? {}) };
  const base = input.engine.clone();
  const s = base.state;
  const start = s.config.scheduledStart ?? input.now;
  const until = s.config.scheduledEnd ?? start + 240 * MINUTE;
  if (a.includeProvisional) for (const c of Object.values(s.courts)) c.windows = c.windows.map((w) => ({ ...w, status: 'confirmed' }));
  let mode: Prepared['mode'] = 'live';
  let from = input.now;
  if (s.status !== 'live') {
    mode = 'pre_session';
    from = Math.max(start, s.clock);
    const ev = (body: Partial<DomainEvent>) => ({ id: 'f', seq: s.lastSeq + 1, sessionId: s.sessionId, occurredAt: from, recordedAt: from, actor: 'forecast', ...body }) as DomainEvent;
    base.apply(ev({ type: 'session.activated' }), from);
  } else base.advanceTo(Math.max(from, s.clock));
  if (a.coachPolicy === 'off') s.coachingEnabled = false;
  const plan: PlanPlayer[] = [];
  for (const p of Object.values(s.players)) {
    if (p.present) {
      plan.push({ id: p.id, arrival: from, departure: p.plannedDeparture });
      continue;
    }
    if (p.status === 'left') continue; // already departed: no further arrivals assumed
    const rs = p.rsvp;
    if (!rs || rs.status === 'no' || (rs.status === 'maybe' && !a.includeMaybe)) continue;
    let arrival = rs.expectedArrival ?? start;
    if (mode === 'live' && arrival < from) arrival = from + a.lateArrivalGraceMinutes * MINUTE;
    plan.push({ id: p.id, arrival, departure: rs.expectedDeparture ?? null });
  }
  const current: Record<PlayerId, number> = {};
  let completedSoFar = 0;
  for (const id of s.matchOrder) {
    const m = s.matches[id];
    if (m.kind === 'ranked' && m.status === 'completed' && m.completion !== 'overrun') {
      completedSoFar++;
      for (const p of m.players) current[p] = (current[p] ?? 0) + 1;
    }
  }
  if (input.whatIf) input.whatIf(base, from);
  return { base, plan, from, until, mode, completedSoFar, current, a };
}

function grossCourtOnly(eng: SessionEngine, from: Instant, seed: number, n: number): number[] {
  const out: number[] = [];
  const rules = eng.rules(from);
  for (let z = 0; z < n; z++) {
    const r = rng(mix(seed, 'gross', z));
    let count = 0;
    for (const c of Object.values(eng.state.courts))
      for (const w of c.windows) {
        if (w.status !== 'confirmed' || w.purpose !== 'league' || w.end <= from) continue;
        let tm = Math.max(w.start, from);
        while ((w.end - tm) / MINUTE >= rules.startBufferMinutes) {
          const d = lognormal(r, rules.durationModel.medianMinutes, rules.durationModel.logSd);
          if (tm + d * MINUTE <= w.end) count++;
          tm += d * MINUTE;
        }
      }
    out.push(count);
  }
  return out;
}

export interface TrajectoryBatch {
  ranked: number[];
  coach: number[];
  interrupted: number[];
  perPlayer: Record<PlayerId, number[]>;
}

/** Run trajectories [i0, i1). Separated so callers can yield between chunks. */
export function runForecastChunk(p: Prepared, form: Record<PlayerId, { w: number; m: number }>, i0: number, i1: number, batch: TrajectoryBatch): void {
  const rules = p.base.rules(p.from);
  for (let z = i0; z < i1; z++) {
    const eng = p.base.clone();
    const r = rng(mix(p.a.seed, 'trajectory', z));
    const res = runTrajectory(eng, p.plan, {
      rng: r,
      endAt: p.until,
      restProbability: p.a.restProbability,
      restMinMinutes: p.a.restMinMinutes,
      restMaxMinutes: p.a.restMaxMinutes,
      transitionMinutes: p.a.transitionMinutes,
      durationMedian: rules.durationModel.medianMinutes,
      durationLogSd: rules.durationModel.logSd,
      outcome: coinFlipOutcome, // no latent skill: production forecasts never see player ability
      form,
    });
    batch.ranked.push(res.rankedCompleted);
    batch.coach.push(res.coachCompleted);
    batch.interrupted.push(res.interrupted);
    for (const pl of p.plan) (batch.perPlayer[pl.id] ??= []).push(res.perPlayer[pl.id] ?? 0);
  }
}

export function prepareForecast(input: ForecastInput): Prepared {
  return prepare(input);
}

export function summarizeForecast(p: Prepared, batch: TrajectoryBatch, generatedAt: Instant, computeMs: number): ForecastResult {
  const rules = p.base.rules(p.from);
  const assumptions = [
    `Set duration: lognormal, median ${rules.durationModel.medianMinutes} min, log SD ${rules.durationModel.logSd} (${rules.durationModel.label}).`,
    `Start buffer ${rules.startBufferMinutes} min before court boundaries and planned departures (a risk control, not a completion guarantee).`,
    `Unfinished sets at a boundary are interrupted with no ranked result in the forecast.`,
    `${p.a.includeProvisional ? 'Provisional windows treated as confirmed (planning scenario only).' : 'Only confirmed court windows count.'}`,
    `Voluntary rest after a set: ${(p.a.restProbability * 100).toFixed(0)}% chance, ${p.a.restMinMinutes}–${p.a.restMaxMinutes} min (assumption).`,
    `Arrivals/departures from RSVP plans${p.mode === 'live' ? `; RSVPs already late are assumed to arrive ${p.a.lateArrivalGraceMinutes} min from now` : ''}.`,
    `Coaching: ${p.base.state.coachingEnabled ? 'standby coach sets when exactly three consenting players are ready' : 'off'}.`,
    `Holding: ${rules.holdingMinutes > 0 ? `${rules.holdingMinutes}-min experimental hold` : 'off'}.`,
    `Every suggestion is assumed accepted immediately${p.a.transitionMinutes ? ` with ${p.a.transitionMinutes} min transition` : ''}. No surprise court loss.`,
    `${p.a.trajectories} seeded trajectories (seed ${p.a.seed}); ranges are 5th–95th percentiles of simulated outcomes.`,
  ];
  return {
    generatedAt,
    from: p.from,
    until: p.until,
    mode: p.mode,
    scenario: p.a.includeProvisional ? 'with_provisional' : 'confirmed',
    trajectories: batch.ranked.length,
    seed: p.a.seed,
    computeMs,
    completedSoFar: p.completedSoFar,
    ranked: range(batch.ranked),
    coach: range(batch.coach),
    interrupted: range(batch.interrupted),
    grossCourtOnly: range(grossCourtOnly(p.base, p.from, p.a.seed, Math.min(100, p.a.trajectories))),
    playerCount: p.plan.length,
    perPlayer: p.plan
      .map((pl) => {
        const xs = (batch.perPlayer[pl.id] ?? []).map((x) => x + (p.current[pl.id] ?? 0));
        return { playerId: pl.id, current: p.current[pl.id] ?? 0, p10: quantile(xs, 0.1), p50: quantile(xs, 0.5), p90: quantile(xs, 0.9) };
      })
      .sort((x, y) => (x.playerId < y.playerId ? -1 : 1)),
    assumptions,
    durationModel: { medianMinutes: rules.durationModel.medianMinutes, logSd: rules.durationModel.logSd, label: rules.durationModel.label },
  };
}

/** Synchronous convenience wrapper (tests, scripts). */
export function forecast(input: ForecastInput): ForecastResult {
  const t0 = performance.now();
  const p = prepare(input);
  const batch: TrajectoryBatch = { ranked: [], coach: [], interrupted: [], perPlayer: {} };
  runForecastChunk(p, input.form ?? {}, 0, p.a.trajectories, batch);
  return summarizeForecast(p, batch, input.now, performance.now() - t0);
}

/** Apply a proposed coach set as a what-if (reserve + start now) on a forecast clone. */
export function coachWhatIf(court: number, players: PlayerId[], matchId: MatchId = 'whatif-coach') {
  return (eng: SessionEngine, now: Instant) => {
    const base = { sessionId: eng.state.sessionId, occurredAt: now, recordedAt: now, actor: 'forecast' };
    eng.apply({ ...base, id: 'w1', seq: eng.state.lastSeq + 1, type: 'match.reserved', matchId, kind: 'coach', court, players, teams: null, expiresAt: now + 10 * MINUTE, snapshot: { basisVersion: 0, generatedAt: now, ruleVersion: 0, summary: 'what-if', reasons: [], balances: [], fallback: false } } as DomainEvent);
    eng.apply({ ...base, id: 'w2', seq: eng.state.lastSeq + 1, type: 'match.started', matchId } as DomainEvent);
  };
}
