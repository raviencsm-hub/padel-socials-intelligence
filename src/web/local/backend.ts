// Personal-mode backend: answers the same /api routes as the server, in the page,
// using the same domain engine (decide, replaySeason) and the same read models
// (server/views.ts). One user, one league; no network.

import { competitionMatches, competitionView } from '../../server/views';
import { shadowEvaluation } from '../../domain/v2/shadow';
import { publicView } from '../../server/publicView';
import { decide, NO_EXTERNAL, activationChecklist, type Command, type ExternalBusy, type NewEvent } from '../../domain/decide';
import { formFor, replaySeason, type SeasonReplay, type SessionLog } from '../../domain/replay';
import { type SeasonContext, type SessionEngine } from '../../domain/engine';
import { coachWhatIf, prepareForecast, runForecastChunk, summarizeForecast, type TrajectoryBatch } from '../../domain/forecast';
import { computeMetrics } from '../../domain/metrics';
import { AVAILABILITY_CHANGED, DEFAULT_OPERATIONAL_RULES, DEFAULT_SCORING_RULES, DomainError, SIMPLE_TIME_RULES, V2_ROTATION_RULES, lognormalMean, type CourtNo, type DomainEvent, type OperationalRules } from '../../domain/types';
import { auditView, liveView, playerHistory, reviewView, standingsView } from '../../server/views';
import type { SeasonData } from '../../server/service';
import { describeEvent } from '../../shared/describe';
import { zonedToInstant } from '../../shared/time';
import * as account from './account';
import { PRACTICE, STORAGE_PREFIX } from '../mode';
import { containsDemo, removeDemo, scanForDemo, type DemoScan } from './cleanup';
import { openPersistence, REV_KEY, StaleTabError, type LocalSeason, type Persistence, type SessionDeletion, type StoreState } from './store';

export class LocalError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
const STATUS_FOR: Record<string, number> = { [AVAILABILITY_CHANGED]: 409, court_busy: 409, player_busy: 409, coach_busy: 409, already_started: 409, already_completed: 409, already_recorded: 409, duplicate: 409, not_found: 404 };
const fromDomain = (e: DomainError) => new LocalError(STATUS_FOR[e.code] ?? 422, e.code, e.message, e.details);
const yieldNow = () => new Promise<void>((r) => setTimeout(r, 0));
const ME = { userId: 'me', name: 'You' };

let state: StoreState | null = null;
let persistence: Persistence | null = null;
const cache = new Map<string, { version: number; data: SeasonData }>();
const listeners = new Set<(s: SaveStatus) => void>();
export type SaveStatus = { kind: Persistence['kind']; saving: boolean; error: string | null; savedAt: number | null };
let saveStatus: SaveStatus = { kind: 'memory', saving: false, error: null, savedAt: null };
const emit = () => listeners.forEach((f) => f(saveStatus));
export const onSaveStatus = (f: (s: SaveStatus) => void) => {
  listeners.add(f);
  f(saveStatus);
  return () => listeners.delete(f);
};

export async function initLocal(): Promise<{ hasLeague: boolean; storage: Persistence['kind'] }> {
  persistence = await openPersistence();
  state = await persistence.load().catch(() => null);
  // A league set aside for the demo is never left stranded: with nothing else here, it comes back.
  if (!state && parked()) {
    await useRealLeague('');
  }
  // Leagues created before the simple time rules: switch them over from now on (history is not rewritten).
  if (state) {
    let changed = false;
    for (const season of state.seasons) {
      const cur = season.ruleVersions.at(-1);
      if (!cur || cur.settings.bufferMode === 'warn') continue;
      const t = Date.now() + (state.league.clockMode === 'demo' ? state.league.demoOffsetMs : 0);
      const next = { ...cur.settings, ...SIMPLE_TIME_RULES, version: season.ruleVersions.length + 1 };
      season.ruleVersions.push({ version: next.version, effectiveAt: t, settings: next, reason: 'Simple time rules: late starts warn instead of block; reservations do not time out', author: 'me', createdAt: t });
      season.version++;
      changed = true;
    }
    if (changed) await persist('all').catch(() => {});
  }
  saveStatus = { ...saveStatus, kind: persistence.kind };
  emit();
  // Account backups need network access to Supabase; inside claude.ai the page already saves to the Claude account.
  account.configure({
    snapshot: () => {
      // While the demo is open, the account backup keeps holding the real league that was set aside.
      // Demo data is never uploaded. If a real league was set aside (older versions), that one is kept backed up.
      const real = state && containsDemo(state) ? parked() : state;
      return real && !containsDemo(real) ? { data: real, summary: summarize(real) } : null;
    },
  });
  if (accountBackupsAvailable()) {
    account.load();
    if (account.status().on && state) void account.save();
  }
  try {
    // Another tab of this browser saved: show its changes here straight away.
    globalThis.addEventListener?.('storage', (e) => {
      if ((e as StorageEvent).key === REV_KEY) void refreshIfChanged();
    });
  } catch {
    /* non-browser */
  }
  return { hasLeague: !!state, storage: persistence.kind };
}

let suspended = false;
async function persist(dirty: Set<string> | 'all') {
  if (!state || !persistence || suspended) return;
  saveStatus = { ...saveStatus, saving: true };
  emit();
  try {
    await persistence.save(state, dirty);
    saveStatus = { ...saveStatus, saving: false, error: null, savedAt: Date.now() };
    account.markChanged(); // signed in: back this change up to the account shortly
  } catch (e) {
    if (e instanceof StaleTabError) {
      // Another tab saved first: drop this tab's unsaved change and show the latest.
      await reloadFromStorage();
      saveStatus = { ...saveStatus, saving: false, error: null };
      emit();
      throw new LocalError(409, AVAILABILITY_CHANGED, 'This league was changed in another tab or window. The latest version is now shown; please repeat your last action.');
    }
    saveStatus = { ...saveStatus, saving: false, error: (e as Error).message ?? 'Could not save' };
  }
  emit();
}

async function reloadFromStorage() {
  if (!persistence) return;
  state = await persistence.load().catch(() => state);
  cache.clear();
  try {
    globalThis.dispatchEvent?.(new Event('mmc:clock')); // open screens refetch
  } catch {
    /* non-browser */
  }
}

/** Before answering any request, pick up changes saved by another tab of this browser. */
async function refreshIfChanged() {
  if (!suspended && persistence?.changedElsewhere?.()) await reloadFromStorage();
}

/** Release reservations whose expiry has passed, without waiting for the next organizer action. */
async function sweepExpired(sessionId: string) {
  const st = S();
  const session = st.sessions.find((x) => x.id === sessionId);
  if (!session) return;
  const eng = seasonData(session.seasonId).replay.engines[sessionId];
  const t = now();
  if (!eng || !eng.activeMatches().some((m) => m.status === 'reserved' && m.expiresAt <= t)) return;
  const key = `sweep-${uuid()}`;
  await executeCommand(sessionId, { type: 'sweep' }, key);
  st.idem = st.idem.filter((x) => x.key !== key);
}

export function emptyState(name: string, mode: 'real' | 'demo'): StoreState {
  return { v: 1, league: { id: uuid(), name, timezone: 'Asia/Manila', clockMode: mode, demoOffsetMs: 0 }, players: [], seasons: [], sessions: [], events: {}, idem: [], forecasts: [] };
}

function forgetScreen() {
  try {
    (globalThis as { localStorage?: Storage }).localStorage?.removeItem(`${STORAGE_PREFIX}-last-screen`);
  } catch {
    /* ignore */
  }
}

export async function replaceState(next: StoreState) {
  forgetScreen();
  state = next;
  cache.clear();
  if (persistence) await persistence.clear().catch(() => {});
  await persist('all');
}

export async function resetAll() {
  forgetScreen();
  if (persistence) await persistence.clear().catch(() => {});
  state = null;
  cache.clear();
}

// ---- Real league set aside while the demo is open (this browser only).
const PARK_KEY = 'mmc-league-parked-v1'; // legacy: a real league set aside when the demo was opened inside the live app
const parkStore = () => (globalThis as { localStorage?: Storage }).localStorage ?? null;
function parked(): StoreState | null {
  try {
    const raw = parkStore()?.getItem(PARK_KEY);
    return raw ? (JSON.parse(raw) as StoreState) : null;
  } catch {
    return null;
  }
}
export const hasParkedLeague = () => parked() !== null;
export const isDemo = () => state?.league.clockMode === 'demo';

/** Practice build only: (re)build the demo season. The production build has no demo generator. */
export async function openPractice(onProgress: (msg: string) => void = () => {}) {
  if (!PRACTICE) throw new LocalError(403, 'forbidden', 'Demo data cannot be created in the live app. Use the practice app.');
  const { buildDemo } = await import('./demo');
  await buildDemo(onProgress);
}

/** Leave the demo: bring back the league that was set aside, or start an empty one with no players. */
export async function useRealLeague(name: string): Promise<'restored' | 'new'> {
  const back = parked();
  if (back) {
    await replaceState(back);
    try {
      parkStore()?.removeItem(PARK_KEY);
    } catch {
      /* ignore */
    }
    return 'restored';
  }
  const st = emptyState(name.trim() || 'Monday Morning Crew', 'real');
  newSeason(st, 'Season 1', { confirmed: true });
  await replaceState(st);
  return 'new';
}

// ---- Demo data cleanup (live app). Nothing is removed without a prior safety copy.
const SAFETY_KEY = 'mmc-league-before-cleanup-v1';
export function demoScan(): DemoScan | null {
  return state ? scanForDemo(state) : null;
}
export function hasSafetyCopy(): boolean {
  try {
    return !!parkStore()?.getItem(SAFETY_KEY);
  } catch {
    return false;
  }
}
/** The untouched state from just before the last cleanup, as a backup file body. */
export function safetyCopy(): string | null {
  try {
    return parkStore()?.getItem(SAFETY_KEY) ?? null;
  } catch {
    return null;
  }
}
/**
 * Remove demo records, keeping every genuine player. A full copy of the previous state is kept on the
 * device first; if that copy cannot be written the cleanup does not run.
 */
export async function cleanDemoData(): Promise<{ removedPlayers: number; removedSessions: number; keptPlayers: number; restoredParked: boolean; ambiguous: number }> {
  const st = S();
  const scan = scanForDemo(st);
  if (scan.clean) return { removedPlayers: 0, removedSessions: 0, keptPlayers: st.players.length, restoredParked: false, ambiguous: 0 };
  const before = JSON.stringify(st);
  try {
    const store = parkStore();
    if (!store) throw new Error('no storage');
    store.setItem(SAFETY_KEY, before);
    if (store.getItem(SAFETY_KEY) !== before) throw new Error('not kept');
  } catch {
    throw new LocalError(409, 'conflict', 'A safety copy could not be kept on this device, so nothing was removed. Download a backup first and try again.');
  }
  const back = parked();
  if (scan.demoLeague && back && !containsDemo(back)) {
    // Older versions set the real league aside while the demo was open: bring it back and add anyone new.
    const known = new Set(back.players.map((p) => p.id));
    const added = st.players.filter((p) => !scanForDemo(st).demoPlayers.some((d) => d.id === p.id) && !known.has(p.id));
    back.players.push(...added.map((p) => ({ ...p })));
    for (const s of back.seasons.slice(0, 1)) s.enrolled.push(...added.map((p) => p.id));
    await replaceState(back);
    try {
      parkStore()?.removeItem(PARK_KEY);
    } catch {
      /* ignore */
    }
    return { removedPlayers: scan.demoPlayers.length, removedSessions: scan.demoSessions.length + scan.practiceSessions.length, keptPlayers: back.players.length, restoredParked: true, ambiguous: 0 };
  }
  const { state: next } = removeDemo(st, (name) => emptyState(name, 'real'), (s) => void newSeason(s, 'Season 1', { confirmed: true }));
  await replaceState(next);
  account.markChanged();
  return { removedPlayers: scan.demoPlayers.length - scan.ambiguous.length, removedSessions: scan.demoSessions.length + (scan.demoLeague ? scan.practiceSessions.length : 0), keptPlayers: next.players.length, restoredParked: false, ambiguous: scan.ambiguous.length };
}

export const accountBackupsAvailable = () => !PRACTICE && account.available() && persistence?.kind !== 'account';

export function summarize(st: StoreState): string {
  const events = Object.values(st.events).reduce((n, e) => n + e.length, 0);
  return `${st.league.name} · ${st.players.length} players · ${st.sessions.length} Mondays · ${events} entries`;
}

/** Replace this device's league with a copy from the account, then make this device the one that saves. */
export async function restoreFromAccount(data: unknown) {
  await importBackup(JSON.stringify(data));
  await account.adoptRestored();
}

export function exportBackup(): string {
  return JSON.stringify(state, null, 1);
}

export async function importBackup(json: string) {
  const parsed = JSON.parse(json) as StoreState;
  if (parsed?.v !== 1 || !parsed.league || !Array.isArray(parsed.seasons)) throw new Error('This is not an MMC League backup file.');
  // The live app never takes demo data back in, from a file or from the account.
  if (!PRACTICE && containsDemo(parsed)) throw new LocalError(422, 'demo_data', 'This copy contains demo data, so it was not restored. Your league is unchanged.');
  if (PRACTICE && !containsDemo(parsed)) throw new LocalError(422, 'real_data', 'This is a real league. It cannot be loaded into the practice app.');
  await replaceState(parsed);
}

const S = () => {
  if (!state) throw new LocalError(404, 'not_found', 'No league yet.');
  return state;
};
const now = () => Date.now() + (S().league.clockMode === 'demo' ? S().league.demoOffsetMs : 0);

export function newSeason(st: StoreState, name: string, opts: { demo?: boolean; confirmed?: boolean } = {}): LocalSeason {
  const s: LocalSeason = {
    id: uuid(),
    name,
    scoringRules: DEFAULT_SCORING_RULES,
    scoringConfirmedAt: opts.confirmed ? Date.now() : null,
    scoringFrozenAt: null,
    demoAssumptions: !!opts.demo,
    phase: 'pilot',
    version: 1,
    createdAt: Date.now(),
    enrolled: [],
    ruleVersions: [{ version: 1, effectiveAt: 0, settings: { ...DEFAULT_OPERATIONAL_RULES, ...SIMPLE_TIME_RULES }, reason: 'Pilot defaults with simple time rules', author: 'me', createdAt: Date.now() }],
  };
  st.seasons.unshift(s);
  return s;
}

// ------------------------------------------------------------------ season data
export function seasonData(seasonId: string, st: StoreState = S()): SeasonData {
  const season = st.seasons.find((x) => x.id === seasonId);
  if (!season) throw new LocalError(404, 'not_found', 'Season not found.');
  const hit = cache.get(seasonId);
  if (hit && hit.version === season.version && st === state) return withLeague(hit.data, st);
  const sessions = st.sessions.filter((x) => x.seasonId === seasonId).sort((a, b) => a.scheduledStart - b.scheduledStart);
  const roster = st.players.filter((p) => season.enrolled.includes(p.id)).sort((a, b) => a.displayName.localeCompare(b.displayName));
  const ctx: SeasonContext = {
    names: Object.fromEntries(roster.map((p) => [p.id, p.displayName])),
    scoring: { ...DEFAULT_SCORING_RULES, ...season.scoringRules },
    ruleVersions: season.ruleVersions.map((r, i) => ({ effectiveAt: i === 0 ? 0 : r.effectiveAt, rules: r.settings })),
    scoringConfirmed: season.scoringConfirmedAt !== null,
    timezone: st.league.timezone,
  };
  const logs: SessionLog[] = sessions.map((x) => ({ sessionId: x.id, scheduledStart: x.scheduledStart, events: st.events[x.id] ?? [] }));
  const replay = replaySeason(ctx, logs);
  const data = {
    season: { ...season, leagueId: st.league.id, scoringConfirmedAt: season.scoringConfirmedAt ? new Date(season.scoringConfirmedAt) : null, scoringFrozenAt: season.scoringFrozenAt ? new Date(season.scoringFrozenAt) : null },
    league: { ...st.league, publicToken: null },
    sessions: sessions.map((x) => ({ ...x, leagueId: st.league.id, scheduledStart: new Date(x.scheduledStart), scheduledEnd: new Date(x.scheduledEnd), status: replay.engines[x.id].state.status, lastSeq: replay.engines[x.id].state.lastSeq })),
    ctx,
    logs,
    replay,
    players: roster.map((p) => ({ id: p.id, displayName: p.displayName, status: p.status })),
  } as unknown as SeasonData;
  if (st === state) cache.set(seasonId, { version: season.version, data });
  return data;
}
const withLeague = (d: SeasonData, st: StoreState) => ({ ...d, league: { ...st.league, publicToken: null } }) as unknown as SeasonData;

function liveEngine(data: SeasonData, sessionId: string, t: number): SessionEngine {
  const eng = data.replay.engines[sessionId]?.clone();
  if (!eng) throw new LocalError(404, 'not_found', 'Session not found.');
  if ((eng.state.status === 'live' || eng.state.status === 'reopened') && t > eng.state.clock) eng.advanceTo(t);
  return eng;
}

function externalBusy(replay: SeasonReplay, sessionId: string): ExternalBusy {
  const ext: ExternalBusy = { players: new Set(), present: new Set(), courts: new Set(), coachBusy: false };
  for (const [sid, eng] of Object.entries(replay.engines)) {
    if (sid === sessionId) continue;
    for (const m of eng.activeMatches()) {
      ext.courts.add(m.court);
      if (m.kind === 'coach') ext.coachBusy = true;
      m.players.forEach((p) => ext.players.add(p));
    }
    if (eng.state.status === 'live') for (const p of Object.values(eng.state.players)) if (p.present) ext.present.add(p.id);
  }
  return ext;
}

const sessionOf = (id: string) => {
  const s = S().sessions.find((x) => x.id === id);
  if (!s) throw new LocalError(404, 'not_found', 'Session not found.');
  return s;
};
const seasonOf = (id: string) => {
  const s = S().seasons.find((x) => x.id === id);
  if (!s) throw new LocalError(404, 'not_found', 'Season not found.');
  return s;
};

// ------------------------------------------------------------------ commands
/** Same flow as the server: idempotency → expire stale reservations → decide → validate by full replay → append. */
export async function executeCommand(sessionId: string, cmd: Command, key: string, opts: { at?: number; persistNow?: boolean } = {}) {
  const st = S();
  const session = sessionOf(sessionId);
  const season = seasonOf(session.seasonId);
  const hash = JSON.stringify({ sessionId, cmd });
  const prior = st.idem.find((x) => x.key === key);
  if (prior) {
    if (prior.hash !== hash) throw new LocalError(422, 'idempotency_mismatch', 'This request key was already used for a different action.');
    return { ...prior.response, replayed: true };
  }
  const data = seasonData(season.id);
  const t = opts.at ?? now();
  const replay = replaySeason(data.ctx, data.logs);
  const eng = replay.engines[sessionId];
  const events = st.events[sessionId] ?? (st.events[sessionId] = []);
  let seq = Math.max(eng.state.lastSeq, events.at(-1)?.seq ?? 0);
  const stamp = (ne: NewEvent): DomainEvent => ({ ...ne, id: uuid(), seq: ++seq, sessionId, recordedAt: t, actor: ME.userId }) as DomainEvent;
  const sweep = decide({ type: 'sweep' }, { engine: eng, now: t, actor: ME.userId, newId: uuid }).events.map(stamp);
  for (const e of sweep) eng.apply(e);
  if ((eng.state.status === 'live' || eng.state.status === 'reopened') && t > eng.state.clock) eng.advanceTo(t);
  let decided: DomainEvent[] = [];
  let result: { matchId?: string; warnings: string[] } = { warnings: [] };
  let failure: LocalError | null = null;
  try {
    const d = decide(cmd, { engine: eng, now: t, actor: ME.userId, newId: uuid, form: formFor(replay, sessionId), external: externalBusy(replay, sessionId), events });
    decided = d.events.map(stamp);
    result = { matchId: d.matchId, warnings: d.warnings };
  } catch (e) {
    if (e instanceof DomainError) failure = fromDomain(e);
    else throw e;
  }
  if (decided.length) {
    try {
      replaySeason(data.ctx, data.logs.map((l) => (l.sessionId === sessionId ? { ...l, events: [...l.events, ...sweep, ...decided] } : l)));
    } catch (e) {
      if (!(e instanceof DomainError)) throw e;
      failure = new LocalError(409, 'history_conflict', `This change conflicts with recorded history: ${e.message}`);
      decided = [];
    }
  }
  const append = failure ? sweep : [...sweep, ...decided];
  if (append.length) {
    events.push(...append);
    session.version++;
    season.version++;
    if (!season.scoringFrozenAt && decided.some((e) => e.type === 'match.started' && (e as { matchId: string }) && eng.state.matches[(e as { matchId: string }).matchId]?.kind === 'ranked')) season.scoringFrozenAt = t;
    cache.delete(season.id);
    const p = persist(new Set([sessionId]));
    if (opts.persistNow !== false) await p;
    else p.catch(() => {});
  }
  if (append.length) publishStandings(sessionId);
  if (failure) throw failure;
  const body = { ok: true, matchId: result.matchId ?? null, warnings: result.warnings, version: session.version, events: decided.map((e) => e.type) };
  st.idem.push({ key, hash, response: body });
  if (st.idem.length > 200) st.idem.splice(0, st.idem.length - 200);
  return body;
}

/** Season-level change: bump version, invalidate cache, persist. */
async function seasonChange<T>(seasonId: string, fn: (season: LocalSeason, t: number) => T): Promise<T> {
  const season = seasonOf(seasonId);
  const out = fn(season, now());
  season.version++;
  cache.delete(seasonId);
  await persist(new Set());
  return out;
}

// ------------------------------------------------------------------ deleting a session
/**
 * Remove a session and everything recorded in it. This is for sessions that should never have counted
 * (a trial, a wrong date); a mistake inside a real session is fixed by a correction instead.
 * Guards: nothing may be on court; a session with started sets needs a written reason; an official season
 * keeps its played sessions; and the rest of the season must still replay cleanly without it.
 * The deletion itself stays on record in `deletions` and is shown in History.
 */
async function deleteSession(sessionId: string, reason: string) {
  const st = S();
  const session = sessionOf(sessionId);
  const season = seasonOf(session.seasonId);
  const data = seasonData(season.id);
  const x = data.replay.engines[sessionId].state;
  const matches = x.matchOrder.map((id) => x.matches[id]);
  if (matches.some((m) => m.status === 'reserved' || m.status === 'in_progress'))
    throw new LocalError(409, 'session_in_play', 'A set is on court or called. Finish or cancel it before deleting the session.');
  const setsStarted = matches.filter((m) => m.startedAt != null).length;
  const setsFinished = matches.filter((m) => m.status === 'completed').length;
  if (setsStarted > 0 && (season.phase ?? 'pilot') === 'official')
    throw new LocalError(409, 'official_history', 'This session has played sets in an official season, so it cannot be deleted. Fix mistakes with a correction instead.');
  if (setsStarted > 0 && reason.length < 3) throw new LocalError(422, 'reason_required', 'This session has played sets. Say why it is being deleted.');

  // The remaining sessions must stand on their own (later sessions read earlier ones).
  const rest: StoreState = { ...st, sessions: st.sessions.filter((s) => s.id !== sessionId), events: Object.fromEntries(Object.entries(st.events).filter(([sid]) => sid !== sessionId)) };
  let after: SeasonData;
  try {
    after = seasonData(season.id, rest);
  } catch (e) {
    throw new LocalError(409, 'later_sessions_depend', `Deleting this session would break a later one (${(e as Error).message}). Nothing was deleted.`);
  }

  const t = now();
  const entry: SessionDeletion = {
    id: uuid(),
    sessionId,
    seasonId: season.id,
    label: session.label,
    localDate: session.localDate,
    status: x.status,
    attendance: Object.values(x.players).filter((p) => p.intervals.length > 0).length,
    setsFinished,
    setsStarted,
    events: (st.events[sessionId] ?? []).length,
    reason: reason || 'Nothing was played',
    at: t,
  };
  st.sessions = rest.sessions;
  delete st.events[sessionId];
  st.forecasts = st.forecasts.filter((f) => f.sessionId !== sessionId);
  if (st.publications) st.publications = st.publications.filter((p) => p.sessionId !== sessionId);
  (st.deletions ??= []).push(entry);
  // Scoring rules are frozen once ranked play starts; if no ranked set is left, they are open again.
  const rankedLeft = after.replay.order.some((sid) => Object.values(after.replay.engines[sid].state.matches).some((m) => m.kind === 'ranked' && m.startedAt != null));
  if (!rankedLeft) season.scoringFrozenAt = null;
  season.version++;
  cache.delete(season.id);
  await persist(new Set());
  return { ok: true, deletion: entry };
}

// ------------------------------------------------------------------ forecasts
const forecastGen = new Map<string, number>();
async function runForecast(sessionId: string, opts: Record<string, unknown>, whatIf?: Parameters<typeof prepareForecast>[0]['whatIf'], store = true) {
  const session = sessionOf(sessionId);
  const data = seasonData(session.seasonId);
  const t = now();
  const eng = liveEngine(data, sessionId, t);
  const gen = (forecastGen.get(sessionId) ?? 0) + 1;
  if (!whatIf) forecastGen.set(sessionId, gen);
  const t0 = performance.now();
  const form = formFor(data.replay, sessionId);
  const p = prepareForecast({ engine: eng, now: t, form, assumptions: opts, whatIf });
  const batch: TrajectoryBatch = { ranked: [], coach: [], interrupted: [], perPlayer: {} };
  for (let i = 0; i < p.a.trajectories; i += 5) {
    runForecastChunk(p, form, i, Math.min(i + 5, p.a.trajectories), batch);
    await yieldNow();
    if (!whatIf && forecastGen.get(sessionId) !== gen) throw new LocalError(409, 'superseded', 'A newer forecast request replaced this one.');
  }
  const res = summarizeForecast(p, batch, t, performance.now() - t0);
  const out = { ...res, perPlayer: res.perPlayer.map((x) => ({ ...x, name: data.ctx.names[x.playerId] ?? x.playerId })) };
  if (!whatIf && store && out.mode === 'pre_session' && out.scenario === 'confirmed') {
    const st = S();
    st.forecasts = [...st.forecasts.filter((f) => f.sessionId !== sessionId), { sessionId, generatedAt: t, result: { ranked: out.ranked, mode: out.mode, scenario: out.scenario } }].slice(-40);
    void persist(new Set()).catch(() => {});
  }
  return out;
}

// ------------------------------------------------------------------ standings publications
/**
 * Publish the standings of a closed session, independently of any rating (docs/15, docs/16). The first
 * publication is made when the session closes; if a later correction changes the board, a revision is added
 * and the earlier publication stays in the history. Nothing is published for a session still in play.
 */
function publishStandings(sessionId: string) {
  const st = S();
  const session = st.sessions.find((x) => x.id === sessionId);
  if (!session) return;
  const data = seasonData(session.seasonId);
  const eng = data.replay.engines[sessionId];
  if (!eng || eng.state.status !== 'closed') return;
  const board = competitionView(data, now()).sessions.find((x) => x.sessionId === sessionId);
  if (!board) return;
  const rows = board.rows.map((r) => ({ player: r.player, name: r.name, rank: r.rank, points: r.points, played: r.played, winRate: r.winRate, avgDifferential: r.avgDifferential }));
  const pubs = (st.publications ??= []);
  const prev = pubs.filter((p) => p.sessionId === sessionId).at(-1);
  if (prev && JSON.stringify(prev.rows) === JSON.stringify(rows)) return;
  pubs.push({ version: pubs.length + 1, sessionId, period: `session:${sessionId}`, status: prev ? 'revised' : 'published', at: now(), watermark: (st.events[sessionId] ?? []).length, supersedes: prev?.version ?? null, champions: board.champions, rows });
  void persist(new Set([sessionId])).catch(() => {});
}

// ------------------------------------------------------------------ exports
export function exportFile(seasonId: string, kind: string): { filename: string; mime: string; text: string } {
  const data = seasonData(seasonId);
  const tz = data.league.timezone;
  const label = Object.fromEntries(data.sessions.map((s) => [s.id, s.label]));
  if (kind === 'metrics') return { filename: 'mmc-metrics.json', mime: 'application/json', text: JSON.stringify(computeMetrics(data.ctx, data.replay), null, 2) };
  if (kind === 'v2-shadow') return { filename: 'mmc-v2-shadow-evaluation.json', mime: 'application/json', text: JSON.stringify(shadowEvaluation(competitionMatches(data), data.replay.order), null, 2) };
  let rows: Record<string, unknown>[] = [];
  if (kind === 'events')
    rows = data.logs.flatMap((l) => l.events).sort((a, b) => a.recordedAt - b.recordedAt || a.seq - b.seq).map((e) => ({ session: label[e.sessionId], seq: e.seq, type: e.type, occurred_at: new Date(e.occurredAt).toISOString(), recorded_at: new Date(e.recordedAt).toISOString(), description: describeEvent(e, data.ctx.names, tz), payload: JSON.stringify(e) }));
  else if (kind === 'players')
    rows = standingsView(data).rows.map((r) => {
      const l = data.replay.ledger[r.playerId];
      return { name: r.name, rank: r.rank ?? 'No ranked results', wins: r.wins, losses: r.losses, validated_sets: r.appearances, raw_rate: r.rawRate, adjusted_rate_k4: r.adjustedRate, delivered_opportunities: r.delivered, opportunity_credit: l?.credit ?? 0, opportunity_balance: r.balance, mondays: r.attendance, ready_wait_min: l?.readyWait ?? 0, rest_min: l?.rest ?? 0, ranked_min: l?.rankedMinutes ?? 0, coach_min: l?.coachMinutes ?? 0, partial_min: l?.partialMinutes ?? 0 };
    });
  else if (kind === 'matches')
    for (const sid of data.replay.order) {
      const eng = data.replay.engines[sid];
      for (const id of eng.state.matchOrder) {
        const m = eng.state.matches[id];
        const r = m.results.at(-1);
        rows.push({ session: label[sid], kind: m.kind, court: m.court, status: m.status, completion: m.completion, team_a: m.teams ? m.teams[0].map((p) => eng.name(p)).join(' & ') : m.players.map((p) => eng.name(p)).join(', '), team_b: m.teams ? m.teams[1].map((p) => eng.name(p)).join(' & ') : '', score: r?.score ? `${r.score.gamesA}-${r.score.gamesB}` : '', result_revisions: m.results.length, started_at: m.startedAt ? new Date(m.startedAt).toISOString() : '', ended_at: m.endedAt ? new Date(m.endedAt).toISOString() : '', end_reason: m.endReason ?? '' });
      }
    }
  else throw new LocalError(400, 'bad_request', 'Unknown export kind.');
  const header = rows.length ? Object.keys(rows[0]) : [];
  const esc = (x: unknown) => {
    const s = String(x ?? '');
    return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  return { filename: `mmc-${kind}.csv`, mime: 'text/csv', text: [header, ...rows.map((r) => header.map((h) => r[h]))].map((r) => r.map(esc).join(',')).join('\n') + '\n' };
}

// ------------------------------------------------------------------ router
type Body = Record<string, any>;
export async function handle(method: string, path: string, body: Body = {}): Promise<unknown> {
  const p = path.split('?')[0].split('/').filter(Boolean); // ['api', ...]
  const r = p.slice(1);
  const is = (m: string, ...pat: string[]) => method === m && pat.length === r.length && pat.every((x, i) => x.startsWith(':') || x === r[i]);
  await refreshIfChanged();
  const st = S();

  if (is('GET', 'me')) return { user: ME, leagues: [{ leagueId: st.league.id, name: st.league.name, role: 'organizer', clockMode: st.league.clockMode, timezone: st.league.timezone }] };
  if (is('GET', 'leagues', ':id')) return { league: { ...st.league, now: now(), publicToken: null }, role: 'organizer', seasons: st.seasons.map((s) => ({ id: s.id, name: s.name, demoAssumptions: s.demoAssumptions })) };
  if (is('POST', 'leagues', ':id', 'clock')) {
    if (st.league.clockMode !== 'demo') throw new LocalError(422, 'not_demo', 'The clock can only be adjusted in demo mode.');
    if ((body.advanceMinutes ?? 0) < 0) throw new LocalError(422, 'invalid_time', 'The demo clock only moves forward.');
    st.league.demoOffsetMs += (body.advanceMinutes ?? 0) * 60_000;
    await persist(new Set());
    return { ok: true, now: now() };
  }
  if (is('POST', 'leagues', ':id', 'seasons')) {
    const s = newSeason(st, String(body.name || 'Season'));
    await persist(new Set());
    return { id: s.id };
  }
  if (is('GET', 'seasons', ':id')) {
    const data = seasonData(r[1]);
    const t = now();
    const season = seasonOf(r[1]);
    const enrolled = new Set(season.enrolled);
    return {
      now: t,
      role: 'organizer',
      league: { id: st.league.id, name: st.league.name, timezone: st.league.timezone, clockMode: st.league.clockMode },
      season: { id: season.id, name: season.name, phase: season.phase ?? 'pilot', demoAssumptions: season.demoAssumptions, scoring: data.ctx.scoring, scoringConfirmedAt: season.scoringConfirmedAt, scoringFrozenAt: season.scoringFrozenAt, version: season.version },
      ruleVersions: season.ruleVersions,
      currentRules: data.ctx.ruleVersions.filter((v) => v.effectiveAt <= t).at(-1)?.rules ?? DEFAULT_OPERATIONAL_RULES,
      sessions: data.sessions.map((s) => {
        const eng = data.replay.engines[s.id];
        const x = eng.state;
        const ready = activationChecklist(eng, data.ctx.scoringConfirmed).every((c) => c.ok);
        return {
          id: s.id,
          label: s.label,
          localDate: s.localDate,
          scheduledStart: x.config.scheduledStart ?? s.scheduledStart.getTime(),
          scheduledEnd: x.config.scheduledEnd ?? s.scheduledEnd.getTime(),
          status: x.status,
          displayStatus: x.status === 'draft' && ready ? 'ready' : x.status,
          attendance: Object.values(x.players).filter((pp) => pp.intervals.length > 0).length,
          rsvpYes: Object.values(x.players).filter((pp) => pp.rsvp?.status === 'yes').length,
          rankedCompleted: x.matchOrder.filter((id) => x.matches[id].kind === 'ranked' && x.matches[id].status === 'completed' && x.matches[id].completion !== 'overrun').length,
          boundaryPolicy: x.config.boundaryPolicy,
          boundaryPolicyConfirmed: x.config.boundaryPolicyConfirmed,
          demoAssumptions: x.config.demoAssumptions,
        };
      }),
      roster: [...st.players].sort((a, b) => a.displayName.localeCompare(b.displayName)).map((pl) => ({ id: pl.id, name: pl.displayName, status: pl.status, enrolled: enrolled.has(pl.id) })),
      standings: standingsView(data),
    };
  }
  if (is('POST', 'seasons', ':id', 'confirm-scoring')) {
    if (body.tiePolicy === 'raw_rate_tiebreak' && !body.acknowledgeRawRateLossEffect)
      throw new LocalError(422, 'acknowledgement_required', 'Acknowledge that with a raw-rate tiebreak an extra loss can lower a tied rank.');
    return seasonChange(r[1], (season, t) => {
      if (season.scoringFrozenAt) throw new LocalError(409, 'scoring_frozen', 'Scoring rules are frozen: ranked play has started this season.');
      season.scoringRules = { ...season.scoringRules, tiePolicy: body.tiePolicy };
      season.scoringConfirmedAt = t;
      return { ok: true };
    });
  }
  if (is('POST', 'seasons', ':id', 'rules'))
    return seasonChange(r[1], (season, t) => {
      if (!String(body.reason ?? '').trim()) throw new LocalError(422, 'reason_required', 'Give a reason for the change.');
      const cur = season.ruleVersions.at(-1)!.settings;
      const s = body.settings ?? {};
      const durationModel = { ...cur.durationModel, ...(s.durationMedianMinutes !== undefined ? { medianMinutes: +s.durationMedianMinutes } : {}), ...(s.durationLogSd !== undefined ? { logSd: +s.durationLogSd } : {}) };
      const next: OperationalRules = {
        ...cur,
        version: season.ruleVersions.length + 1,
        flexTolerance: s.flexTolerance ?? cur.flexTolerance,
        startBufferMinutes: s.startBufferMinutes ?? cur.startBufferMinutes,
        holdingMinutes: s.holdingMinutes ?? cur.holdingMinutes,
        // Switching the rotation engine also switches the time rules that belong to it (ADR-003 Q3, Q4).
        ...(s.rotationEngine === 'v2' ? V2_ROTATION_RULES : s.rotationEngine === 'legacy' ? { rotationEngine: 'legacy' as const, startBufferMinutes: DEFAULT_OPERATIONAL_RULES.startBufferMinutes, ...SIMPLE_TIME_RULES } : {}),
        durationModel,
        meanSetMinutes: Math.round(lognormalMean(durationModel) * 10) / 10,
      };
      season.ruleVersions.push({ version: next.version, effectiveAt: t, settings: next, reason: body.reason, author: 'me', createdAt: t });
      return { ok: true, rules: next };
    });
  if (is('POST', 'seasons', ':id', 'players'))
    return seasonChange(r[1], (season) => {
      const name = String(body.displayName ?? '').trim();
      if (!name) throw new LocalError(400, 'invalid_input', 'Enter a display name.');
      const id = uuid();
      st.players.push({ id, displayName: name.slice(0, 60), status: 'active', createdAt: Date.now() });
      season.enrolled.push(id);
      return { id };
    });
  if (is('POST', 'seasons', ':id', 'enroll', ':pid'))
    return seasonChange(r[1], (season) => {
      if (!season.enrolled.includes(r[3])) season.enrolled.push(r[3]);
      return { ok: true };
    });
  if (is('PATCH', 'seasons', ':id', 'players', ':pid'))
    return seasonChange(r[1], () => {
      const pl = st.players.find((x) => x.id === r[3]);
      if (!pl) throw new LocalError(404, 'not_found', 'Player not found.');
      if (body.displayName) pl.displayName = String(body.displayName).trim().slice(0, 60);
      if (body.status) pl.status = body.status;
      for (const s of st.seasons) {
        s.version++;
        cache.delete(s.id);
      }
      return { ok: true };
    });
  if (is('POST', 'seasons', ':id', 'sessions'))
    return seasonChange(r[1], (season, t) => {
      const tz = st.league.timezone;
      const start = zonedToInstant(body.localDate, body.startTime, tz);
      const end = zonedToInstant(body.localDate, body.endTime, tz);
      if (!(end > start)) throw new LocalError(422, 'invalid_time', 'The session must end after it starts.');
      const id = uuid();
      st.sessions.push({ id, seasonId: season.id, label: String(body.label || 'Monday'), localDate: body.localDate, timezone: tz, scheduledStart: start, scheduledEnd: end, version: 1 });
      st.events[id] = [{ id: uuid(), seq: 1, sessionId: id, occurredAt: t, recordedAt: t, actor: 'me', type: 'session.configured', scheduledStart: start, scheduledEnd: end, boundaryPolicy: 'interrupt', boundaryPolicyConfirmed: true, demoAssumptions: season.demoAssumptions } as DomainEvent];
      // Every court is open for the whole session unless the organizer says otherwise.
      // `courts` is the list of court numbers in use (or a count, meaning courts 1..n).
      const raw: unknown = body.courts ?? 3;
      const list = (Array.isArray(raw) ? raw.map(Number) : Array.from({ length: Math.round(Number(raw)) }, (_, i) => i + 1)).filter((c, i, all) => Number.isInteger(c) && c >= 1 && c <= 5 && all.indexOf(c) === i).sort((x, y) => x - y);
      list.forEach((c, i) =>
        st.events[id].push({ id: uuid(), seq: i + 2, sessionId: id, occurredAt: t, recordedAt: t, actor: 'me', type: 'court.windows_set', court: c as CourtNo, windows: [{ start, end, status: 'confirmed', purpose: 'league' }], reason: 'Open for the whole session' } as DomainEvent),
      );
      void persist(new Set([id])).catch(() => {});
      return { id };
    });
  if (is('POST', 'sessions', ':id', 'delete')) return deleteSession(r[1], String(body.reason ?? '').trim());
  if (is('GET', 'seasons', ':id', 'public')) return publicView(seasonData(r[1]), now());
  if (is('GET', 'seasons', ':id', 'standings')) {
    const sids = new Set(st.sessions.filter((x) => x.seasonId === r[1]).map((x) => x.id));
    return { ...standingsView(seasonData(r[1])), publications: (st.publications ?? []).filter((p) => sids.has(p.sessionId)) };
  }
  if (is('GET', 'seasons', ':id', 'players', ':pid')) {
    const data = seasonData(r[1]);
    if (!(r[3] in data.ctx.names)) throw new LocalError(404, 'not_found', 'Player not found in this season.');
    return { timezone: st.league.timezone, ...playerHistory(data, r[3]) };
  }
  if (is('GET', 'seasons', ':id', 'audit'))
    return { timezone: st.league.timezone, ...auditView(seasonData(r[1])), deletions: (st.deletions ?? []).filter((d) => d.seasonId === r[1]).sort((a, b) => b.at - a.at) };
  if (is('GET', 'seasons', ':id', 'review')) return reviewView(seasonData(r[1]), st.forecasts as never);
  if (is('GET', 'sessions', ':id', 'live')) {
    await sweepExpired(r[1]);
    const s = sessionOf(r[1]);
    const data = seasonData(s.seasonId);
    const t = now();
    return { role: 'organizer', ...liveView(data, liveEngine(data, s.id, t), t, externalBusy(data.replay, s.id)) };
  }
  if (is('POST', 'sessions', ':id', 'commands')) {
    if (!body.idempotencyKey || !body.command?.type) throw new LocalError(400, 'invalid_input', 'Missing command.');
    return executeCommand(r[1], body.command as Command, body.idempotencyKey);
  }
  if (is('POST', 'sessions', ':id', 'preview')) {
    const s = sessionOf(r[1]);
    const data = seasonData(s.seasonId);
    const t = now();
    const eng = liveEngine(data, s.id, t);
    const events = data.logs.find((l) => l.sessionId === s.id)!.events;
    let seq = eng.state.lastSeq;
    let d;
    try {
      d = decide(body as Command, { engine: eng, now: t, actor: 'me', newId: uuid, form: formFor(data.replay, s.id), events, external: NO_EXTERNAL });
    } catch (e) {
      if (e instanceof DomainError) throw fromDomain(e);
      throw e;
    }
    const added = d.events.map((ne) => ({ ...ne, id: uuid(), seq: ++seq, sessionId: s.id, recordedAt: t, actor: 'me' }) as DomainEvent);
    let after: SeasonReplay;
    try {
      after = replaySeason(data.ctx, data.logs.map((l) => (l.sessionId === s.id ? { ...l, events: [...l.events, ...added] } : l)), { now: t });
    } catch (e) {
      if (e instanceof DomainError) throw new LocalError(409, 'history_conflict', `This change conflicts with recorded history: ${e.message}`);
      throw e;
    }
    const before = replaySeason(data.ctx, data.logs, { now: t });
    const sb = standingsView({ ...data, replay: before } as SeasonData);
    const sa = standingsView({ ...data, replay: after } as SeasonData);
    const balances = data.players
      .map((pl) => {
        const lb = before.ledger[pl.id];
        const la = after.ledger[pl.id];
        const bb = lb ? lb.delivered + lb.provisional - lb.credit : 0;
        const ba = la ? la.delivered + la.provisional - la.credit : 0;
        return { playerId: pl.id, name: pl.displayName, creditBefore: lb?.credit ?? 0, creditAfter: la?.credit ?? 0, balanceBefore: bb, balanceAfter: ba, deliveredBefore: lb?.delivered ?? 0, deliveredAfter: la?.delivered ?? 0, rankedMinutesBefore: lb?.rankedMinutes ?? 0, rankedMinutesAfter: la?.rankedMinutes ?? 0 };
      })
      .filter((x) => Math.abs(x.balanceBefore - x.balanceAfter) > 0.005 || x.deliveredBefore !== x.deliveredAfter || Math.abs(x.rankedMinutesBefore - x.rankedMinutesAfter) > 0.01);
    const standings = sa.rows
      .map((row) => {
        const old = sb.rows.find((x) => x.playerId === row.playerId)!;
        return { playerId: row.playerId, name: row.name, winsBefore: old.wins, winsAfter: row.wins, appsBefore: old.appearances, appsAfter: row.appearances, rankBefore: old.rank, rankAfter: row.rank };
      })
      .filter((x) => x.winsBefore !== x.winsAfter || x.appsBefore !== x.appsAfter || x.rankBefore !== x.rankAfter);
    return { warnings: d.warnings, balances, standings, note: 'Actual assignments and the original suggestion snapshots are unchanged; only the accounting below is replayed.' };
  }
  if (is('POST', 'sessions', ':id', 'forecast')) return runForecast(r[1], body);
  if (is('POST', 'sessions', ':id', 'coach-tradeoff')) {
    const opts = { trajectories: 100, seed: 4242 };
    const without = await runForecast(r[1], opts, undefined, false);
    const withCoach = await runForecast(r[1], opts, coachWhatIf(body.court, body.players), false);
    return { without: without.ranked, with: withCoach.ranked, coachSets: withCoach.coach, difference: without.ranked.mean !== null && withCoach.ranked.mean !== null ? withCoach.ranked.mean - without.ranked.mean : null, trajectories: 100 };
  }
  throw new LocalError(404, 'not_found', `Unknown route ${method} ${path}`);
}

/** For the demo builder: direct access to the in-memory state while constructing it. */
export function setStateForBuild(st: StoreState | null) {
  suspended = st !== null;
  state = st;
  cache.clear();
}
export function currentState() {
  return state;
}
export function storageKind() {
  return persistence?.kind ?? 'memory';
}
