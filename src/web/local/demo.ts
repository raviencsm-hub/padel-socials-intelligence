// Browser port of scripts/seed.ts: a four-Monday demo season. Mondays 1-3 are
// played by the real engine (decider + recommender) with synthetic outcomes
// (the matchmaker never sees them); then audited corrections go through the
// normal command path. Monday 4 is ready to run live on the labeled demo clock.

import { SessionEngine, newSessionState } from '../../domain/engine';
import { formFor } from '../../domain/replay';
import { runTrajectory, scoreFromWinner, type PlanPlayer } from '../../domain/runner';
import { mix, normal, rng } from '../../domain/rng';
import { MINUTE, type CourtWindow, type DomainEvent, type Teams } from '../../domain/types';
import { nextMondays, zonedToInstant } from '../../shared/time';
import { emptyState, executeCommand, newSeason, replaceState, seasonData, setStateForBuild } from './backend';

const SEED = 20261110;
const TZ = 'Asia/Manila';
const NAMES = [
  'Alex Santos', 'Bea Cruz', 'Carlo Reyes', 'Dani Lim', 'Enzo Garcia', 'Faye Tan', 'Gabe Mendoza', 'Hana Ocampo', 'Iggy Flores', 'Jess Navarro',
  'Kat Villanueva', 'Leo Bautista', 'Mika Ramos', 'Nico Aquino', 'Olive Dizon', 'Paolo Castillo', 'Quinn Salazar', 'Rina Torres', 'Sam Uy', 'Tina Domingo',
  'Ulysses Ong', 'Vina Pascual', 'Wes Herrera', 'Xia Morales', 'Yuri Velasco', 'Zoe Manalo',
];
type Win = [string, string, ('confirmed' | 'provisional')?];
const COURTS: Win[][][] = [
  [[['10:00', '14:00']], [['10:00', '14:00']], [['10:00', '14:00']], [['11:00', '13:00']], [['10:00', '12:00'], ['13:00', '14:00']]],
  [[['10:00', '14:00']], [['10:00', '14:00']], [['10:00', '14:00']], [['10:00', '14:00']], []],
  [[['10:00', '14:00']], [['10:00', '14:00']], [['10:00', '14:00']], [['11:00', '14:00', 'provisional']], []],
  [[['10:00', '14:00']], [['10:00', '14:00']], [['10:00', '14:00']], [['11:00', '13:00']], [['10:00', '12:00'], ['13:00', '14:00']]],
];
const HEADCOUNT = [22, 20, 18, 22];

let n = 0;
const id = (p: string) => `${p}-${(++n).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export async function buildDemo(onProgress: (msg: string) => void = () => {}) {
  const st = emptyState('Monday Morning Crew (Demo)', 'demo');
  setStateForBuild(st);
  st.players = NAMES.map((displayName, i) => ({ id: `p${String(i + 1).padStart(2, '0')}-${mix(SEED, displayName).toString(36)}`, displayName, status: 'active' as const, createdAt: Date.now() }));
  const season = newSeason(st, 'Pilot Season 1', { demo: true, confirmed: true });
  season.enrolled = st.players.map((p) => p.id);
  const dates = nextMondays(Date.now(), 4, TZ, -3);
  season.scoringConfirmedAt = zonedToInstant(dates[0], '08:00', TZ);
  season.scoringFrozenAt = zonedToInstant(dates[0], '10:00', TZ);
  const skill = Object.fromEntries(st.players.map((p) => [p.id, normal(rng(mix(SEED, 'skill', p.id)))]));
  const attendP = Object.fromEntries(st.players.map((p) => [p.id, 0.6 + 0.35 * rng(mix(SEED, 'att', p.id))()]));
  const sids: string[] = [];
  for (let w = 0; w < 4; w++) {
    onProgress(w < 3 ? `Playing Monday ${w + 1} with the real engine…` : 'Preparing Monday 4…');
    await new Promise((r) => setTimeout(r, 0));
    const date = dates[w];
    const start = zonedToInstant(date, '10:00', TZ);
    const end = zonedToInstant(date, '14:00', TZ);
    const sid = id('s');
    sids.push(sid);
    st.sessions.push({ id: sid, seasonId: season.id, label: `Monday ${w + 1}`, localDate: date, timezone: TZ, scheduledStart: start, scheduledEnd: end, version: 1 });
    const r = rng(mix(SEED, 'week', w));
    const attended = st.players.map((p) => ({ p, key: r() ** (1 / attendP[p.id]) })).sort((a, b) => b.key - a.key).slice(0, HEADCOUNT[w]).map((x) => x.p.id).sort();
    const setupAt = start - 2 * 24 * 60 * MINUTE + w * MINUTE;
    const events: DomainEvent[] = [];
    let seq = 0;
    const add = (body: Record<string, unknown>, at = setupAt) => events.push({ id: id('e'), seq: ++seq, sessionId: sid, occurredAt: at, recordedAt: at, actor: 'me', ...body } as DomainEvent);
    add({ type: 'session.configured', scheduledStart: start, scheduledEnd: end, boundaryPolicy: 'interrupt', boundaryPolicyConfirmed: false, demoAssumptions: true });
    COURTS[w].forEach((wins, ci) => {
      if (!wins.length) return;
      const windows: CourtWindow[] = wins.map(([a, b, status]) => ({ start: zonedToInstant(date, a, TZ), end: zonedToInstant(date, b, TZ), status: status ?? 'confirmed', purpose: 'league' }));
      add({ type: 'court.windows_set', court: ci + 1, windows, reason: wins.some((x) => x[2] === 'provisional') ? 'Requested from the venue; not yet confirmed' : 'Confirmed with the venue front desk' });
    });
    add({ type: 'coach.availability_set', available: true, from: start, until: end });
    const plan: PlanPlayer[] = attended.map((pid) => {
      const q = rng(mix(SEED, 'availability', w, pid));
      const late = q() < 0.2 ? Math.round(10 + 45 * q()) : 0;
      const early = q() < 0.1 ? Math.round(15 + 30 * q()) : 0;
      return { id: pid, arrival: start + late * MINUTE, departure: early ? end - early * MINUTE : null };
    });
    for (const p of plan) add({ type: 'player.rsvp_set', playerId: p.id, status: 'yes', expectedArrival: p.arrival, expectedDeparture: p.departure });
    for (const p of st.players.filter((pp) => !attended.includes(pp.id)).slice(0, 2)) add({ type: 'player.rsvp_set', playerId: p.id, status: 'maybe', expectedArrival: null, expectedDeparture: null });
    if (w === 1) {
      add({ type: 'session.coaching_set', enabled: true });
      for (const pid of attended.slice(0, 8)) add({ type: 'coach.consent_set', playerId: pid, consent: true, source: 'Asked in person at check-in' });
    }
    st.events[sid] = events;
    if (w < 3) {
      season.version++;
      const prior = seasonData(season.id, st);
      const eng = new SessionEngine(newSessionState(sid), structuredClone(prior.replay.ledger), prior.ctx);
      for (const e of events) eng.apply(e);
      add({ type: 'session.activated' }, start - 5 * MINUTE);
      eng.apply(events[events.length - 1]);
      runTrajectory(eng, plan, {
        rng: rng(mix(SEED, 'trajectory', w)),
        endAt: end,
        restProbability: 0.15,
        restMinMinutes: 10,
        restMaxMinutes: 30,
        transitionMinutes: 0,
        durationMedian: 42,
        durationLogSd: 0.32,
        outcome: (teams: Teams, rr) => {
          const sum = (ps: string[]) => ps.reduce((x, pid) => x + skill[pid], 0);
          return scoreFromWinner(rr() < 1 / (1 + Math.exp(-(sum(teams[0]) - sum(teams[1])) / 1.5)) ? 0 : 1, rr);
        },
        form: formFor(prior.replay, sid),
        idPrefix: `w${w + 1}-${Math.random().toString(36).slice(2, 7)}-`,
        actor: 'me',
        onEvent: (e) => events.push(e),
      });
    }
    season.version++;
  }
  onProgress('Recording example corrections…');
  // Audited corrections through the normal command path.
  const data = seasonData(season.id, st);
  const m2 = data.replay.engines[sids[1]];
  const ranked = m2.state.matchOrder.map((x) => m2.state.matches[x]).filter((m) => m.kind === 'ranked' && m.status === 'completed' && m.results.length);
  let t = (m2.state.closedAt ?? Date.now()) + 30 * MINUTE;
  const k = () => id('k');
  await executeCommand(sids[1], { type: 'reopen', reason: 'Players reported two scoring errors after the session' }, k(), { at: t, persistNow: false });
  if (ranked[2]) {
    const s = ranked[2].results[0].score!;
    await executeCommand(sids[1], { type: 'correctResult', matchId: ranked[2].id, score: { gamesA: s.gamesB, gamesB: s.gamesA }, reason: 'Winner was recorded on the wrong team (confirmed by all four players)' }, k(), { at: t, persistNow: false });
  }
  if (ranked[5]) await executeCommand(sids[1], { type: 'voidResult', matchId: ranked[5].id, reason: 'Result disputed. The set was played in full.' }, k(), { at: t, persistNow: false });
  t += MINUTE;
  await executeCommand(sids[1], { type: 'close', reason: 'Corrections complete' }, k(), { at: t, persistNow: false });
  st.league.demoOffsetMs = zonedToInstant(dates[3], '09:40', TZ) - Date.now();
  st.idem = [];
  onProgress('Saving…');
  setStateForBuild(null);
  await replaceState(st);
}
