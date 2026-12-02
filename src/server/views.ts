// Read models assembled from replayed domain state. Plain JSON for the UI.

import { activationChecklist, recommend, NO_EXTERNAL, type ExternalBusy, type Recommendations } from '../domain/decide';
import { countsInStandings, currentResult, resultStatus, windowAt, type MatchState, type SessionEngine } from '../domain/engine';
import { computeMetrics } from '../domain/metrics';
import { formFor } from '../domain/replay';
import { computeStandings } from '../domain/scoring';
import { MINUTE, blockingBufferMinutes, type DomainEvent } from '../domain/types';
import { LEVEL_RULES, computeLevels, levelRanks, type RatedSet } from '../domain/rating';
import { describeEvent } from '../shared/describe';
import type { SeasonData } from './service';

export function matchView(eng: SessionEngine, m: MatchState, now: number) {
  const n = (id: string) => ({ id, name: eng.name(id) });
  const authEnd = m.status === 'in_progress' || m.status === 'reserved' ? eng.authorizedEnd(m) : null;
  const warn = eng.rules(now).boundaryWarningMinutes * MINUTE;
  let boundary: 'ok' | 'approaching' | 'attention' = 'ok';
  if (m.status === 'in_progress' && authEnd !== null) {
    if (now > authEnd) boundary = 'attention';
    else if (authEnd - now <= warn) boundary = 'approaching';
  }
  const r = currentResult(m);
  return {
    id: m.id,
    kind: m.kind,
    court: m.court,
    status: m.status,
    players: m.players.map(n),
    teams: m.teams ? m.teams.map((t) => t.map(n)) : null,
    reservedAt: m.reservedAt,
    expiresAt: m.expiresAt,
    startedAt: m.startedAt,
    endedAt: m.endedAt,
    endReason: m.endReason,
    elapsedMinutes: m.startedAt !== null ? ((m.endedAt ?? now) - m.startedAt) / MINUTE : null,
    authorizedEnd: authEnd,
    boundary,
    completion: m.completion,
    resultStatus: resultStatus(m),
    countsInStandings: countsInStandings(m),
    result: r ? { gamesA: r.score!.gamesA, gamesB: r.score!.gamesB, winnerTeam: r.winnerTeam } : null,
    results: m.results,
    snapshot: m.snapshot,
    segments: m.segments,
    extension: m.extension,
    substitutions: m.substitutions,
  };
}

function courtView(eng: SessionEngine, court: number, now: number) {
  const c = eng.state.courts[court];
  const buffer = blockingBufferMinutes(eng.rules(now)) * MINUTE;
  const m = c.matchId ? eng.state.matches[c.matchId] : null;
  const w = windowAt(c, now, { purpose: 'any' });
  const nextConfirmed = c.windows.filter((x) => x.status === 'confirmed' && x.start > now).sort((a, b) => a.start - b.start)[0] ?? null;
  const provisionalNow = c.windows.some((x) => x.status === 'provisional' && x.start <= now && now < x.end);
  let state: string;
  let label: string;
  if (m) {
    const mv = matchView(eng, m, now);
    state = mv.boundary === 'attention' ? 'attention' : m.status === 'reserved' ? 'reserved' : 'occupied';
    label = mv.boundary === 'attention' ? 'Booking time passed' : m.status === 'reserved' ? 'Reserved' : m.kind === 'coach' ? 'Coach set in progress' : 'Set in progress';
  } else if (c.withdrawnAt !== null && c.withdrawnAt <= now && !w) {
    state = 'withdrawn';
    label = 'Taken back by the venue';
  } else if (w) {
    if (c.holdUntil !== null && c.holdUntil > now) {
      state = 'held';
      label = 'On hold';
    } else if (w.end - now < buffer) {
      state = 'closing';
      label = 'Open, too late to start a set';
    } else {
      state = 'open';
      label = w.purpose === 'development' ? 'Free (coaching)' : 'Free';
    }
  } else if (provisionalNow) {
    state = 'provisional';
    label = 'Not confirmed yet';
  } else {
    state = 'closed';
    label = nextConfirmed ? 'Opens later' : 'Closed';
  }
  return {
    no: court,
    state,
    label,
    windows: c.windows,
    windowEnd: w?.end ?? null,
    purpose: w?.purpose ?? null,
    nextOpen: nextConfirmed?.start ?? null,
    holdUntil: c.holdUntil,
    withdrawnAt: c.withdrawnAt,
    withdrawReason: c.withdrawReason,
    matchId: c.matchId,
    revision: c.revision,
  };
}

function exceptions(eng: SessionEngine, now: number, recs: Recommendations) {
  const out: { severity: 'urgent' | 'warning' | 'info'; text: string; matchId?: string; court?: number }[] = [];
  const st = eng.state;
  for (const m of eng.activeMatches()) {
    const mv = matchView(eng, m, now);
    const c = st.courts[m.court];
    if (mv.boundary === 'attention')
      out.push({ severity: 'urgent', text: `Court ${m.court}: the booking time has passed. Record what happened (finished, stopped or moved). These players stay on this match until you do.`, matchId: m.id, court: m.court });
    else if (mv.boundary === 'approaching') out.push({ severity: 'warning', text: `Court ${m.court}: the booking ends in ${Math.ceil((mv.authorizedEnd! - now) / MINUTE)} min.`, matchId: m.id, court: m.court });
    if (m.status === 'in_progress' && c.withdrawnAt !== null && c.withdrawnAt <= now && mv.boundary === 'attention')
      out.push({ severity: 'urgent', text: `Court ${m.court} was taken back during a set.`, matchId: m.id, court: m.court });
    if (m.status === 'reserved' && m.expiresAt - now <= 3 * MINUTE)
      out.push({ severity: 'warning', text: `Court ${m.court} is held for ${Math.max(0, Math.ceil((m.expiresAt - now) / MINUTE))} more min. Start it, or the players go back in the queue.`, matchId: m.id, court: m.court });
  }
  for (const id of st.matchOrder) {
    const m = st.matches[id];
    if (m.kind === 'ranked' && m.status === 'completed' && resultStatus(m) === 'pending') out.push({ severity: 'warning', text: `The set that finished on Court ${m.court} has no score yet.`, matchId: m.id });
    if (m.completion === 'overrun' && m.endedAt !== null && now - m.endedAt < 30 * MINUTE)
      out.push({ severity: 'info', text: `Court ${m.court}: a set ran past its booking. It is on record but does not count in the standings.`, matchId: m.id });
  }
  for (const c of Object.values(st.courts)) if (c.windows.some((w) => w.status === 'provisional' && w.end > now)) out.push({ severity: 'info', text: `Court ${c.no} has time that is not confirmed yet, so it cannot be used.`, court: c.no });
  for (const note of recs.notes) out.push({ severity: 'info', text: note });
  return out;
}

export function liveView(data: SeasonData, eng: SessionEngine, now: number, external: ExternalBusy = NO_EXTERNAL) {
  const st = eng.state;
  const session = data.sessions.find((s) => s.id === st.sessionId)!;
  const form = formFor(data.replay, st.sessionId);
  const recs = recommend(eng, now, form, external);
  const rules = eng.rules(now);
  const setsToday: Record<string, number> = {};
  for (const id of st.matchOrder) {
    const m = st.matches[id];
    if (m.kind === 'ranked' && m.status === 'completed' && m.completion !== 'overrun') for (const p of m.players) setsToday[p] = (setsToday[p] ?? 0) + 1;
  }
  const players = data.players.map((p) => {
    const ps = st.players[p.id];
    const bal = eng.balance(p.id);
    return {
      id: p.id,
      name: p.displayName,
      archived: p.status === 'archived',
      status: ps?.status ?? 'absent',
      present: ps?.present ?? false,
      readySince: ps?.readySince ?? null,
      waitMinutes: ps?.status === 'ready' && ps.readySince !== null ? (now - ps.readySince) / MINUTE : null,
      restingSince: ps?.status === 'resting' ? (ps.restSpells[ps.restSpells.length - 1]?.start ?? null) : null,
      plannedDeparture: ps?.plannedDeparture ?? null,
      consent: ps?.consent ?? false,
      rsvp: ps?.rsvp ?? null,
      matchId: ps?.matchId ?? null,
      band: eng.band(p.id),
      setsToday: setsToday[p.id] ?? 0,
      credit: bal.credit,
      assigned: bal.assigned,
      balance: bal.balance,
      checkInEventId: null as string | null,
    };
  });
  const log = data.logs.find((l) => l.sessionId === st.sessionId)!;
  for (const e of log.events) if (e.type === 'player.checked_in') {
    const p = players.find((x) => x.id === e.playerId);
    if (p) p.checkInEventId = e.id;
  }
  const active = eng.activeMatches().map((m) => matchView(eng, m, now));
  const finished = st.matchOrder
    .map((id) => st.matches[id])
    .filter((m) => m.status === 'completed' || m.status === 'interrupted')
    .sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0))
    .slice(0, 12)
    .map((m) => matchView(eng, m, now));
  const rate = eng.creditRateAt(now);
  return {
    now,
    league: { id: data.league.id, name: data.league.name, timezone: data.league.timezone, clockMode: data.league.clockMode },
    season: { id: data.season.id, name: data.season.name, scoringConfirmed: data.ctx.scoringConfirmed },
    session: {
      id: session.id,
      label: session.label,
      localDate: session.localDate,
      status: st.status,
      displayStatus: st.status === 'draft' && activationChecklist(eng, data.ctx.scoringConfirmed).every((x) => x.ok) ? 'ready' : st.status,
      scheduledStart: st.config.scheduledStart,
      scheduledEnd: st.config.scheduledEnd,
      boundaryPolicy: st.config.boundaryPolicy,
      boundaryPolicyConfirmed: st.config.boundaryPolicyConfirmed,
      demoAssumptions: st.config.demoAssumptions,
      coachingEnabled: st.coachingEnabled,
      coach: st.coach,
      version: session.version,
      lastSeq: st.lastSeq,
      activatedAt: st.activatedAt,
      closedAt: st.closedAt,
    },
    rules: { version: rules.version, startBufferMinutes: rules.startBufferMinutes, bufferMode: rules.bufferMode ?? 'block', flexTolerance: rules.flexTolerance, meanSetMinutes: rules.meanSetMinutes, reservationTtlMinutes: rules.reservationTtlMinutes, holdingMinutes: rules.holdingMinutes, durationModel: rules.durationModel },
    creditRate: { perHour: rate.rate * 60, eligible: rate.n, usableCourts: rate.usable, cappedCourts: rate.capped },
    courts: [1, 2, 3, 4, 5].map((c) => courtView(eng, c, now)),
    active,
    finished,
    players,
    recommendations: recs,
    exceptions: exceptions(eng, now, recs),
    checklist: activationChecklist(eng, data.ctx.scoringConfirmed),
    incidents: st.incidents.slice(-20),
  };
}

/** Levels from every counted set of the season, in the order the sets ended. */
export function levelsFor(data: SeasonData) {
  const sets: RatedSet[] = [];
  for (const sid of data.replay.order) {
    const st = data.replay.engines[sid].state;
    for (const id of st.matchOrder) {
      const m = st.matches[id];
      if (!countsInStandings(m) || !m.teams) continue;
      sets.push({ sessionId: sid, at: m.endedAt ?? m.startedAt ?? 0, teams: [m.teams[0], m.teams[1]], winner: currentResult(m)!.winnerTeam as 0 | 1 });
    }
  }
  const levels = computeLevels(data.players.map((p) => p.id), sets, data.replay.order);
  return { levels, ranks: levelRanks(levels) };
}

export function standingsView(data: SeasonData) {
  const wins: Record<string, number> = {};
  const apps: Record<string, number> = {};
  for (const sid of data.replay.order) {
    const st = data.replay.engines[sid].state;
    for (const id of st.matchOrder) {
      const m = st.matches[id];
      if (!countsInStandings(m) || !m.teams) continue;
      const r = currentResult(m)!;
      m.teams.forEach((team, ti) =>
        team.forEach((p) => {
          apps[p] = (apps[p] ?? 0) + 1;
          if (ti === r.winnerTeam) wins[p] = (wins[p] ?? 0) + 1;
        }),
      );
    }
  }
  const rows = computeStandings(
    data.players.map((p) => ({ playerId: p.id, name: p.displayName, wins: wins[p.id] ?? 0, appearances: apps[p.id] ?? 0 })),
    data.ctx.scoring,
  );
  const ledger = data.replay.ledger;
  const { levels, ranks } = levelsFor(data);
  return {
    scoring: data.ctx.scoring,
    levelRules: LEVEL_RULES,
    scoringConfirmed: data.ctx.scoringConfirmed,
    frozenAt: data.season.scoringFrozenAt?.getTime() ?? null,
    rows: rows.map((r) => {
      const l = ledger[r.playerId];
      const attended = data.replay.order.filter((sid) => (data.replay.engines[sid].state.players[r.playerId]?.intervals.length ?? 0) > 0).length;
      return {
        ...r,
        attendance: attended,
        delivered: l?.delivered ?? 0,
        rankedMinutes: l?.rankedMinutes ?? 0,
        coachSets: l?.coachSets ?? 0,
        balance: l ? l.delivered + l.provisional - l.credit : 0,
        level: levels[r.playerId]?.level ?? LEVEL_RULES.start,
        levelStatus: levels[r.playerId]?.status ?? ('unrated' as const),
        levelChange: levels[r.playerId]?.lastChange ?? null,
        levelRank: ranks[r.playerId] ?? null,
      };
    }),
    reconciliation: (() => {
      const validated = rows.reduce((s, r) => s + r.appearances, 0) / 4;
      const totalWins = rows.reduce((s, r) => s + r.wins, 0);
      const delivered = Object.values(ledger).reduce((s, l) => s + l.delivered, 0) / 4;
      return { validatedResults: validated, totalWins, totalAppearances: validated * 4, deliveredSets: delivered, ok: totalWins === 2 * validated };
    })(),
  };
}

export function playerHistory(data: SeasonData, playerId: string) {
  const name = data.ctx.names[playerId];
  const tz = data.league.timezone;
  const l = data.replay.ledger[playerId];
  const sessions = data.replay.order.map((sid) => {
    const eng = data.replay.engines[sid];
    const st = eng.state;
    const s = data.sessions.find((x) => x.id === sid)!;
    const p = st.players[playerId];
    const results: { matchId: string; court: number; kind: string; status: string; partner: string | null; opponents: string[]; outcome: string; score: string | null; startedAt: number | null; minutes: number }[] = [];
    for (const id of st.matchOrder) {
      const m = st.matches[id];
      if (!m.players.includes(playerId) || m.status === 'cancelled') continue;
      const team = m.teams ? (m.teams[0].includes(playerId) ? 0 : 1) : null;
      const r = currentResult(m);
      let outcome = m.kind === 'coach' ? 'Coach set (unranked)' : m.status === 'interrupted' ? 'Interrupted — no result' : m.completion === 'overrun' ? 'Overrun — no ranked result' : resultStatus(m) === 'voided' ? 'Result voided' : !r ? 'Result pending' : r.winnerTeam === team ? 'Won' : 'Lost';
      if (m.status === 'in_progress') outcome = 'In progress';
      if (m.status === 'reserved') outcome = 'Reserved';
      results.push({
        matchId: m.id,
        court: m.court,
        kind: m.kind,
        status: m.status,
        partner: m.teams && team !== null ? eng.name(m.teams[team].find((x) => x !== playerId)!) : null,
        opponents: m.teams && team !== null ? m.teams[1 - team].map((x) => eng.name(x)) : m.players.filter((x) => x !== playerId).map((x) => eng.name(x)),
        outcome,
        score: r?.score ? `${r.score.gamesA}–${r.score.gamesB}` : null,
        startedAt: m.startedAt,
        minutes: m.playerMinutes[playerId] ?? 0,
      });
    }
    const attended = p ? p.intervals.reduce((sum, iv) => sum + ((iv.end ?? st.clock) - iv.start) / MINUTE, 0) : 0;
    const inMatch = p?.matchId && st.matches[p.matchId]?.status === 'in_progress' ? (st.matches[p.matchId].playerMinutes[playerId] ?? 0) : 0;
    return {
      sessionId: sid,
      label: s.label,
      localDate: s.localDate,
      attended: !!p && p.intervals.length > 0,
      intervals: p?.intervals ?? [],
      minutes: p
        ? { attended, readyWait: p.readyWait, reservedWait: p.reservedWait, ranked: p.rankedPlay, coach: p.coachPlay, partial: p.partialPlay, rest: p.rest, inProgress: inMatch, eligible: p.eligible }
        : null,
      reconciles: p ? Math.abs(attended - (p.readyWait + p.reservedWait + p.rankedPlay + p.coachPlay + p.partialPlay + p.rest + inMatch)) < 0.01 : true,
      waitSpells: p?.waitSpells ?? [],
      results,
      refusals: p?.refusals ?? [],
      consentHistory: p?.consentHistory ?? [],
    };
  });
  const corrections = data.logs
    .flatMap((log) => log.events)
    .filter((e) => {
      if (!['attendance.corrected', 'rest.backdated', 'participation.corrected', 'result.corrected', 'result.voided'].includes(e.type)) return false;
      const j = JSON.stringify(e);
      if (j.includes(playerId)) return true;
      if ('matchId' in e) return sessions.some((s) => s.results.some((r) => r.matchId === (e as { matchId: string }).matchId));
      if (e.type === 'attendance.corrected') return data.logs.some((lg) => lg.events.some((x) => x.id === e.targetEventId && 'playerId' in x && x.playerId === playerId));
      return false;
    })
    .map((e) => ({ id: e.id, at: e.recordedAt, text: describeEvent(e, data.ctx.names, tz) }));
  const partners: Record<string, number> = {};
  for (const [id, c] of Object.entries(l?.partners ?? {})) partners[data.ctx.names[id] ?? id] = c;
  const lv = levelsFor(data);
  const mine = lv.levels[playerId];
  return {
    level: mine
      ? {
          value: mine.level,
          status: mine.status,
          sets: mine.sets,
          change: mine.lastChange,
          rank: lv.ranks[playerId] ?? null,
          rated: Object.values(lv.levels).filter((x) => x.status !== 'unrated').length,
          setsToEstablished: Math.max(0, LEVEL_RULES.provisionalSets - mine.sets),
          history: mine.history.map((h) => ({ label: data.sessions.find((x) => x.id === h.sessionId)?.label ?? '', level: h.level, sets: h.sets })),
        }
      : null,
    player: { id: playerId, name },
    ledger: l ? { credit: l.credit, delivered: l.delivered, provisional: l.provisional, balance: l.delivered + l.provisional - l.credit, eligibleMinutes: l.eligibleMinutes, coachSets: l.coachSets, sessionsAttended: l.sessionsAttended } : null,
    partners,
    sessions,
    corrections,
  };
}

export function auditView(data: SeasonData) {
  const tz = data.league.timezone;
  const courtOf = (id: string) => {
    for (const sid of data.replay.order) {
      const m = data.replay.engines[sid].state.matches[id];
      if (m) return m.court;
    }
    return null;
  };
  const sessionLabel = Object.fromEntries(data.sessions.map((s) => [s.id, s.label]));
  const events = data.logs
    .flatMap((l) => l.events)
    .sort((a, b) => b.recordedAt - a.recordedAt || b.seq - a.seq)
    .map((e: DomainEvent) => ({
      id: e.id,
      seq: e.seq,
      session: sessionLabel[e.sessionId],
      sessionId: e.sessionId,
      type: e.type,
      occurredAt: e.occurredAt,
      recordedAt: e.recordedAt,
      backdated: e.recordedAt - e.occurredAt > 60_000,
      actor: e.actor,
      text: describeEvent(e, data.ctx.names, tz, courtOf),
    }));
  return { events };
}

export function reviewView(data: SeasonData, forecasts: { sessionId: string; generatedAt: number; result: { ranked: { p05: number | null; p50: number | null; p95: number | null; mean: number | null }; mode: string; scenario: string } }[]) {
  const m = computeMetrics(data.ctx, data.replay);
  const labels = Object.fromEntries(data.sessions.map((s) => [s.id, s.label]));
  const forecastCheck = data.sessions.map((s) => {
    const eng = data.replay.engines[s.id];
    const pre = forecasts
      .filter((f) => f.sessionId === s.id && f.result.mode === 'pre_session' && f.result.scenario === 'confirmed' && (eng.state.activatedAt === null || f.generatedAt <= eng.state.activatedAt))
      .sort((a, b) => b.generatedAt - a.generatedAt)[0];
    const actual = m.sessions.find((x) => x.sessionId === s.id)?.rankedCompleted ?? 0;
    const closed = eng.state.status === 'closed';
    return {
      sessionId: s.id,
      label: s.label,
      closed,
      forecast: pre ? pre.result.ranked : null,
      actual: closed ? actual : null,
      error: pre && closed && pre.result.ranked.mean !== null ? pre.result.ranked.mean - actual : null,
      covered: pre && closed && pre.result.ranked.p05 !== null ? actual >= pre.result.ranked.p05! && actual <= pre.result.ranked.p95! : null,
    };
  });
  const balances = Object.entries(data.replay.ledger)
    .filter(([id]) => id in data.ctx.names)
    .map(([id, l]) => ({ id, name: data.ctx.names[id], balance: l.delivered + l.provisional - l.credit, delivered: l.delivered, credit: l.credit, eligibleHours: l.eligibleMinutes / 60 }))
    .sort((a, b) => a.balance - b.balance);
  return {
    metrics: { ...m, sessions: m.sessions.map((x) => ({ ...x, label: labels[x.sessionId], completedDurations: undefined })) },
    returnAttendance: m.returnAttendance.map((r) => ({ ...r, from: labels[r.from], to: labels[r.to] })),
    forecastCheck,
    balances,
    calibration: {
      samples: m.completedDurationSamples,
      meanCompleted: m.meanCompletedDuration,
      note:
        m.completedDurationSamples < 30
          ? `Only ${m.completedDurationSamples} completed sets recorded; keep the stated prior duration model until more venue data exists.`
          : 'Enough completed sets to consider a calibration update. Interrupted (truncated) sets are excluded from these samples. Any change applies only to future intervals.',
    },
    references: {
      note: 'Reference simulation values for comparison only (25 players, 4 courts, flexible scheduler, uncalibrated assumptions). They are not targets or promises.',
      sameResultRate: 0.492,
      repeatPartnerRate: 0.013,
      dailyGap: 1.45,
      waitP90: 58.8,
    },
  };
}
