// Swapping players at the court and letting players choose their own pairs.
// The record must follow who actually played, also when the swap is entered after the set has started.
import { beforeEach, describe, expect, it, vi } from 'vitest';

class FakeStorage {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
}
let b: typeof import('../../src/web/local/backend');
let n = 0;
const key = () => `sw-${++n}-${Math.random().toString(36).slice(2)}`;
const MIN = 60_000;
const call = <T = any>(m: string, p: string, body?: object) => b.handle(m, p, body as never) as Promise<T>;
const cmd = (sid: string, command: object) => call('POST', `/api/sessions/${sid}/commands`, { idempotencyKey: key(), command }) as Promise<any>;
const liveView = (sid: string) => call('GET', `/api/sessions/${sid}/live`);
const tick = (min: number) => vi.setSystemTime(Date.now() + min * MIN);
const ids = (m: any) => m.players.map((p: any) => p.id);
const teamIds = (m: any) => m.teams.map((t: any) => t.map((p: any) => p.id));
const status = (v: any, id: string) => v.players.find((p: any) => p.id === id).status;
const wins = async (season: string, id: string) => (await call<any>('GET', `/api/seasons/${season}/standings`)).rows.find((r: any) => r.playerId === id).wins;

async function league(count: number, courts: number[], v2: boolean) {
  const st = b.emptyState('Swap', 'real');
  const season = b.newSeason(st, 'Season 1', { confirmed: true });
  await b.replaceState(st);
  if (v2) await call('POST', `/api/seasons/${season.id}/rules`, { reason: 'V2 on', settings: { rotationEngine: 'v2' } });
  const players: string[] = [];
  for (let i = 0; i < count; i++) players.push((await call<{ id: string }>('POST', `/api/seasons/${season.id}/players`, { displayName: `Player ${String(i + 1).padStart(2, '0')}` })).id);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
  const { id: session } = await call<{ id: string }>('POST', `/api/seasons/${season.id}/sessions`, { label: 'Monday', localDate: today, startTime: '10:00', endTime: '14:00', courts });
  await cmd(session, { type: 'activate' });
  for (const id of players) await cmd(session, { type: 'checkIn', playerId: id });
  return { season: season.id, session, players };
}
async function reserve(session: string, extra: object = {}, teams?: string[][]) {
  const v = await liveView(session);
  const p = v.recommendations.proposals[0];
  const r = await cmd(session, { type: 'reserve', kind: p.kind, court: p.court, players: p.players, teams: teams ?? p.teams, basisVersion: v.recommendations.basisVersion, ...extra });
  return { p, id: r.matchId as string };
}
const active = async (session: string, id: string) => (await liveView(session)).active.find((m: any) => m.id === id);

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

for (const v2 of [false, true])
  describe(`swapping players at the court (${v2 ? 'V2 rotation on' : 'current rotation'})`, () => {
    it('a waiting player takes a place in a set that has already started; the point follows who played', async () => {
      const { season, session, players } = await league(6, [1], v2);
      const { p, id } = await reserve(session);
      await cmd(session, { type: 'start', matchId: id });
      tick(3);
      const out = p.teams[0][0];
      const inn = players.find((x) => !p.players.includes(x))!;
      const r = await cmd(session, { type: 'swapPlayers', matchId: id, outPlayer: out, inPlayer: inn });
      expect(r.status ?? 'ok').not.toBe('error');
      let v = await liveView(session);
      const m = v.active.find((x: any) => x.id === id);
      expect(ids(m)).toContain(inn);
      expect(ids(m)).not.toContain(out);
      expect(teamIds(m)[0]).toEqual([inn, p.teams[0][1]]);
      expect(status(v, out)).toBe('ready');
      expect(status(v, inn)).toBe('playing');
      expect(v.v2.error).toBeNull();
      tick(20);
      await cmd(session, { type: 'complete', matchId: id, score: { gamesA: 6, gamesB: 3 } });
      expect(await wins(season, inn)).toBe(1);
      expect(await wins(season, out)).toBe(0);
      v = await liveView(session);
      expect(v.v2.players.find((x: any) => x.id === inn).starts).toBe(1);
      expect(v.v2.players.find((x: any) => x.id === out).starts).toBe(0);
    });

    it('two players on two running courts trade places in one step', async () => {
      const { season, session } = await league(8, [1, 2], v2);
      const a = await reserve(session);
      await cmd(session, { type: 'start', matchId: a.id });
      tick(1);
      const c = await reserve(session);
      await cmd(session, { type: 'start', matchId: c.id });
      tick(2);
      const x = a.p.teams[1][0];
      const y = c.p.teams[0][1];
      await cmd(session, { type: 'swapPlayers', matchId: a.id, outPlayer: x, inPlayer: y, reason: 'Went to the wrong court' });
      const ma = await active(session, a.id);
      const mc = await active(session, c.id);
      expect(teamIds(ma)[1][0]).toBe(y);
      expect(teamIds(mc)[0][1]).toBe(x);
      expect(new Set([...ids(ma), ...ids(mc)]).size).toBe(8);
      tick(20);
      await cmd(session, { type: 'complete', matchId: a.id, score: { gamesA: 2, gamesB: 6 } }); // team B of court A wins: y
      await cmd(session, { type: 'complete', matchId: c.id, score: { gamesA: 6, gamesB: 4 } }); // team A of court C wins: x
      expect(await wins(season, y)).toBe(1);
      expect(await wins(season, x)).toBe(1);
      expect((await liveView(session)).v2.error).toBeNull();
    });

    it('a player who walked on straight after finishing elsewhere can be recorded, even though the court was reserved while they were still playing', async () => {
      const { season, session, players } = await league(9, [1, 2], v2);
      const first = await reserve(session);
      await cmd(session, { type: 'start', matchId: first.id });
      tick(25);
      const second = await reserve(session); // reserved while the first set is still going
      tick(1);
      await cmd(session, { type: 'complete', matchId: first.id, score: { gamesA: 6, gamesB: 4 } });
      tick(0.5); // inside the 2-minute assignment hold that applies under V2
      await cmd(session, { type: 'start', matchId: second.id });
      tick(2);
      const loser = first.p.teams[1][0]; // lost on the first court, then went on with the second four
      const out = second.p.teams[0][0];
      await cmd(session, { type: 'swapPlayers', matchId: second.id, outPlayer: out, inPlayer: loser });
      const m = await active(session, second.id);
      expect(ids(m)).toContain(loser);
      const v = await liveView(session);
      expect(status(v, out)).toBe('ready');
      expect(v.v2.error).toBeNull();
      tick(20);
      await cmd(session, { type: 'complete', matchId: second.id, score: { gamesA: 6, gamesB: 1 } });
      expect(await wins(season, loser)).toBe(1);
      expect(players).toHaveLength(9);
    });

    it('a swap that cannot have happened is refused and nothing changes', async () => {
      const { session } = await league(8, [1, 2], v2);
      const a = await reserve(session);
      await cmd(session, { type: 'start', matchId: a.id });
      const c = await reserve(session);
      await cmd(session, { type: 'start', matchId: c.id });
      tick(20);
      await cmd(session, { type: 'complete', matchId: a.id, score: { gamesA: 6, gamesB: 3 } });
      await cmd(session, { type: 'complete', matchId: c.id, score: { gamesA: 6, gamesB: 3 } });
      const before = b.exportBackup();
      // both sets ran at the same time, so nobody from one can have played the whole of the other
      await expect(cmd(session, { type: 'swapPlayers', matchId: a.id, outPlayer: a.p.players[0], inPlayer: c.p.players[0] })).rejects.toThrow(/not free|conflicts/);
      expect(b.exportBackup()).toBe(before);
    });

    it('a swap on a reservation that has not started works too, and a resting player cannot be swapped in', async () => {
      const { session, players } = await league(6, [1], v2);
      const { p, id } = await reserve(session);
      const waiting = players.filter((x) => !p.players.includes(x));
      await cmd(session, { type: 'startRest', playerId: waiting[1] }).catch(() => cmd(session, { type: 'rest', playerId: waiting[1] }));
      await cmd(session, { type: 'swapPlayers', matchId: id, outPlayer: p.players[0], inPlayer: waiting[0] });
      expect(ids(await active(session, id))).toContain(waiting[0]);
      if (status(await liveView(session), waiting[1]) === 'resting')
        await expect(cmd(session, { type: 'swapPlayers', matchId: id, outPlayer: p.players[1], inPlayer: waiting[1] })).rejects.toThrow(/not waiting/);
    });

    it('players may choose their own pairs; only partners who just won together need a reason to stay together', async () => {
      const { session } = await league(4, [1], v2);
      const first = await reserve(session);
      await cmd(session, { type: 'start', matchId: first.id });
      tick(20);
      await cmd(session, { type: 'complete', matchId: first.id, score: { gamesA: 6, gamesB: 2 } });
      const [w1, w2] = first.p.teams[0];
      const [l1, l2] = first.p.teams[1];
      const v = await liveView(session);
      const p = v.recommendations.proposals[0];
      // the suggestion itself splits the winners
      expect(p.teams.some((t: string[]) => t.includes(w1) && t.includes(w2))).toBe(false);
      // the other split of the winners is free: no reason asked
      const other = p.teams[0].includes(l1) === p.teams[0].includes(w1) ? [[w1, l2], [w2, l1]] : [[w1, l1], [w2, l2]];
      const base = { type: 'reserve', kind: p.kind, court: p.court, players: p.players, basisVersion: v.recommendations.basisVersion };
      // keeping the winners together (which also keeps the losers together) needs a reason
      await expect(cmd(session, { ...base, teams: [[w1, w2], [l1, l2]] })).rejects.toThrow(/won their last set together/);
      const ok = await cmd(session, { ...base, teams: other });
      const m = await active(session, ok.matchId);
      expect(m.snapshot.summary).toMatch(/Teams adjusted by organizer/);
      await cmd(session, { type: 'cancel', matchId: ok.matchId, reason: 'test' });
      const v2b = await liveView(session);
      const withReason = await cmd(session, { ...base, basisVersion: v2b.recommendations.basisVersion, teams: [[w1, w2], [l1, l2]], teamsReason: 'They asked for a rematch' });
      expect((await active(session, withReason.matchId)).snapshot.summary).toMatch(/Winning pair kept together by organizer: They asked for a rematch/);
    });
  });
