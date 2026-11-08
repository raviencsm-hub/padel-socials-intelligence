// Personal mode: the whole league lives in the browser page, persisted to the
// viewer's PRIVATE artifact database (claude.ai `db` capability) when available,
// otherwise to this browser's storage. The append-only event log is chunked into
// documents so no single document approaches the 256 KiB limit.

import type { DomainEvent, OperationalRules, ScoringRules } from '../../domain/types';

export interface LocalSeason {
  id: string;
  name: string;
  scoringRules: ScoringRules;
  scoringConfirmedAt: number | null;
  scoringFrozenAt: number | null;
  demoAssumptions: boolean;
  version: number;
  createdAt: number;
  enrolled: string[];
  ruleVersions: { version: number; effectiveAt: number; settings: OperationalRules; reason: string; author: string; createdAt: number }[];
}

export interface LocalSession {
  id: string;
  seasonId: string;
  label: string;
  localDate: string;
  timezone: string;
  scheduledStart: number;
  scheduledEnd: number;
  version: number;
}

export interface StoreState {
  v: 1;
  league: { id: string; name: string; timezone: string; clockMode: 'real' | 'demo'; demoOffsetMs: number };
  players: { id: string; displayName: string; status: 'active' | 'archived'; createdAt: number }[];
  seasons: LocalSeason[];
  sessions: LocalSession[];
  events: Record<string, DomainEvent[]>;
  idem: { key: string; hash: string; response: Record<string, unknown> }[];
  forecasts: { sessionId: string; generatedAt: number; result: { ranked: unknown; mode: string; scenario: string } }[];
}

const CHUNK = 80;
const LS_KEY = 'mmc-league-personal-v1';

type Db = {
  doc(path: string): { get(): Promise<{ exists: boolean; data(): Record<string, unknown> | undefined }>; set(d: Record<string, unknown>): Promise<void>; delete(): Promise<void> };
  collection(path: string): { get(): Promise<{ docs: { id: string; data(): Record<string, unknown> | undefined }[] }> };
};

export interface Persistence {
  kind: 'account' | 'browser' | 'memory';
  load(): Promise<StoreState | null>;
  save(state: StoreState, dirtySessions: Set<string> | 'all'): Promise<void>;
  clear(): Promise<void>;
}

function useClaude<T>(name: string): Promise<T | null> {
  const c = (globalThis as { claude?: { use?: (n: string) => Promise<T | null> } }).claude;
  if (!c?.use) return Promise.resolve(null);
  return Promise.race([c.use(name).catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), 10_000))]);
}

function meta(state: StoreState): Record<string, unknown> {
  const { events: _e, ...rest } = state;
  return { ...rest, chunks: Object.fromEntries(Object.entries(state.events).map(([sid, evs]) => [sid, Math.ceil(evs.length / CHUNK)])) };
}

/** Viewer-private documents: data/users/<id>/meta and data/users/<id>/ev~<session>~<n>. */
async function accountPersistence(): Promise<Persistence | null> {
  const db = await useClaude<Db>('db');
  const user = await useClaude<{ id(): Promise<string | null> }>('user');
  if (!db || !user) return null;
  const uid = await user.id().catch(() => null);
  if (!uid) return null;
  const base = `data/users/${uid}`;
  const savedChunks: Record<string, number> = {};
  let queue: Promise<void> = Promise.resolve();
  return {
    kind: 'account',
    async load() {
      const snap = await db.collection(base).get();
      const docs = new Map(snap.docs.map((d) => [d.id, d.data() ?? {}]));
      const m = docs.get('meta') as (Omit<StoreState, 'events'> & { chunks: Record<string, number> }) | undefined;
      if (!m) return null;
      const events: Record<string, DomainEvent[]> = {};
      for (const [sid, n] of Object.entries(m.chunks ?? {})) {
        savedChunks[sid] = n;
        events[sid] = [];
        for (let i = 0; i < n; i++) events[sid].push(...(((docs.get(`ev~${sid}~${i}`) as { events?: DomainEvent[] } | undefined)?.events) ?? []));
      }
      const { chunks: _c, ...rest } = m;
      return { ...(rest as Omit<StoreState, 'events'>), events };
    },
    save(state, dirty) {
      // One write at a time per document: writes are queued in order.
      queue = queue.then(async () => {
        const sids = dirty === 'all' ? Object.keys(state.events) : [...dirty];
        for (const sid of sids) {
          const evs = state.events[sid] ?? [];
          const n = Math.ceil(evs.length / CHUNK);
          // Rewrite only the chunks that can have changed (the last saved one onwards).
          const from = dirty === 'all' ? 0 : Math.max(0, (savedChunks[sid] ?? 1) - 1);
          for (let i = from; i < n; i++) await db.doc(`${base}/ev~${sid}~${i}`).set({ events: evs.slice(i * CHUNK, (i + 1) * CHUNK) });
          savedChunks[sid] = n;
        }
        await db.doc(`${base}/meta`).set(meta(state));
      });
      return queue;
    },
    async clear() {
      const snap = await db.collection(base).get();
      for (const d of snap.docs) await db.doc(`${base}/${d.id}`).delete();
      for (const k of Object.keys(savedChunks)) delete savedChunks[k];
    },
  };
}

function browserPersistence(): Persistence {
  // Ask the browser not to evict this data under storage pressure (iOS home-screen apps especially).
  try {
    void navigator.storage?.persist?.();
  } catch {
    /* not supported */
  }
  const ok = (() => {
    try {
      localStorage.setItem('mmc-probe', '1');
      localStorage.removeItem('mmc-probe');
      return true;
    } catch {
      return false;
    }
  })();
  let memory: StoreState | null = null;
  return {
    kind: ok ? 'browser' : 'memory',
    async load() {
      if (!ok) return memory;
      try {
        const raw = localStorage.getItem(LS_KEY);
        return raw ? (JSON.parse(raw) as StoreState) : null;
      } catch {
        return null;
      }
    },
    async save(state) {
      memory = state;
      if (!ok) return;
      try {
        localStorage.setItem(LS_KEY, JSON.stringify(state));
      } catch {
        /* storage full or blocked: keep in memory */
      }
    },
    async clear() {
      memory = null;
      try {
        localStorage.removeItem(LS_KEY);
      } catch {
        /* ignore */
      }
    },
  };
}

export async function openPersistence(): Promise<Persistence> {
  return (await accountPersistence()) ?? browserPersistence();
}
