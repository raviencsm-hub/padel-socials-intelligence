import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDb } from '../../src/server/db/client';
import { createAuth, provisionUser } from '../../src/server/auth';
import { Service } from '../../src/server/service';
import { createApp } from '../../src/server/app';
import * as t from '../../src/server/db/schema';
import { DEFAULT_OPERATIONAL_RULES, DEFAULT_SCORING_RULES, MINUTE } from '../../src/domain/types';

export const TEST_URL = process.env.TEST_DATABASE_URL ?? 'postgresql://mmc:mmc_local_dev@localhost:5432/mmc_test';
export const T0 = Date.UTC(2030, 0, 7, 2, 0); // a Monday 10:00 Manila
export const at = (m: number) => T0 + m * MINUTE;

export async function resetDb() {
  if (!/localhost|127\.0\.0\.1/.test(TEST_URL)) throw new Error('Integration tests only run against a local database');
  const c = new pg.Client({ connectionString: TEST_URL });
  await c.connect();
  await c.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
  await c.end();
  const { db, pool } = createDb(TEST_URL);
  await migrate(db, { migrationsFolder: './drizzle' });
  await pool.end();
}

export async function makeWorld(opts: { players?: number; sessions?: number } = {}) {
  const { db, pool } = createDb(TEST_URL);
  const clock = { now: at(-30) };
  const svc = new Service(db, () => clock.now);
  const auth = createAuth(db, { secret: 'test-secret-test-secret-test-secret-123', baseURL: 'http://localhost:5173' });
  const app = createApp(svc, auth);
  const leagueId = randomUUID();
  await db.insert(t.leagues).values({ id: leagueId, name: 'Test league', publicToken: `pub-${randomUUID()}` });
  const users: Record<string, string> = {};
  for (const [name, role] of [['org1', 'organizer'], ['org2', 'organizer'], ['viewer', 'viewer']] as const) {
    const email = `${name}-${leagueId.slice(0, 8)}@example.com`;
    const id = await provisionUser(auth, email, 'correct-horse-battery', name);
    await db.insert(t.leagueMembers).values({ leagueId, userId: id, role });
    users[name] = email;
  }
  const seasonId = randomUUID();
  await db.insert(t.seasons).values({ id: seasonId, leagueId, name: 'S', scoringRules: DEFAULT_SCORING_RULES, scoringConfirmedAt: new Date(at(-1000)) });
  await db.insert(t.ruleVersions).values({ seasonId, version: 1, effectiveAt: new Date(0), settings: DEFAULT_OPERATIONAL_RULES, authorId: 'test', reason: 'defaults' });
  const players = Array.from({ length: opts.players ?? 12 }, (_, i) => ({ id: `${leagueId.slice(0, 4)}-p${String(i + 1).padStart(2, '0')}`, leagueId, displayName: `Player ${i + 1}` }));
  await db.insert(t.players).values(players);
  await db.insert(t.seasonPlayers).values(players.map((p) => ({ seasonId, playerId: p.id })));
  const sessions: string[] = [];
  for (let i = 0; i < (opts.sessions ?? 1); i++) {
    const id = randomUUID();
    sessions.push(id);
    await db.insert(t.sessions).values({ id, seasonId, leagueId, label: `Monday ${i + 1}`, localDate: '2030-01-07', timezone: 'Asia/Manila', scheduledStart: new Date(at(0)), scheduledEnd: new Date(at(240)) });
  }
  const cookies: Record<string, string> = {};
  for (const [k, email] of Object.entries(users)) {
    const res = await app.request('/api/auth/sign-in/email', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' }, body: JSON.stringify({ email, password: 'correct-horse-battery' }) });
    if (res.status !== 200) throw new Error(`sign-in failed ${res.status} ${await res.text()}`);
    cookies[k] = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  }
  const call = async (who: string | null, method: string, path: string, body?: unknown) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' };
    if (who) headers.Cookie = cookies[who];
    const res = await app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
    return { status: res.status, body: json };
  };
  const cmd = (sessionId: string, command: Record<string, unknown>, key: string = randomUUID(), who = 'org1') => call(who, 'POST', `/api/sessions/${sessionId}/commands`, { idempotencyKey: key, command });
  const live = async (sessionId: string, who = 'org1') => (await call(who, 'GET', `/api/sessions/${sessionId}/live`)).body;
  const ok = async (sessionId: string, command: Record<string, unknown>) => {
    const r = await cmd(sessionId, command);
    if (r.status !== 200) throw new Error(`${command.type} failed: ${JSON.stringify(r.body)}`);
    return r.body;
  };
  /** Configure courts, activate, check players in. */
  const goLive = async (sessionId: string, courts: [number, number][][] = [[[0, 240]], [[0, 240]], [[0, 240]]], ps = players.map((p) => p.id)) => {
    clock.now = at(-30);
    await ok(sessionId, { type: 'configure', scheduledStart: at(0), scheduledEnd: at(240), boundaryPolicy: 'interrupt', boundaryPolicyConfirmed: true });
    for (let i = 0; i < courts.length; i++) if (courts[i].length) await ok(sessionId, { type: 'setWindows', court: i + 1, windows: courts[i].map(([a, b]) => ({ start: at(a), end: at(b), status: 'confirmed', purpose: 'league' })) });
    clock.now = at(0);
    await ok(sessionId, { type: 'activate' });
    for (const p of ps) await ok(sessionId, { type: 'checkIn', playerId: p });
  };
  const reserveTop = async (sessionId: string, court?: number, key?: string, who = 'org1') => {
    const v = await live(sessionId, who);
    const p = v.recommendations.proposals.find((x: any) => court === undefined || x.court === court);
    if (!p) throw new Error('no proposal ' + JSON.stringify(v.recommendations));
    return cmd(sessionId, { type: 'reserve', kind: p.kind, court: p.court, players: p.players, teams: p.teams, basisVersion: v.recommendations.basisVersion }, key, who);
  };
  return { db, pool, svc, app, auth, clock, leagueId, seasonId, sessions, players, call, cmd, live, ok, goLive, reserveTop };
}
export type World = Awaited<ReturnType<typeof makeWorld>>;
