// Deterministic session/season reducer. Applies domain events in effective-time
// order and integrates opportunity credit and time buckets between breakpoints.
// Pure: no I/O, no clock reads. Shared by the server, forecasts and simulations.

import {
  DomainError,
  MINUTE,
  type BoundaryPolicy,
  type CourtNo,
  type CourtWindow,
  type DomainEvent,
  type Instant,
  type MatchId,
  type MatchKind,
  type OperationalRules,
  type PlayerId,
  type ProposalSnapshot,
  type ScoringRules,
  type SetScore,
  type Teams,
  DEFAULT_OPERATIONAL_RULES,
  blockingBufferMinutes,
  DEFAULT_SCORING_RULES,
} from './types';
import { FreSession } from './v2/fre';
import { validateSetScore } from './scoring';

export type PlayerStatus = 'absent' | 'ready' | 'reserved' | 'playing' | 'resting' | 'left';
export type SessionStatus = 'draft' | 'ready' | 'live' | 'closed' | 'reopened';
export type MatchStatus = 'reserved' | 'in_progress' | 'completed' | 'interrupted' | 'cancelled';
export type ResultStatus = 'pending' | 'validated' | 'corrected' | 'voided' | 'none';
export type Completion = 'within' | 'grace' | 'overrun';

export interface RuleVersionEntry {
  effectiveAt: Instant;
  rules: OperationalRules;
}

export interface SeasonContext {
  names: Record<PlayerId, string>;
  scoring: ScoringRules;
  ruleVersions: RuleVersionEntry[]; // sorted by effectiveAt
  scoringConfirmed: boolean; // launch decision A acknowledged
  timezone?: string; // display only (messages)
}

export function defaultContext(names: Record<PlayerId, string> = {}): SeasonContext {
  return {
    names,
    scoring: DEFAULT_SCORING_RULES,
    ruleVersions: [{ effectiveAt: 0, rules: DEFAULT_OPERATIONAL_RULES }],
    scoringConfirmed: true,
  };
}

export function rulesAt(ctx: SeasonContext, t: Instant): OperationalRules {
  let r = ctx.ruleVersions[0]?.rules ?? DEFAULT_OPERATIONAL_RULES;
  for (const v of ctx.ruleVersions) if (v.effectiveAt <= t) r = v.rules;
  return r;
}

export interface LedgerEntry {
  credit: number; // O_i accumulated opportunity credit
  delivered: number; // completed full ranked sets physically delivered
  provisional: number; // active ranked reservations/in-progress debits
  eligibleMinutes: number;
  rankedMinutes: number;
  coachMinutes: number;
  partialMinutes: number;
  readyWait: number;
  reservedWait: number;
  rest: number;
  sessionsAttended: number;
  coachSets: number;
  partners: Record<PlayerId, number>;
  opponents: Record<PlayerId, number>;
}

export function newLedgerEntry(): LedgerEntry {
  return {
    credit: 0,
    delivered: 0,
    provisional: 0,
    eligibleMinutes: 0,
    rankedMinutes: 0,
    coachMinutes: 0,
    partialMinutes: 0,
    readyWait: 0,
    reservedWait: 0,
    rest: 0,
    sessionsAttended: 0,
    coachSets: 0,
    partners: {},
    opponents: {},
  };
}

export interface PlayerSession {
  id: PlayerId;
  present: boolean;
  status: PlayerStatus;
  matchId: MatchId | null;
  readySince: Instant | null;
  plannedDeparture: Instant | null;
  intervals: { start: Instant; end: Instant | null }[];
  rsvp: { status: 'yes' | 'maybe' | 'no'; expectedArrival: Instant | null; expectedDeparture: Instant | null } | null;
  consent: boolean;
  consentHistory: { at: Instant; consent: boolean; source: string }[];
  readyWait: number;
  reservedWait: number;
  rankedPlay: number;
  coachPlay: number;
  partialPlay: number;
  rest: number;
  eligible: number;
  waitSpells: { start: Instant; minutes: number; terminal: boolean }[];
  restSpells: { start: Instant; end: Instant | null }[];
  lastPartner: PlayerId | null;
  completedRanked: MatchId[];
  refusals: { at: Instant; reason: string }[];
  coachSets: number;
}

export interface ResultRevision {
  rev: number;
  kind: 'recorded' | 'corrected' | 'voided';
  score: SetScore | null;
  winnerTeam: 0 | 1 | null;
  at: Instant;
  actor: string;
  reason: string | null;
}

export interface MatchState {
  id: MatchId;
  sessionId: string;
  kind: MatchKind;
  court: CourtNo;
  players: PlayerId[];
  teams: Teams | null;
  status: MatchStatus;
  reservedAt: Instant;
  reservedBy: string;
  expiresAt: Instant;
  startedAt: Instant | null;
  endedAt: Instant | null;
  endReason: string | null;
  segments: { court: CourtNo; start: Instant; end: Instant | null; reason: string | null }[];
  extension: { until: Instant; reason: string; venueConfirmation: string } | null;
  completion: Completion | null;
  results: ResultRevision[];
  playerMinutes: Record<PlayerId, number>;
  snapshot: ProposalSnapshot;
  substitutions: { outPlayer: PlayerId; inPlayer: PlayerId; reason: string }[];
}

export interface CourtState {
  no: CourtNo;
  windows: CourtWindow[];
  revision: number;
  withdrawnAt: Instant | null;
  withdrawReason: string | null;
  matchId: MatchId | null;
  holdUntil: Instant | null;
  holdUsed: boolean;
}

export interface SessionConfig {
  scheduledStart: Instant | null;
  scheduledEnd: Instant | null;
  boundaryPolicy: BoundaryPolicy;
  boundaryPolicyConfirmed: boolean;
  demoAssumptions: boolean;
}

export interface Incident {
  at: Instant;
  kind: 'overrun' | 'court_withdrawn' | 'interrupted' | 'expired';
  matchId: MatchId | null;
  court: CourtNo | null;
  detail: string;
}

export interface SessionState {
  sessionId: string;
  status: SessionStatus;
  config: SessionConfig;
  activatedAt: Instant | null;
  closedAt: Instant | null;
  coachingEnabled: boolean;
  coach: { available: boolean; from: Instant | null; until: Instant | null };
  courts: Record<number, CourtState>;
  players: Record<PlayerId, PlayerSession>;
  matches: Record<MatchId, MatchState>;
  matchOrder: MatchId[];
  incidents: Incident[];
  clock: Instant; // accounting has been integrated up to here
  started: boolean; // clock initialised
  eventsApplied: number;
  lastSeq: number;
}

export function newSessionState(sessionId: string): SessionState {
  const courts: Record<number, CourtState> = {};
  for (let c = 1; c <= 5; c++)
    courts[c] = { no: c, windows: [], revision: 0, withdrawnAt: null, withdrawReason: null, matchId: null, holdUntil: null, holdUsed: false };
  return {
    sessionId,
    status: 'draft',
    config: { scheduledStart: null, scheduledEnd: null, boundaryPolicy: 'interrupt', boundaryPolicyConfirmed: false, demoAssumptions: false },
    activatedAt: null,
    closedAt: null,
    coachingEnabled: false,
    coach: { available: false, from: null, until: null },
    courts,
    players: {},
    matches: {},
    matchOrder: [],
    incidents: [],
    clock: 0,
    started: false,
    eventsApplied: 0,
    lastSeq: 0,
  };
}

function newPlayerSession(id: PlayerId): PlayerSession {
  return {
    id,
    present: false,
    status: 'absent',
    matchId: null,
    readySince: null,
    plannedDeparture: null,
    intervals: [],
    rsvp: null,
    consent: false,
    consentHistory: [],
    readyWait: 0,
    reservedWait: 0,
    rankedPlay: 0,
    coachPlay: 0,
    partialPlay: 0,
    rest: 0,
    eligible: 0,
    waitSpells: [],
    restSpells: [],
    lastPartner: null,
    completedRanked: [],
    refusals: [],
    coachSets: 0,
  };
}

export function resultStatus(m: MatchState): ResultStatus {
  if (m.kind !== 'ranked' || m.status !== 'completed') return 'none';
  const last = m.results[m.results.length - 1];
  if (!last) return 'pending';
  if (last.kind === 'voided') return 'voided';
  return m.results.length > 1 ? 'corrected' : 'validated';
}

export function currentResult(m: MatchState): ResultRevision | null {
  const last = m.results[m.results.length - 1];
  return last && last.kind !== 'voided' ? last : null;
}

/** A result counts in standings only if the ranked set completed within authorization and is validated. */
export function countsInStandings(m: MatchState): boolean {
  if (m.kind !== 'ranked' || m.status !== 'completed') return false;
  if (m.completion !== 'within' && m.completion !== 'grace') return false;
  const s = resultStatus(m);
  return s === 'validated' || s === 'corrected';
}

export function windowAt(court: CourtState, t: Instant, opts: { purpose?: CourtWindow['purpose'] | 'any' } = {}): CourtWindow | null {
  for (const w of court.windows) {
    if (w.status !== 'confirmed') continue;
    if (opts.purpose && opts.purpose !== 'any' && w.purpose !== opts.purpose) continue;
    if (w.start <= t && t < w.end) return w;
  }
  return null;
}

export function validateWindows(windows: CourtWindow[]): string | null {
  const sorted = [...windows].sort((a, b) => a.start - b.start);
  for (const w of sorted) {
    if (!(w.end > w.start)) return 'A window must end after it starts.';
    if (w.status !== 'confirmed' && w.status !== 'provisional') return 'Unknown window status.';
    if (w.purpose !== 'league' && w.purpose !== 'development') return 'Unknown window purpose.';
  }
  for (let i = 1; i < sorted.length; i++)
    if (sorted[i].start < sorted[i - 1].end) return 'Windows on the same court overlap or contradict each other.';
  return null;
}

/**
 * The SessionEngine wraps a SessionState and the season-wide ledger.
 * Events must be applied in non-decreasing effective time; use replaySeason()
 * for histories containing back-dated entries or corrections.
 */
export class SessionEngine {
  /**
   * V2 Fair Rotation Engine ledger for this session, kept in step with every applied event (a shadow of the
   * recorded facts). It never affects the legacy ledger. If it cannot follow an event it stops and records why;
   * the session carries on with the legacy engine.
   */
  v2: FreSession | null;
  v2Error: string | null = null;
  /** Ranked sets played in earlier sessions of the season (start time and teams). Read-only; set by the season replay. */
  priorPairs: { at: Instant; teams: Teams }[] = [];

  constructor(
    public state: SessionState,
    public ledger: Record<PlayerId, LedgerEntry>,
    public ctx: SeasonContext,
    v2?: FreSession | null,
  ) {
    this.v2 = v2 === undefined ? new FreSession({ seed: state.sessionId }) : v2;
  }

  static create(sessionId: string, ctx: SeasonContext, ledger: Record<PlayerId, LedgerEntry> = {}): SessionEngine {
    return new SessionEngine(newSessionState(sessionId), ledger, ctx);
  }

  clone(): SessionEngine {
    const c = new SessionEngine(structuredClone(this.state), structuredClone(this.ledger), this.ctx, this.v2 ? this.v2.clone() : null);
    c.v2Error = this.v2Error;
    c.priorPairs = this.priorPairs;
    return c;
  }

  /** Apply one recorded event to the V2 ledger. Facts are recorded as they happened (force), never refused. */
  private mirror(e: DomainEvent, at: Instant): void {
    const v = this.v2;
    if (!v || this.v2Error) return;
    const t = Math.round(at); // the exact ledger works in whole milliseconds
    try {
      const courtWindows = (no: number): [number, number][] =>
        this.state.courts[no].windows.filter((w) => w.status === 'confirmed' && w.purpose === 'league').map((w) => [w.start, w.end]);
      switch (e.type) {
        case 'court.windows_set':
        case 'court.withdrawn':
          v.setWindows(String(e.court), courtWindows(e.court), t, false);
          break;
        case 'player.checked_in':
          v.addPlayer(e.playerId);
          v.checkIn(e.playerId, t);
          if (e.plannedDeparture !== null) v.setPlannedDeparture(e.playerId, e.plannedDeparture, t);
          break;
        case 'player.departure_planned':
          v.addPlayer(e.playerId);
          v.setPlannedDeparture(e.playerId, e.plannedDeparture, t);
          break;
        case 'player.rest_started':
          v.rest(e.playerId, t, e.reason ?? 'voluntary rest');
          break;
        case 'player.rest_ended':
          v.returnFromRest(e.playerId, t);
          break;
        case 'player.left':
          v.depart(e.playerId, t);
          break;
        case 'match.reserved':
          if (!v.courts.has(String(e.court))) v.setWindows(String(e.court), courtWindows(e.court), t, false);
          v.confirm(e.matchId, String(e.court), e.players, t, e.kind === 'ranked' && e.teams ? (e.teams as [[string, string], [string, string]]) : null, e.kind === 'ranked', true);
          break;
        case 'match.cancelled':
          v.cancel(e.matchId, t, e.reason);
          break;
        case 'match.started':
          v.start([e.matchId], t, true);
          break;
        case 'match.completed':
          v.finish(e.matchId, t, true, null);
          this.mirrorResult(e.matchId, e.score ? (e.score.gamesA > e.score.gamesB ? 0 : 1) : null);
          break;
        case 'match.interrupted':
          v.finish(e.matchId, t, false, null, e.reason);
          break;
        case 'match.relocated':
          v.relocate(e.matchId, String(e.toCourt), t);
          break;
        case 'result.recorded':
        case 'result.corrected':
          this.mirrorResult(e.matchId, e.score.gamesA > e.score.gamesB ? 0 : 1);
          break;
        case 'result.voided':
          this.mirrorResult(e.matchId, null);
          break;
        default:
          break;
      }
    } catch (err) {
      this.v2Error = `${e.type} at seq ${e.seq}: ${(err as Error).message}`;
    }
  }

  /** Record who won a finished ranked set, for the "split the last winning partners" rule. Only a player's latest set counts. */
  private mirrorResult(matchId: string, winner: 0 | 1 | null): void {
    const m = this.v2?.matches.get(matchId);
    if (!m || !m.ranked || !m.teams || m.state !== 'finalized') return;
    for (const q of m.players) {
      const p = this.v2!.players.get(q)!;
      const later = [...this.v2!.matches.values()].some((x) => x !== m && x.ranked && x.players.includes(q) && (x.state === 'playing' || ((x.state === 'finalized' || x.state === 'abandoned') && (x.endedAt ?? 0) > (m.endedAt ?? 0))));
      if (later) continue;
      const team = m.teams[0].includes(q) ? m.teams[0] : m.teams[1];
      p.lastRankedPartner = winner === null ? null : team.find((x) => x !== q)!;
      p.lastRankedWon = winner === null ? null : m.teams[winner].includes(q);
    }
  }

  rules(t: Instant = this.state.clock): OperationalRules {
    return rulesAt(this.ctx, t);
  }

  player(id: PlayerId): PlayerSession {
    let p = this.state.players[id];
    if (!p) p = this.state.players[id] = newPlayerSession(id);
    return p;
  }

  led(id: PlayerId): LedgerEntry {
    let l = this.ledger[id];
    if (!l) l = this.ledger[id] = newLedgerEntry();
    return l;
  }

  match(id: MatchId): MatchState {
    const m = this.state.matches[id];
    if (!m) throw new DomainError('not_found', 'That match no longer exists.');
    return m;
  }

  activeMatches(): MatchState[] {
    return this.state.matchOrder.map((id) => this.state.matches[id]).filter((m) => m.status === 'reserved' || m.status === 'in_progress');
  }

  coachMatch(): MatchState | null {
    return this.activeMatches().find((m) => m.kind === 'coach') ?? null;
  }

  /** End of booking authorization for the current segment of a match. */
  authorizedEnd(m: MatchState): Instant {
    const seg = m.segments[m.segments.length - 1];
    const at = seg ? seg.start : m.reservedAt;
    const court = this.state.courts[m.court];
    const w = windowAt(court, at, { purpose: 'any' });
    let end = w ? w.end : at;
    if (m.extension && m.extension.until > end) end = m.extension.until;
    return end;
  }

  isEligible(p: PlayerSession): boolean {
    if (!p.present) return false;
    if (p.status === 'ready') return true;
    if ((p.status === 'reserved' || p.status === 'playing') && p.matchId) return this.state.matches[p.matchId]?.kind === 'ranked';
    return false;
  }

  /** Number of courts contributing ranked supply at instant x (before the player cap). */
  usableCourtsAt(x: Instant): number {
    const buffer = blockingBufferMinutes(this.rules(x)) * MINUTE;
    let n = 0;
    for (const c of Object.values(this.state.courts)) {
      const m = c.matchId ? this.state.matches[c.matchId] : null;
      if (m) {
        if (m.kind === 'coach') continue;
        if (x < this.authorizedEnd(m)) n++;
        continue;
      }
      const w = windowAt(c, x, { purpose: 'league' });
      if (w && w.end - x >= buffer) n++;
    }
    return n;
  }

  creditRateAt(x: Instant): { rate: number; n: number; usable: number; capped: number } {
    let n = 0;
    for (const p of Object.values(this.state.players)) if (this.isEligible(p)) n++;
    const usable = this.usableCourtsAt(x);
    const capped = Math.min(usable, Math.floor(n / 4));
    const mu = this.rules(x).meanSetMinutes;
    return { rate: n > 0 ? (4 * capped) / (mu * n) : 0, n, usable, capped };
  }

  private breakpoints(from: Instant, to: Instant): Instant[] {
    const pts = new Set<number>();
    const buffers = new Set(this.ctx.ruleVersions.map((v) => blockingBufferMinutes(v.rules)));
    if (!buffers.size) buffers.add(blockingBufferMinutes(DEFAULT_OPERATIONAL_RULES));
    const add = (t: number) => {
      if (t > from && t < to) pts.add(t);
    };
    for (const c of Object.values(this.state.courts))
      for (const w of c.windows) {
        add(w.start);
        add(w.end);
        for (const b of buffers) add(w.end - b * MINUTE);
      }
    for (const m of this.activeMatches()) {
      add(this.authorizedEnd(m));
      if (m.extension) add(m.extension.until);
    }
    for (const v of this.ctx.ruleVersions) add(v.effectiveAt);
    return [...pts].sort((a, b) => a - b);
  }

  /** Integrate credit and time buckets from the current clock to t. */
  advanceTo(t: Instant): void {
    const s = this.state;
    if (!s.started) {
      s.clock = t;
      s.started = true;
      return;
    }
    if (t < s.clock - 1e-6) throw new DomainError('out_of_order', 'Event is earlier than recorded history; full replay required.');
    if (t <= s.clock) return;
    const points = [s.clock, ...this.breakpoints(s.clock, t), t];
    for (let i = 0; i + 1 < points.length; i++) this.accrue(points[i], points[i + 1]);
    s.clock = t;
  }

  private accrue(a: Instant, b: Instant): void {
    const dt = (b - a) / MINUTE;
    if (dt <= 0) return;
    const mid = (a + b) / 2;
    const { rate } = this.creditRateAt(mid);
    for (const p of Object.values(this.state.players)) {
      if (!p.present) continue;
      const l = this.led(p.id);
      if (this.isEligible(p)) {
        l.credit += rate * dt;
        l.eligibleMinutes += dt;
        p.eligible += dt;
      }
      switch (p.status) {
        case 'ready':
          p.readyWait += dt;
          l.readyWait += dt;
          break;
        case 'reserved':
          p.reservedWait += dt;
          l.reservedWait += dt;
          break;
        case 'playing': {
          const m = p.matchId ? this.state.matches[p.matchId] : null;
          if (m) m.playerMinutes[p.id] = (m.playerMinutes[p.id] ?? 0) + dt;
          break;
        }
        case 'resting':
          p.rest += dt;
          l.rest += dt;
          break;
      }
    }
  }

  private endReadySpell(p: PlayerSession, t: Instant, terminal: boolean): void {
    if (p.status === 'ready' && p.readySince !== null) {
      p.waitSpells.push({ start: p.readySince, minutes: (t - p.readySince) / MINUTE, terminal });
    }
    p.readySince = null;
  }

  private becomeReady(p: PlayerSession, t: Instant): void {
    p.status = 'ready';
    p.matchId = null;
    p.readySince = t;
  }

  private freeCourt(m: MatchState): void {
    const c = this.state.courts[m.court];
    if (c.matchId === m.id) c.matchId = null;
  }

  private classifyMinutes(m: MatchState, bucket: 'rankedPlay' | 'coachPlay' | 'partialPlay'): void {
    const ledgerKey = bucket === 'rankedPlay' ? 'rankedMinutes' : bucket === 'coachPlay' ? 'coachMinutes' : 'partialMinutes';
    for (const id of m.players) {
      const mins = m.playerMinutes[id] ?? 0;
      this.player(id)[bucket] += mins;
      this.led(id)[ledgerKey] += mins;
    }
  }

  /** Apply one event at its effective time. Enforces physical invariants. */
  apply(e: DomainEvent, at: Instant = e.occurredAt): void {
    const s = this.state;
    this.advanceTo(at);
    const t = at;
    s.eventsApplied++;
    if (e.seq > s.lastSeq) s.lastSeq = e.seq;
    switch (e.type) {
      case 'session.configured':
        s.config = {
          scheduledStart: e.scheduledStart,
          scheduledEnd: e.scheduledEnd,
          boundaryPolicy: e.boundaryPolicy,
          boundaryPolicyConfirmed: e.boundaryPolicyConfirmed,
          demoAssumptions: e.demoAssumptions,
        };
        if (s.status === 'draft' || s.status === 'ready') s.status = 'draft';
        break;
      case 'session.activated':
        s.status = 'live';
        s.activatedAt = t;
        break;
      case 'session.closed': {
        if (this.activeMatches().some((m) => m.status === 'in_progress'))
          throw new DomainError('invalid_state', 'Resolve matches in progress before closing.');
        for (const p of Object.values(s.players)) if (p.present) this.leave(p, t, true);
        s.status = 'closed';
        s.closedAt = t;
        break;
      }
      case 'session.reopened':
        s.status = 'reopened';
        break;
      case 'session.coaching_set':
        s.coachingEnabled = e.enabled;
        break;
      case 'court.windows_set': {
        const err = validateWindows(e.windows);
        if (err) throw new DomainError('invalid_windows', err);
        const c = s.courts[e.court];
        if (!c) throw new DomainError('invalid_court', 'Courts are numbered 1 to 5.');
        c.windows = [...e.windows].sort((a, b) => a.start - b.start);
        c.revision++;
        break;
      }
      case 'court.withdrawn': {
        const c = s.courts[e.court];
        c.windows = c.windows
          .filter((w) => w.start < t)
          .map((w) => (w.end > t ? { ...w, end: t } : w));
        c.withdrawnAt = t;
        c.withdrawReason = e.reason;
        c.revision++;
        s.incidents.push({ at: t, kind: 'court_withdrawn', matchId: c.matchId, court: c.no, detail: e.reason });
        break;
      }
      case 'court.hold_started': {
        const c = s.courts[e.court];
        c.holdUntil = e.until;
        c.holdUsed = true;
        break;
      }
      case 'coach.availability_set':
        s.coach = { available: e.available, from: e.from, until: e.until };
        break;
      case 'coach.consent_set': {
        const p = this.player(e.playerId);
        p.consent = e.consent;
        p.consentHistory.push({ at: t, consent: e.consent, source: e.source });
        break;
      }
      case 'player.rsvp_set': {
        const p = this.player(e.playerId);
        p.rsvp = { status: e.status, expectedArrival: e.expectedArrival, expectedDeparture: e.expectedDeparture };
        break;
      }
      case 'player.checked_in': {
        const p = this.player(e.playerId);
        if (p.present) throw new DomainError('invalid_state', 'Player is already checked in.');
        if (p.intervals.length === 0) this.led(p.id).sessionsAttended++;
        p.present = true;
        p.intervals.push({ start: t, end: null });
        p.plannedDeparture = e.plannedDeparture;
        this.becomeReady(p, t);
        break;
      }
      case 'player.departure_planned':
        this.player(e.playerId).plannedDeparture = e.plannedDeparture;
        break;
      case 'player.rest_started': {
        const p = this.player(e.playerId);
        if (!p.present || p.status !== 'ready')
          throw new DomainError('invalid_state', `${this.name(p.id)} must be checked in and ready to start a rest (currently ${p.status}).`);
        this.endReadySpell(p, t, false);
        p.status = 'resting';
        p.restSpells.push({ start: t, end: null });
        break;
      }
      case 'player.rest_ended': {
        const p = this.player(e.playerId);
        if (p.status !== 'resting') throw new DomainError('invalid_state', `${this.name(p.id)} is not resting.`);
        const sp = p.restSpells[p.restSpells.length - 1];
        if (sp) sp.end = t;
        this.becomeReady(p, t);
        break;
      }
      case 'player.left': {
        const p = this.player(e.playerId);
        if (!p.present) throw new DomainError('invalid_state', `${this.name(p.id)} is not checked in.`);
        if (p.status === 'reserved' || p.status === 'playing')
          throw new DomainError('invalid_state', `${this.name(p.id)} is assigned to a match; cancel or interrupt it first.`);
        this.leave(p, t, true);
        break;
      }
      case 'player.ranked_refusal':
        this.player(e.playerId).refusals.push({ at: t, reason: e.reason });
        break;
      case 'match.reserved': {
        if (s.matches[e.matchId]) throw new DomainError('duplicate', 'Match already exists.');
        const c = s.courts[e.court];
        if (!c) throw new DomainError('invalid_court', 'Courts are numbered 1 to 5.');
        if (c.matchId) throw new DomainError('court_busy', `Court ${e.court} is already assigned.`);
        const need = e.kind === 'ranked' ? 4 : 3;
        if (e.players.length !== need || new Set(e.players).size !== need)
          throw new DomainError('invalid_players', `A ${e.kind} match needs ${need} distinct players.`);
        if (e.kind === 'coach' && this.coachMatch()) throw new DomainError('coach_busy', 'The coach is already assigned.');
        for (const id of e.players) {
          const p = this.player(id);
          if (!p.present || p.status !== 'ready')
            throw new DomainError('player_busy', `${this.name(id)} is not ready (currently ${p.status}).`);
        }
        const m: MatchState = {
          id: e.matchId,
          sessionId: s.sessionId,
          kind: e.kind,
          court: e.court,
          players: [...e.players],
          teams: e.teams,
          status: 'reserved',
          reservedAt: t,
          reservedBy: e.actor,
          expiresAt: e.expiresAt,
          startedAt: null,
          endedAt: null,
          endReason: null,
          segments: [],
          extension: null,
          completion: null,
          results: [],
          playerMinutes: {},
          snapshot: e.snapshot,
          substitutions: [],
        };
        s.matches[m.id] = m;
        s.matchOrder.push(m.id);
        c.matchId = m.id;
        for (const id of e.players) {
          const p = this.player(id);
          this.endReadySpell(p, t, false);
          p.status = 'reserved';
          p.matchId = m.id;
          if (e.kind === 'ranked') this.led(id).provisional++;
        }
        break;
      }
      case 'match.cancelled': {
        const m = this.match(e.matchId);
        if (m.status !== 'reserved') throw new DomainError('invalid_state', 'Only a reserved match that has not started can be cancelled.');
        m.status = 'cancelled';
        m.endedAt = t;
        m.endReason = e.reason;
        this.freeCourt(m);
        for (const id of m.players) {
          const p = this.player(id);
          if (m.kind === 'ranked') this.led(id).provisional--;
          this.becomeReady(p, t);
        }
        if (e.expired) s.incidents.push({ at: t, kind: 'expired', matchId: m.id, court: m.court, detail: 'Reservation expired before start' });
        break;
      }
      case 'match.started': {
        const m = this.match(e.matchId);
        if (m.status !== 'reserved') throw new DomainError('invalid_state', 'Only a reserved match can start.');
        if (t >= m.expiresAt) throw new DomainError('expired', 'The reservation expired.');
        m.status = 'in_progress';
        m.startedAt = t;
        m.segments.push({ court: m.court, start: t, end: null, reason: null });
        const court = s.courts[m.court];
        court.holdUsed = false;
        court.holdUntil = null;
        for (const id of m.players) {
          const p = this.player(id);
          p.status = 'playing';
        }
        if (m.kind === 'ranked' && m.teams) this.recordEncounter(m.teams);
        if (m.kind === 'coach')
          for (const id of m.players) {
            this.player(id).coachSets++;
            this.led(id).coachSets++;
          }
        break;
      }
      case 'match.completed': {
        const m = this.match(e.matchId);
        if (m.status !== 'in_progress') throw new DomainError('invalid_state', 'Only a match in progress can be completed.');
        if (m.startedAt !== null && t < m.startedAt) throw new DomainError('invalid_time', 'Completion cannot be before the start.');
        const authEnd = this.authorizedEnd(m);
        const seg = m.segments[m.segments.length - 1];
        const windowEnd = windowAt(s.courts[seg.court], seg.start, { purpose: 'any' })?.end ?? seg.start;
        m.completion = t <= windowEnd ? 'within' : t <= authEnd ? 'grace' : 'overrun';
        this.finishMatch(m, t, 'completed', 'Full set completed');
        if (m.kind === 'ranked') {
          for (const id of m.players) {
            const l = this.led(id);
            l.provisional--;
            l.delivered++; // physically delivered full set, regardless of result validity
          }
          this.classifyMinutes(m, 'rankedPlay');
          if (m.completion === 'overrun')
            s.incidents.push({ at: t, kind: 'overrun', matchId: m.id, court: seg.court, detail: 'Completed after the booking boundary without recorded permission; no ranked result.' });
          else for (const id of m.players) this.player(id).completedRanked.push(m.id);
          if (e.score) this.addResult(m, 'recorded', e.score, t, e.actor, null);
        } else {
          this.classifyMinutes(m, 'coachPlay');
        }
        break;
      }
      case 'match.interrupted': {
        const m = this.match(e.matchId);
        if (m.status !== 'in_progress') throw new DomainError('invalid_state', 'Only a match in progress can be interrupted.');
        if (m.startedAt !== null && t < m.startedAt) throw new DomainError('invalid_time', 'Interruption cannot be before the start.');
        this.finishMatch(m, t, 'interrupted', e.reason);
        if (m.kind === 'ranked') {
          for (const id of m.players) this.led(id).provisional--; // pilot rule: refund the provisional full-set debit
          this.classifyMinutes(m, 'partialPlay');
        } else this.classifyMinutes(m, 'coachPlay');
        s.incidents.push({ at: t, kind: 'interrupted', matchId: m.id, court: m.court, detail: e.reason });
        break;
      }
      case 'match.relocated': {
        const m = this.match(e.matchId);
        if (m.status !== 'in_progress') throw new DomainError('invalid_state', 'Only a match in progress can be relocated.');
        const dest = s.courts[e.toCourt];
        if (!dest) throw new DomainError('invalid_court', 'Courts are numbered 1 to 5.');
        if (dest.matchId) throw new DomainError('court_busy', `Court ${e.toCourt} is in use.`);
        if (!windowAt(dest, t, { purpose: m.kind === 'ranked' ? 'league' : 'any' }))
          throw new DomainError('court_closed', `Court ${e.toCourt} is not confirmed open now.`);
        const seg = m.segments[m.segments.length - 1];
        const prevAuth = this.authorizedEnd(m);
        if (t > prevAuth)
          s.incidents.push({ at: t, kind: 'overrun', matchId: m.id, court: seg.court, detail: `Played ${Math.round((t - prevAuth) / MINUTE)} min past Court ${seg.court}'s authorization before relocating.` });
        seg.end = t;
        this.freeCourt(m);
        m.court = e.toCourt;
        m.extension = null;
        m.segments.push({ court: e.toCourt, start: t, end: null, reason: e.reason });
        dest.matchId = m.id;
        break;
      }
      case 'match.extension_granted': {
        const m = this.match(e.matchId);
        if (m.status !== 'in_progress' && m.status !== 'reserved') throw new DomainError('invalid_state', 'Extensions apply to active matches.');
        m.extension = { until: e.until, reason: e.reason, venueConfirmation: e.venueConfirmation };
        break;
      }
      case 'result.recorded': {
        const m = this.match(e.matchId);
        if (m.kind !== 'ranked' || m.status !== 'completed') throw new DomainError('invalid_state', 'Results are recorded only for completed ranked sets.');
        if (m.results.length) throw new DomainError('invalid_state', 'A result already exists; use a correction.');
        this.addResult(m, 'recorded', e.score, t, e.actor, e.reason ?? null);
        break;
      }
      case 'result.corrected': {
        const m = this.match(e.matchId);
        if (m.kind !== 'ranked' || m.status !== 'completed') throw new DomainError('invalid_state', 'Only completed ranked results can be corrected.');
        this.addResult(m, 'corrected', e.score, t, e.actor, e.reason);
        break;
      }
      case 'result.voided': {
        const m = this.match(e.matchId);
        if (m.kind !== 'ranked' || m.status !== 'completed') throw new DomainError('invalid_state', 'Only completed ranked results can be voided.');
        m.results.push({ rev: m.results.length + 1, kind: 'voided', score: null, winnerTeam: null, at: t, actor: e.actor, reason: e.reason });
        break;
      }
      case 'attendance.corrected':
      case 'rest.backdated':
      case 'participation.corrected':
        // Accounting effect is applied by replaySeason() preprocessing; the event itself is audit only.
        break;
      default: {
        const never: never = e;
        throw new DomainError('unknown_event', `Unknown event ${(never as DomainEvent).type}`);
      }
    }    this.mirror(e, t);
  }

  private addResult(m: MatchState, kind: 'recorded' | 'corrected', score: SetScore, t: Instant, actor: string, reason: string | null) {
    const v = validateSetScore(score, this.ctx.scoring.setFormat);
    if (!v.ok) throw new DomainError('invalid_score', v.message);
    m.results.push({ rev: m.results.length + 1, kind, score, winnerTeam: v.winner, at: t, actor, reason });
  }

  private recordEncounter(teams: Teams) {
    for (const [a, b] of teams) {
      const la = this.led(a);
      const lb = this.led(b);
      la.partners[b] = (la.partners[b] ?? 0) + 1;
      lb.partners[a] = (lb.partners[a] ?? 0) + 1;
      this.player(a).lastPartner = b;
      this.player(b).lastPartner = a;
    }
    for (const x of teams[0])
      for (const y of teams[1]) {
        const lx = this.led(x);
        const ly = this.led(y);
        lx.opponents[y] = (lx.opponents[y] ?? 0) + 1;
        ly.opponents[x] = (ly.opponents[x] ?? 0) + 1;
      }
  }

  private finishMatch(m: MatchState, t: Instant, status: 'completed' | 'interrupted', reason: string) {
    m.status = status;
    m.endedAt = t;
    m.endReason = reason;
    const seg = m.segments[m.segments.length - 1];
    if (seg) seg.end = t;
    this.freeCourt(m);
    for (const id of m.players) this.becomeReady(this.player(id), t);
  }

  private leave(p: PlayerSession, t: Instant, terminal: boolean) {
    if (p.status === 'resting') {
      const sp = p.restSpells[p.restSpells.length - 1];
      if (sp && sp.end === null) sp.end = t;
    }
    this.endReadySpell(p, t, terminal);
    p.present = false;
    p.status = 'left';
    p.matchId = null;
    const iv = p.intervals[p.intervals.length - 1];
    if (iv) iv.end = t;
  }

  name(id: PlayerId): string {
    return this.ctx.names[id] ?? id;
  }

  /** Most recent validated completed ranked result band this Monday: 1 winner, -1 loser, 0 none. */
  band(id: PlayerId): 1 | -1 | 0 {
    const p = this.state.players[id];
    if (!p) return 0;
    for (let i = p.completedRanked.length - 1; i >= 0; i--) {
      const m = this.state.matches[p.completedRanked[i]];
      if (!countsInStandings(m) || !m.teams) continue;
      const r = currentResult(m);
      if (!r || r.winnerTeam === null) continue;
      return m.teams[r.winnerTeam].includes(id) ? 1 : -1;
    }
    return 0;
  }

  balance(id: PlayerId): { credit: number; assigned: number; balance: number } {
    const l = this.led(id);
    const assigned = l.delivered + l.provisional;
    return { credit: l.credit, assigned, balance: assigned - l.credit };
  }
}
