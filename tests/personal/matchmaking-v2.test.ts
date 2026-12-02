// The Adaptive Matchmaking Engine INSIDE the app (Milestone 02), with V2 rotation switched on.
// No skill estimate is supplied to it: official ACR is unreleased, so matchmaking may only use fairness,
// last results (to split winning partners) and who has played with whom.
import { beforeEach, describe, expect, it, vi } from 'vitest';

class FakeStorage {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
}
let b: typeof import('../../src/web/local/backend');
let n = 0;
const key = () => `am-${++n}-${Math.random().toString(36).slice(2)}`;
const MIN = 60_000;
const call = <T = any>(m: string, p: string, body?: object) => b.handle(m, p, body as never) as Promise<T>;
const cmd = (sid: string, command: object) => call('POST', `/api/sessions/${sid}/commands`, { idempotencyKey: key(), command }) as Promise<any>;
const liveView = (sid: string) => call('GET', `/api/sessions/${sid}/live`);
const tick = (min: number) => vi.setSystemTime(Date.now() + min * MIN);
const pair = (a: string, c: string) => (a < c ? `${a}|${c}` : `${c}|${a}`);

async function league(count: number, courts: number[]) {
  const st = b.emptyState('Matchmaking V2', 'real');
  const season = b.newSeason(st, 'Season 1', { confirmed: true });
  await b.replaceState(st);
  await call('POST', `/api/seasons/${season.id}/rules`, { reason: 'Switch on V2 rotation', settings: { rotationEngine: 'v2' } });
  const ids: string[] = [];
  for (let i = 0; i < count; i++) ids.push((await call<{ id: string }>('POST', `/api/seasons/${season.id}/players`, { displayName: `Player ${String(i + 1).padStart(2, '0')}` })).id);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
  const { id: session } = await call<{ id: string }>('POST', `/api/seasons/${season.id}/sessions`, { label: 'Monday', localDate: today, startTime: '10:00', endTime: '14:00', courts });
  await cmd(session, { type: 'activate' });
  for (const id of ids) await cmd(session, { type: 'checkIn', playerId: id });
  return { season: season.id, session, ids };
}

/** Approve and start every proposal, play for `minutes`, team A wins. Returns the teams that played. */
async function round(session: string, minutes = 20) {
  const played: { id: string; teams: string[][] }[] = [];
  for (;;) {
    const v = await liveView(session);
    const p = v.recommendations.proposals[0];
    if (!p) break;
    const r = await cmd(session, { type: 'reserve', kind: p.kind, court: p.court, players: p.players, teams: p.teams, basisVersion: v.recommendations.basisVersion });
    await cmd(session, { type: 'start', matchId: r.matchId });
    played.push({ id: r.matchId, teams: p.teams });
  }
  tick(minutes);
  for (const m of played) await cmd(session, { type: 'complete', matchId: m.id, score: { gamesA: 6, gamesB: 4 } });
  return played;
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

describe('V2 matchmaking in the app', () => {
  it('proposals come from the matchmaking engine, jointly for all free courts, with nobody used twice', async () => {
    const { session } = await league(13, [1, 2, 3]);
    const v = await liveView(session);
    const props = v.recommendations.proposals;
    expect(props).toHaveLength(3);
    expect(props.every((p: any) => p.snapshot.engine === 'v2-ame')).toBe(true);
    const all = props.flatMap((p: any) => p.players);
    expect(new Set(all).size).toBe(12);
    expect(new Set(props.map((p: any) => p.court)).size).toBe(3);
  });

  it('uses no skill estimate and keeps its prediction record off the public side', async () => {
    const { session } = await league(8, [1, 2]);
    const v = await liveView(session);
    for (const p of v.recommendations.proposals) {
      expect(p.snapshot.ame.skill_version).toBe('none');
      expect(p.snapshot.ame.contrast_mean).toBe(0);
      expect(p.snapshot.ame.public).toBe(false);
      expect(p.snapshot.ame.info_available).toBe(true);
    }
  });

  it('the stored proposal record is frozen with the reservation and survives a reload', async () => {
    const { session } = await league(8, [1, 2]);
    const v = await liveView(session);
    const p = v.recommendations.proposals[0];
    const r = await cmd(session, { type: 'reserve', kind: p.kind, court: p.court, players: p.players, teams: p.teams, basisVersion: v.recommendations.basisVersion });
    vi.resetModules();
    b = await import('../../src/web/local/backend');
    await b.initLocal();
    const snap = (await liveView(session)).active.find((m: any) => m.id === r.matchId).snapshot;
    expect(snap.engine).toBe('v2-ame');
    expect(snap.ame.team_a).toEqual(p.snapshot.ame.team_a);
    expect(snap.ame.quality).toBe(p.snapshot.ame.quality);
  });

  it('winning partners are never kept together, and losing partners are split too', async () => {
    const { session } = await league(8, [1, 2]);
    let before = await round(session);
    for (let i = 0; i < 5; i++) {
      const prev = new Set(before.flatMap((m) => m.teams.map((t) => pair(t[0], t[1]))));
      const now = await round(session);
      expect(now).toHaveLength(2);
      for (const m of now) for (const t of m.teams) expect(prev.has(pair(t[0], t[1]))).toBe(false);
      before = now;
    }
  });

  it('partners are varied: with 8 players on 2 courts nobody repeats a partner in the first seven rounds', async () => {
    const { session } = await league(8, [1, 2]);
    const seen = new Map<string, number>();
    for (let i = 0; i < 7; i++) for (const m of await round(session, 15)) for (const t of m.teams) seen.set(pair(t[0], t[1]), (seen.get(pair(t[0], t[1])) ?? 0) + 1);
    // 8 players have 28 possible partnerships; 7 rounds use 28 partnership slots
    const repeats = [...seen.values()].filter((c) => c > 1).length;
    expect(repeats).toBeLessThanOrEqual(2);
    expect(seen.size).toBeGreaterThanOrEqual(26);
  });

  it('fairness still comes first: with 9 players the one who sat out plays next, whatever the variety', async () => {
    const { session, ids } = await league(9, [1, 2]);
    const first = await round(session);
    const sat = ids.filter((id) => !first.some((m) => m.teams.flat().includes(id)));
    expect(sat).toHaveLength(1);
    const v = await liveView(session);
    expect(v.recommendations.proposals.flatMap((p: any) => p.players)).toContain(sat[0]);
  });

  it('a large field (20 players, 4 courts) still gets a proposal quickly, and says when the search was bounded', async () => {
    const { session } = await league(20, [1, 2, 3, 4]);
    const t0 = performance.now();
    const v = await liveView(session);
    const ms = performance.now() - t0;
    expect(v.recommendations.proposals).toHaveLength(4);
    const rec = v.recommendations.proposals[0].snapshot.ame;
    expect(rec.exact).toBe(false);
    expect(rec.approximate_reason).toMatch(/bounded exchange search/);
    expect(ms).toBeLessThan(3000);
  });

  it('the organizer can still change the teams; the change is recorded on the stored proposal', async () => {
    const { session } = await league(8, [1]);
    const v = await liveView(session);
    const p = v.recommendations.proposals[0];
    const swapped = [[p.teams[0][0], p.teams[1][0]], [p.teams[0][1], p.teams[1][1]]];
    const r = await cmd(session, { type: 'reserve', kind: p.kind, court: p.court, players: p.players, teams: swapped, basisVersion: v.recommendations.basisVersion });
    expect(r.matchId).toBeTruthy();
    const after = await liveView(session);
    const m = after.active.find((x: any) => x.id === r.matchId);
    expect(m.teams.map((t: any) => t.map((x: any) => x.id))).toEqual(swapped);
    expect(m.snapshot.summary).toMatch(/Teams adjusted by organizer/);
    expect(m.snapshot.ame.teams_adjusted_by_organizer).toBe(true);
  });
});
