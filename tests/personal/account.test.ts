// Account backup tests against an in-memory stand-in for Supabase (GoTrue + PostgREST)
// that enforces the same rule as the real row-level security: a token only reaches its own rows.
import { beforeEach, describe, expect, it, vi } from 'vitest';

class FakeStorage {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
}

class FakeSupabase {
  users = new Map<string, { id: string; password: string; confirmed: boolean }>();
  tokens = new Map<string, string>(); // access/refresh token -> uid
  rows = new Map<string, { user_id: string; data: unknown; summary: string | null; device: string; updated_at: string }>();
  versions: { id: number; user_id: string; saved_at: string; summary: string | null; data: unknown }[] = [];
  tableMissing = false;
  down = false;
  calls: string[] = [];
  n = 0;
  addUser(email: string, password: string, confirmed = true) {
    this.users.set(email, { id: `uid-${this.users.size + 1}`, password, confirmed });
  }
  session(email: string) {
    const u = this.users.get(email)!;
    const access = `acc-${++this.n}`;
    const refresh = `ref-${this.n}`;
    this.tokens.set(access, u.id);
    this.tokens.set(refresh, u.id);
    return { access_token: access, refresh_token: refresh, expires_in: 3600, user: { id: u.id, email } };
  }
  json(status: number, body: unknown) {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  }
  fetch = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    if (this.down) throw new TypeError('network down');
    const url = new URL(String(input));
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(String(init.body)) : {};
    const auth = (init.headers as Record<string, string>)?.Authorization?.replace('Bearer ', '');
    this.calls.push(`${method} ${url.pathname}`);
    const q = url.searchParams;
    if (url.pathname === '/auth/v1/token') {
      if (q.get('grant_type') === 'password') {
        const u = this.users.get(body.email);
        if (!u || u.password !== body.password) return this.json(400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
        if (!u.confirmed) return this.json(400, { error_code: 'email_not_confirmed', msg: 'Email not confirmed' });
        return this.json(200, this.session(body.email));
      }
      const uid = this.tokens.get(body.refresh_token);
      if (!uid) return this.json(400, { error_code: 'invalid_grant' });
      const email = [...this.users].find(([, u]) => u.id === uid)![0];
      return this.json(200, this.session(email));
    }
    if (url.pathname === '/auth/v1/signup') {
      if (this.users.has(body.email)) return this.json(422, { error_code: 'user_already_exists', msg: 'User already registered' });
      this.addUser(body.email, body.password, false);
      return this.json(200, { id: 'pending', email: body.email }); // confirmation required: no access_token
    }
    if (url.pathname === '/auth/v1/verify') {
      const u = this.users.get(body.email);
      if (!u || body.token !== '123456') return this.json(403, { error_code: 'otp_expired', msg: 'Token has expired or is invalid' });
      u.confirmed = true;
      return this.json(200, this.session(body.email));
    }
    if (url.pathname === '/auth/v1/logout') return this.json(204, {});
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').pop()!;
      if (this.tableMissing) return this.json(404, { message: 'relation does not exist' });
      const uid = auth ? this.tokens.get(auth) : undefined;
      if (!uid || !auth!.startsWith('acc-')) return this.json(401, { message: 'JWT expired' });
      const filterUid = q.get('user_id')?.replace('eq.', '');
      if (table === 'mmc_backups') {
        const own = this.rows.get(uid); // RLS: only the caller's row is ever visible
        const visible = own && (!filterUid || filterUid === uid) ? own : undefined;
        if (method === 'GET') return this.json(200, visible ? [visible] : []);
        if (method === 'POST') {
          if (body.user_id !== uid) return this.json(403, { message: 'new row violates row-level security policy' });
          this.touch(uid, body);
          return this.json(201, {});
        }
        if (method === 'PATCH') {
          const device = q.get('device')?.replace('eq.', '');
          if (!visible || visible.device !== decodeURIComponent(device ?? '')) return this.json(200, []);
          this.touch(uid, { ...visible, ...body });
          return this.json(200, [{ user_id: uid }]);
        }
        if (method === 'DELETE') {
          if (visible) this.rows.delete(uid);
          return this.json(204, {});
        }
      }
      if (table === 'mmc_backup_versions') {
        const mine = this.versions.filter((v) => v.user_id === uid).sort((a, b) => b.saved_at.localeCompare(a.saved_at));
        if (method === 'DELETE') {
          this.versions = this.versions.filter((v) => v.user_id !== uid);
          return this.json(204, {});
        }
        const id = q.get('id')?.replace('eq.', '');
        return this.json(200, id ? mine.filter((v) => String(v.id) === id) : mine.slice(0, Number(q.get('limit') ?? 10)));
      }
    }
    return this.json(404, { message: 'not found' });
  };
  touch(uid: string, body: { data: unknown; summary: string | null; device: string }) {
    const now = new Date().toISOString();
    this.rows.set(uid, { user_id: uid, data: body.data, summary: body.summary ?? null, device: body.device, updated_at: now });
    this.versions.push({ id: this.versions.length + 1, user_id: uid, saved_at: now, summary: body.summary ?? null, data: body.data });
  }
}

type Account = typeof import('../../src/web/local/account');
type Backend = typeof import('../../src/web/local/backend');
let supa: FakeSupabase;

/** A separate "device": its own storage and its own module instances. */
async function device() {
  const storage = new FakeStorage();
  (globalThis as any).localStorage = storage;
  vi.resetModules();
  const a: Account = await import('../../src/web/local/account');
  a.net.fetch = supa.fetch as never;
  a.net.url = 'https://fake.supabase.test';
  a.net.key = 'publishable';
  const b: Backend = await import('../../src/web/local/backend');
  await b.initLocal();
  const use = () => ((globalThis as any).localStorage = storage);
  return { a, b, storage, use };
}
async function leagueWithPlayers(b: Backend, names: string[]) {
  const st = b.emptyState('Crew', 'real');
  const season = b.newSeason(st, 'Season 1');
  await b.replaceState(st);
  for (const displayName of names) await b.handle('POST', `/api/seasons/${season.id}/players`, { displayName });
  return season.id;
}
const roster = async (b: Backend, seasonId: string) => ((await b.handle('GET', `/api/seasons/${seasonId}`)) as any).roster.map((p: any) => p.name).sort();

beforeEach(() => {
  vi.useRealTimers();
  supa = new FakeSupabase();
  supa.addUser('me@example.com', 'correct horse');
  supa.addUser('other@example.com', 'another pass');
});

describe('account backup (Supabase)', () => {
  it('rejects a wrong password and explains unconfirmed/new accounts', async () => {
    const d = await device();
    expect(await d.a.connect('me@example.com', 'nope')).toEqual({ ok: false, error: 'wrong' });
    expect(await d.a.connect('new@example.com', 'long password', { create: true })).toEqual({ ok: false, error: 'verify' });
    expect(await d.a.verifySignup('new@example.com', '000000')).toMatchObject({ ok: false, error: 'code' });
    expect(await d.a.verifySignup('new@example.com', '123 456')).toMatchObject({ ok: true, existing: null });
    expect(await d.a.connect('me@example.com', 'correct horse', { create: true })).toEqual({ ok: false, error: 'exists' });
  });

  it('signing in backs the league up, and later changes follow after a short pause', async () => {
    const d = await device();
    const season = await leagueWithPlayers(d.b, ['Ana', 'Ben']);
    const r = await d.a.connect('me@example.com', 'correct horse');
    if (!r.ok) throw new Error('sign-in failed');
    expect(r.existing).toBeNull();
    await d.a.start(r.session, { saveNow: true });
    expect((supa.rows.get('uid-1')!.data as any).players).toHaveLength(2);
    expect(supa.rows.get('uid-1')!.summary).toMatch(/Crew · 2 players/);
    expect(d.a.status()).toMatchObject({ on: true, waiting: false, error: null });
    vi.useFakeTimers();
    await d.b.handle('POST', `/api/seasons/${season}/players`, { displayName: 'Cy' });
    expect(d.a.status()).toMatchObject({ waiting: true });
    expect((supa.rows.get('uid-1')!.data as any).players).toHaveLength(2); // not yet: debounced
    await vi.advanceTimersByTimeAsync(3500);
    vi.useRealTimers();
    await vi.waitFor(() => expect((supa.rows.get('uid-1')!.data as any).players).toHaveLength(3));
    expect(d.a.status()).toMatchObject({ waiting: false });
  });

  it('a new device restores the league from the account', async () => {
    const d1 = await device();
    const season = await leagueWithPlayers(d1.b, ['Ana', 'Ben', 'Cy']);
    const r1 = await d1.a.connect('me@example.com', 'correct horse');
    if (!r1.ok) throw new Error('x');
    await d1.a.start(r1.session, { saveNow: true });

    const d2 = await device(); // empty phone
    const r2 = await d2.a.connect('me@example.com', 'correct horse');
    if (!r2.ok || !r2.existing) throw new Error('expected a copy in the account');
    expect(r2.existing.summary).toMatch(/3 players/);
    await d2.a.start(r2.session, { saveNow: false });
    await d2.b.restoreFromAccount(r2.existing.data);
    expect(await roster(d2.b, season)).toEqual(['Ana', 'Ben', 'Cy']);
  });

  it('only one device saves: the old device pauses instead of overwriting newer data', async () => {
    const d1 = await device();
    const season = await leagueWithPlayers(d1.b, ['Ana']);
    const r1 = await d1.a.connect('me@example.com', 'correct horse');
    if (!r1.ok) throw new Error('x');
    await d1.a.start(r1.session, { saveNow: true });

    const d2 = await device();
    const r2 = await d2.a.connect('me@example.com', 'correct horse');
    if (!r2.ok || !r2.existing) throw new Error('x');
    await d2.a.start(r2.session, { saveNow: false });
    await d2.b.restoreFromAccount(r2.existing.data); // device 2 takes over
    await d2.b.handle('POST', `/api/seasons/${season}/players`, { displayName: 'Added on phone 2' });
    await d2.a.save();
    expect((supa.rows.get('uid-1')!.data as any).players).toHaveLength(2);

    d1.use(); // back on the old device, which still has only Ana
    await d1.b.handle('POST', `/api/seasons/${season}/players`, { displayName: 'Stale edit on phone 1' });
    await d1.a.save();
    expect(d1.a.status()).toMatchObject({ error: 'other' });
    const saved = (supa.rows.get('uid-1')!.data as any).players.map((p: any) => p.displayName);
    expect(saved).toContain('Added on phone 2');
    expect(saved).not.toContain('Stale edit on phone 1');
    await d1.a.save(); // stays paused until the organizer chooses
    expect((supa.rows.get('uid-1')!.data as any).players).toHaveLength(2);
    await d1.a.save({ take: true }); // "Use this device from now on"
    expect(d1.a.status()).toMatchObject({ error: null });
    expect((supa.rows.get('uid-1')!.data as any).players.map((p: any) => p.displayName)).toContain('Stale edit on phone 1');
  });

  it('one account never sees another account’s league', async () => {
    const d1 = await device();
    await leagueWithPlayers(d1.b, ['Private player']);
    const r1 = await d1.a.connect('me@example.com', 'correct horse');
    if (!r1.ok) throw new Error('x');
    await d1.a.start(r1.session, { saveNow: true });
    const d2 = await device();
    const r2 = await d2.a.connect('other@example.com', 'another pass');
    expect(r2).toMatchObject({ ok: true, existing: null });
  });

  it('explains a missing table, survives being offline, and renews an expired sign-in', async () => {
    const d = await device();
    const season = await leagueWithPlayers(d.b, ['Ana']);
    supa.tableMissing = true;
    expect(await d.a.connect('me@example.com', 'correct horse')).toEqual({ ok: false, error: 'setup' });
    supa.tableMissing = false;
    const r = await d.a.connect('me@example.com', 'correct horse');
    if (!r.ok) throw new Error('x');
    await d.a.start(r.session, { saveNow: true });
    supa.down = true;
    await d.b.handle('POST', `/api/seasons/${season}/players`, { displayName: 'While offline' });
    await d.a.save();
    expect(d.a.status()).toMatchObject({ error: 'offline', waiting: true });
    expect(await roster(d.b, season)).toContain('While offline'); // still safe on the device
    supa.down = false;
    // expire the access token: the next save must refresh first
    const saved = JSON.parse(d.storage.getItem('mmc-league-account-v1')!);
    saved.exp = Date.now() - 1000;
    d.storage.setItem('mmc-league-account-v1', JSON.stringify(saved));
    d.a.load();
    await d.a.save();
    expect(supa.calls.filter((c) => c === 'POST /auth/v1/token').length).toBeGreaterThanOrEqual(3);
    expect(d.a.status()).toMatchObject({ error: null, waiting: false });
    expect((supa.rows.get('uid-1')!.data as any).players.map((p: any) => p.displayName)).toContain('While offline');
  });

  it('signing out keeps the league on the device and the copy in the account', async () => {
    const d = await device();
    const season = await leagueWithPlayers(d.b, ['Ana']);
    const r = await d.a.connect('me@example.com', 'correct horse');
    if (!r.ok) throw new Error('x');
    await d.a.start(r.session, { saveNow: true });
    d.a.signOut();
    expect(d.a.status()).toEqual({ on: false });
    expect(await roster(d.b, season)).toEqual(['Ana']);
    expect(supa.rows.has('uid-1')).toBe(true);
    await d.b.handle('POST', `/api/seasons/${season}/players`, { displayName: 'After sign-out' });
    expect((supa.rows.get('uid-1')!.data as any).players).toHaveLength(1); // no more uploads
  });
});
