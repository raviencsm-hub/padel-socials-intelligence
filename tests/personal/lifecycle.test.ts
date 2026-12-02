// Live attendance and player lifecycle on the DEPLOYED LEGACY rotation engine (operations addendum, attendance prompt).
// The V2 Fair Rotation Engine is tested separately in reference-engine/v2/tests/test_fre.py and is not what the app runs.
import { beforeEach, describe, expect, it, vi } from 'vitest';

class FakeStorage {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
}
let b: typeof import('../../src/web/local/backend');
let n = 0;
const key = () => `life-${++n}-${Math.random().toString(36).slice(2)}`;
const MIN = 60_000;
async function fresh() {
  vi.resetModules();
  b = await import('../../src/web/local/backend');
  await b.initLocal();
}
const call = <T = any>(m: string, p: string, body?: object) => b.handle(m, p, body as never) as Promise<T>;
const cmd = (sid: string, command: object, k = key()) => call('POST', `/api/sessions/${sid}/commands`, { idempotencyKey: k, command }) as Promise<any>;
const liveView = (sid: string) => call('GET', `/api/sessions/${sid}/live`);
const tick = (min: number) => vi.setSystemTime(Date.now() + min * MIN);
const who = (v: any, id: string) => v.players.find((p: any) => p.id === id);

/** A live session from 10:00 with `courts` courts and `count` players; `checkIn` of them present from the start. */
async function league(count: number, courts: number[], checkIn = count) {
  const st = b.emptyState('Lifecycle', 'real');
  const season = b.newSeason(st, 'Season 1', { confirmed: true });
  await b.replaceState(st);
  const ids: string[] = [];
  for (let i = 0; i < count; i++) ids.push((await call<{ id: string }>('POST', `/api/seasons/${season.id}/players`, { displayName: `Player ${String(i + 1).padStart(2, '0')}` })).id);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
  const { id: session } = await call<{ id: string }>('POST', `/api/seasons/${season.id}/sessions`, { label: 'Monday', localDate: today, startTime: '10:00', endTime: '14:00', courts });
  await cmd(session, { type: 'activate' });
  for (const id of ids.slice(0, checkIn)) await cmd(session, { type: 'checkIn', playerId: id });
  return { season: season.id, session, ids };
}
async function playSet(session: string, minutes = 30, score = { gamesA: 6, gamesB: 3 }) {
  const v = await liveView(session);
  const p = v.recommendations.proposals[0];
  const r = await cmd(session, { type: 'reserve', kind: p.kind, court: p.court, players: p.players, teams: p.teams, basisVersion: v.recommendations.basisVersion });
  await cmd(session, { type: 'start', matchId: r.matchId });
  tick(minutes);
  await cmd(session, { type: 'complete', matchId: r.matchId, score });
  return { matchId: r.matchId as string, players: p.players as string[] };
}

beforeEach(async () => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  (globalThis as any).localStorage = new FakeStorage();
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${day}T10:00:00+08:00`));
  await fresh();
});

describe('entitlement share: min(4C, 4*floor(N/4)) / N (addendum section 2)', () => {
  // Legacy credit is counted in sets: sets per hour x mean set minutes = entitled playing minutes per hour.
  const cases: [number, number, number][] = [
    [13, 3, 55.4],
    [18, 2, 26.7],
    [18, 3, 40.0],
    [19, 3, 37.9],
    [18, 4, 53.3],
  ];
  for (const [players, courts, minutesPerHour] of cases)
    it(`${players} eligible players on ${courts} courts are each entitled to ${minutesPerHour} playing minutes per hour`, async () => {
      const { session } = await league(players, Array.from({ length: courts }, (_, i) => i + 1));
      const v = await liveView(session);
      expect(v.creditRate.eligible).toBe(players);
      expect(v.creditRate.perHour * v.rules.meanSetMinutes).toBeCloseTo(minutesPerHour, 1);
    });

  it('nobody eligible means no entitlement', async () => {
    const { session } = await league(4, [1], 0);
    expect((await liveView(session)).creditRate.perHour).toBe(0);
  });

  it('follows the addendum timeline: 18, then 19 on a late arrival, 17 when two rest, 18 on a return, 17 when one leaves', async () => {
    const { session, ids } = await league(19, [1, 2, 3], 18);
    const eligible = async () => (await liveView(session)).creditRate.eligible;
    expect(await eligible()).toBe(18);
    tick(45);
    await cmd(session, { type: 'checkIn', playerId: ids[18] });
    expect(await eligible()).toBe(19);
    tick(45);
    await cmd(session, { type: 'startRest', playerId: ids[0] });
    await cmd(session, { type: 'startRest', playerId: ids[1] });
    expect(await eligible()).toBe(17);
    tick(30);
    await cmd(session, { type: 'endRest', playerId: ids[0] });
    expect(await eligible()).toBe(18);
    tick(60);
    await cmd(session, { type: 'leave', playerId: ids[2] });
    expect(await eligible()).toBe(17);
  });
});

describe('attendance lifecycle on the legacy engine', () => {
  it('1. a late arrival earns entitlement only from the actual arrival time', async () => {
    const { session, ids } = await league(9, [1, 2], 8);
    tick(40);
    await cmd(session, { type: 'checkIn', playerId: ids[8] });
    let v = await liveView(session);
    expect(who(v, ids[8]).credit).toBeCloseTo(0, 9);
    expect(who(v, ids[0]).credit).toBeGreaterThan(0.5);
    tick(20);
    v = await liveView(session);
    const rate = v.creditRate.perHour / 60;
    expect(who(v, ids[8]).credit).toBeCloseTo(20 * rate, 6); // twenty minutes at the current rate, nothing for the first forty
  });

  it('1b. a back-dated arrival earns from the corrected time, never from before it', async () => {
    const { session, ids } = await league(9, [1, 2], 8);
    tick(40);
    await cmd(session, { type: 'checkIn', playerId: ids[8], occurredAt: Date.now() - 10 * MIN });
    const v = await liveView(session);
    const earlyBird = who(v, ids[0]).credit;
    expect(who(v, ids[8]).credit).toBeGreaterThan(0);
    expect(who(v, ids[8]).credit).toBeLessThan(earlyBird / 3); // ten of forty minutes, shared among nine instead of eight
  });

  it('2. voluntary rest freezes entitlement, and the player who kept waiting has priority (addendum section 3)', async () => {
    const { session, ids } = await league(9, [1, 2]);
    await playSet(session, 30);
    let v = await liveView(session);
    const [a, bb] = v.players.filter((p: any) => p.status === 'ready' && p.setsToday === 0).slice(0, 2).map((p: any) => p.id); // equal standing: both here from the start, neither has played
    expect(who(v, a).balance).toBeCloseTo(who(v, bb).balance, 9);
    await cmd(session, { type: 'startRest', playerId: a });
    const frozen = who(await liveView(session), a);
    tick(40);
    v = await liveView(session);
    expect(who(v, a).credit).toBeCloseTo(frozen.credit, 9); // no entitlement while resting
    expect(who(v, a).waitMinutes).toBeNull(); // and no waiting time
    expect(who(v, bb).credit).toBeGreaterThan(frozen.credit);
    await cmd(session, { type: 'endRest', playerId: a });
    v = await liveView(session);
    expect(who(v, bb).balance).toBeLessThan(who(v, a).balance); // B is owed more
    const queue = v.players.filter((p: any) => p.status === 'ready').sort((x: any, y: any) => x.balance - y.balance).map((p: any) => p.id);
    expect(queue.indexOf(bb)).toBeLessThan(queue.indexOf(a));
    expect(who(v, a).waitMinutes).toBeLessThan(1); // a new waiting spell, not forty minutes
  });

  it('3. returning from rest keeps match history and earlier entitlement', async () => {
    const { session, ids } = await league(8, [1]);
    const first = await playSet(session, 30);
    const p = first.players[0];
    const before = who(await liveView(session), p);
    await cmd(session, { type: 'startRest', playerId: p });
    tick(15);
    await cmd(session, { type: 'endRest', playerId: p });
    const after = who(await liveView(session), p);
    expect(after.setsToday).toBe(before.setsToday);
    expect(after.credit).toBeCloseTo(before.credit, 9);
    expect(after.assigned).toBe(before.assigned);
    void ids;
  });

  it('4. an early departure stops entitlement', async () => {
    const { session, ids } = await league(9, [1, 2]);
    tick(30);
    await cmd(session, { type: 'leave', playerId: ids[8] });
    const at = who(await liveView(session), ids[8]).credit;
    tick(60);
    const v = await liveView(session);
    expect(who(v, ids[8]).credit).toBeCloseTo(at, 9);
    expect(who(v, ids[8]).status).toBe('left');
    expect(who(v, ids[0]).credit).toBeGreaterThan(at);
  });

  it('5. leaving and coming back in the same session keeps the same identity and statistics', async () => {
    const { session, ids } = await league(8, [1]);
    const first = await playSet(session, 30);
    const p = first.players[0];
    const before = who(await liveView(session), p);
    await cmd(session, { type: 'leave', playerId: p });
    tick(30);
    await cmd(session, { type: 'checkIn', playerId: p });
    tick(10);
    const v = await liveView(session);
    const after = who(v, p);
    expect(after.id).toBe(p);
    expect(after.status).toBe('ready');
    expect(after.setsToday).toBe(before.setsToday);
    expect(after.credit).toBeGreaterThan(before.credit); // earning again, on top of what was there
    expect(after.credit - before.credit).toBeCloseTo((10 * v.creditRate.perHour) / 60, 6); // only for the ten minutes back
    expect(v.players.filter((x: any) => x.name === after.name)).toHaveLength(1);
    void ids;
  });

  it('6. a retroactive attendance correction recalculates entitlement without rewriting what was actually played', async () => {
    const { session, ids } = await league(9, [1, 2], 8);
    const played = await playSet(session, 30);
    await cmd(session, { type: 'checkIn', playerId: ids[8] });
    let v = await liveView(session);
    const matchesBefore = JSON.stringify(v.finished.map((m: any) => [m.id, m.players, m.result]));
    const target = who(v, ids[8]).checkInEventId;
    expect(who(v, ids[8]).credit).toBeCloseTo(0, 9);
    await cmd(session, { type: 'correctAttendance', targetEventId: target, newOccurredAt: Date.now() - 20 * MIN, reason: 'Arrived at 10:10, entered late' });
    v = await liveView(session);
    expect(who(v, ids[8]).credit).toBeGreaterThan(0); // the twenty minutes now count
    expect(JSON.stringify(v.finished.map((m: any) => [m.id, m.players, m.result]))).toBe(matchesBefore);
    expect(v.finished[0].players.map((x: any) => x.id ?? x).sort()).toEqual([...played.players].sort());
  });

  it('7. an interrupted set keeps the actual court time and gives no point', async () => {
    const { season, session } = await league(8, [1]);
    const v = await liveView(session);
    const p = v.recommendations.proposals[0];
    const r = await cmd(session, { type: 'reserve', kind: p.kind, court: p.court, players: p.players, teams: p.teams, basisVersion: v.recommendations.basisVersion });
    await cmd(session, { type: 'start', matchId: r.matchId });
    tick(18);
    await cmd(session, { type: 'interrupt', matchId: r.matchId, reason: 'Injury' });
    const st = await call('GET', `/api/seasons/${season}/standings`);
    expect(st.reconciliation).toMatchObject({ validatedResults: 0, totalWins: 0, ok: true });
    expect(st.rows.every((x: any) => x.wins === 0 && x.appearances === 0)).toBe(true);
    const hist = await call('GET', `/api/seasons/${season}/players/${p.players[0]}`);
    expect(hist.sessions[0].minutes.partial).toBeCloseTo(18, 6);
    expect(hist.sessions[0].results[0].outcome).toMatch(/Interrupted/);
  });

  it('7b. a player on court cannot rest or leave until the set is finished or stopped', async () => {
    const { session } = await league(8, [1]);
    const v = await liveView(session);
    const p = v.recommendations.proposals[0];
    const r = await cmd(session, { type: 'reserve', kind: p.kind, court: p.court, players: p.players, teams: p.teams, basisVersion: v.recommendations.basisVersion });
    await cmd(session, { type: 'start', matchId: r.matchId });
    await expect(cmd(session, { type: 'startRest', playerId: p.players[0] })).rejects.toMatchObject({ code: 'invalid_state' });
    await expect(cmd(session, { type: 'leave', playerId: p.players[0] })).rejects.toMatchObject({ code: 'invalid_state' });
  });

  it('8. two different people can have the same name: separate permanent ids, both usable', async () => {
    const { season, session, ids } = await league(4, [1]);
    const a = await call<{ id: string }>('POST', `/api/seasons/${season}/players`, { displayName: 'Player 01' });
    expect(a.id).not.toBe(ids[0]);
    await cmd(session, { type: 'checkIn', playerId: a.id });
    const v = await liveView(session);
    const twins = v.players.filter((p: any) => p.name === 'Player 01');
    expect(twins).toHaveLength(2);
    expect(new Set(twins.map((p: any) => p.id)).size).toBe(2);
    expect(twins.every((p: any) => p.status === 'ready')).toBe(true);
  });

  it('11. an attendance change that alters the recommendation makes the earlier one stale; nothing is reserved from it', async () => {
    // Legacy rule: at approval the recommendation is recomputed from the current attendance. The request is
    // accepted only if it is still exactly what would be recommended now. (The V2 engine is stricter: any
    // recorded event makes a proposal stale; see reference-engine/v2/tests/test_ame.py.)
    const { session } = await league(9, [1, 2]);
    const v = await liveView(session);
    const p = v.recommendations.proposals[0];
    const stale = { type: 'reserve', kind: p.kind, court: p.court, players: p.players, teams: p.teams, basisVersion: v.recommendations.basisVersion };
    await cmd(session, { type: 'startRest', playerId: p.players[0] }); // one of the four is no longer available
    await expect(cmd(session, stale)).rejects.toMatchObject({ code: 'availability_changed' });
    expect((await liveView(session)).active).toHaveLength(0);
    for (const change of [{ type: 'leave', playerId: p.players[1] }]) {
      const now = await liveView(session);
      const q = now.recommendations.proposals[0];
      const req = { type: 'reserve', kind: q.kind, court: q.court, players: q.players, teams: q.teams, basisVersion: now.recommendations.basisVersion };
      if (!q.players.includes((change as any).playerId)) continue;
      await cmd(session, change);
      await expect(cmd(session, req)).rejects.toMatchObject({ code: 'availability_changed' });
    }
    expect((await liveView(session)).active).toHaveLength(0);
  });

  it('a player with a planned departure is not put into a set they could not finish', async () => {
    const { session } = await league(9, [1, 2]);
    const v = await liveView(session);
    const leaver = v.recommendations.proposals[0].players[0];
    const stale = v.recommendations.proposals[0];
    await cmd(session, { type: 'setDeparture', playerId: leaver, plannedDeparture: Date.now() + 20 * MIN });
    const after = await liveView(session);
    expect(after.recommendations.proposals.some((q: any) => q.players.includes(leaver))).toBe(false);
    await expect(cmd(session, { type: 'reserve', kind: stale.kind, court: stale.court, players: stale.players, teams: stale.teams, basisVersion: v.recommendations.basisVersion })).rejects.toMatchObject({ code: 'availability_changed' });
    await cmd(session, { type: 'setDeparture', playerId: leaver, plannedDeparture: null }); // plans changed: available again
    expect((await liveView(session)).recommendations.proposals.some((q: any) => q.players.includes(leaver))).toBe(true);
  });

  it('11b. an attendance change that leaves the recommendation identical does not block it', async () => {
    const { session, ids } = await league(9, [1, 2], 8);
    tick(30); // the eight who were here from the start are now owed play; a newcomer is owed nothing
    const v = await liveView(session);
    const p = v.recommendations.proposals[0];
    await cmd(session, { type: 'checkIn', playerId: ids[8] }); // a late arrival with nothing owed yet
    const fresh = (await liveView(session)).recommendations.proposals[0];
    expect([...fresh.players].sort()).toEqual([...p.players].sort()); // the recommendation itself did not change
    const out = await cmd(session, { type: 'reserve', kind: p.kind, court: p.court, players: p.players, teams: p.teams, basisVersion: v.recommendations.basisVersion });
    expect(out.ok).toBe(true);
    expect((await liveView(session)).active).toHaveLength(1);
  });

  it('12. the exact session state survives closing and reopening the app, with no network', async () => {
    const { session, ids } = await league(9, [1, 2]);
    await playSet(session, 30);
    await cmd(session, { type: 'startRest', playerId: ids[8] });
    const v0 = await liveView(session);
    const p = v0.recommendations.proposals[0];
    const r = await cmd(session, { type: 'reserve', kind: p.kind, court: p.court, players: p.players, teams: p.teams, basisVersion: v0.recommendations.basisVersion });
    await cmd(session, { type: 'start', matchId: r.matchId });
    const strip = (x: unknown) => JSON.parse(JSON.stringify(x, (k, val) => (k === 'now' || k === 'generatedAt' ? undefined : val)));
    const before = strip(await liveView(session));
    (globalThis as any).fetch = () => Promise.reject(new Error('offline')); // the app never needs the network to run a session
    await fresh();
    expect(strip(await liveView(session))).toEqual(before);
    await cmd(session, { type: 'complete', matchId: r.matchId, score: { gamesA: 7, gamesB: 5 } }); // and it keeps recording
    expect((await liveView(session)).finished).toHaveLength(2);
  });
});

describe('operational exceptions on the legacy engine (addendum section 5)', () => {
  it('an accidental check-in can be undone: no entitlement is kept and both entries stay in the history', async () => {
    const { season, session, ids } = await league(9, [1, 2], 8);
    tick(20);
    await cmd(session, { type: 'checkIn', playerId: ids[8] });
    tick(5);
    let v = await liveView(session);
    const mistaken = who(v, ids[8]);
    expect(mistaken.credit).toBeGreaterThan(0);
    expect(mistaken.startsToday).toBe(0);
    await cmd(session, { type: 'leave', playerId: ids[8], occurredAt: mistaken.checkedInAt });
    v = await liveView(session);
    expect(who(v, ids[8]).credit).toBeCloseTo(0, 9);
    expect(who(v, ids[8]).status).toBe('left');
    const audit = await call('GET', `/api/seasons/${season}/audit`);
    expect(JSON.stringify(audit)).toMatch(/checked in/i);
  });

  it('a reserved player who suddenly needs rest: the reservation is cancelled and the other three go back to waiting', async () => {
    const { session } = await league(8, [1]);
    const v = await liveView(session);
    const p = v.recommendations.proposals[0];
    await cmd(session, { type: 'reserve', kind: p.kind, court: p.court, players: p.players, teams: p.teams, basisVersion: v.recommendations.basisVersion });
    const out = await cmd(session, { type: 'startRest', playerId: p.players[0] });
    expect(JSON.stringify(out)).toMatch(/reservation.*cancelled/i);
    const after = await liveView(session);
    expect(after.active).toHaveLength(0);
    expect(p.players.slice(1).every((id: string) => who(after, id).status === 'ready')).toBe(true);
    expect(who(after, p.players[0]).status).toBe('resting');
    expect(after.recommendations.proposals[0].players).not.toContain(p.players[0]);
  });

  it('two courts finishing at the same moment never produce a player in two suggestions', async () => {
    const { session } = await league(12, [1, 2]);
    const v = await liveView(session);
    const all = v.recommendations.proposals.flatMap((p: any) => p.players);
    expect(v.recommendations.proposals).toHaveLength(2);
    expect(new Set(all).size).toBe(all.length);
  });

  it('a declined match is logged and the player can be rested without gaining priority', async () => {
    const { session, ids } = await league(9, [1, 2]);
    const before = who(await liveView(session), ids[0]);
    await cmd(session, { type: 'refuse', playerId: ids[0], reason: 'Wants a break', rest: true });
    tick(30);
    const v = await liveView(session);
    expect(who(v, ids[0]).status).toBe('resting');
    expect(who(v, ids[0]).credit).toBeCloseTo(before.credit, 9);
  });

  it('a court taken back mid-session is no longer counted or suggested', async () => {
    const { session } = await league(8, [1, 2]);
    let v = await liveView(session);
    expect(v.creditRate.usableCourts).toBe(2);
    await cmd(session, { type: 'withdrawCourt', court: 2, reason: 'Private booking' });
    v = await liveView(session);
    expect(v.creditRate.usableCourts).toBe(1);
    expect(v.recommendations.proposals.every((p: any) => p.court === 1)).toBe(true);
  });
});
