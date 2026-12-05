// Deleting a session: for trial runs and wrong dates. It must not be able to erase results quietly.
import { beforeEach, describe, expect, it, vi } from 'vitest';

class FakeStorage {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
}
let b: typeof import('../../src/web/local/backend');
let n = 0;
const key = () => `del-${++n}-${Math.random().toString(36).slice(2)}`;
const call = <T = any>(m: string, p: string, body?: object) => b.handle(m, p, body as never) as Promise<T>;
const cmd = (sid: string, command: object) => call('POST', `/api/sessions/${sid}/commands`, { idempotencyKey: key(), command }) as Promise<any>;
const liveView = (sid: string) => call('GET', `/api/sessions/${sid}/live`);
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());

async function league(official = false) {
  const st = b.emptyState('Del', 'real');
  const season = b.newSeason(st, 'Season 1', { confirmed: true });
  if (official) season.phase = 'official';
  await b.replaceState(st);
  const players: string[] = [];
  for (let i = 0; i < 6; i++) players.push((await call<{ id: string }>('POST', `/api/seasons/${season.id}/players`, { displayName: `Player ${i + 1}` })).id);
  return { season: season.id, players };
}
const addSession = async (season: string, label: string, date = today()) => (await call<{ id: string }>('POST', `/api/seasons/${season}/sessions`, { label, localDate: date, startTime: '10:00', endTime: '14:00', courts: [1] })).id;
async function playOneSet(session: string, players: string[], finish = true) {
  await cmd(session, { type: 'activate' });
  for (const id of players) await cmd(session, { type: 'checkIn', playerId: id });
  const v = await liveView(session);
  const p = v.recommendations.proposals[0];
  const r = await cmd(session, { type: 'reserve', kind: p.kind, court: p.court, players: p.players, teams: p.teams, basisVersion: v.recommendations.basisVersion });
  await cmd(session, { type: 'start', matchId: r.matchId });
  if (finish) await cmd(session, { type: 'complete', matchId: r.matchId, score: { gamesA: 6, gamesB: 3 } });
  return r.matchId as string;
}
const seasonView = (season: string) => call<any>('GET', `/api/seasons/${season}`);
const audit = (season: string) => call<any>('GET', `/api/seasons/${season}/audit`);
const totalWins = async (season: string) => (await call<any>('GET', `/api/seasons/${season}/standings`)).rows.reduce((a: number, r: any) => a + r.wins, 0);

beforeEach(async () => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  (globalThis as any).localStorage = new FakeStorage();
  const day = today();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${day}T10:00:00+08:00`));
  vi.resetModules();
  b = await import('../../src/web/local/backend');
  await b.initLocal();
});

describe('deleting a session', () => {
  it('an unplayed session is removed without a reason and the deletion is listed in History', async () => {
    const { season } = await league();
    const keep = await addSession(season, 'Keep');
    const gone = await addSession(season, 'Wrong date');
    await call('POST', `/api/sessions/${gone}/delete`, {});
    const v = await seasonView(season);
    expect(v.sessions.map((s: any) => s.id)).toEqual([keep]);
    const a = await audit(season);
    expect(a.deletions).toHaveLength(1);
    expect(a.deletions[0]).toMatchObject({ sessionId: gone, label: 'Wrong date', setsFinished: 0, reason: 'Nothing was played' });
    expect(a.events.some((e: any) => e.sessionId === gone)).toBe(false);
    await expect(liveView(gone)).rejects.toMatchObject({ status: 404 });
  });

  it('a session with a played set needs a reason; with one, its points leave the standings', async () => {
    const { season, players } = await league();
    const s = await addSession(season, 'Trial');
    await playOneSet(s, players);
    expect(await totalWins(season)).toBe(2);
    await expect(call('POST', `/api/sessions/${s}/delete`, {})).rejects.toMatchObject({ code: 'reason_required' });
    expect((await seasonView(season)).sessions).toHaveLength(1);
    await call('POST', `/api/sessions/${s}/delete`, { reason: 'Trial run, not a real session' });
    expect((await seasonView(season)).sessions).toHaveLength(0);
    expect(await totalWins(season)).toBe(0);
    const d = (await audit(season)).deletions[0];
    expect(d).toMatchObject({ label: 'Trial', setsFinished: 1, setsStarted: 1, attendance: 6, reason: 'Trial run, not a real session' });
    // Scoring rules were frozen by ranked play; with no ranked set left they are open again.
    expect((await seasonView(season)).season.scoringFrozenAt).toBeNull();
  });

  it('refuses while a set is on court', async () => {
    const { season, players } = await league();
    const s = await addSession(season, 'Live');
    await playOneSet(s, players, false);
    await expect(call('POST', `/api/sessions/${s}/delete`, { reason: 'Trial run' })).rejects.toMatchObject({ code: 'session_in_play' });
    expect((await seasonView(season)).sessions).toHaveLength(1);
  });

  it('an official season keeps its played sessions, but an unplayed one can go', async () => {
    const { season, players } = await league(true);
    const played = await addSession(season, 'Played');
    await playOneSet(played, players);
    await cmd(played, { type: 'close' });
    const empty = await addSession(season, 'Empty', '2099-01-05');
    await expect(call('POST', `/api/sessions/${played}/delete`, { reason: 'Changed my mind' })).rejects.toMatchObject({ code: 'official_history' });
    await call('POST', `/api/sessions/${empty}/delete`, {});
    expect((await seasonView(season)).sessions.map((x: any) => x.id)).toEqual([played]);
    expect(await totalWins(season)).toBe(2);
  });

  it('removes the published board of a closed session and survives a reload', async () => {
    const { season, players } = await league();
    const s = await addSession(season, 'Trial');
    await playOneSet(s, players);
    await cmd(s, { type: 'close' });
    expect((await call<any>('GET', `/api/seasons/${season}/standings`)).publications).toHaveLength(1);
    await call('POST', `/api/sessions/${s}/delete`, { reason: 'Simulation only' });
    vi.resetModules();
    b = await import('../../src/web/local/backend');
    await b.initLocal();
    expect((await seasonView(season)).sessions).toHaveLength(0);
    expect((await call<any>('GET', `/api/seasons/${season}/standings`)).publications).toHaveLength(0);
    expect((await audit(season)).deletions).toHaveLength(1);
  });
});
