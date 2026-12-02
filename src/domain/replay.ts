// Deterministic season replay. Sessions are replayed in schedule order with a
// shared opportunity ledger and partner history; corrections are applied as
// effective-time changes so the whole affected timeline is re-integrated.

import { countsInStandings, currentResult, SessionEngine, type LedgerEntry, type SeasonContext } from './engine';
import type { DomainEvent, Instant, PlayerId, Teams } from './types';

export interface SessionLog {
  sessionId: string;
  scheduledStart: Instant;
  events: DomainEvent[];
}

export interface SeasonReplay {
  ledger: Record<PlayerId, LedgerEntry>;
  engines: Record<string, SessionEngine>;
  order: string[];
}

// Same-instant events replay in recording (seq) order, which is causal: a set
// completing exactly at a withdrawal/boundary instant is still within its
// (inclusive) authorization, and the decider rejects closures/departures that
// would precede an active set. Back-dated entries are placed at their occurred-at time.
const PRIORITY: Partial<Record<DomainEvent['type'], number>> = {};

export interface TimelineItem {
  event: DomainEvent;
  at: Instant;
  priority: number;
  order: number;
}

/** Build the effective timeline for one session, applying audited corrections. */
export function buildTimeline(events: DomainEvent[]): TimelineItem[] {
  const bySeq = [...events].sort((a, b) => a.seq - b.seq);
  const timeFix = new Map<string, Instant>();
  const subs = new Map<string, { outPlayer: PlayerId; inPlayer: PlayerId }[]>();
  const items: TimelineItem[] = [];
  for (const e of bySeq) {
    if (e.type === 'attendance.corrected') timeFix.set(e.targetEventId, e.newOccurredAt);
    if (e.type === 'participation.corrected') {
      const list = subs.get(e.matchId) ?? [];
      list.push({ outPlayer: e.outPlayer, inPlayer: e.inPlayer });
      subs.set(e.matchId, list);
    }
    if (e.type === 'rest.backdated') {
      const base = { sessionId: e.sessionId, recordedAt: e.recordedAt, actor: e.actor, seq: e.seq };
      items.push({ event: { ...base, id: `${e.id}:start`, occurredAt: e.start, type: 'player.rest_started', playerId: e.playerId, reason: e.reason }, at: e.start, priority: 1, order: e.seq + 0.1 });
      items.push({ event: { ...base, id: `${e.id}:end`, occurredAt: e.end, type: 'player.rest_ended', playerId: e.playerId }, at: e.end, priority: 1, order: e.seq + 0.2 });
    }
  }
  for (const e of bySeq) {
    let ev: DomainEvent = e;
    if (e.type === 'match.reserved' && subs.has(e.matchId)) {
      const swap = (id: PlayerId) => {
        let x = id;
        for (const s of subs.get(e.matchId)!) if (x === s.outPlayer) x = s.inPlayer;
        return x;
      };
      ev = {
        ...e,
        players: e.players.map(swap),
        teams: e.teams ? [[swap(e.teams[0][0]), swap(e.teams[0][1])], [swap(e.teams[1][0]), swap(e.teams[1][1])]] : null,
      };
    }
    items.push({ event: ev, at: timeFix.get(e.id) ?? e.occurredAt, priority: PRIORITY[e.type] ?? 1, order: e.seq });
  }
  items.sort((a, b) => a.at - b.at || a.priority - b.priority || a.order - b.order);
  return items;
}

/** Season form (validated wins / validated appearances) from completed engines. */
export function seasonForm(engines: SessionEngine[]): Record<PlayerId, { w: number; m: number }> {
  const form: Record<PlayerId, { w: number; m: number }> = {};
  for (const eng of engines)
    for (const id of eng.state.matchOrder) {
      const m = eng.state.matches[id];
      if (!countsInStandings(m) || !m.teams) continue;
      const r = currentResult(m)!;
      m.teams.forEach((team, ti) =>
        team.forEach((p) => {
          const f = (form[p] ??= { w: 0, m: 0 });
          f.m++;
          if (r.winnerTeam === ti) f.w++;
        }),
      );
    }
  return form;
}

export function replaySeason(ctx: SeasonContext, logs: SessionLog[], opts: { now?: Instant } = {}): SeasonReplay {
  const ledger: Record<PlayerId, LedgerEntry> = {};
  const engines: Record<string, SessionEngine> = {};
  const prior: { at: Instant; teams: Teams }[] = [];
  const sorted = [...logs].sort((a, b) => a.scheduledStart - b.scheduledStart || (a.sessionId < b.sessionId ? -1 : 1));
  for (const log of sorted) {
    const eng = SessionEngine.create(log.sessionId, ctx, ledger);
    eng.priorPairs = [...prior]; // ranked sets of earlier sessions, for the V2 matchmaking diversity terms
    const items = buildTimeline(log.events);
    const subsByMatch = new Map<string, { outPlayer: PlayerId; inPlayer: PlayerId; reason: string }[]>();
    for (const e of log.events)
      if (e.type === 'participation.corrected') {
        const l = subsByMatch.get(e.matchId) ?? [];
        l.push({ outPlayer: e.outPlayer, inPlayer: e.inPlayer, reason: e.reason });
        subsByMatch.set(e.matchId, l);
      }
    for (const it of items) {
      eng.apply(it.event, it.at);
      if (it.event.type === 'match.reserved' && subsByMatch.has(it.event.matchId))
        eng.state.matches[it.event.matchId].substitutions = subsByMatch.get(it.event.matchId)!;
    }
    if (opts.now !== undefined && (eng.state.status === 'live' || eng.state.status === 'reopened') && opts.now > eng.state.clock)
      eng.advanceTo(opts.now);
    engines[log.sessionId] = eng;
    for (const id of eng.state.matchOrder) {
      const m = eng.state.matches[id];
      if (m.kind === 'ranked' && m.teams && m.startedAt !== null) prior.push({ at: m.startedAt, teams: m.teams });
    }
  }
  return { ledger, engines, order: sorted.map((l) => l.sessionId) };
}

/** Prior-session form for an engine, plus its own validated results. */
export function formFor(replay: SeasonReplay, upToSessionId: string): Record<PlayerId, { w: number; m: number }> {
  const list: SessionEngine[] = [];
  for (const id of replay.order) {
    list.push(replay.engines[id]);
    if (id === upToSessionId) break;
  }
  return seasonForm(list);
}

