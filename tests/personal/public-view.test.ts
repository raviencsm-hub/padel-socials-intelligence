// The public player experience (Milestone 05): what it shows, and what it must never show.
import { beforeEach, describe, expect, it, vi } from 'vitest';

class FakeStorage {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
}
let b: typeof import('../../src/web/local/backend');
let n = 0;
const key = () => `pub-${++n}-${Math.random().toString(36).slice(2)}`;
const MIN = 60_000;
const call = <T = any>(m: string, p: string, body?: object) => b.handle(m, p, body as never) as Promise<T>;
const cmd = (sid: string, command: object) => call('POST', `/api/sessions/${sid}/commands`, { idempotencyKey: key(), command }) as Promise<any>;
const liveView = (sid: string) => call('GET', `/api/sessions/${sid}/live`);
const tick = (min: number) => vi.setSystemTime(Date.now() + min * MIN);

async function league(count: number, courts: number[], v2 = true) {
  const st = b.emptyState('Monday Morning Crew', 'real');
  const season = b.newSeason(st, 'Season 1', { confirmed: true });
  await b.replaceState(st);
  if (v2) await call('POST', `/api/seasons/${season.id}/rules`, { reason: 'V2 on', settings: { rotationEngine: 'v2' } });
  const ids: string[] = [];
  for (let i = 0; i < count; i++) ids.push((await call<{ id: string }>('POST', `/api/seasons/${season.id}/players`, { displayName: `Player ${String(i + 1).padStart(2, '0')}` })).id);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
  const { id: session } = await call<{ id: string }>('POST', `/api/seasons/${season.id}/sessions`, { label: 'Monday', localDate: today, startTime: '10:00', endTime: '14:00', courts });
  return { season: season.id, session, ids };
}
const pub = (season: string) => call<any>('GET', `/api/seasons/${season}/public`);
async function reserveFirst(session: string) {
  const v = await liveView(session);
  const p = v.recommendations.proposals[0];
  return { p, r: await cmd(session, { type: 'reserve', kind: p.kind, court: p.court, players: p.players, teams: p.teams, basisVersion: v.recommendations.basisVersion }) };
}

beforeEach(async () => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  (globalThis as any).localStorage = new FakeStorage();
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${day}T10:00:00+08:00`));
  vi.resetModules();
  b = await import('../../src/web/local/backend');
  await b.initLocal();
});

describe('public player view', () => {
  it('before the session: the next session is shown, nothing live, nothing invented', async () => {
    const { season } = await league(8, [1, 2]);
    const v = await pub(season);
    expect(v.phase).toBe('before');
    expect(v.live).toBeNull();
    expect(v.next.label).toBe('Monday');
    expect(v.lastSession).toBeNull();
    expect(v.players).toHaveLength(8);
    expect(v.players.every((p: any) => p.rank === null && p.sets === 0 && p.winRate === null && p.recentForm.length === 0)).toBe(true);
  });

  it('during the session: only confirmed assignments appear; a suggestion that is not approved is not shown', async () => {
    const { season, session, ids } = await league(8, [1, 2]);
    await cmd(session, { type: 'activate' });
    for (const id of ids) await cmd(session, { type: 'checkIn', playerId: id });
    let v = await pub(season);
    expect(v.phase).toBe('live');
    expect(v.live.courts.map((c: any) => c.state)).toEqual(['free', 'free']);
    expect(v.live.courts.every((c: any) => c.teams === null)).toBe(true);
    expect(v.live.waiting).toBe(8);
    const { p, r } = await reserveFirst(session);
    v = await pub(season);
    const c = v.live.courts.find((x: any) => x.court === p.court);
    expect(c.state).toBe('up_next');
    expect(c.elapsedMinutes).toBeNull();
    expect(c.teams.flat().map((x: any) => x.id).sort()).toEqual([...p.players].sort());
    await cmd(session, { type: 'start', matchId: r.matchId });
    tick(12);
    v = await pub(season);
    expect(v.live.courts.find((x: any) => x.court === p.court)).toMatchObject({ state: 'playing', elapsedMinutes: 12 });
    expect(v.live.results).toHaveLength(0);
  });

  it('scores and victories appear only once a result is recorded; a correction replaces it', async () => {
    const { season, session, ids } = await league(8, [1]);
    await cmd(session, { type: 'activate' });
    for (const id of ids) await cmd(session, { type: 'checkIn', playerId: id });
    const { p, r } = await reserveFirst(session);
    await cmd(session, { type: 'start', matchId: r.matchId });
    tick(20);
    await cmd(session, { type: 'complete', matchId: r.matchId, score: { gamesA: 6, gamesB: 4 } });
    let v = await pub(season);
    expect(v.live.results[0].score).toBe('6–4');
    const winners = p.teams[0];
    const row = (id: string) => v.live.standings.rows.find((x: any) => x.id === id);
    expect(winners.map((id: string) => row(id).wins)).toEqual([1, 1]);
    expect(p.teams[1].map((id: string) => row(id).wins)).toEqual([0, 0]);
    expect(v.players.find((x: any) => x.id === winners[0])).toMatchObject({ wins: 1, losses: 0, sets: 1, winRate: 1, recentForm: ['W'], sessions: 1 });
    expect(v.players.find((x: any) => x.id === winners[0]).partners[0]).toMatchObject({ sets: 1, wins: 1 });
    expect(v.players.find((x: any) => x.id === winners[0]).courtMinutes).toBe(20);
    await cmd(session, { type: 'correctResult', matchId: r.matchId, score: { gamesA: 4, gamesB: 6 }, reason: 'entered the wrong way round' });
    v = await pub(season);
    expect(v.live.results[0].score).toBe('4–6');
    expect(winners.map((id: string) => v.live.standings.rows.find((x: any) => x.id === id).wins)).toEqual([0, 0]);
  });

  it('after the session: the champion and final standings, and the season board', async () => {
    const { season, session, ids } = await league(4, [1]);
    await cmd(session, { type: 'activate' });
    for (const id of ids) await cmd(session, { type: 'checkIn', playerId: id });
    const { p, r } = await reserveFirst(session);
    await cmd(session, { type: 'start', matchId: r.matchId });
    tick(20);
    await cmd(session, { type: 'complete', matchId: r.matchId, score: { gamesA: 7, gamesB: 5 } });
    await cmd(session, { type: 'close' });
    const v = await pub(season);
    expect(v.phase).toBe('after');
    expect(v.live).toBeNull();
    expect(v.lastSession.champions).toHaveLength(2);
    expect(v.boards.season.rows.filter((x: any) => x.rank === 1).map((x: any) => x.id).sort()).toEqual([...p.teams[0]].sort());
    expect(v.boards.winRate.rows).toHaveLength(0); // nobody has 12 sets over 3 sessions
  });

  it('never carries ratings, predictions, fairness ledgers, suggestions or organizer notes', async () => {
    const { season, session, ids } = await league(9, [1, 2]);
    await cmd(session, { type: 'activate' });
    for (const id of ids) await cmd(session, { type: 'checkIn', playerId: id });
    const { r } = await reserveFirst(session);
    await cmd(session, { type: 'start', matchId: r.matchId });
    tick(15);
    await cmd(session, { type: 'complete', matchId: r.matchId, score: { gamesA: 6, gamesB: 2 } });
    const text = JSON.stringify(await pub(season));
    for (const banned of ['snapshot', 'ame', 'set_win', 'contrast', 'quality', 'balance', 'credit', 'matchDebt', 'timeDebt', 'expectedStarts', 'protected', 'skips', 'recommendations', 'proposals', 'sigma', 'acr', 'elo', 'skill_version', 'override', 'reason', 'email', 'phone', 'consent'])
      expect(text, banned).not.toMatch(new RegExp(`"${banned}"\\s*:`, 'i'));
    expect(JSON.parse(text).rating).toEqual({ published: false, note: 'Skill ratings are not published yet. When they launch, everyone starts at 1.00.' });
  });

  it('is read-only: asking for it changes nothing that is stored', async () => {
    const { season, session, ids } = await league(8, [1, 2]);
    await cmd(session, { type: 'activate' });
    for (const id of ids) await cmd(session, { type: 'checkIn', playerId: id });
    const before = b.exportBackup();
    await pub(season);
    await pub(season);
    expect(b.exportBackup()).toBe(before);
  });
});
