// The public player experience read model (design/DESIGN_SPEC.md: public live home, rankings, players, Court TV).
//
// Read-only and deliberately narrow. It carries display names, confirmed court assignments, real elapsed
// times, recorded scores and counts taken from finalized sets. It never carries: fairness ledgers or
// explanations, unapproved suggestions, predicted win probabilities, any rating or skill estimate, wait-time
// guesses, contact details, or organizer notes. Official ACR is not released, so no rating appears at all.

import { countsInStandings, currentResult } from '../domain/engine';
import { champions, pointsBoard, performanceBoard, type BoardRow } from '../domain/competition';
import { MINUTE } from '../domain/types';
import type { SeasonData } from './service';
import { competitionMatches } from './views';

type Named = { id: string; name: string };

export function publicView(data: SeasonData, now: number) {
  const name = (id: string) => data.ctx.names[id] ?? 'Player';
  const n = (id: string): Named => ({ id, name: name(id) });
  const ms = competitionMatches(data);
  const rows = (b: BoardRow[]) =>
    b
      .map((r) => ({ id: r.player, name: name(r.player), rank: r.rank, wins: r.wins, sets: r.played, winRate: r.played ? r.wins / r.played : null, gameDiff: r.played && r.avgDifferential[1] ? r.avgDifferential[0] / r.avgDifferential[1] : null }))
      .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
  const board = (subset: typeof ms, players: string[] = []) => {
    const b = pointsBoard(subset, players);
    return { rows: rows(b.rows), champions: champions(b.rows).map(name).sort((a, b) => a.localeCompare(b)), sets: subset.length };
  };

  const order = data.replay.order;
  const stateOf = (sid: string) => data.replay.engines[sid].state;
  const meta = (sid: string) => data.sessions.find((s) => s.id === sid)!;
  const liveId = order.find((sid) => ['live', 'reopened'].includes(stateOf(sid).status)) ?? null;
  const closed = order.filter((sid) => stateOf(sid).status === 'closed');
  const lastClosed = closed.at(-1) ?? null;
  const upcoming = order.filter((sid) => !['live', 'reopened', 'closed'].includes(stateOf(sid).status)).map(meta).sort((a, b) => +a.scheduledStart - +b.scheduledStart)[0] ?? null;
  const phase: 'live' | 'before' | 'after' | 'empty' = liveId ? 'live' : upcoming ? 'before' : lastClosed ? 'after' : 'empty';
  const sessionCard = (sid: string) => {
    const s = meta(sid);
    return { id: sid, label: s.label, date: s.localDate, start: +s.scheduledStart, end: +s.scheduledEnd, status: stateOf(sid).status };
  };

  // ---- live courts: confirmed assignments and sets in play only
  let live: null | {
    session: ReturnType<typeof sessionCard>;
    courts: { court: number; state: 'playing' | 'up_next' | 'free'; teams: [Named[], Named[]] | null; startedAt: number | null; elapsedMinutes: number | null }[];
    waiting: number;
    results: { court: number; teams: [Named[], Named[]]; score: string; endedAt: number | null }[];
    standings: ReturnType<typeof board>;
  } = null;
  if (liveId) {
    const st = stateOf(liveId);
    const courts = Object.values(st.courts)
      .filter((c) => c.windows.length > 0)
      .map((c) => {
        const m = c.matchId ? st.matches[c.matchId] : null;
        const teams = m?.teams ? ([m.teams[0].map(n), m.teams[1].map(n)] as [Named[], Named[]]) : null;
        const playing = m?.status === 'in_progress';
        return { court: c.no, state: playing ? ('playing' as const) : m ? ('up_next' as const) : ('free' as const), teams, startedAt: playing ? m!.startedAt : null, elapsedMinutes: playing && m!.startedAt !== null ? Math.max(0, Math.floor((now - m!.startedAt) / MINUTE)) : null };
      })
      .sort((a, b) => a.court - b.court);
    const results = st.matchOrder
      .map((id) => st.matches[id])
      .filter((m) => countsInStandings(m) && m.teams)
      .map((m) => {
        const r = currentResult(m)!;
        return { court: m.court, teams: [m.teams![0].map(n), m.teams![1].map(n)] as [Named[], Named[]], score: `${r.score!.gamesA}–${r.score!.gamesB}`, endedAt: m.endedAt };
      })
      .sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0));
    const present = Object.values(st.players).filter((p) => p.present).map((p) => p.id);
    live = { session: sessionCard(liveId), courts, waiting: Object.values(st.players).filter((p) => p.present && p.status === 'ready').length, results, standings: board(ms.filter((m) => m.sessionId === liveId), present) };
  }

  // ---- players: genuine counts from finalized sets only
  const minutes: Record<string, number> = {};
  const sessionsOf: Record<string, Set<string>> = {};
  const recent: Record<string, { won: boolean; at: number }[]> = {};
  const partners: Record<string, Record<string, { sets: number; wins: number }>> = {};
  for (const sid of order) {
    const st = stateOf(sid);
    for (const p of Object.values(st.players)) if (p.present || p.intervals.length > 0) (sessionsOf[p.id] ??= new Set()).add(sid);
    for (const id of st.matchOrder) {
      const m = st.matches[id];
      if (m.kind !== 'ranked' || m.startedAt === null) continue;
      for (const [pid, min] of Object.entries(m.playerMinutes ?? {})) minutes[pid] = (minutes[pid] ?? 0) + min;
      if (!countsInStandings(m) || !m.teams) continue;
      const r = currentResult(m)!;
      m.teams.forEach((team, ti) => {
        const won = r.winnerTeam === ti;
        for (const p of team) {
          (recent[p] ??= []).push({ won, at: m.endedAt ?? m.startedAt! });
          const q = team.find((x) => x !== p)!;
          const e = ((partners[p] ??= {})[q] ??= { sets: 0, wins: 0 });
          e.sets++;
          if (won) e.wins++;
        }
      });
    }
  }
  const season = board(ms);
  const seasonRow = new Map(season.rows.map((r) => [r.id, r]));
  // everyone on the roster, plus anyone archived who has results this season
  const listed = data.players.filter((p) => p.status !== 'archived' || seasonRow.has(p.id)).map((p) => p.id);
  const players = listed.map((id) => seasonRow.get(id) ?? { id, name: name(id), rank: 0, wins: 0, sets: 0, winRate: null as number | null, gameDiff: null }).map((r) => ({
    id: r.id,
    name: r.name,
    rank: r.sets ? r.rank : null,
    wins: r.wins,
    losses: r.sets - r.wins,
    sets: r.sets,
    winRate: r.winRate,
    sessions: sessionsOf[r.id]?.size ?? 0,
    courtMinutes: Math.round(minutes[r.id] ?? 0),
    recentForm: (recent[r.id] ?? []).sort((a, b) => a.at - b.at).slice(-5).map((x) => (x.won ? 'W' : 'L')),
    partners: Object.entries(partners[r.id] ?? {}).map(([q, e]) => ({ name: name(q), sets: e.sets, wins: e.wins })).sort((a, b) => b.sets - a.sets || a.name.localeCompare(b.name)),
  }));
  const perf = performanceBoard(ms);

  return {
    league: { name: data.league.name, timezone: data.league.timezone },
    season: { name: data.season.name },
    updatedAt: now,
    phase,
    live,
    next: upcoming ? { label: upcoming.label, date: upcoming.localDate, start: +upcoming.scheduledStart, end: +upcoming.scheduledEnd } : null,
    lastSession: lastClosed ? { ...sessionCard(lastClosed), ...board(ms.filter((m) => m.sessionId === lastClosed)) } : null,
    boards: {
      rule: 'One point for every set you win. Order: victories, then win rate, then average game difference. Equal on all three share a place.',
      season,
      winRate: { minSets: 12, minSessions: 3, rows: rows(perf), champions: champions(perf).map(name).sort((a, b) => a.localeCompare(b)) },
    },
    players,
    rating: { published: false as const, note: 'Skill ratings are not published yet. When they launch, everyone starts at 1.00.' },
  };
}
export type PublicView = ReturnType<typeof publicView>;
