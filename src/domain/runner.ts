// Event-driven trajectory runner. Drives the real decider and engine through a
// simulated session: arrivals, departures, voluntary rests, dispatch via the
// production recommender, durations sampled only AFTER dispatch, boundaries.
// Used by capacity forecasts and by the seeded stress simulations.

import { decide, recommend, type Command, type NewEvent, type Recommendations } from './decide';
import { SessionEngine } from './engine';
import { lognormal, type Rng } from './rng';
import { MINUTE, type CourtNo, type DomainEvent, type Instant, type MatchId, type PlayerId, type SetScore, type Teams } from './types';

export interface PlanPlayer {
  id: PlayerId;
  arrival: Instant;
  departure: Instant | null;
}

export interface TrajectoryOptions {
  rng: Rng;
  endAt: Instant;
  restProbability: number;
  restMinMinutes: number;
  restMaxMinutes: number;
  transitionMinutes: number;
  durationMedian: number;
  durationLogSd: number;
  durationScale?: number;
  /** Winner/score generator. Forecasts use a skill-free 50/50; stress sims may inject synthetic outcomes. */
  outcome: (teams: Teams, rng: Rng) => SetScore;
  form?: Record<PlayerId, { w: number; m: number }>;
  surpriseLoss?: { at: Instant; courts: CourtNo[] } | null;
  /**
   * Simulation lab: decide a ranked set's score and its length together when it starts (so that length can
   * depend on the score). When given, it replaces `outcome` and the duration model for ranked sets.
   */
  planSet?: (teams: Teams, rng: Rng, startedAt: Instant, matchId: MatchId) => { score: SetScore; minutes: number };
  /** Called with every set of recommendations before any of it is approved, and how long it took to compute. */
  onDispatch?: (recs: Recommendations, t: Instant, eng: SessionEngine, computeMs: number) => void;
  /** Called for every event appended (simulation event logs). */
  onEvent?: (e: DomainEvent) => void;
  /** Called after each dispatch decision (stress-test assertions). */
  assertInvariants?: boolean;
  /** Prefix for generated event/match ids (must be unique per persisted history). */
  idPrefix?: string;
  actor?: string;
}

export interface TrajectoryResult {
  rankedCompleted: number;
  coachCompleted: number;
  interrupted: number;
  starts: number;
  sameBandStarts: number;
  repeatPartnerStarts: number;
  perPlayer: Record<PlayerId, number>;
  completedDurations: number[];
}

interface QItem {
  t: Instant;
  prio: number;
  serial: number;
  kind: 'arrive' | 'leave' | 'finish' | 'boundary' | 'rest_end' | 'tick' | 'loss' | 'start';
  id?: string;
  data?: unknown;
}

let idCounter = 0;

export function scoreFromWinner(winner: 0 | 1, r: Rng): SetScore {
  const x = r();
  const lose = x < 0.75 ? Math.floor(r() * 5) : x < 0.88 ? 5 : 6;
  const win = lose >= 5 ? 7 : 6;
  return winner === 0 ? { gamesA: win, gamesB: lose } : { gamesA: lose, gamesB: win };
}

export const coinFlipOutcome = (_teams: Teams, r: Rng): SetScore => scoreFromWinner(r() < 0.5 ? 0 : 1, r);

/**
 * Run one trajectory from the engine's current state (mutates `eng`).
 * Matches already in progress get a hidden remaining duration conditioned on elapsed time.
 */
export function runTrajectory(eng: SessionEngine, plan: PlanPlayer[], opt: TrajectoryOptions): TrajectoryResult {
  const r = opt.rng;
  const queue: QItem[] = [];
  let serial = 0;
  let seq = eng.state.lastSeq;
  const push = (it: Omit<QItem, 'serial'>) => queue.push({ ...it, serial: serial++ });
  const res: TrajectoryResult = { rankedCompleted: 0, coachCompleted: 0, interrupted: 0, starts: 0, sameBandStarts: 0, repeatPartnerStarts: 0, perPlayer: {}, completedDurations: [] };
  const form: Record<PlayerId, { w: number; m: number }> = structuredClone(opt.form ?? {});
  const finishAt = new Map<MatchId, Instant>();
  const planned = new Map<MatchId, SetScore>();
  const scale = opt.durationScale ?? 1;
  const sampleDuration = () => lognormal(r, opt.durationMedian, opt.durationLogSd) * scale;

  const append = (events: NewEvent[]) => {
    for (const ne of events) {
      const e = { ...ne, id: `${opt.idPrefix ?? 't'}e${++idCounter}`, seq: ++seq, sessionId: eng.state.sessionId, recordedAt: ne.occurredAt, actor: opt.actor ?? 'forecast' } as DomainEvent;
      eng.apply(e);
      opt.onEvent?.(e);
    }
  };
  const exec = (cmd: Command, now: Instant) => {
    try {
      const d = decide(cmd, { engine: eng, now, actor: 'forecast', newId: () => `${opt.idPrefix ?? 't'}m${++idCounter}`, form });
      append(d.events);
      return d;
    } catch {
      return null;
    }
  };
  const run = (cmd: Command, now: Instant): boolean => exec(cmd, now) !== null;

  const scheduleEnd = (matchId: MatchId, start: Instant, duration: number) => {
    const m = eng.state.matches[matchId];
    const end = start + duration * MINUTE;
    let stop = eng.authorizedEnd(m);
    for (const id of m.players) {
      const dep = eng.state.players[id]?.plannedDeparture;
      if (dep !== null && dep !== undefined && dep < stop) stop = dep;
    }
    stop = Math.min(stop, opt.endAt);
    finishAt.set(matchId, end);
    if (end <= stop) push({ t: Math.max(end, start), prio: 0, kind: 'finish', id: matchId });
    else push({ t: Math.max(stop, start), prio: 0, kind: 'boundary', id: matchId });
  };

  // Existing state: in-progress matches get hidden remaining durations; reservations start now.
  const now0 = eng.state.clock;
  for (const m of eng.activeMatches()) {
    if (m.status === 'in_progress' && m.startedAt !== null) {
      const elapsed = (now0 - m.startedAt) / MINUTE;
      let d = sampleDuration();
      for (let i = 0; i < 50 && d <= elapsed; i++) d = sampleDuration();
      if (d <= elapsed) d = elapsed + 1;
      scheduleEnd(m.id, m.startedAt, d);
    } else if (m.status === 'reserved') push({ t: now0, prio: 1, kind: 'start', id: m.id });
  }
  for (const p of plan) {
    const ps = eng.state.players[p.id];
    if (!ps?.present && p.arrival < opt.endAt && (p.departure === null || p.departure > p.arrival)) push({ t: Math.max(p.arrival, now0), prio: 2, kind: 'arrive', id: p.id, data: p.departure });
    const dep = ps?.present ? ps.plannedDeparture : p.departure;
    if (dep !== null && dep !== undefined && dep < opt.endAt) push({ t: Math.max(dep, now0), prio: 1, kind: 'leave', id: p.id });
  }
  for (const c of Object.values(eng.state.courts))
    for (const w of c.windows) {
      if (w.start >= now0) push({ t: w.start, prio: 5, kind: 'tick' });
    }
  if (opt.surpriseLoss) push({ t: opt.surpriseLoss.at, prio: 1, kind: 'loss', data: opt.surpriseLoss.courts });
  push({ t: now0, prio: 9, kind: 'tick' });

  const dispatch = (t: Instant) => {
    for (let guard = 0; guard < 6; guard++) {
      const c0 = opt.onDispatch ? performance.now() : 0;
      const recs = recommend(eng, t, form);
      opt.onDispatch?.(recs, t, eng, performance.now() - c0);
      if (!recs.proposals.length) return;
      let progressed = false;
      for (const p of recs.proposals) {
        if (p.holdAdvice) {
          if (run({ type: 'hold', court: p.court }, t)) push({ t: t + p.holdAdvice.minutes * MINUTE, prio: 5, kind: 'tick' });
          continue;
        }
        const d = exec({ type: 'reserve', kind: p.kind, court: p.court, players: p.players, teams: p.teams, basisVersion: recs.basisVersion }, t);
        const reserved = d?.matchId ? eng.state.matches[d.matchId] : null;
        if (!reserved) continue;
        progressed = true;
        if (p.kind === 'ranked') {
          res.starts++;
          if (p.snapshot.reasons.some((x) => x.code === 'same_result_group')) res.sameBandStarts++;
          if (p.teams && p.teams.some(([a, b]) => (eng.led(a).partners[b] ?? 0) > 0)) res.repeatPartnerStarts++;
        }
        if (opt.transitionMinutes > 0) push({ t: t + opt.transitionMinutes * MINUTE, prio: 1, kind: 'start', id: reserved.id });
        else startMatch(reserved.id, t);
      }
      if (!progressed) return;
    }
  };

  const startMatch = (matchId: MatchId, t: Instant) => {
    if (!run({ type: 'start', matchId }, t)) {
      run({ type: 'cancel', matchId, reason: 'Could not start' }, t);
      return;
    }
    const m = eng.state.matches[matchId];
    const plan = opt.planSet && m.kind === 'ranked' && m.teams ? opt.planSet(m.teams, r, t, matchId) : null;
    if (plan) planned.set(matchId, plan.score);
    scheduleEnd(matchId, t, plan ? plan.minutes : sampleDuration()); // duration drawn only after dispatch
  };

  const afterMatch = (players: PlayerId[], t: Instant) => {
    for (const id of players) {
      const p = eng.state.players[id];
      if (!p?.present || p.status !== 'ready') continue;
      if (p.plannedDeparture !== null && p.plannedDeparture <= t) continue;
      if (r() < opt.restProbability) {
        if (run({ type: 'startRest', playerId: id }, t)) {
          const len = opt.restMinMinutes + (opt.restMaxMinutes - opt.restMinMinutes) * r();
          push({ t: t + len * MINUTE, prio: 2, kind: 'rest_end', id });
        }
      }
    }
  };

  while (queue.length) {
    queue.sort((a, b) => a.t - b.t || a.prio - b.prio || a.serial - b.serial);
    const t = queue[0].t;
    if (t > opt.endAt) break;
    while (queue.length && queue[0].t === t) {
      const it = queue.shift()!;
      switch (it.kind) {
        case 'finish': {
          const m = eng.state.matches[it.id!];
          if (!m || m.status !== 'in_progress') break;
          const score = m.kind === 'ranked' && m.teams ? (planned.get(m.id) ?? opt.outcome(m.teams, r)) : null;
          if (!run({ type: 'complete', matchId: m.id, score }, t)) break;
          if (m.kind === 'ranked') {
            if (m.completion !== 'overrun') {
              res.rankedCompleted++;
              res.completedDurations.push((t - m.startedAt!) / MINUTE);
              const w = score && score.gamesA > score.gamesB ? 0 : 1;
              m.teams!.forEach((team, ti) =>
                team.forEach((id) => {
                  res.perPlayer[id] = (res.perPlayer[id] ?? 0) + 1;
                  const f = (form[id] ??= { w: 0, m: 0 });
                  f.m++;
                  if (ti === w) f.w++;
                }),
              );
            }
          } else res.coachCompleted++;
          afterMatch(m.players, t);
          break;
        }
        case 'boundary': {
          const m = eng.state.matches[it.id!];
          if (!m || m.status !== 'in_progress') break;
          if (run({ type: 'interrupt', matchId: m.id, reason: 'Reached booking/departure boundary before the set finished' }, t)) {
            res.interrupted++;
            afterMatch(m.players, t);
          }
          break;
        }
        case 'start': {
          const m = eng.state.matches[it.id!];
          if (m?.status === 'reserved') startMatch(m.id, t);
          break;
        }
        case 'arrive':
          run({ type: 'checkIn', playerId: it.id!, plannedDeparture: (it.data as Instant | null) ?? null }, t);
          break;
        case 'leave': {
          const p = eng.state.players[it.id!];
          if (!p?.present) break;
          if (p.status === 'playing' && p.matchId) {
            const mid = p.matchId;
            if (run({ type: 'interrupt', matchId: mid, reason: 'Player departure' }, t)) {
              res.interrupted++;
              afterMatch(eng.state.matches[mid].players.filter((x) => x !== it.id), t);
            }
          }
          run({ type: 'leave', playerId: it.id! }, t);
          break;
        }
        case 'rest_end':
          run({ type: 'endRest', playerId: it.id! }, t);
          break;
        case 'loss': {
          for (const court of it.data as CourtNo[]) {
            const c = eng.state.courts[court];
            const mid = c.matchId;
            run({ type: 'withdrawCourt', court, reason: 'Unannounced court loss (stress scenario)' }, t);
            const m = mid ? eng.state.matches[mid] : null;
            if (m?.status === 'in_progress' && run({ type: 'interrupt', matchId: m.id, reason: 'Court withdrawn' }, t)) {
              res.interrupted++;
              afterMatch(m.players, t);
            }
          }
          break;
        }
        case 'tick':
          break;
      }
    }
    // Reservation expiry and new dispatch after every batch of simultaneous events.
    run({ type: 'sweep' }, t);
    if (t < opt.endAt) dispatch(t);
    if (opt.assertInvariants) assertNoOverlap(eng);
  }
  // Session end: interrupt anything still running, then close.
  const end = Math.max(opt.endAt, eng.state.clock);
  for (const m of eng.activeMatches()) {
    if (m.status === 'in_progress') {
      if (run({ type: 'interrupt', matchId: m.id, reason: 'Session end' }, end)) res.interrupted++;
    }
  }
  run({ type: 'close' }, end);
  void finishAt;
  return res;
}

/** Hard invariant: no player/court/coach in two active assignments. */
export function assertNoOverlap(eng: SessionEngine): void {
  const seenP = new Set<PlayerId>();
  const seenC = new Set<number>();
  let coach = 0;
  for (const m of eng.activeMatches()) {
    if (seenC.has(m.court)) throw new Error(`Court ${m.court} double-assigned`);
    seenC.add(m.court);
    if (m.kind === 'coach') coach++;
    for (const p of m.players) {
      if (seenP.has(p)) throw new Error(`Player ${p} double-assigned`);
      seenP.add(p);
      const ps = eng.state.players[p];
      if (ps.status === 'resting' || !ps.present) throw new Error(`Player ${p} assigned while ${ps.status}`);
    }
  }
  if (coach > 1) throw new Error('Coach double-assigned');
}
