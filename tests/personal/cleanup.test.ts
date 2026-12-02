// Production data cleanup and permanent isolation of demo data (operations addendum, cleanup prompt items 1-9).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isDemoPlayerId, isDemoSessionId, scanForDemo } from '../../src/web/local/cleanup';

class FakeStorage {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
}
const KEY = 'mmc-league-personal-v1';
let ls: FakeStorage;
let b: typeof import('../../src/web/local/backend');
let n = 0;
const key = () => `cleanup-key-${++n}-${Math.random().toString(36).slice(2)}`;
async function fresh() {
  vi.resetModules();
  b = await import('../../src/web/local/backend');
  await b.initLocal();
}
const call = <T = any>(m: string, p: string, body?: object) => b.handle(m, p, body as never) as Promise<T>;
const cmd = (sid: string, command: object) => call('POST', `/api/sessions/${sid}/commands`, { idempotencyKey: key(), command });

/** A device left in the old state: the demo league in the live app's storage, with some real names added to it. */
async function demoWithRealPlayers(names: string[]) {
  const { buildDemo } = await import('../../src/web/local/demo');
  await buildDemo();
  const me = await call('GET', '/api/me');
  const league = await call('GET', `/api/leagues/${me.leagues[0].leagueId}`);
  const sid = league.seasons[0].id;
  const ids: string[] = [];
  for (const displayName of names) ids.push((await call<{ id: string }>('POST', `/api/seasons/${sid}/players`, { displayName })).id);
  return { sid, ids };
}

beforeEach(async () => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  ls = new FakeStorage();
  (globalThis as any).localStorage = ls;
  await fresh();
});

describe('demo data is recognised by how it was generated, not by name', () => {
  it('tells demo ids from real ones', () => {
    expect(isDemoPlayerId('p07-1x2y3z')).toBe(true);
    expect(isDemoPlayerId('3f2b9c1e-8a41-4c0d-9a7e-2d1f0b6c5a44')).toBe(false);
    expect(isDemoSessionId('s-1-ab12cd')).toBe(true);
    expect(isDemoSessionId('7c1d2e3f-0000-4000-8000-123456789abc')).toBe(false);
  });

  it('a real league scans clean, including a real player who shares a name with an example player', async () => {
    const st = b.emptyState('Monday Morning Crew', 'real');
    const season = b.newSeason(st, 'Season 1', { confirmed: true });
    await b.replaceState(st);
    await call('POST', `/api/seasons/${season.id}/players`, { displayName: 'Alex Santos' }); // same name as a demo player
    const scan = b.demoScan()!;
    expect(scan.clean).toBe(true);
    expect(scan.genuinePlayers.map((p) => p.name)).toEqual(['Alex Santos']);
    expect(await b.cleanDemoData()).toMatchObject({ removedPlayers: 0, removedSessions: 0, keptPlayers: 1 });
    expect(ls.getItem('mmc-league-before-cleanup-v1')).toBeNull(); // nothing to remove, nothing touched
  });
});

describe('cleanup of a device that still holds the demo', () => {
  it('removes every demo record, keeps every genuine player with the same permanent id, and keeps a full safety copy first', async () => {
    const { sid, ids } = await demoWithRealPlayers(['Marco R', 'Daniel L', 'Alex Santos']);
    // the organizer also made a practice session inside the demo
    const made = await call<{ id: string }>('POST', `/api/seasons/${sid}/sessions`, { label: 'Try-out', localDate: '2026-12-07', startTime: '10:00', endTime: '14:00' });
    const before = b.exportBackup();
    const scan = b.demoScan()!;
    expect(scan.demoLeague).toBe(true);
    expect(scan.demoPlayers).toHaveLength(26);
    expect(scan.demoSessions).toHaveLength(4);
    expect(scan.practiceSessions.map((s) => s.id)).toEqual([made.id]);
    expect(scan.genuinePlayers.map((p) => p.id).sort()).toEqual([...ids].sort());

    const out = await b.cleanDemoData();
    expect(out).toMatchObject({ removedPlayers: 26, removedSessions: 5, keptPlayers: 3, restoredParked: false, ambiguous: 0 });
    expect(ls.getItem('mmc-league-before-cleanup-v1')).toBe(JSON.stringify(JSON.parse(before))); // everything, as it was

    const after = JSON.parse(b.exportBackup());
    expect(after.league.clockMode).toBe('real');
    expect(after.league.name).toBe('Monday Morning Crew');
    expect(after.players.map((p: any) => p.id).sort()).toEqual([...ids].sort());
    expect(after.players.map((p: any) => p.displayName).sort()).toEqual(['Alex Santos', 'Daniel L', 'Marco R']);
    expect(after.sessions).toEqual([]);
    expect(after.seasons).toHaveLength(1);
    expect(after.seasons[0]).toMatchObject({ demoAssumptions: false, phase: 'pilot' });
    expect(after.seasons[0].enrolled.sort()).toEqual([...ids].sort());
    expect(JSON.stringify(after)).not.toMatch(/p\d\d-[a-z0-9]+/);
    expect(b.demoScan()!.clean).toBe(true);

    // a fresh start of the app shows the same clean league: no reseeding on restart
    await fresh();
    expect(JSON.parse(b.exportBackup()).players).toHaveLength(3);
    const me = await call('GET', '/api/me');
    const league = await call('GET', `/api/leagues/${me.leagues[0].leagueId}`);
    const st = await call('GET', `/api/seasons/${league.seasons[0].id}/standings`);
    expect(st.rows.every((r: any) => r.wins === 0 && r.appearances === 0)).toBe(true); // no sample statistics
    expect(st.reconciliation).toMatchObject({ validatedResults: 0, totalWins: 0 });
  });

  it('does not run when the safety copy cannot be written', async () => {
    await demoWithRealPlayers(['Marco R']);
    const before = b.exportBackup();
    const real = ls.setItem.bind(ls);
    ls.setItem = (k: string, v: string) => {
      if (k === 'mmc-league-before-cleanup-v1') throw new Error('storage full');
      real(k, v);
    };
    await expect(b.cleanDemoData()).rejects.toMatchObject({ code: 'conflict' });
    expect(b.exportBackup()).toBe(before);
  });

  it('brings back a real league that an older version set aside, and adds anyone entered during the demo', async () => {
    const st = b.emptyState('Monday Morning Crew', 'real');
    const season = b.newSeason(st, 'Season 1', { confirmed: true });
    await b.replaceState(st);
    await call('POST', `/api/seasons/${season.id}/players`, { displayName: 'Ana' });
    ls.setItem('mmc-league-parked-v1', b.exportBackup()); // what "Open the demo" used to do
    const { ids } = await demoWithRealPlayers(['Ben']);
    const out = await b.cleanDemoData();
    expect(out).toMatchObject({ restoredParked: true, keptPlayers: 2 });
    const after = JSON.parse(b.exportBackup());
    expect(after.players.map((p: any) => p.displayName).sort()).toEqual(['Ana', 'Ben']);
    expect(after.players.find((p: any) => p.displayName === 'Ben').id).toBe(ids[0]);
    expect(after.league.clockMode).toBe('real');
    expect(ls.getItem('mmc-league-parked-v1')).toBeNull();
  });
});

describe('demo data cannot come back into the live app', () => {
  it('refuses to restore a backup that contains demo data, from a file or from the account, and leaves the league unchanged', async () => {
    const { buildDemo } = await import('../../src/web/local/demo');
    await buildDemo();
    const demoBackup = b.exportBackup();
    const st = b.emptyState('Monday Morning Crew', 'real');
    const season = b.newSeason(st, 'Season 1', { confirmed: true });
    await b.replaceState(st);
    await call('POST', `/api/seasons/${season.id}/players`, { displayName: 'Ana' });
    const mine = b.exportBackup();
    await expect(b.importBackup(demoBackup)).rejects.toMatchObject({ code: 'demo_data' });
    await expect(b.restoreFromAccount(JSON.parse(demoBackup))).rejects.toMatchObject({ code: 'demo_data' });
    expect(b.exportBackup()).toBe(mine);
    await b.importBackup(mine); // a real backup still restores
    expect(b.exportBackup()).toBe(mine);
  });

  it('the live app cannot generate demo data, and a fresh install stays empty', async () => {
    await expect(b.openPractice()).rejects.toMatchObject({ code: 'forbidden' });
    expect(ls.getItem(KEY)).toBeNull();
    await fresh();
    expect((await b.initLocal()).hasLeague).toBe(false);
  });

  it('the practice app keeps its data under its own key and refuses a real league', async () => {
    const st = b.emptyState('Monday Morning Crew', 'real');
    b.newSeason(st, 'Season 1', { confirmed: true });
    await b.replaceState(st);
    const mine = b.exportBackup();
    vi.stubEnv('VITE_PRACTICE', '1');
    await fresh();
    await b.openPractice();
    expect(ls.getItem('mmc-practice-personal-v1')).not.toBeNull();
    expect(ls.getItem(KEY)).toBe(JSON.stringify(JSON.parse(mine))); // the real league is exactly as it was
    expect(b.accountBackupsAvailable()).toBe(false);
    await expect(b.importBackup(mine)).rejects.toMatchObject({ code: 'real_data' });
    vi.unstubAllEnvs();
    await fresh();
    expect(b.exportBackup()).toBe(mine);
    expect(scanForDemo(JSON.parse(mine)).clean).toBe(true);
  });
});

describe('a session inside the demo with real players is reported, not silently mixed', () => {
  it('counts the genuine players involved', async () => {
    const { sid, ids } = await demoWithRealPlayers(['Marco R', 'Daniel L']);
    const made = await call<{ id: string }>('POST', `/api/seasons/${sid}/sessions`, { label: 'Try-out', localDate: '2026-12-07', startTime: '00:00', endTime: '23:59' });
    await cmd(made.id, { type: 'setRsvp', playerId: ids[0], status: 'yes' });
    const scan = b.demoScan()!;
    expect(scan.practiceSessions[0]).toMatchObject({ label: 'Try-out', genuinePlayersInvolved: 1 });
  });
});
