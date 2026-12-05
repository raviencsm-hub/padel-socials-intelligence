// Thin API client. The server is the source of truth: no local storage of
// league state. Commands carry an idempotency key per user action and are
// retried with the SAME key on network failure, so retries never duplicate.
// In personal mode (LOCAL) the same routes are answered in the page by local/backend.
import { LOCAL } from './mode';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (LOCAL) {
    const { handle, LocalError } = await import('./local/backend');
    try {
      return (await handle(method, path, (body ?? {}) as Record<string, unknown>)) as T;
    } catch (e) {
      if (e instanceof LocalError) throw new ApiError(e.status, e.code, e.message, e.details);
      const de = e as { code?: string; message?: string };
      if (de?.code && de.message) throw new ApiError(422, de.code, de.message);
      throw e;
    }
  }
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: 'include',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'network', 'No connection to the server. Nothing was saved yet.');
  }
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* non-JSON */
  }
  const err = (json as { error?: { code: string; message: string; details?: Record<string, unknown> } } | null)?.error;
  if (!res.ok || err) {
    if (res.status === 401) window.dispatchEvent(new Event('mmc:unauthenticated'));
    throw new ApiError(res.status, err?.code ?? 'error', err?.message ?? `Request failed (${res.status})`, err?.details);
  }
  return json as T;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, body ?? {}),
};

export interface CommandResult {
  ok: boolean;
  matchId: string | null;
  warnings: string[];
  version: number | null;
  replayed?: boolean;
}

function newKey(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Send a session command. Safe to retry: the same idempotency key is reused. */
export async function sendCommand(sessionId: string, command: Record<string, unknown>, key = newKey()): Promise<CommandResult> {
  // Only the server version needs a connection. On-device (LOCAL) commands are recorded in the page and must work offline.
  if (!LOCAL && typeof navigator !== 'undefined' && navigator.onLine === false) throw new ApiError(0, 'offline', 'You are offline. This change was not sent.');
  let last: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await api.post<CommandResult>(`/api/sessions/${sessionId}/commands`, { idempotencyKey: key, command });
    } catch (e) {
      last = e;
      if (!(e instanceof ApiError) || e.code !== 'network') throw e;
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    }
  }
  throw last;
}

export const auth = {
  signIn: (email: string, password: string) => api.post('/api/auth/sign-in/email', { email, password }),
  signOut: () => api.post('/api/auth/sign-out', {}),
};
