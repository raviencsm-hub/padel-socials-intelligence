// Milestone 04: the V2 competition engine inside the app (docs/05 COMP-002, docs/11.9, docs/15, docs/16).
import { beforeEach, describe, expect, it, vi } from 'vitest';

class FakeStorage {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
}
let b: typeof import('../../src/web/local/backend');
let n = 0;
const key = () => `comp-${++n}-${Math.random().toString(36).slice(2)}`;
const MIN = 60_000;
async function fresh() {
  vi.resetModules();
  b = await import('../../src/web/local/backend');
  await b.initLocal();
}
const call = <T = any>(m: string, p: string, body?: object) => b.handle(m, p, body as never) as Promise<T>;
const cmd = (sid: string, command: object) => call('POST', `/api/sessions/${sid}/commands`, { idempotencyKey: key(), command }) as Promise<any>;
const tick = (min: number) => vi.setSystemTime(Date.now() + min * MIN);
const standings = (season: string) => call('GET', `/api/seasons/${season}/standings`);

async function seasonWith(count: number) {
  const st = b.emptyState('Competition', 'real');
  const season = b.newSeason(st, 'Season 1', { confirmed: true });
  await b.replaceState(st);
  const ids: string[] = [];
  for (let i = 0; i < count; i++) ids.push((await call<{ id: string }>('POST', `/api/seasons/${season.id}/players`, { displayName: `P${i + 1}` })).id);
  return { season: season.id, ids };
}
async function session(season: string, ids: string[], label: string) {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
  const { id } = await call<{ id: string }>('POST', `/api/seasons/${season}/sessions`, { label, localDate: day, startTime: '00:00', endTime: '23:59', courts: [1] });
  await cmd(id, { type: 'activate' });
  for (const p of ids) await cmd(id, { type: 'checkIn', playerId: p });
  return id;
}
/** Play one set on court 1 with exactly these teams and score (organizer override keeps the test in control). */
async function play(sid: string, a: string[], bTeam: string[], gamesA: number, gamesB: number) {
  const v = await call('GET', `/api/sessions/${sid}/live`);
  const r = await cmd(sid, { type: 'reserve', kind: 'ranked', court: 1, players: [...a, ...bTeam], teams: [a, bTeam], basisVersion: v.recommendations.basisVersion, override: { reason: 'Test line-up' } });
  await cmd(sid, { type: 'start', matchId: r.matchId });
  tick(30);
  await cmd(sid, { type: 'complete', matchId: r.matchId, score: { gamesA, gamesB } });
  return r.matchId as string;
}
const board = (rows: any[]) => rows.map((r) => `${r.rank}:${r.name}:${r.points}`).join(' ');

beforeEach(async () => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  (globalThis as any).localStorage = new FakeStorage();
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${day}T08:00:00+08:00`));
  await fresh();
});

describe('competition boards in the app', () => {
  it('one point per victory, tie order by win rate then game difference, shared places', async () => {
    const { season, ids } = await seasonWith(6);
    const [p1, p2, p3, p4, p5, p6] = ids;
    const s1 = await session(season, ids, 'Monday 1');
    await play(s1, [p1, p2], [p3, p4], 6, 0); // P1, P2: 1 win, +6
    await play(s1, [p5, p6], [p3, p4], 6, 4); // P5, P6: 1 win, +2
    await play(s1, [p1, p5], [p2, p6], 6, 3); // P1 2 wins; P5 2 wins
    const st = await standings(season);
    const sess = st.competition.sessions[0];
    // P1: 2 wins of 2, diff (+6 +3)/2 = 4.5 ; P5: 2 of 2, diff (+2 +3)/2 = 2.5 ; P2: 1 of 2, diff (+6 -3)/2 ; P6: 1 of 2, diff (+2 -3)/2 ; P3, P4: 0 of 2
    expect(board(sess.rows)).toBe('1:P1:2 2:P5:2 3:P2:1 4:P6:1 5:P3:0 5:P4:0');
    expect(sess.champions).toEqual(['P1']);
    expect(sess.rows[0].winRate).toEqual([1, 1]);
    expect(sess.rows[0].avgDifferential).toEqual([9, 2]);
    expect(sess.rows.reduce((a: number, r: any) => a + r.points, 0)).toBe(6); // two winners per set, three sets
    expect(st.rows.map((r: any) => r.rank)).toEqual([1, 2, 3, 4, 5, 5]); // the season table uses the same order
    expect(st.reconciliation).toMatchObject({ totalWins: 6, validatedResults: 3, ok: true });
  });

  it('every session starts from zero and has its own champion; the season adds them up', async () => {
    const { season, ids } = await seasonWith(4);
    const [p1, p2, p3, p4] = ids;
    const s1 = await session(season, ids, 'Monday 1');
    await play(s1, [p1, p2], [p3, p4], 6, 2);
    await cmd(s1, { type: 'close', reason: 'Finished' });
    vi.setSystemTime(Date.now() + 7 * 24 * 60 * MIN);
    const s2 = await session(season, ids, 'Monday 2');
    let st = await standings(season);
    expect(st.competition.sessions[1].rows).toEqual([]); // nothing carried into the new session
    await play(s2, [p3, p4], [p1, p2], 6, 1);
    await play(s2, [p3, p1], [p4, p2], 6, 4);
    st = await standings(season);
    expect(st.competition.sessions[0].champions).toEqual(['P1', 'P2']);
    expect(st.competition.sessions[1].champions).toEqual(['P3']);
    expect(st.competition.sessions[1].final).toBe(false);
    expect(board(st.competition.season.rows)).toMatch(/^1:P3:2 /);
    expect(st.competition.season.rows.find((r: any) => r.name === 'P1').points).toBe(2);
    expect(st.competition.month.rows).toHaveLength(4);
  });

  it('standings are published when a session closes, not before; a later correction adds a revision and keeps the original', async () => {
    const { season, ids } = await seasonWith(4);
    const [p1, p2, p3, p4] = ids;
    const s1 = await session(season, ids, 'Monday 1');
    const m = await play(s1, [p1, p2], [p3, p4], 6, 4);
    expect((await standings(season)).publications).toEqual([]);
    await cmd(s1, { type: 'close', reason: 'Finished' });
    let st = await standings(season);
    expect(st.publications).toHaveLength(1);
    expect(st.publications[0]).toMatchObject({ version: 1, status: 'published', champions: ['P1', 'P2'], supersedes: null });
    // the score was entered the wrong way round: corrected after the close
    await cmd(s1, { type: 'reopen', reason: 'Score correction' });
    await cmd(s1, { type: 'correctResult', matchId: m, score: { gamesA: 4, gamesB: 6 }, reason: 'Entered for the wrong team' });
    expect((await standings(season)).publications).toHaveLength(1); // nothing new is published while it is open for correction
    await cmd(s1, { type: 'close', reason: 'Correction complete' });
    st = await standings(season);
    expect(st.publications).toHaveLength(2);
    expect(st.publications[1]).toMatchObject({ version: 2, status: 'revised', champions: ['P3', 'P4'], supersedes: 1 });
    expect(st.publications[0].champions).toEqual(['P1', 'P2']); // the original publication is unchanged
    expect(st.publications[0].rows.find((r: any) => r.name === 'P1').points).toBe(1);
    expect(st.competition.sessions[0].champions).toEqual(['P3', 'P4']); // one point moved each way, no duplicate
    expect(st.reconciliation).toMatchObject({ totalWins: 2, validatedResults: 1, ok: true });
    // reopening and closing again without changing the board publishes nothing new
    await cmd(s1, { type: 'reopen', reason: 'Checked again' });
    await cmd(s1, { type: 'close', reason: 'No change' });
    expect((await standings(season)).publications).toHaveLength(2);
  });

  it('published standings survive a restart and travel in the backup', async () => {
    const { season, ids } = await seasonWith(4);
    const s1 = await session(season, ids, 'Monday 1');
    await play(s1, [ids[0], ids[1]], [ids[2], ids[3]], 7, 5);
    await cmd(s1, { type: 'close', reason: 'Finished' });
    const before = (await standings(season)).publications;
    expect(JSON.parse(b.exportBackup()).publications).toHaveLength(1);
    await fresh();
    expect((await standings(season)).publications).toEqual(before);
  });

  it('the win-rate board shows nobody until someone qualifies, and never decides the champion', async () => {
    const { season, ids } = await seasonWith(4);
    const s1 = await session(season, ids, 'Monday 1');
    await play(s1, [ids[0], ids[1]], [ids[2], ids[3]], 6, 2);
    const st = await standings(season);
    expect(st.competition.performance).toMatchObject({ minSets: 12, minSessions: 3, rows: [], champions: [] });
    expect(st.competition.oppositionTieBreak).toMatch(/not available/);
  });

  it('an interrupted set and a voided result give no point', async () => {
    const { season, ids } = await seasonWith(4);
    const s1 = await session(season, ids, 'Monday 1');
    const m = await play(s1, [ids[0], ids[1]], [ids[2], ids[3]], 6, 2);
    await cmd(s1, { type: 'voidResult', matchId: m, reason: 'Played with the wrong ball count' });
    const st = await standings(season);
    expect(st.competition.sessions[0].rows).toEqual([]);
    expect(st.rows.every((r: any) => r.rank === null)).toBe(true);
  });

  it('no rating of any kind is part of the competition data', async () => {
    const { season, ids } = await seasonWith(4);
    const s1 = await session(season, ids, 'Monday 1');
    await play(s1, [ids[0], ids[1]], [ids[2], ids[3]], 6, 2);
    const st = await standings(season);
    expect(st.competition.sessions[0].rows.every((r: any) => r.opposition === null && r.tieBreakSkipped !== undefined)).toBe(true);
    expect(/"(level|rating|acr|elo)"/i.test(JSON.stringify(st))).toBe(false);
  });
});
