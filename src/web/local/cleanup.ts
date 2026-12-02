// Demo data: detection and removal for the production app.
//
// Demo records are recognised by how the demo generator made them, never by a name:
//   demo player   id  "p01-<hash>" .. "p26-<hash>"   (real players have random UUIDs)
//   demo session  id  "s-<n>-<random>"               (real sessions have random UUIDs)
//   demo league   clockMode "demo"; demo season  demoAssumptions true
// A player added by the organizer while the demo was open has a UUID and is treated as genuine.
// A session the organizer created inside the demo ran on the simulated clock; it is reported and kept
// in the backup, but it is not carried into the real league.

import type { DomainEvent } from '../../domain/types';
import type { StoreState } from './store';

const DEMO_PLAYER = /^p\d{2}-[a-z0-9]+$/;
const DEMO_SESSION = /^s-[a-z0-9]+-[a-z0-9]{1,6}$/;

export const isDemoPlayerId = (id: string) => DEMO_PLAYER.test(id);
export const isDemoSessionId = (id: string) => DEMO_SESSION.test(id);

export interface DemoScan {
  demoLeague: boolean;
  demoPlayers: { id: string; name: string }[];
  genuinePlayers: { id: string; name: string }[];
  demoSessions: { id: string; label: string }[];
  /** Sessions the organizer created while the league was in demo mode (simulated clock). */
  practiceSessions: { id: string; label: string; entries: number; genuinePlayersInvolved: number }[];
  genuineSessions: { id: string; label: string }[];
  /** Demo-pattern players that genuine sessions refer to: never removed automatically. */
  ambiguous: { id: string; name: string; reason: string }[];
  clean: boolean;
}

function playersIn(events: DomainEvent[]): Set<string> {
  const out = new Set<string>();
  for (const e of events) {
    const x = e as unknown as { playerId?: string; players?: string[] };
    if (x.playerId) out.add(x.playerId);
    for (const p of x.players ?? []) out.add(p);
  }
  return out;
}

export function scanForDemo(st: StoreState): DemoScan {
  const demoLeague = st.league.clockMode === 'demo' || st.seasons.some((s) => s.demoAssumptions);
  const demoSeasonIds = new Set(st.seasons.filter((s) => s.demoAssumptions).map((s) => s.id));
  const name = Object.fromEntries(st.players.map((p) => [p.id, p.displayName]));
  const demoPlayers = st.players.filter((p) => isDemoPlayerId(p.id)).map((p) => ({ id: p.id, name: p.displayName }));
  const genuinePlayers = st.players.filter((p) => !isDemoPlayerId(p.id)).map((p) => ({ id: p.id, name: p.displayName }));
  const demoSessions: DemoScan['demoSessions'] = [];
  const practiceSessions: DemoScan['practiceSessions'] = [];
  const genuineSessions: DemoScan['genuineSessions'] = [];
  const referenced = new Set<string>();
  for (const s of st.sessions) {
    const events = st.events[s.id] ?? [];
    if (isDemoSessionId(s.id)) demoSessions.push({ id: s.id, label: s.label });
    else if (demoLeague || demoSeasonIds.has(s.seasonId)) {
      const ps = playersIn(events);
      practiceSessions.push({ id: s.id, label: s.label, entries: events.length, genuinePlayersInvolved: [...ps].filter((p) => !isDemoPlayerId(p)).length });
    } else {
      genuineSessions.push({ id: s.id, label: s.label });
      for (const p of playersIn(events)) referenced.add(p);
    }
  }
  const ambiguous = demoPlayers.filter((p) => referenced.has(p.id)).map((p) => ({ ...p, reason: 'appears in one of your real sessions' }));
  void name;
  return { demoLeague, demoPlayers, genuinePlayers, demoSessions, practiceSessions, genuineSessions, ambiguous, clean: !demoLeague && demoPlayers.length === 0 && demoSessions.length === 0 };
}

export const containsDemo = (st: StoreState) => !scanForDemo(st).clean;

/**
 * The same league without its demo records. Genuine players keep their permanent ids, names and dates.
 *  - Demo league: a new real league on the real clock, with the genuine players and no sessions.
 *  - Real league with stray demo records: those records are removed; everything else is untouched.
 *    A demo-pattern player that a real session refers to is kept (reported as ambiguous).
 */
export function removeDemo(st: StoreState, makeEmpty: (name: string) => StoreState, addSeason: (s: StoreState) => void): { state: StoreState; scan: DemoScan } {
  const scan = scanForDemo(st);
  if (scan.clean) return { state: st, scan };
  if (scan.demoLeague) {
    const next = makeEmpty(st.league.name.replace(/\s*\(Demo\)\s*$/i, '').trim() || 'Monday Morning Crew');
    next.league.timezone = st.league.timezone;
    next.players = st.players.filter((p) => !isDemoPlayerId(p.id)).map((p) => ({ ...p }));
    addSeason(next);
    next.seasons[0].enrolled = next.players.filter((p) => p.status === 'active').map((p) => p.id);
    return { state: next, scan };
  }
  const keep = new Set(scan.ambiguous.map((p) => p.id));
  const drop = new Set(scan.demoPlayers.filter((p) => !keep.has(p.id)).map((p) => p.id));
  const dropSessions = new Set(scan.demoSessions.map((s) => s.id));
  const next: StoreState = JSON.parse(JSON.stringify(st));
  next.players = next.players.filter((p) => !drop.has(p.id));
  next.sessions = next.sessions.filter((s) => !dropSessions.has(s.id));
  for (const id of dropSessions) delete next.events[id];
  next.forecasts = next.forecasts.filter((f) => !dropSessions.has(f.sessionId));
  for (const s of next.seasons) s.enrolled = s.enrolled.filter((p) => !drop.has(p));
  return { state: next, scan };
}
