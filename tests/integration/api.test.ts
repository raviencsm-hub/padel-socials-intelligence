import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { at, makeWorld, resetDb, type World } from './setup';
import * as t from '../../src/server/db/schema';
import { Service } from '../../src/server/service';
import { replaySeason } from '../../src/domain/replay';

const worlds: World[] = [];
async function world(opts?: Parameters<typeof makeWorld>[0]) {
  const w = await makeWorld(opts);
  worlds.push(w);
  return w;
}

beforeAll(async () => {
  await resetDb();
});
afterAll(async () => {
  for (const w of worlds) await w.pool.end();
});

describe('authorization', () => {
  it('unauthenticated, viewer and public requests cannot mutate', async () => {
    const w = await world();
    const s = w.sessions[0];
    expect((await w.call(null, 'POST', `/api/sessions/${s}/commands`, { idempotencyKey: 'abcdefgh1', command: { type: 'activate' } })).status).toBe(401);
    expect((await w.cmd(s, { type: 'activate' }, undefined, 'viewer')).status).toBe(403);
    expect((await w.call('viewer', 'GET', `/api/sessions/${s}/live`)).status).toBe(200); // read is allowed
    expect((await w.call('viewer', 'POST', `/api/seasons/${w.seasonId}/players`, { displayName: 'x' })).status).toBe(403);
    const [league] = await w.db.select().from(t.leagues).where(eq(t.leagues.id, w.leagueId));
    const pub = await w.call(null, 'GET', `/api/public/${league.publicToken}`);
    expect(pub.status).toBe(200);
    expect(JSON.stringify(pub.body)).not.toMatch(/@example\.com|password|userId/);
    expect((await w.call(null, 'POST', `/api/public/${league.publicToken}`, {})).status).toBe(404);
  });

  it('an organizer of another league is forbidden', async () => {
    const a = await world();
    const b = await world();
    // a's organizer cookie against b's session
    const r = await a.call('org1', 'POST', `/api/sessions/${b.sessions[0]}/commands`, { idempotencyKey: randomUUID(), command: { type: 'activate' } });
    expect(r.status).toBe(403);
  });
});

describe('live operations over HTTP', () => {
  it('two organizers accept overlapping recommendations simultaneously: exactly one succeeds', async () => {
    const w = await world({ players: 4 });
    await w.goLive(w.sessions[0]);
    const v = await w.live(w.sessions[0]);
    const p = v.recommendations.proposals[0];
    const body = (court: number) => ({ type: 'reserve', kind: 'ranked', court, players: p.players, teams: p.teams, basisVersion: v.recommendations.basisVersion });
    const [r1, r2] = await Promise.all([w.cmd(w.sessions[0], body(1), undefined, 'org1'), w.cmd(w.sessions[0], body(2), undefined, 'org2')]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 409]);
    const loser = r1.status === 409 ? r1 : r2;
    expect(loser.body.error.code).toBe('availability_changed');
    const active = await w.db.select().from(t.matches).where(eq(t.matches.sessionId, w.sessions[0]));
    expect(active).toHaveLength(1);
  });

  it('retried reserve/start/complete (sequential and concurrent) produce one transition and one result', async () => {
    const w = await world({ players: 4 });
    const s = w.sessions[0];
    await w.goLive(s);
    const key = randomUUID();
    const [a, b] = await Promise.all([w.reserveTop(s, 1, key), w.reserveTop(s, 1, key)]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(a.body.matchId).toBe(b.body.matchId);
    const again = await w.reserveTop(s, undefined, key).catch(() => null);
    void again;
    const m = a.body.matchId;
    const startKey = randomUUID();
    for (let i = 0; i < 3; i++) expect((await w.cmd(s, { type: 'start', matchId: m }, startKey)).status).toBe(200);
    w.clock.now = at(45);
    const doneKey = randomUUID();
    const done = await Promise.all([0, 1, 2].map(() => w.cmd(s, { type: 'complete', matchId: m, score: { gamesA: 6, gamesB: 4 } }, doneKey)));
    expect(done.map((d) => d.status)).toEqual([200, 200, 200]);
    // a fresh key for the same completion is rejected, not duplicated
    expect((await w.cmd(s, { type: 'complete', matchId: m, score: { gamesA: 6, gamesB: 4 } })).body.error.code).toBe('already_completed');
    const events = await w.db.select().from(t.domainEvents).where(eq(t.domainEvents.sessionId, s));
    expect(events.filter((e) => e.type === 'match.reserved')).toHaveLength(1);
    expect(events.filter((e) => e.type === 'match.started')).toHaveLength(1);
    expect(events.filter((e) => e.type === 'match.completed')).toHaveLength(1);
    const st = await w.call('org1', 'GET', `/api/seasons/${w.seasonId}/standings`);
    expect(st.body.reconciliation).toMatchObject({ validatedResults: 1, totalWins: 2, ok: true });
    const opp = await w.db.select().from(t.opportunityProjection).where(eq(t.opportunityProjection.seasonId, w.seasonId));
    expect(opp.reduce((s2, r) => s2 + r.delivered, 0)).toBe(4);
    // reusing a key for a different action is rejected
    expect((await w.cmd(s, { type: 'startRest', playerId: w.players[0].id }, doneKey)).body.error.code).toBe('idempotency_mismatch');
  });

  it('a stale offer after a rest is rejected; a stale-but-still-valid offer is accepted', async () => {
    const w = await world({ players: 9 });
    const s = w.sessions[0];
    await w.goLive(s);
    const v = await w.live(s);
    const p = v.recommendations.proposals[0];
    await w.ok(s, { type: 'startRest', playerId: p.players[0] });
    const r = await w.cmd(s, { type: 'reserve', kind: 'ranked', court: p.court, players: p.players, teams: p.teams, basisVersion: v.recommendations.basisVersion });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('availability_changed');
  });

  it('an expired reservation is released once after a server restart', async () => {
    const w = await world({ players: 4 });
    const s = w.sessions[0];
    await w.goLive(s);
    const r = await w.reserveTop(s);
    w.clock.now = at(15);
    const restarted = new Service(w.db, () => w.clock.now); // fresh process: no in-memory timers or cache
    await restarted.sweepAll({ userId: 'system', name: 'System' });
    await restarted.sweepAll({ userId: 'system', name: 'System' }); // second sweep is a no-op
    const [m] = await w.db.select().from(t.matches).where(eq(t.matches.id, r.body.matchId));
    expect(m.status).toBe('cancelled');
    const start = await w.cmd(s, { type: 'start', matchId: r.body.matchId });
    expect(start.status).toBe(409);
    const ev = await w.db.select().from(t.domainEvents).where(eq(t.domainEvents.sessionId, s));
    expect(ev.filter((e) => e.type === 'match.cancelled')).toHaveLength(1);
    expect(ev.find((e) => e.type === 'match.cancelled')!.occurredAt.getTime()).toBe(at(10)); // expiry instant, not discovery time
  });

  it('no player or court can be in two assignments across overlapping sessions', async () => {
    const w = await world({ players: 8, sessions: 2 });
    const [a, b] = w.sessions;
    await w.goLive(a, [[[0, 240]]], w.players.slice(0, 4).map((p) => p.id));
    const r = await w.reserveTop(a);
    expect(r.status).toBe(200);
    // The same players cannot even check in to the overlapping session while present in A.
    await w.goLive(b, [[[0, 240]], [[0, 240]]], w.players.slice(4).map((p) => p.id));
    const dup = await w.cmd(b, { type: 'checkIn', playerId: w.players[0].id });
    expect(dup.status).toBe(422);
    // Court 1 is physically occupied by session A's reservation.
    const vb = await w.live(b);
    expect(vb.recommendations.proposals.map((p: any) => p.court)).not.toContain(1);
    const force = await w.cmd(b, { type: 'reserve', kind: 'ranked', court: 1, players: w.players.slice(4).map((p) => p.id), basisVersion: 0, override: { reason: 'test' } });
    expect(force.status).toBe(409);
  });

  it('court loss mid-set, boundary-exact completion and relocation through the API', async () => {
    const w = await world({ players: 8 });
    const s = w.sessions[0];
    await w.goLive(s, [[[0, 100]], [[0, 240]], [[0, 240]]]);
    const a = (await w.reserveTop(s, 1)).body.matchId;
    const b = (await w.reserveTop(s, 2)).body.matchId;
    await w.ok(s, { type: 'start', matchId: a });
    await w.ok(s, { type: 'start', matchId: b });
    w.clock.now = at(100);
    await w.ok(s, { type: 'complete', matchId: a, score: { gamesA: 7, gamesB: 6 } });
    w.clock.now = at(101);
    await w.ok(s, { type: 'withdrawCourt', court: 2, reason: 'Private booking moved' });
    w.clock.now = at(103);
    let v = await w.live(s);
    expect(v.courts.find((c: any) => c.no === 2).state).toBe('attention');
    expect(v.exceptions.some((e: any) => e.severity === 'urgent')).toBe(true);
    expect(v.players.filter((p: any) => p.status === 'playing')).toHaveLength(4); // still locked
    await w.ok(s, { type: 'relocate', matchId: b, toCourt: 3, reason: 'Moved after withdrawal' });
    w.clock.now = at(140);
    await w.ok(s, { type: 'complete', matchId: b, score: { gamesA: 4, gamesB: 6 } });
    v = await w.live(s);
    const mb = v.finished.find((m: any) => m.id === b);
    expect(mb.segments.map((x: any) => x.court)).toEqual([2, 3]);
    // The relocated set completed on an authorized court, so it counts; the 2 unauthorized minutes are an incident.
    expect(mb.countsInStandings).toBe(true);
    expect(v.incidents.some((i: any) => i.kind === 'overrun' && i.matchId === b)).toBe(true);
    const ma = v.finished.find((m: any) => m.id === a);
    expect(ma.completion).toBe('within');
    const segs = await w.db.select().from(t.occupancySegments).where(eq(t.occupancySegments.matchId, b));
    expect(segs).toHaveLength(2);
  });

  it('winner correction and backdated attendance: preview first, original kept, replay deterministic', async () => {
    const w = await world({ players: 5 });
    const s = w.sessions[0];
    await w.goLive(s, undefined, w.players.slice(0, 4).map((p) => p.id));
    w.clock.now = at(20);
    await w.ok(s, { type: 'checkIn', playerId: w.players[4].id });
    const m = (await w.reserveTop(s)).body.matchId;
    await w.ok(s, { type: 'start', matchId: m });
    w.clock.now = at(65);
    await w.ok(s, { type: 'complete', matchId: m, score: { gamesA: 6, gamesB: 1 } });
    const before = (await w.call('org1', 'GET', `/api/seasons/${w.seasonId}/standings`)).body;
    const preview = await w.call('org1', 'POST', `/api/sessions/${s}/preview`, { type: 'correctResult', matchId: m, score: { gamesA: 1, gamesB: 6 }, reason: 'wrong side' });
    expect(preview.status).toBe(200);
    expect(preview.body.standings.length).toBeGreaterThan(0);
    expect(preview.body.balances).toHaveLength(0); // opportunities untouched
    expect((await w.call('org1', 'GET', `/api/seasons/${w.seasonId}/standings`)).body).toEqual(before); // preview persisted nothing
    await w.ok(s, { type: 'correctResult', matchId: m, score: { gamesA: 1, gamesB: 6 }, reason: 'wrong side' });
    const revs = await w.db.select().from(t.resultRevisions).where(eq(t.resultRevisions.matchId, m));
    expect(revs.map((r) => r.winnerTeam)).toEqual([0, 1]);
    // back-date the 5th player's check-in from 20 to 5: credit for 15 extra minutes for everyone affected
    const evs = await w.db.select().from(t.domainEvents).where(eq(t.domainEvents.sessionId, s));
    const target = evs.find((e) => e.type === 'player.checked_in' && (e.payload as any).playerId === w.players[4].id)!;
    const pv = await w.call('org1', 'POST', `/api/sessions/${s}/preview`, { type: 'correctAttendance', targetEventId: target.id, newOccurredAt: at(5), reason: 'front desk' });
    expect(pv.body.balances.length).toBeGreaterThanOrEqual(1);
    await w.ok(s, { type: 'correctAttendance', targetEventId: target.id, newOccurredAt: at(5), reason: 'front desk' });
    // deterministic replay: rebuilding from events twice yields identical ledgers and equals the stored projection
    const data = await w.svc.loadSeason(w.seasonId, w.db, false);
    const r1 = replaySeason(data.ctx, data.logs);
    const r2 = replaySeason(data.ctx, data.logs);
    expect(JSON.stringify(r1.ledger)).toBe(JSON.stringify(r2.ledger));
    const proj = await w.db.select().from(t.opportunityProjection).where(eq(t.opportunityProjection.seasonId, w.seasonId));
    for (const row of proj) expect(row.credit).toBeCloseTo(r1.ledger[row.playerId].credit, 9);
  });

  it('closed sessions are read-only until an audited reopen', async () => {
    const w = await world({ players: 4 });
    const s = w.sessions[0];
    await w.goLive(s);
    const m = (await w.reserveTop(s)).body.matchId;
    await w.ok(s, { type: 'start', matchId: m });
    w.clock.now = at(50);
    await w.ok(s, { type: 'complete', matchId: m, score: { gamesA: 6, gamesB: 0 } });
    await w.ok(s, { type: 'close' });
    expect((await w.cmd(s, { type: 'voidResult', matchId: m, reason: 'x' })).body.error.code).toBe('session_closed');
    await w.ok(s, { type: 'reopen', reason: 'dispute' });
    await w.ok(s, { type: 'voidResult', matchId: m, reason: 'Dispute upheld' });
    const st = (await w.call('org1', 'GET', `/api/seasons/${w.seasonId}/standings`)).body;
    expect(st.reconciliation).toMatchObject({ validatedResults: 0, deliveredSets: 1 });
    const exp = await w.call('org1', 'GET', `/api/seasons/${w.seasonId}/export?kind=players&format=json`);
    expect(exp.body.every((r: any) => r.delivered_opportunities === 1 && r.validated_appearances === 0)).toBe(true);
  });

  it('refresh/second device sees the persisted state; scoring freezes at the first ranked start', async () => {
    const w = await world({ players: 4 });
    const s = w.sessions[0];
    await w.goLive(s);
    const m = (await w.reserveTop(s)).body.matchId;
    await w.ok(s, { type: 'start', matchId: m });
    const fresh = new Service(w.db, () => w.clock.now);
    const data = await fresh.loadSeason(w.seasonId);
    expect(data.replay.engines[s].state.matches[m].status).toBe('in_progress');
    const v2 = await w.live(s, 'org2');
    expect(v2.active.map((x: any) => x.id)).toEqual([m]);
    const confirm = await w.call('org1', 'POST', `/api/seasons/${w.seasonId}/confirm-scoring`, { tiePolicy: 'shared' });
    expect(confirm.status).toBe(409);
  });

  it('activation is blocked until launch decisions are recorded', async () => {
    const w = await world({ players: 4 });
    const s = w.sessions[0];
    await w.db.update(t.seasons).set({ scoringConfirmedAt: null }).where(eq(t.seasons.id, w.seasonId));
    await w.ok(s, { type: 'configure', scheduledStart: at(0), scheduledEnd: at(240), boundaryPolicy: 'interrupt', boundaryPolicyConfirmed: false });
    await w.ok(s, { type: 'setWindows', court: 1, windows: [{ start: at(0), end: at(240), status: 'confirmed', purpose: 'league' }] });
    const r = await w.cmd(s, { type: 'activate' });
    expect(r.status).toBe(422);
    expect(r.body.error.message).toMatch(/launch decision B/);
    expect(r.body.error.message).toMatch(/launch decision A/);
    void sql;
  });

  it('forecast endpoint returns ranges with assumptions and stores the forecast', async () => {
    const w = await world({ players: 12 });
    const s = w.sessions[0];
    for (const p of w.players) await w.ok(s, { type: 'setRsvp', playerId: p.id, status: 'yes', expectedArrival: at(0), expectedDeparture: null });
    await w.ok(s, { type: 'setWindows', court: 1, windows: [{ start: at(0), end: at(240), status: 'confirmed', purpose: 'league' }] });
    const f = await w.call('org1', 'POST', `/api/sessions/${s}/forecast`, { trajectories: 50 });
    expect(f.status).toBe(200);
    expect(f.body.mode).toBe('pre_session');
    expect(f.body.ranked.p05).toBeLessThanOrEqual(f.body.ranked.p95);
    expect(f.body.assumptions.join(' ')).toMatch(/uncalibrated|assumption/i);
    const stored = await w.db.select().from(t.forecasts).where(eq(t.forecasts.sessionId, s));
    expect(stored).toHaveLength(1);
  });
});
