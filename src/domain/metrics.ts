// Pilot review metrics computed from a replayed season. Definitions are stated
// alongside values so they can be shown to the organizer; unavailable values are null.

import { countsInStandings, currentResult, type SeasonContext } from './engine';
import type { SeasonReplay } from './replay';
import { gini, quantile, mean } from './rng';
import { MINUTE, type PlayerId } from './types';

export interface SessionMetrics {
  sessionId: string;
  attendance: number;
  rankedCompleted: number;
  validatedResults: number;
  appearances: number;
  coachSets: number;
  interrupted: number;
  interruptedMinutes: number;
  interruptionReasons: Record<string, number>;
  overruns: number;
  cancelled: number;
  expired: number;
  cohortSize: number;
  cohortGap: number | null; // max-min completed ranked sets in strict full-session cohort
  waitP50: number | null;
  waitP90: number | null;
  waitMax: number | null;
  completedDurations: number[];
}

export interface SeasonMetrics {
  sessions: SessionMetrics[];
  definitions: Record<string, string>;
  totals: {
    rankedCompleted: number;
    validatedResults: number;
    wins: number;
    appearances: number;
    coachSets: number;
    interrupted: number;
    reconciles: boolean;
  };
  giniPerEligibleHour: number | null;
  giniSample: number;
  waitP50: number | null;
  waitP90: number | null;
  waitMax: number | null;
  waitSpells: number;
  partnerships: number;
  repeatPartnerships: number;
  repeatPartnerRate: number | null;
  rankedStarts: number;
  sameResultStarts: number;
  sameResultEligibleStarts: number;
  sameResultRate: number | null;
  sameResultRateEligible: number | null;
  returnAttendance: { from: string; to: string; attended: number; returned: number }[];
  seasonCohortSize: number;
  seasonCohortGap: number | null;
  meanCompletedDuration: number | null;
  completedDurationSamples: number;
  minutes: { eligible: number; readyWait: number; reservedWait: number; rest: number; ranked: number; coach: number; partial: number };
}

export function computeMetrics(ctx: SeasonContext, replay: SeasonReplay): SeasonMetrics {
  const sessions: SessionMetrics[] = [];
  const allWaits: number[] = [];
  let wins = 0;
  let appearances = 0;
  let validated = 0;
  let completedRanked = 0;
  let coachSets = 0;
  let interrupted = 0;
  const partnerSeen: Record<string, number> = {};
  let partnerships = 0;
  let repeats = 0;
  let starts = 0;
  let same = 0;
  let sameEligible = 0;
  const attendedBy: Record<string, Set<PlayerId>> = {};
  const fullCohortSessions: Record<PlayerId, number> = {};
  const fullCohortSets: Record<PlayerId, number> = {};
  const allDurations: number[] = [];
  for (const sid of replay.order) {
    const eng = replay.engines[sid];
    const st = eng.state;
    const attended = Object.values(st.players).filter((p) => p.intervals.length > 0 && p.id in ctx.names);
    attendedBy[sid] = new Set(attended.map((p) => p.id));
    const sm: SessionMetrics = {
      sessionId: sid,
      attendance: attended.length,
      rankedCompleted: 0,
      validatedResults: 0,
      appearances: 0,
      coachSets: 0,
      interrupted: 0,
      interruptedMinutes: 0,
      interruptionReasons: {},
      overruns: 0,
      cancelled: 0,
      expired: 0,
      cohortSize: 0,
      cohortGap: null,
      waitP50: null,
      waitP90: null,
      waitMax: null,
      completedDurations: [],
    };
    const setsBy: Record<PlayerId, number> = {};
    const started = st.matchOrder.map((id) => st.matches[id]).filter((m) => m.startedAt !== null).sort((a, b) => a.startedAt! - b.startedAt!);
    for (const m of started) {
      if (m.kind === 'ranked' && m.teams) {
        starts++;
        const reasons = m.snapshot.reasons ?? [];
        if (reasons.some((r) => r.code === 'same_result_group')) same++;
        const bands = m.snapshot.balances?.map((b) => b.band ?? 0) ?? [];
        if (bands.length === 4 && bands.every((b) => b !== 0)) {
          sameEligible++;
        }
        for (const [a, b] of m.teams) {
          const key = [a, b].sort().join('|');
          partnerships++;
          if ((partnerSeen[key] ?? 0) > 0) repeats++;
          partnerSeen[key] = (partnerSeen[key] ?? 0) + 1;
        }
      }
    }
    for (const id of st.matchOrder) {
      const m = st.matches[id];
      if (m.status === 'cancelled') {
        sm.cancelled++;
        if (m.endReason?.includes('expired')) sm.expired++;
      }
      if (m.kind === 'coach' && m.status === 'completed') sm.coachSets++;
      if (m.status === 'interrupted') {
        sm.interrupted++;
        sm.interruptedMinutes += m.startedAt !== null && m.endedAt !== null ? (m.endedAt - m.startedAt) / MINUTE : 0;
        const r = m.endReason ?? 'unspecified';
        sm.interruptionReasons[r] = (sm.interruptionReasons[r] ?? 0) + 1;
      }
      if (m.kind === 'ranked' && m.status === 'completed') {
        if (m.completion === 'overrun') sm.overruns++;
        else {
          sm.rankedCompleted++;
          const d = (m.endedAt! - m.startedAt!) / MINUTE;
          sm.completedDurations.push(d);
          allDurations.push(d);
          for (const p of m.players) setsBy[p] = (setsBy[p] ?? 0) + 1;
        }
        if (countsInStandings(m)) {
          sm.validatedResults++;
          sm.appearances += 4;
          appearances += 4;
          wins += 2;
          validated++;
          void currentResult(m);
        }
      }
    }
    completedRanked += sm.rankedCompleted;
    coachSets += sm.coachSets;
    interrupted += sm.interrupted;
    // Strict comparable cohort: present from activation (+5 min) to close, one interval, no rest, no coach play, no refusals.
    if (st.activatedAt !== null && st.closedAt !== null) {
      const cohort = attended.filter(
        (p) => p.intervals.length === 1 && p.intervals[0].start <= st.activatedAt! + 5 * MINUTE && p.intervals[0].end === st.closedAt && p.rest === 0 && p.coachPlay === 0 && p.refusals.length === 0,
      );
      sm.cohortSize = cohort.length;
      if (cohort.length >= 2) {
        const xs = cohort.map((p) => setsBy[p.id] ?? 0);
        sm.cohortGap = Math.max(...xs) - Math.min(...xs);
      }
      for (const p of cohort) {
        fullCohortSessions[p.id] = (fullCohortSessions[p.id] ?? 0) + 1;
        fullCohortSets[p.id] = (fullCohortSets[p.id] ?? 0) + (setsBy[p.id] ?? 0);
      }
    }
    const waits = attended.flatMap((p) => p.waitSpells.map((w) => w.minutes));
    allWaits.push(...waits);
    sm.waitP50 = quantile(waits, 0.5);
    sm.waitP90 = quantile(waits, 0.9);
    sm.waitMax = waits.length ? Math.max(...waits) : null;
    sessions.push(sm);
  }
  const closedCount = replay.order.filter((sid) => replay.engines[sid].state.closedAt !== null).length;
  const seasonCohort = Object.keys(fullCohortSessions).filter((id) => fullCohortSessions[id] === closedCount && closedCount > 0);
  const seasonCohortGap = seasonCohort.length >= 2 ? Math.max(...seasonCohort.map((id) => fullCohortSets[id])) - Math.min(...seasonCohort.map((id) => fullCohortSets[id])) : null;
  const rates: number[] = [];
  const minutes = { eligible: 0, readyWait: 0, reservedWait: 0, rest: 0, ranked: 0, coach: 0, partial: 0 };
  for (const [id, l] of Object.entries(replay.ledger)) {
    if (!(id in ctx.names)) continue;
    minutes.eligible += l.eligibleMinutes;
    minutes.readyWait += l.readyWait;
    minutes.reservedWait += l.reservedWait;
    minutes.rest += l.rest;
    minutes.ranked += l.rankedMinutes;
    minutes.coach += l.coachMinutes;
    minutes.partial += l.partialMinutes;
    if (l.eligibleMinutes > 0) {
      let done = 0;
      for (const sid of replay.order) {
        const st = replay.engines[sid].state;
        for (const mid of st.matchOrder) {
          const m = st.matches[mid];
          if (m.kind === 'ranked' && m.status === 'completed' && m.completion !== 'overrun' && m.players.includes(id)) done++;
        }
      }
      rates.push(done / (l.eligibleMinutes / 60));
    }
  }
  const returnAttendance = replay.order.slice(0, -1).map((sid, i) => {
    const next = replay.order[i + 1];
    const a = attendedBy[sid];
    return { from: sid, to: next, attended: a.size, returned: [...a].filter((p) => attendedBy[next].has(p)).length };
  });
  return {
    sessions,
    definitions: {
      cohortGap:
        'Daily comparable gap: max − min completed ranked sets among players present from session start (within 5 min) to close in one continuous interval, with no rest, coach play or refusals. Fewer than two such players → unavailable.',
      gini: 'Gini of completed ranked sets per rank-eligible hour (ready, reserved or playing ranked; excludes rest and coach play) across players with eligible time. 0 = perfectly equal.',
      waits: 'Ready-waiting spells while checked in, unreserved, not playing and not resting, including terminal waits up to departure/close. Pooled across all spells (not an average of per-session quantiles).',
      repeatPartner: 'Share of ranked partnerships (two per started set, including later-interrupted sets) where the pair had partnered before this season.',
      sameResult:
        'Share of ranked starts where all four had the same non-empty most recent result that Monday. “Eligible” denominator counts only starts where every player already had a result that day (first matches cannot qualify).',
      returnAttendance: 'Players attending one Monday who also attended the next. Descriptive only; not a ranking input.',
    },
    totals: { rankedCompleted: completedRanked, validatedResults: validated, wins, appearances, coachSets, interrupted, reconciles: wins === 2 * validated && appearances === 4 * validated },
    giniPerEligibleHour: rates.length >= 2 ? gini(rates) : null,
    giniSample: rates.length,
    waitP50: quantile(allWaits, 0.5),
    waitP90: quantile(allWaits, 0.9),
    waitMax: allWaits.length ? Math.max(...allWaits) : null,
    waitSpells: allWaits.length,
    partnerships,
    repeatPartnerships: repeats,
    repeatPartnerRate: partnerships ? repeats / partnerships : null,
    rankedStarts: starts,
    sameResultStarts: same,
    sameResultEligibleStarts: sameEligible,
    sameResultRate: starts ? same / starts : null,
    sameResultRateEligible: sameEligible ? same / sameEligible : null,
    returnAttendance,
    seasonCohortSize: seasonCohort.length,
    seasonCohortGap,
    meanCompletedDuration: mean(allDurations),
    completedDurationSamples: allDurations.length,
    minutes,
  };
}
