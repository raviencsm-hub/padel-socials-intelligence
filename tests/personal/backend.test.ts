// Tests for personal mode (the build published to GitHub Pages): the in-page
// backend that answers the app's routes with the same domain engine.
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Minimal in-memory localStorage so the browser persistence path is exercised.
class FakeStorage {
  m = new Map<string, string>();
  getItem(k: string) {
    return this.m.has(k) ? this.m.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}
const KEY = 'mmc-league-personal-v1';
type B = typeof import('../../src/web/local/backend');
let b: B;
let ls: FakeStorage;
let n = 0;
const key = () => `test-key-${++n}`;

async function fresh() {
  vi.resetModules();
  b = await import('../../src/web/local/backend');
  await b.initLocal();
}
const call = <T = any>(m: string, p: string, body?: object) => b.handle(m, p, body as never) as Promise<T>;
const cmd = (sid: string, command: object, k = key()) => call('POST', `/api/sessions/${sid}/commands`, { idempotencyKey: k, command });

/** Real-clock league with one live Monday (two courts open all day) and `count` players checked in. */
async function liveLeague(count = 8) {
  const st = b.emptyState('Test league', 'real');
  const season = b.newSeason(st, 'Season 1');
  await b.replaceState(st);
  const sid = season.id;
  for (let i = 0; i < count; i++) await call('POST', `/api/seasons/${sid}/players`, { displayName: `Player ${i + 1}` });
  await call('POST', `/api/seasons/${sid}/confirm-scoring`, { tiePolicy: 'shared' });
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
  const { id: session } = await call<{ id: string }>('POST', `/api/seasons/${sid}/sessions`, { label: 'Monday 1', localDate: today, startTime: '00:00', endTime: '23:59' });
  let v = await call('GET', `/api/sessions/${session}/live`);
  const win = { start: v.session.scheduledStart, end: v.session.scheduledEnd, status: 'confirmed', purpose: 'league' };
  await cmd(session, { type: 'setWindows', court: 1, windows: [win] });
  await cmd(session, { type: 'setWindows', court: 2, windows: [win] });
  await cmd(session, { type: 'configure', scheduledStart: v.session.scheduledStart, scheduledEnd: v.session.scheduledEnd, boundaryPolicy: 'interrupt', boundaryPolicyConfirmed: true });
  await cmd(session, { type: 'activate' });
  v = await call('GET', `/api/sessions/${session}/live`);
  for (const p of v.players) await cmd(session, { type: 'checkIn', playerId: p.id });
  return { season: sid, session };
}
const reserveTop = async (session: string, k = key()) => {
  const v = await call('GET', `/api/sessions/${session}/live`);
  const p = v.recommendations.proposals[0];
  return cmd(session, { type: 'reserve', kind: p.kind, court: p.court, players: p.players, teams: p.teams, basisVersion: v.recommendations.basisVersion }, k) as Promise<any>;
};

beforeEach(async () => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  // Always run at 10:00 Manila time: late in the day there is no room left to start a set before the booking ends.
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${day}T10:00:00+08:00`));
  ls = new FakeStorage();
  (globalThis as any).localStorage = ls;
  await fresh();
});

describe('personal mode backend', () => {
  it('runs a real league end to end and reconciles standings', async () => {
    const { season, session } = await liveLeague(8);
    const r = await reserveTop(session);
    await cmd(session, { type: 'start', matchId: r.matchId });
    await expect(cmd(session, { type: 'complete', matchId: r.matchId, score: { gamesA: 6, gamesB: 5 } })).rejects.toMatchObject({ code: 'invalid_score' });
    await cmd(session, { type: 'complete', matchId: r.matchId, score: { gamesA: 6, gamesB: 3 } });
    const st = await call('GET', `/api/seasons/${season}/standings`);
    expect(st.reconciliation).toMatchObject({ validatedResults: 1, totalWins: 2, ok: true });
    expect(st.rows.filter((x: any) => x.rank === 1)).toHaveLength(2);
    // Containment: no rating of any kind is exposed while the official ACR is unbuilt.
    const exposed = JSON.stringify(st);
    expect(/"(level|rating|acr|elo|skill)[A-Za-z]*":/i.test(exposed)).toBe(false); // no rating field of any name
    const someone = st.rows[0];
    const hist = await call('GET', `/api/seasons/${season}/players/${someone.playerId}`);
    expect('level' in hist).toBe(false);
  });

  it('retries with the same key never duplicate; a reused key for another action is refused', async () => {
    const { session } = await liveLeague(4);
    const k = key();
    const a = await reserveTop(session, k);
    const v = await call('GET', `/api/sessions/${session}/live`);
    expect(v.active).toHaveLength(1);
    const again = (await cmd(session, { type: 'reserve', kind: 'ranked', court: v.active[0].court, players: v.active[0].players.map((p: any) => p.id), teams: v.active[0].teams.map((t: any) => t.map((p: any) => p.id)), basisVersion: 0 }, k).catch((e) => e)) as any;
    // identical retry returns the stored result; a different body under the same key is refused
    expect(again.matchId === a.matchId || again.code === 'idempotency_mismatch').toBe(true);
    expect((await call('GET', `/api/sessions/${session}/live`)).active).toHaveLength(1);
  });

  it('a reservation is held until it is started or cancelled: it does not time out', async () => {
    const { session } = await liveLeague(4);
    await reserveTop(session);
    vi.setSystemTime(Date.now() + 45 * 60_000);
    let v = await call('GET', `/api/sessions/${session}/live`);
    expect(v.active).toHaveLength(1);
    expect(v.active[0].status).toBe('reserved');
    await cmd(session, { type: 'start', matchId: v.active[0].id });
    v = await call('GET', `/api/sessions/${session}/live`);
    expect(v.active[0].status).toBe('in_progress');
  });

  it('a new session is ready in one step: three courts open all session, nothing left on the checklist', async () => {
    const st = b.emptyState('Test league', 'real');
    const season = b.newSeason(st, 'Season 1', { confirmed: true });
    await b.replaceState(st);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
    const { id } = await call<{ id: string }>('POST', `/api/seasons/${season.id}/sessions`, { label: 'Monday 1', localDate: today, startTime: '11:00', endTime: '14:00' });
    const v = await call('GET', `/api/sessions/${id}/live`);
    const open = v.courts.filter((c: any) => c.windows.length === 1 && c.windows[0].start === v.session.scheduledStart && c.windows[0].end === v.session.scheduledEnd);
    expect(open.map((c: any) => c.no)).toEqual([1, 2, 3]);
    expect(v.checklist.every((c: any) => c.ok)).toBe(true);
    expect(v.rules.bufferMode).toBe('warn');
  });

  it('opens exactly the courts that were ticked, by their real numbers', async () => {
    const st = b.emptyState('Test league', 'real');
    const season = b.newSeason(st, 'Season 1', { confirmed: true });
    await b.replaceState(st);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
    const { id } = await call<{ id: string }>('POST', `/api/seasons/${season.id}/sessions`, { label: 'Monday 1', localDate: today, startTime: '11:00', endTime: '14:00', courts: [5, 2, 4, 4, 9] });
    const v = await call('GET', `/api/sessions/${id}/live`);
    expect(v.courts.filter((c: any) => c.windows.length).map((c: any) => c.no)).toEqual([2, 4, 5]);
  });

  it('late in the session a set is still offered, with a warning, and can be reserved and started', async () => {
    const st = b.emptyState('Test league', 'real');
    const season = b.newSeason(st, 'Season 1', { confirmed: true });
    await b.replaceState(st);
    for (let i = 0; i < 4; i++) await call('POST', `/api/seasons/${season.id}/players`, { displayName: `Player ${i + 1}` });
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
    // The test clock is 10:00; the session ends at 10:40, well inside the 65-minute buffer.
    const { id } = await call<{ id: string }>('POST', `/api/seasons/${season.id}/sessions`, { label: 'Monday 1', localDate: today, startTime: '09:00', endTime: '10:40', courts: 1 });
    await cmd(id, { type: 'activate' });
    let v = await call('GET', `/api/sessions/${id}/live`);
    for (const p of v.players) await cmd(id, { type: 'checkIn', playerId: p.id });
    v = await call('GET', `/api/sessions/${id}/live`);
    expect(v.recommendations.proposals).toHaveLength(1);
    expect(v.recommendations.proposals[0].lateStart.minutesLeft).toBe(40);
    await reserveTop(id);
    v = await call('GET', `/api/sessions/${id}/live`);
    await cmd(id, { type: 'start', matchId: v.active[0].id });
    v = await call('GET', `/api/sessions/${id}/live`);
    expect(v.active[0].status).toBe('in_progress');
  });

  it('a walk-in can be added during a live session, is checked in, and earns turns only from then on', async () => {
    const { season, session } = await liveLeague(8);
    vi.setSystemTime(Date.now() + 30 * 60_000);
    const { id } = await call<{ id: string }>('POST', `/api/seasons/${season}/players`, { displayName: 'Walk In' });
    let v = await call('GET', `/api/sessions/${session}/live`);
    expect(v.players.find((p: any) => p.id === id)).toMatchObject({ name: 'Walk In', status: 'absent' });
    await cmd(session, { type: 'checkIn', playerId: id });
    v = await call('GET', `/api/sessions/${session}/live`);
    const walkIn = v.players.find((p: any) => p.id === id);
    const early = v.players.find((p: any) => p.id !== id);
    expect(walkIn.status).toBe('ready');
    expect(Math.abs(walkIn.balance)).toBeLessThan(1e-9); // nothing owed for the half hour before arriving
    expect(early.balance).toBeLessThan(walkIn.balance); // those here from the start are further behind
    expect(v.players).toHaveLength(9);
  });

  it('saves to browser storage and a fresh page load shows the same state', async () => {
    const { session } = await liveLeague(4);
    const r = await reserveTop(session);
    await cmd(session, { type: 'start', matchId: r.matchId });
    await fresh(); // new page load, same storage
    const v = await call('GET', `/api/sessions/${session}/live`);
    expect(v.active.map((m: any) => [m.id, m.status])).toEqual([[r.matchId, 'in_progress']]);
  });

  it('never overwrites a change saved by another tab: it reloads and asks to repeat', async () => {
    const { season } = await liveLeague(4);
    // Another tab saves a newer copy with an extra player.
    const other = JSON.parse(ls.getItem(KEY)!);
    other.players.push({ id: 'other-tab-player', displayName: 'Other Tab', status: 'active', createdAt: 1 });
    other.seasons[0].enrolled.push('other-tab-player');
    other.seasons[0].version++;
    ls.setItem(KEY, JSON.stringify(other));
    ls.setItem(`${KEY}:rev`, 'written-by-other-tab');
    // This tab's next request sees the other tab's change instead of clobbering it.
    await call('POST', `/api/seasons/${season}/players`, { displayName: 'Mine' });
    const names = (await call('GET', `/api/seasons/${season}`)).roster.map((p: any) => p.name);
    expect(names).toContain('Other Tab');
    expect(names).toContain('Mine');
    expect(JSON.parse(ls.getItem(KEY)!).players.map((p: any) => p.displayName)).toContain('Other Tab');
  });

  it('backup → delete → restore round-trips the whole league', async () => {
    const { season, session } = await liveLeague(4);
    const r = await reserveTop(session);
    await cmd(session, { type: 'start', matchId: r.matchId });
    await cmd(session, { type: 'complete', matchId: r.matchId, score: { gamesA: 7, gamesB: 5 } });
    const before = await call('GET', `/api/seasons/${season}/standings`);
    const backup = b.exportBackup();
    await b.resetAll();
    expect(ls.getItem(KEY)).toBeNull();
    await expect(b.importBackup('{"nope":1}')).rejects.toThrow(/not an MMC League backup/);
    await b.importBackup(backup);
    expect(await call('GET', `/api/seasons/${season}/standings`)).toEqual(before);
  });

  it('a full history survives backup → wipe → restore exactly, including a match in progress, and play continues', async () => {
    // A realistic history: three finished Mondays with corrections and a voided result, plus a live fourth.
    // Run as the practice app: it is the only build allowed to hold or restore demo data.
    vi.stubEnv('VITE_PRACTICE', '1');
    await fresh();
    const KEY = 'mmc-practice-personal-v1';
    const { buildDemo } = await import('../../src/web/local/demo');
    await buildDemo();
    const me = await call('GET', '/api/me');
    const league = await call('GET', `/api/leagues/${me.leagues[0].leagueId}`);
    const sid = league.seasons[0].id;
    let season = await call('GET', `/api/seasons/${sid}`);
    const live = season.sessions.at(-1).id;
    await cmd(live, { type: 'activate' });
    await call('POST', `/api/leagues/${me.leagues[0].leagueId}/clock`, { advanceMinutes: 45 }); // demo clock to 10:25, courts open
    let v = await call('GET', `/api/sessions/${live}/live`);
    for (const p of v.players.slice(0, 9)) await cmd(live, { type: 'checkIn', playerId: p.id });
    const r = await reserveTop(live);
    await cmd(live, { type: 'start', matchId: r.matchId }); // left in progress on purpose

    const snapshot = async () => ({
      season: await call('GET', `/api/seasons/${sid}`),
      standings: await call('GET', `/api/seasons/${sid}/standings`),
      audit: await call('GET', `/api/seasons/${sid}/audit`),
      review: await call('GET', `/api/seasons/${sid}/review`),
      history: await Promise.all(season.roster.slice(0, 5).map((p: any) => call('GET', `/api/seasons/${sid}/players/${p.id}`))),
      exports: ['events', 'matches', 'players', 'metrics'].map((k) => b.exportFile(sid, k).text),
    });
    const strip = (x: unknown) => JSON.parse(JSON.stringify(x, (k, val) => (k === 'now' || k === 'generatedAt' ? undefined : val)));
    const before = strip(await snapshot());
    const backup = b.exportBackup();
    const parsed = JSON.parse(backup);
    const eventsBefore = Object.values(parsed.events as Record<string, unknown[]>).reduce((n, e) => n + e.length, 0);
    expect(eventsBefore).toBeGreaterThan(400);
    expect(parsed.seasons[0].phase).toBe('pilot'); // pilot results are marked as such inside the backup itself
    expect(ls.getItem('mmc-league-personal-v1')).toBeNull(); // the practice app never writes the real league key

    await b.resetAll();
    expect(ls.getItem(KEY)).toBeNull();
    await b.importBackup(backup);
    expect(b.exportBackup()).toBe(backup); // byte-identical after the round trip
    season = await call('GET', `/api/seasons/${sid}`);
    expect(strip(await snapshot())).toEqual(before);

    // A fresh page load reads the same thing from storage, and the session carries on.
    await fresh();
    expect(b.exportBackup()).toBe(backup);
    v = await call('GET', `/api/sessions/${live}/live`);
    expect(v.active).toHaveLength(1);
    expect(v.active[0].status).toBe('in_progress');
    await cmd(live, { type: 'complete', matchId: v.active[0].id, score: { gamesA: 6, gamesB: 4 } });
    const after = await call('GET', `/api/seasons/${sid}/standings`);
    expect(after.reconciliation.validatedResults).toBe(before.standings.reconciliation.validatedResults + 1);
    expect(after.reconciliation.ok).toBe(true);
  });

  it('builds the demo season with the real engine; it reconciles and Monday 4 is ready', async () => {
    const { buildDemo } = await import('../../src/web/local/demo');
    await buildDemo();
    const me = await call('GET', '/api/me');
    const league = await call('GET', `/api/leagues/${me.leagues[0].leagueId}`);
    const s = await call('GET', `/api/seasons/${league.seasons[0].id}`);
    expect(s.sessions.map((x: any) => x.displayStatus)).toEqual(['closed', 'closed', 'closed', 'ready']);
    expect(s.standings.reconciliation.ok).toBe(true);
    expect(s.standings.reconciliation.validatedResults).toBeGreaterThan(30);
    // one result was voided in the demo: delivered sets exceed validated results
    expect(s.standings.reconciliation.deliveredSets).toBeGreaterThan(s.standings.reconciliation.validatedResults);
    const csv = b.exportFile(league.seasons[0].id, 'players');
    expect(csv.text.split('\n')[0]).toContain('delivered_opportunities');
  });
});
