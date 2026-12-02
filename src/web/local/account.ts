// Optional account backup for the personal app (Supabase). Sign in with email and
// password; after every change the whole league is saved to your account so a new
// phone gets it back. One-way on purpose: this device is where you edit, the account
// holds the copy. Only one device saves at a time: signing in elsewhere and choosing
// "use this device" takes over, and the other device pauses (error 'other') instead
// of overwriting newer data. Plain fetch: auth is GoTrue (/auth/v1), rows are PostgREST.
//
// The project URL and publishable key are public by design; row-level security
// (supabase/mmc-setup.sql) keeps each account's copy private.

import { SUPABASE_KEY, SUPABASE_URL } from './config';

export type AccountError = 'busy' | 'exists' | 'unconfirmed' | 'weak' | 'code' | 'wrong' | 'email' | 'server' | 'offline' | 'verify' | 'signedout' | 'access' | 'setup' | 'other' | 'empty';

interface Session {
  email: string;
  uid: string;
  access: string;
  refresh: string;
  exp: number;
}
interface State extends Session {
  device: string;
  rev: number;
  savedRev: number;
  lastOk: number;
  lastTry?: number;
  error: AccountError | null;
}
export interface Copy {
  data: unknown;
  summary: string | null;
  updatedAt: number;
}

const KEY = 'mmc-league-account-v1';
const TABLE = 'mmc_backups';
const VERSIONS = 'mmc_backup_versions';
const WAIT = 3000; // one save a few seconds after the last change

// Swappable for tests.
export const net = { fetch: (...a: Parameters<typeof fetch>) => globalThis.fetch(...a), url: SUPABASE_URL, key: SUPABASE_KEY };
let snapshot: () => { data: unknown; summary: string } | null = () => null;
export const configure = (opts: { snapshot: typeof snapshot }) => {
  snapshot = opts.snapshot;
};

let state: State | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let running = false;
let again = false;
const listeners = new Set<() => void>();
export const onStatus = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const emit = () => listeners.forEach((fn) => { try { fn(); } catch { /* listener error */ } });

const ls = () => (globalThis as { localStorage?: Storage }).localStorage;
function persist() {
  try {
    if (state) ls()?.setItem(KEY, JSON.stringify(state));
    else ls()?.removeItem(KEY);
  } catch {
    /* storage unavailable */
  }
}
export function load() {
  try {
    const raw = ls()?.getItem(KEY);
    state = raw ? (JSON.parse(raw) as State) : null;
  } catch {
    state = null;
  }
  return state;
}

export const available = () => !!(net.url && net.key);
export const signedIn = () => !!(available() && state?.uid && state?.refresh);
export function status() {
  if (!signedIn() || !state) return { on: false as const };
  return { on: true as const, email: state.email, waiting: state.rev !== state.savedRev, lastOk: state.lastOk, error: state.error };
}

function call(path: string, o: { method?: string; body?: unknown; token?: string; prefer?: string } = {}) {
  return net.fetch(net.url.replace(/\/+$/, '') + path, {
    method: o.method ?? 'GET',
    cache: 'no-store',
    headers: { apikey: net.key, ...(o.token ? { Authorization: `Bearer ${o.token}` } : {}), ...(o.body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(o.prefer ? { Prefer: o.prefer } : {}) },
    body: o.body !== undefined ? JSON.stringify(o.body) : undefined,
  });
}
const text = async (r: Response) => {
  try {
    const j = await r.json();
    return [j.error_code, j.msg, j.error_description, j.message, j.error].filter(Boolean).join(' ');
  } catch {
    return '';
  }
};
const adopt = (s: { user?: { email?: string; id?: string }; access_token: string; refresh_token: string; expires_at?: number; expires_in?: number }): Session => ({
  email: s.user?.email ?? '',
  uid: s.user?.id ?? '',
  access: s.access_token,
  refresh: s.refresh_token,
  exp: s.expires_at ? s.expires_at * 1000 : Date.now() + (s.expires_in || 3600) * 1000,
});

export function authError(status: number, t = ''): AccountError {
  if (status === 429 || /rate|too many/i.test(t)) return 'busy';
  if (/already (been )?registered|user_already_exists|email_exists/i.test(t)) return 'exists';
  if (/not confirmed|email_not_confirmed/i.test(t)) return 'unconfirmed';
  if (/weak|password should|at least/i.test(t)) return 'weak';
  if (/otp|token has expired|invalid.*token|expired/i.test(t)) return 'code';
  if (/invalid login|invalid_credentials|invalid_grant/i.test(t) || status === 400) return 'wrong';
  if (/email.*invalid|validate email|email_address_invalid/i.test(t)) return 'email';
  return 'server';
}
// 401: the sign-in ran out. 404: the table is missing (mmc-setup.sql has not been run yet).
const rowError = (s: number): AccountError => (s === 401 ? 'signedout' : s === 403 ? 'access' : s === 404 ? 'setup' : 'server');
const asError = (e: unknown, known: AccountError[]): AccountError => (known.includes((e as Error).message as AccountError) ? ((e as Error).message as AccountError) : 'offline');

async function token(): Promise<string> {
  if (!state) throw new Error('signedout');
  if (Date.now() < state.exp - 60_000) return state.access;
  const r = await call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: state.refresh } });
  if (!r.ok) throw new Error(r.status === 400 || r.status === 401 ? 'signedout' : 'server');
  Object.assign(state, adopt(await r.json()));
  persist();
  return state.access;
}

async function latest(uid: string, t: string): Promise<Copy | null> {
  const r = await call(`/rest/v1/${TABLE}?select=data,summary,updated_at&user_id=eq.${uid}`, { token: t });
  if (!r.ok) throw new Error(rowError(r.status));
  const [row] = (await r.json()) as { data: unknown; summary: string | null; updated_at: string }[];
  return row ? { data: row.data, summary: row.summary, updatedAt: Date.parse(row.updated_at) } : null;
}

export type ConnectResult = { ok: true; session: Session; existing: Copy | null } | { ok: false; error: AccountError };

async function opened(session: Session): Promise<ConnectResult> {
  try {
    return { ok: true, session, existing: await latest(session.uid, session.access) };
  } catch (e) {
    return { ok: false, error: asError(e, ['signedout', 'access', 'setup', 'server']) };
  }
}

/** Sign in (or create the account) and look for a copy already saved in it. Nothing changes on this device until start(). */
export async function connect(email: string, password: string, opts: { create?: boolean } = {}): Promise<ConnectResult> {
  email = email.trim().toLowerCase();
  try {
    const r = await call(opts.create ? '/auth/v1/signup' : '/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
    if (!r.ok) return { ok: false, error: authError(r.status, await text(r)) };
    const s = await r.json();
    if (!s.access_token) return { ok: false, error: 'verify' }; // email confirmation is on: a code was emailed
    return await opened(adopt(s));
  } catch {
    return { ok: false, error: 'offline' };
  }
}
export async function verifySignup(email: string, code: string): Promise<ConnectResult> {
  try {
    const v = await call('/auth/v1/verify', { method: 'POST', body: { type: 'signup', email: email.trim().toLowerCase(), token: code.replace(/\s/g, '') } });
    if (!v.ok) return { ok: false, error: authError(v.status, await text(v)) };
    return await opened(adopt(await v.json()));
  } catch {
    return { ok: false, error: 'offline' };
  }
}
export async function resendSignup(email: string): Promise<{ ok: boolean; error?: AccountError }> {
  try {
    const r = await call('/auth/v1/resend', { method: 'POST', body: { type: 'signup', email: email.trim().toLowerCase() } });
    return r.ok ? { ok: true } : { ok: false, error: authError(r.status, await text(r)) };
  } catch {
    return { ok: false, error: 'offline' };
  }
}
export async function sendReset(email: string): Promise<{ ok: boolean; error?: AccountError }> {
  try {
    const r = await call('/auth/v1/recover', { method: 'POST', body: { email: email.trim().toLowerCase() } });
    return r.ok ? { ok: true } : { ok: false, error: authError(r.status, await text(r)) };
  } catch {
    return { ok: false, error: 'offline' };
  }
}
export async function resetWithCode(email: string, code: string, password: string): Promise<ConnectResult> {
  try {
    const v = await call('/auth/v1/verify', { method: 'POST', body: { type: 'recovery', email: email.trim().toLowerCase(), token: code.replace(/\s/g, '') } });
    if (!v.ok) return { ok: false, error: authError(v.status, await text(v)) };
    const s = adopt(await v.json());
    const u = await call('/auth/v1/user', { method: 'PUT', token: s.access, body: { password } });
    if (!u.ok) return { ok: false, error: authError(u.status, await text(u)) };
    return await opened(s);
  } catch {
    return { ok: false, error: 'offline' };
  }
}

const newDevice = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;

/**
 * Start using a signed-in account on this device. saveNow: put this device's league in the account
 * straight away (this device takes over). Otherwise the account's copy is about to be restored here.
 */
export async function start(session: Session, opts: { saveNow?: boolean } = {}) {
  state = { ...session, device: newDevice(), rev: 1, savedRev: 0, lastOk: 0, error: null };
  persist();
  if (opts.saveNow !== false) await save({ take: true });
  else {
    state.savedRev = state.rev;
    persist();
  }
  emit();
}

/** Something changed on this device: note it and save shortly. */
export function markChanged() {
  if (!signedIn() || !state) return;
  state.rev++;
  persist();
  clearTimeout(timer);
  timer = setTimeout(() => void save(), WAIT);
  emit();
}

/** take: this device becomes the one that saves (sign-in, or "Use this device" after another took over). */
export async function save(opts: { take?: boolean } = {}): Promise<void> {
  const take = !!opts.take;
  if (!signedIn() || !state || (!take && (state.error === 'other' || state.error === 'signedout'))) return;
  if (!snapshot()) return; // nothing that may be uploaded (for example demo data): leave the saved copy as it is
  if (running) {
    again = true;
    return;
  }
  running = true;
  clearTimeout(timer);
  const rev = state.rev;
  try {
    const snap = snapshot();
    if (!snap) throw new Error('empty');
    const t = await token();
    const row = { data: snap.data, summary: snap.summary, device: state.device };
    const uid = state.uid;
    const insert = () => call(`/rest/v1/${TABLE}?on_conflict=user_id`, { method: 'POST', token: t, body: { user_id: uid, ...row }, prefer: 'resolution=merge-duplicates,return=minimal' });
    // Only overwrite a copy this device saved. An empty answer means no copy yet, or another device's.
    let r: { ok: boolean; status?: number; other?: boolean; json?: () => Promise<unknown> } = take
      ? await insert()
      : await call(`/rest/v1/${TABLE}?user_id=eq.${uid}&device=eq.${encodeURIComponent(state.device)}&select=user_id`, { method: 'PATCH', token: t, body: row, prefer: 'return=representation' });
    if (r.ok && !take) {
      const rows = (await r.json!()) as unknown[];
      if (!rows.length) {
        const g = await call(`/rest/v1/${TABLE}?select=device&user_id=eq.${uid}`, { token: t });
        if (!g.ok) r = g;
        else if (((await g.json()) as unknown[]).length) r = { ok: false, other: true };
        else r = await insert(); // the copy was deleted online: save a fresh one
      }
    }
    if (!state) return;
    if (r.ok) {
      state.savedRev = rev;
      state.lastOk = Date.now();
      state.error = null;
    } else state.error = r.other ? 'other' : rowError(r.status ?? 500);
  } catch (e) {
    if (state) state.error = asError(e, ['signedout', 'server', 'empty']);
  } finally {
    running = false;
  }
  if (!state) return;
  state.lastTry = Date.now();
  persist();
  emit();
  if (again || (state.error === null && state.rev !== state.savedRev)) {
    again = false;
    if (state.error === null) void save();
  }
}

export async function versions(n = 10): Promise<{ id: number; date: number; summary: string | null }[]> {
  const t = await token();
  const r = await call(`/rest/v1/${VERSIONS}?select=id,saved_at,summary&order=saved_at.desc&limit=${n}`, { token: t });
  if (!r.ok) throw new Error(rowError(r.status));
  return ((await r.json()) as { id: number; saved_at: string; summary: string | null }[]).map((v) => ({ id: v.id, date: Date.parse(v.saved_at), summary: v.summary }));
}

/** One copy's data: an earlier version by id, or the latest. */
export async function fetchCopy(id?: number): Promise<unknown> {
  const t = await token();
  if (id === undefined) {
    const c = await latest(state!.uid, t);
    if (!c) throw new Error('empty');
    return c.data;
  }
  const r = await call(`/rest/v1/${VERSIONS}?select=data&id=eq.${id}`, { token: t });
  if (!r.ok) throw new Error(rowError(r.status));
  const [row] = (await r.json()) as { data: unknown }[];
  if (!row) throw new Error('empty');
  return row.data;
}

/** After a restore finished on this device: this device now saves to the account. */
export async function adoptRestored() {
  if (!state) return;
  state.rev++;
  await save({ take: true });
}

/** Sign out on this device. The league stays on the device and the copy stays in the account. */
export function signOut() {
  clearTimeout(timer);
  const t = state?.access;
  state = null;
  persist();
  emit();
  if (t) void call('/auth/v1/logout', { method: 'POST', token: t }).catch(() => {});
}

/** Remove this app's copies from the account (the sign-in itself, shared with other apps, is untouched). */
export async function deleteCopies() {
  const t = await token();
  for (const table of [TABLE, VERSIONS]) {
    const r = await call(`/rest/v1/${table}?user_id=eq.${state!.uid}`, { method: 'DELETE', token: t });
    if (!r.ok) throw new Error(rowError(r.status));
  }
}

export const MESSAGES: Record<AccountError, string> = {
  busy: 'Too many tries. Wait a minute and try again.',
  exists: 'An account with this email already exists. Sign in instead.',
  unconfirmed: 'This email is not confirmed yet. Use the confirmation email we sent.',
  weak: 'Choose a longer password.',
  code: 'That code is wrong or has expired. Request a new one.',
  wrong: 'Email or password is incorrect.',
  email: 'That email address is not valid.',
  server: 'The account service had a problem. Your league is still safe on this device; try again shortly.',
  offline: 'No connection. Your league is saved on this device and will back up when you are online.',
  verify: 'Check your email to confirm your address.',
  signedout: 'Your sign-in has expired. Sign in again to keep backing up.',
  access: 'This account is not allowed to save backups.',
  setup: 'Account backups are not set up yet (the database table is missing).',
  other: 'Another device is now saving to this account, so this one paused to avoid overwriting it.',
  empty: 'There is no copy in the account yet.',
};
