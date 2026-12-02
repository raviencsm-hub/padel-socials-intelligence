// Attendance lifecycle against the V2 Fair Rotation Engine INSIDE the app (Milestone 01).
// The V2 ledger shadows every recorded event of a session. It decides who plays only when the season's rules
// have rotationEngine: 'v2' (off by default). These tests switch it on.
import { beforeEach, describe, expect, it, vi } from 'vitest';

class FakeStorage {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
}
let b: typeof import('../../src/web/local/backend');
let n = 0;
const key = () => `v2-${++n}-${Math.random().toString(36).slice(2)}`;
const MIN = 60_000;
async function fresh() {
  vi.resetModules();
  b = await import('../../src/web/local/backend');
  await b.initLocal();
}
const call = <T = any>(m: string, p: string, body?: object) => b.handle(m, p, body as never) as Promise<T>;
const cmd = (sid: string, command: object) => call('POST', `/api/sessions/${sid}/commands`, { idempotencyKey: key(), command }) as Promise<any>;
const liveView = (sid: string) => call('GET', `/api/sessions/${sid}/live`);
const tick = (min: number) => vi.setSystemTime(Date.now() + min * MIN);
const led = (v: any, id: string) => v.v2.players.find((p: any) => p.id === id);

async function league(count: number, courts: number[], opts: { checkIn?: number; v2?: boolean; start?: string; end?: string } = {}) {
  const st = b.emptyState('Lifecycle V2', 'real');
  const season = b.newSeason(st, 'Season 1', { confirmed: true });
  await b.replaceState(st);
  if (opts.v2 !== false) await call('POST', `/api/seasons/${season.id}/rules`, { reason: 'Switch on V2 rotation', settings: { rotationEngine: 'v2' } });
  const ids: string[] = [];
  for (let i = 0; i < count; i++) ids.push((await call<{ id: string }>('POST', `/api/seasons/${season.id}/players`, { displayName: `Player ${String(i + 1).padStart(2, '0')}` })).id);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
  const { id: session } = await call<{ id: string }>('POST', `/api/seasons/${season.id}/sessions`, { label: 'Monday', localDate: today, startTime: opts.start ?? '10:00', endTime: opts.end ?? '14:00', courts });
  await cmd(session, { type: 'activate' });
  for (const id of ids.slice(0, opts.checkIn ?? count)) await cmd(session, { type: 'checkIn', playerId: id });
  return { season: season.id, session, ids };
}
const reserve = (session: string, v: any, i = 0) => {
  const p = v.recommendations.proposals[i];
  return cmd(session, { type: 'reserve', kind: p.kind, court: p.court, players: p.players, teams: p.teams, basisVersion: v.recommendations.basisVersion });
};
async function playAll(session: string, minutes = 30, winnerFirst = true) {
  const v = await liveView(session);
  const ids: string[] = [];
  for (let i = 0; i < v.recommendations.proposals.length; i++) {
    const cur = await liveView(session);
    if (!cur.recommendations.proposals.length) break;
    const r = await reserve(session, cur, 0);
    await cmd(session, { type: 'start', matchId: r.matchId });
    ids.push(r.matchId);
  }
  tick(minutes);
  for (const id of ids) await cmd(session, { type: 'complete', matchId: id, score: winnerFirst ? { gamesA: 6, gamesB: 3 } : { gamesA: 3, gamesB: 6 } });
  return ids;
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

describe('the switch', () => {
  it('is off by default: the legacy engine recommends, while the V2 ledger follows the session silently', async () => {
    const { session } = await league(9, [1, 2], { v2: false });
    const v = await liveView(session);
    expect(v.rules.rotationEngine).toBe('legacy');
    expect(v.recommendations.proposals[0].snapshot.engine).toBeUndefined();
    expect(v.v2.error).toBeNull();
    expect(v.v2.players).toHaveLength(9);
  });

  it('switching on V2 also switches to the V2 time rules: 38-minute cutoff that blocks, 2-minute assignment hold', async () => {
    const { session } = await league(9, [1, 2]);
    const v = await liveView(session);
    expect(v.rules).toMatchObject({ rotationEngine: 'v2', bufferMode: 'block', startBufferMinutes: 38, reservationTtlMinutes: 2 });
    expect(v.recommendations.proposals[0].snapshot.engine).toBe('v2-ame');
    expect(v.v2.cutoffMin).toBe(38);
  });

  it('can be switched back, and the legacy engine recommends again', async () => {
    const { season, session } = await league(9, [1, 2]);
    await call('POST', `/api/seasons/${season}/rules`, { reason: 'Back to legacy', settings: { rotationEngine: 'legacy' } });
    const v = await liveView(session);
    expect(v.rules).toMatchObject({ rotationEngine: 'legacy', bufferMode: 'warn', reservationTtlMinutes: 0 });
    expect(v.recommendations.proposals[0].snapshot.engine).toBeUndefined();
  });
});

describe('V2 ledgers in the app', () => {
  it('two separate ledgers: expected starts 4k/N at a dispatch, expected minutes by share, actual minutes on court', async () => {
    const { session, ids } = await league(18, [1, 2, 3]);
    let v = await liveView(session);
    expect(v.recommendations.proposals).toHaveLength(3);
    for (let i = 0; i < 3; i++) {
      const cur = await liveView(session);
      const r = await reserve(session, cur, 0);
      await cmd(session, { type: 'start', matchId: r.matchId });
    }
    tick(30);
    v = await liveView(session);
    const first = v.active.flatMap((m: any) => m.players.map((x: any) => x.id ?? x));
    expect(new Set(first).size).toBe(12);
    const starter = led(v, first[0]);
    const waiter = led(v, ids.find((x) => !first.includes(x))!);
    expect(starter.starts).toBe(1);
    expect(waiter.starts).toBe(0);
    // three separate start events (the organizer taps them one by one): 4/18 expected starts each time
    expect(starter.expectedStarts).toBeCloseTo(12 / 18, 9);
    expect(waiter.matchDebt).toBeCloseTo(12 / 18, 9);
    expect(starter.matchDebt).toBeCloseTo(12 / 18 - 1, 9);
    expect(waiter.expectedMin).toBeCloseTo(30 * (12 / 18), 6); // W5: 12 of 18 play at any time
    expect(starter.actualMin).toBeCloseTo(30, 6);
    expect(waiter.actualMin).toBe(0);
    expect(waiter.timeDebtMin).toBeCloseTo(20, 6);
  });

  it('a late arrival earns only from arrival; a new session starts every ledger at zero', async () => {
    const { season, session, ids } = await league(9, [1, 2], { checkIn: 8 });
    await playAll(session, 30);
    await cmd(session, { type: 'checkIn', playerId: ids[8] });
    let v = await liveView(session);
    expect(led(v, ids[8])).toMatchObject({ expectedStarts: 0, starts: 0, skips: 0 });
    expect(led(v, ids[8]).expectedMin).toBeCloseTo(0, 9);
    tick(10);
    v = await liveView(session);
    expect(led(v, ids[8]).expectedMin).toBeGreaterThan(0);
    await cmd(session, { type: 'close', reason: 'Done for the day' });
    // next week: nobody carries debt over
    vi.setSystemTime(Date.now() + 7 * 24 * 60 * MIN - 40 * MIN);
    const next = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
    const { id: s2 } = await call<{ id: string }>('POST', `/api/seasons/${season}/sessions`, { label: 'Monday 2', localDate: next, startTime: '10:00', endTime: '14:00', courts: [1, 2] });
    await cmd(s2, { type: 'activate' });
    for (const id of ids) await cmd(s2, { type: 'checkIn', playerId: id });
    const v2 = await liveView(s2);
    expect(v2.v2.players.every((p: any) => p.expectedStarts === 0 && p.starts === 0 && p.expectedMin === 0 && p.skips === 0)).toBe(true);
  });

  it('rest freezes both ledgers and counts no missed turn; the player who kept waiting ranks higher', async () => {
    const { session } = await league(13, [1]);
    await playAll(session, 30); // four play, nine wait
    let v = await liveView(session);
    const a = (v.v2.order as string[]).find((id) => led(v, id).starts === 0)!;
    await cmd(session, { type: 'startRest', playerId: a });
    const frozen = led(await liveView(session), a);
    expect(frozen.skips).toBe(1);
    await playAll(session, 30); // a second dispatch happens while a rests
    v = await liveView(session);
    expect(led(v, a).expectedMin).toBeCloseTo(frozen.expectedMin, 9);
    expect(led(v, a).expectedStarts).toBeCloseTo(frozen.expectedStarts, 9);
    expect(led(v, a).skips).toBe(1); // resting: the second dispatch is not a missed turn
    expect(led(v, a).status).toBe('resting');
    await cmd(session, { type: 'endRest', playerId: a });
    v = await liveView(session);
    expect(led(v, a).waitMin).toBeLessThan(1); // a new waiting spell
    const bb = (v.v2.order as string[]).find((id) => id !== a && led(v, id).starts === 0 && led(v, id).status === 'waiting')!; // waited through both dispatches
    expect(led(v, bb)).toMatchObject({ skips: 2, protected: true });
    expect(led(v, a).protected).toBe(false);
    expect(v.v2.order.indexOf(bb)).toBeLessThan(v.v2.order.indexOf(a));
    expect(v.recommendations.proposals[0].players).toContain(bb);
  });

  it('protected priority: a player passed over twice goes first and the label clears once they play', async () => {
    const { session, ids } = await league(9, [1]);
    // organizer overrides twice, leaving the same player out although they were available
    const left = ids[8];
    for (let i = 0; i < 2; i++) {
      const v = await liveView(session);
      const four = ids.slice(4 * i, 4 * i + 4); // a different four each time, so only one player is passed over twice
      const r = await cmd(session, { type: 'reserve', kind: 'ranked', court: 1, players: four, basisVersion: v.recommendations.basisVersion, override: { reason: 'Organizer choice for the test' } });
      await cmd(session, { type: 'start', matchId: r.matchId });
      tick(30);
      await cmd(session, { type: 'complete', matchId: r.matchId, score: { gamesA: 6, gamesB: 4 } });
    }
    let v = await liveView(session);
    expect(led(v, left)).toMatchObject({ skips: 2, protected: true });
    expect(v.v2.order[0]).toBe(left);
    expect(v.recommendations.proposals[0].players).toContain(left);
    expect(v.recommendations.proposals[0].summary).toMatch(/passed over twice or more/);
    const r = await reserve(session, v);
    await cmd(session, { type: 'start', matchId: r.matchId });
    v = await liveView(session);
    expect(led(v, left)).toMatchObject({ skips: 0, protected: false, starts: 1 });
  });

  it('winner status never changes the fairness order; winners who are fairness-equal are put on opposite sides', async () => {
    const { session } = await league(8, [1]);
    const [m1] = await playAll(session, 30, true);
    await playAll(session, 30, true); // the other four
    const v = await liveView(session);
    const p = v.recommendations.proposals[0];
    const hist = v.finished.find((m: any) => m.id === m1);
    const winners = hist.teams[0].map((x: any) => x.id ?? x);
    if (winners.every((w: string) => p.players.includes(w))) {
      const together = p.teams.some((t: string[]) => winners.every((w: string) => t.includes(w)));
      expect(together).toBe(false);
    }
    expect(p.snapshot.reasons[0].code).toBe('v2_fairness');
    expect(JSON.stringify(p.snapshot.reasons)).not.toMatch(/rating|skill|level/i);
  });

  it('an interrupted set keeps the start and the minutes, and counts as incomplete', async () => {
    const { session } = await league(8, [1]);
    const v = await liveView(session);
    const r = await reserve(session, v);
    await cmd(session, { type: 'start', matchId: r.matchId });
    tick(18);
    await cmd(session, { type: 'interrupt', matchId: r.matchId, reason: 'Injury' });
    const after = await liveView(session);
    const p = led(after, v.recommendations.proposals[0].players[0]);
    expect(p).toMatchObject({ starts: 1, completed: 0, incomplete: 1 });
    expect(p.actualMin).toBeCloseTo(18, 6);
  });

  it('a cancelled reservation changes nothing in the V2 ledger', async () => {
    const { session } = await league(8, [1]);
    const v = await liveView(session);
    const r = await reserve(session, v);
    await cmd(session, { type: 'cancel', matchId: r.matchId, reason: 'Changed my mind' });
    const after = await liveView(session);
    expect(after.v2.players.every((p: any) => p.starts === 0 && p.expectedStarts === 0 && p.skips === 0)).toBe(true);
    expect(after.v2.error).toBeNull();
  });

  it('leaving stops entitlement; coming back keeps what was earned; identity is the same', async () => {
    const { session, ids } = await league(9, [1, 2]);
    await playAll(session, 30);
    const p = ids[8];
    const before = led(await liveView(session), p);
    await cmd(session, { type: 'leave', playerId: p });
    tick(30);
    let v = await liveView(session);
    expect(led(v, p).status).toBe('departed');
    expect(led(v, p).expectedMin).toBeCloseTo(before.expectedMin, 9);
    await cmd(session, { type: 'checkIn', playerId: p });
    tick(10);
    v = await liveView(session);
    expect(led(v, p).status).toBe('waiting');
    expect(led(v, p).starts).toBe(before.starts);
    expect(led(v, p).expectedMin).toBeGreaterThanOrEqual(before.expectedMin);
  });

  it('booking cutoff: no ranked set is suggested inside 38 minutes of the booking end, and the court says why', async () => {
    const { session } = await league(8, [1], { start: '09:00', end: '10:30' }); // the test clock is 10:00
    let v = await liveView(session);
    expect(v.recommendations.proposals).toHaveLength(0);
    expect(JSON.stringify(v.recommendations.idle)).toMatch(/too close to the end of its booking/);
    const again = await league(8, [1], { start: '09:00', end: '10:45' });
    v = await liveView(again.session);
    expect(v.recommendations.proposals).toHaveLength(1); // 45 minutes left: allowed
  });

  it('a planned departure inside the cutoff removes the player from suggestions', async () => {
    const { session } = await league(9, [1, 2]);
    const v = await liveView(session);
    const leaver = v.recommendations.proposals[0].players[0];
    await cmd(session, { type: 'setDeparture', playerId: leaver, plannedDeparture: Date.now() + 20 * MIN });
    const after = await liveView(session);
    expect(after.recommendations.proposals.flatMap((p: any) => p.players)).not.toContain(leaver);
    expect(after.v2.order).not.toContain(leaver);
  });

  it('assignment hold: a reservation not started within 2 minutes is released without cost', async () => {
    const { session } = await league(8, [1]);
    const v = await liveView(session);
    await reserve(session, v);
    tick(3);
    const after = await liveView(session);
    expect(after.active).toHaveLength(0);
    expect(after.v2.players.every((p: any) => p.starts === 0 && p.expectedStarts === 0)).toBe(true);
    expect(after.v2.error).toBeNull();
  });

  it('a back-dated attendance correction is replayed through the V2 ledger without changing what was played', async () => {
    const { session, ids } = await league(9, [1, 2], { checkIn: 8 });
    await playAll(session, 30);
    await cmd(session, { type: 'checkIn', playerId: ids[8] });
    let v = await liveView(session);
    const played = JSON.stringify(v.finished.map((m: any) => m.id));
    const before = led(v, ids[8]).expectedMin;
    const target = v.players.find((p: any) => p.id === ids[8]).checkInEventId;
    await cmd(session, { type: 'correctAttendance', targetEventId: target, newOccurredAt: Date.now() - 20 * MIN, reason: 'Arrived at 10:10' });
    v = await liveView(session);
    expect(led(v, ids[8]).expectedMin).toBeGreaterThan(before + 5);
    expect(JSON.stringify(v.finished.map((m: any) => m.id))).toBe(played);
    expect(v.v2.error).toBeNull();
  });

  it('the V2 ledger survives closing and reopening the app', async () => {
    const { session } = await league(9, [1, 2]);
    await playAll(session, 30);
    const strip = (x: unknown) => JSON.parse(JSON.stringify(x, (k, val) => (k === 'now' || k === 'generatedAt' ? undefined : val)));
    const before = strip((await liveView(session)).v2);
    await fresh();
    expect(strip((await liveView(session)).v2)).toEqual(before);
  });

  it('a whole session under V2: nobody is double-booked, the ledger never errors, starts stay within one of each other', async () => {
    const { session, ids } = await league(13, [1, 2, 3]);
    for (let round = 0; round < 5; round++) {
      const v = await liveView(session);
      const all = v.recommendations.proposals.flatMap((p: any) => p.players);
      expect(new Set(all).size).toBe(all.length);
      await playAll(session, 35, round % 2 === 0);
    }
    const v = await liveView(session);
    expect(v.v2.error).toBeNull();
    const starts = ids.map((id) => led(v, id).starts);
    expect(Math.max(...starts) - Math.min(...starts)).toBeLessThanOrEqual(1);
    expect(starts.reduce((a, c) => a + c, 0)).toBe(v.v2.players.reduce((a: number, p: any) => a + p.starts, 0));
    const expected = v.v2.players.reduce((a: number, p: any) => a + p.expectedStarts, 0);
    expect(expected).toBeCloseTo(starts.reduce((a, c) => a + c, 0), 6); // expected and actual starts balance
  });
});

describe('the demo history replays through the V2 ledger without an error', () => {
  it('four example sessions with rests, late arrivals, interruptions, corrections and a voided result', async () => {
    const { buildDemo } = await import('../../src/web/local/demo');
    await buildDemo();
    const me = await call('GET', '/api/me');
    const league = await call('GET', `/api/leagues/${me.leagues[0].leagueId}`);
    const season = await call('GET', `/api/seasons/${league.seasons[0].id}`);
    for (const s of season.sessions) {
      const v = await liveView(s.id);
      expect(v.v2.error, s.label).toBeNull();
    }
  });
});
