// Personal mode: the whole league lives in the browser page, persisted to the
// viewer's PRIVATE artifact database (claude.ai `db` capability) when available,
// otherwise to this browser's storage. The append-only event log is chunked into
// documents so no single document approaches the 256 KiB limit.

import type { DomainEvent, OperationalRules, ScoringRules } from '../../domain/types';
import { PRACTICE, STORAGE_PREFIX } from '../mode';

export interface LocalSeason {
  id: string;
  name: string;
  scoringRules: ScoringRules;
  scoringConfirmedAt: number | null;
  scoringFrozenAt: number | null;
  demoAssumptions: boolean;
  /** Pilot seasons are kept apart from official competition and rating history (docs/17, CONST-10). Absent means pilot. */
  phase?: 'pilot' | 'official';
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

export interface StandingsPublication {
  version: number;
  sessionId: string;
  period: string; // "session:<id>"
  status: 'published' | 'revised';
  at: number;
  /** Number of recorded events of the session the board was computed from. */
  watermark: number;
  supersedes: number | null;
  champions: string[];
  rows: { player: string; name: string; rank: number; points: number; played: number; winRate: [number, number]; avgDifferential: [number, number] }[];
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
  /**
   * Published competition standings, one entry per publication (docs/15, docs/16): made when a session closes,
   * and again as a revision whenever a later correction changes that session's board. Entries are never edited.
   */
  publications?: StandingsPublication[];
  /**
   * Sessions the organizer deleted. The session's own events are removed, so this entry is the lasting,
   * visible record that it existed, what it held and why it was removed (no hidden deletion).
   */
  deletions?: SessionDeletion[];
}

export interface SessionDeletion {
  id: string;
  sessionId: string;
  seasonId: string;
  label: string;
  localDate: string;
  status: string;
  attendance: number;
  setsFinished: number;
  setsStarted: number;
  events: number;
  reason: string;
  at: number;
}

const CHUNK = 80;
const LS_KEY = `${STORAGE_PREFIX}-personal-v1`;

type Db = {
  doc(path: string): { get(): Promise<{ exists: boolean; data(): Record<string, unknown> | undefined }>; set(d: Record<string, unknown>): Promise<void>; delete(): Promise<void> };
  collection(path: string): { get(): Promise<{ docs: { id: string; data(): Record<string, unknown> | undefined }[] }> };
};

export interface Persistence {
  kind: 'account' | 'browser' | 'memory';
  load(): Promise<StoreState | null>;
  save(state: StoreState, dirtySessions: Set<string> | 'all'): Promise<void>;
  clear(): Promise<void>;
  /** True when another tab/window of this browser has saved since we last loaded or saved. */
  changedElsewhere?(): boolean;
}

/** Thrown by save() when another tab saved first; the caller must reload and not overwrite. */
export class StaleTabError extends Error {}

export const REV_KEY = `${STORAGE_PREFIX}-personal-v1:rev`;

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
        // A deleted session: its event documents are no longer listed in meta, so remove them.
        for (const sid of Object.keys(savedChunks)) {
          if (sid in state.events) continue;
          for (let i = 0; i < savedChunks[sid]; i++) await db.doc(`${base}/ev~${sid}~${i}`).delete();
          delete savedChunks[sid];
        }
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
  // Probe ONCE. (Probing on every read would write a key each time, and every write fires a
  // `storage` event in other tabs of this app, which would probe again: an endless ping-pong.)
  const store: Storage | null = (() => {
    try {
      const x = (globalThis as { localStorage?: Storage }).localStorage ?? null;
      if (!x) return null;
      x.setItem('mmc-probe', '1');
      x.removeItem('mmc-probe');
      return x;
    } catch {
      return null;
    }
  })();
  const ls = (): Storage | null => store;
  const ok = store !== null;
  const REV = `${LS_KEY}:rev`;
  let memory: StoreState | null = null;
  let known = '0'; // revision of the stored copy this tab last loaded or wrote
  const storedRev = () => {
    try {
      return ls()?.getItem(REV) ?? '0';
    } catch {
      return known;
    }
  };
  return {
    kind: ok ? 'browser' : 'memory',
    async load() {
      if (!ok) return memory;
      try {
        known = storedRev();
        const raw = ls()!.getItem(LS_KEY);
        return raw ? (JSON.parse(raw) as StoreState) : null;
      } catch {
        return null;
      }
    },
    async save(state) {
      memory = state;
      if (!ok) return;
      // Another tab saved since we loaded: never overwrite its changes.
      if (storedRev() !== known) throw new StaleTabError('changed in another tab');
      const next = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      ls()!.setItem(LS_KEY, JSON.stringify(state)); // throws when storage is full: surfaced to the user
      ls()!.setItem(REV, next);
      known = next;
    },
    async clear() {
      memory = null;
      try {
        ls()?.removeItem(LS_KEY);
        const next = `cleared-${Date.now().toString(36)}`;
        ls()?.setItem(REV, next);
        known = next;
      } catch {
        /* ignore */
      }
    },
    changedElsewhere: () => ok && storedRev() !== known,
  };
}

export async function openPersistence(): Promise<Persistence> {
  if (PRACTICE) return browserPersistence(); // practice data stays in its own browser key
  return (await accountPersistence()) ?? browserPersistence();
}
