// Fair Rotation Engine V2 (docs/04, docs/11 sections 11.7-11.8, docs/12 section 12.1, docs/15).
// TypeScript port of reference-engine/v2/mmc_ref/fre.py. Parity with the reference is tested against
// fixtures/fre_vectors.json (exact fractions, identical orderings). Keep the two files in step.
//
// Court entitlement depends only on availability and what a player has already received. No field in
// this module holds skill, rating, wins, rank or organizer status.
//
// One session = one ledger; there is no cross-week debt. Time is integer milliseconds; ledgers are exact.
//
//   time (minutes)   eTime  expected, actionable     actualMin  on court     timeDebt  = eTime - actualMin
//   starts           eStarts expected ranked starts   starts     actual       matchDebt = eStarts - starts
//
//   interval dt, N eligible (waiting, reserved or playing), C usable courts:  f = min(4C, 4*floor(N/4)) / N
//   dispatch with k ranked starts and N_e eligible just before it:            each eligible +4k/N_e, starters +1

import { hash53 } from './det';
import { Frac } from './frac';

export const MIN = 60_000;

export interface FreParams {
  protectedBypasses: number;
  matchBucket: Frac;
  timeBucketMin: number;
  waitBucketMin: number;
  maxConsecutivePreferred: number;
  openingHistorySessions: number;
  assignmentGraceMin: number;
  durationQuantile: number;
  initialCutoffMin: number;
  minDurationSamples: number;
}

export const DEFAULT_FRE_PARAMS: FreParams = {
  protectedBypasses: 2,
  matchBucket: new Frac(1, 4),
  timeBucketMin: 5,
  waitBucketMin: 5,
  maxConsecutivePreferred: 2,
  openingHistorySessions: 4,
  assignmentGraceMin: 2,
  durationQuantile: 0.9,
  initialCutoffMin: 38,
  minDurationSamples: 30,
};

/** Minutes a new full set is assumed to need: the configured quantile once there are enough samples, else the initial cutoff. */
export function conservativeDurationMin(samplesMin: number[], p: FreParams = DEFAULT_FRE_PARAMS): number {
  if (samplesMin.length < p.minDurationSamples) return p.initialCutoffMin;
  const s = [...samplesMin].sort((a, b) => a - b);
  const pos = p.durationQuantile * (s.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(lo + 1, s.length - 1);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

export type FreStatus = 'expected' | 'waiting' | 'reserved' | 'playing' | 'resting' | 'unavailable' | 'departed' | 'no_show';
const ELIGIBLE: ReadonlySet<FreStatus> = new Set(['waiting', 'reserved', 'playing']);

export interface FrePlayer {
  id: string;
  status: FreStatus;
  plannedDeparture: number | null;
  eTime: Frac;
  eTimeBooked: Frac;
  actualMin: Frac;
  rankedMin: Frac;
  unrankedMin: Frac;
  eStarts: Frac;
  starts: number;
  completed: number;
  incomplete: number;
  waitSince: number | null;
  feasibleWaitMs: number;
  tailWaitMs: number;
  maxWaitMs: number;
  skips: number;
  protectedSince: number | null;
  consecutive: number;
  match: string | null;
  /** Facts recorded for the matchmaking engine; never used for entitlement. */
  lastRankedPartner: string | null;
  lastRankedWon: boolean | null;
  releasedAt: number | null;
}

interface Court {
  id: string;
  windows: [number, number][];
  blocked: boolean;
  match: string | null;
  state: 'free' | 'reserved' | 'occupied';
}

export interface FreMatch {
  id: string;
  court: string;
  players: string[];
  teams: [[string, string], [string, string]] | null;
  ranked: boolean;
  state: 'confirmed' | 'playing' | 'finalized' | 'abandoned' | 'canceled';
  confirmedAt: number;
  startedAt: number | null;
  endedAt: number | null;
}

export class FairnessError extends Error {}

export type FairnessTier = number[];

export const cmpTier = (a: FairnessTier, b: FairnessTier): number => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  return 0;
};

const matchDebt = (p: FrePlayer) => p.eStarts.sub(new Frac(p.starts));
const timeDebt = (p: FrePlayer) => p.eTime.sub(p.actualMin);

export class FreSession {
  readonly p: FreParams;
  readonly cutoffMs: number;
  readonly players = new Map<string, FrePlayer>();
  readonly courts = new Map<string, Court>();
  readonly matches = new Map<string, FreMatch>();
  clock: number | null = null;
  paused = false;
  dispatches = 0;
  readonly log: Record<string, unknown>[] = [];
  readonly openingHistory: Record<string, { starts_last_openings?: number; previous_opening_wait_ms?: number }>;
  readonly seed: string;
  bookedCourtMs = 0;
  usableCourtMs = 0;
  occupiedCourtMs = 0;
  readonly idleReasons = new Map<string, number>();

  constructor(opts: { params?: FreParams; cutoffMin?: number; openingHistory?: FreSession['openingHistory']; seed?: string } = {}) {
    this.p = opts.params ?? DEFAULT_FRE_PARAMS;
    this.cutoffMs = Math.round((opts.cutoffMin ?? this.p.initialCutoffMin) * MIN);
    this.openingHistory = opts.openingHistory ?? {};
    this.seed = opts.seed ?? '';
  }

  // ------------------------------------------------------------------ setup
  addPlayer(pid: string, plannedDeparture: number | null = null): void {
    if (this.players.has(pid)) return;
    this.players.set(pid, {
      id: pid,
      status: 'expected',
      plannedDeparture,
      eTime: Frac.ZERO,
      eTimeBooked: Frac.ZERO,
      actualMin: Frac.ZERO,
      rankedMin: Frac.ZERO,
      unrankedMin: Frac.ZERO,
      eStarts: Frac.ZERO,
      starts: 0,
      completed: 0,
      incomplete: 0,
      waitSince: null,
      feasibleWaitMs: 0,
      tailWaitMs: 0,
      maxWaitMs: 0,
      skips: 0,
      protectedSince: null,
      consecutive: 0,
      match: null,
      lastRankedPartner: null,
      lastRankedWon: null,
      releasedAt: null,
    });
  }

  addCourt(cid: string, windows: [number, number][]): void {
    this.courts.set(cid, { id: cid, windows: [...windows].sort((a, b) => a[0] - b[0] || a[1] - b[1]), blocked: false, match: null, state: 'free' });
  }

  private player(pid: string): FrePlayer {
    const p = this.players.get(pid);
    if (!p) throw new FairnessError(`unknown player ${pid}`);
    return p;
  }

  // ------------------------------------------------------------------ court facts
  private windowAt(c: Court, t: number): [number, number] | null {
    for (const [s, e] of c.windows) if (s <= t && t < e) return [s, e];
    return null;
  }

  private courtBooked(c: Court, t: number): boolean {
    return !c.blocked && this.windowAt(c, t) !== null;
  }

  /** A ranked full set may legally start: free, booked now, and the booking outlasts the conservative duration. */
  courtCanStart(c: Court, t: number): boolean {
    const w = this.windowAt(c, t);
    return !this.paused && !c.blocked && c.state === 'free' && w !== null && w[1] - t >= this.cutoffMs;
  }

  startableCourts(t: number): string[] {
    return [...this.courts.values()].filter((c) => this.courtCanStart(c, t)).map((c) => c.id).sort();
  }

  idleReason(cid: string, t: number): string | null {
    const c = this.courts.get(cid)!;
    if (c.state !== 'free') return null;
    if (this.paused) return 'session paused';
    if (c.blocked) return 'court blocked';
    const w = this.windowAt(c, t);
    if (w === null) return 'outside the booking';
    if (w[1] - t < this.cutoffMs) return 'too close to the end of the booking for a full set';
    if (this.assignable(t).length < 4) return 'fewer than four players available';
    return 'awaiting organizer approval';
  }

  // ------------------------------------------------------------------ ledger integration
  private breakpoints(a: number, b: number): number[] {
    const pts = new Set<number>([a, b]);
    for (const c of this.courts.values()) for (const [s, e] of c.windows) for (const x of [s, e, e - this.cutoffMs]) if (a < x && x < b) pts.add(x);
    return [...pts].sort((x, y) => x - y);
  }

  /** Integrate both time ledgers from the last event to t. Called before any state change. */
  advance(t: number): void {
    if (this.clock === null) {
      this.clock = t;
      return;
    }
    if (t < this.clock) throw new FairnessError('events must be applied in effective-time order; replay from the earliest affected event instead');
    const pts = this.breakpoints(this.clock, t);
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const mid = Math.floor((a + b) / 2);
      const dt = new Frac(b - a, MIN);
      const elig = [...this.players.values()].filter((p) => ELIGIBLE.has(p.status));
      const n = elig.length;
      const courts = [...this.courts.values()];
      const booked = courts.filter((c) => this.courtBooked(c, mid)).length;
      const inFlight = courts.filter((c) => c.state === 'occupied').length;
      let actionable = this.paused ? 0 : courts.filter((c) => c.state === 'occupied' || this.courtCanStart(c, mid) || (c.state === 'reserved' && this.windowAt(c, mid) !== null && !c.blocked)).length;
      if (this.paused) actionable = inFlight; // physical minutes continue; no new entitlement beyond play in flight
      this.bookedCourtMs += booked * (b - a);
      this.usableCourtMs += actionable * (b - a);
      this.occupiedCourtMs += inFlight * (b - a);
      if (n) {
        const fAct = new Frac(Math.min(4 * actionable, 4 * Math.floor(n / 4)), n).mul(dt);
        const fBook = new Frac(Math.min(4 * booked, 4 * Math.floor(n / 4)), n).mul(dt);
        for (const p of elig) {
          p.eTime = p.eTime.add(fAct);
          p.eTimeBooked = p.eTimeBooked.add(fBook);
        }
      }
      for (const m of this.matches.values())
        if (m.state === 'playing')
          for (const pid of m.players) {
            const p = this.player(pid);
            p.actualMin = p.actualMin.add(dt);
            if (m.ranked) p.rankedMin = p.rankedMin.add(dt);
            else p.unrankedMin = p.unrankedMin.add(dt);
          }
      const somethingPossible = actionable > 0;
      for (const p of this.players.values())
        if ((p.status === 'waiting' || p.status === 'reserved') && p.waitSince !== null) {
          if (somethingPossible) p.feasibleWaitMs += b - a;
          else p.tailWaitMs += b - a;
        }
      for (const c of courts) {
        const r = c.state === 'free' && this.windowAt(c, mid) !== null ? this.idleReason(c.id, mid) : null;
        if (r) this.idleReasons.set(r, (this.idleReasons.get(r) ?? 0) + (b - a));
      }
    }
    this.clock = t;
  }

  private event(t: number, kind: string, extra: Record<string, unknown> = {}): void {
    this.advance(t);
    this.log.push({ t, seq: this.log.length + 1, kind, ...extra });
  }

  // ------------------------------------------------------------------ availability events
  private beginWait(p: FrePlayer, t: number): void {
    p.status = 'waiting';
    p.waitSince = t;
  }

  private endWait(p: FrePlayer, t: number): void {
    if (p.waitSince !== null) p.maxWaitMs = Math.max(p.maxWaitMs, t - p.waitSince);
    p.waitSince = null;
  }

  /** Arrival (or return after leaving): entitlement starts now. Earlier debt is kept; nothing is back-dated. */
  checkIn(pid: string, t: number): void {
    this.event(t, 'check_in', { player: pid });
    this.addPlayer(pid);
    const p = this.player(pid);
    if (ELIGIBLE.has(p.status)) return;
    this.beginWait(p, t);
  }

  /** Voluntary rest: no new entitlement, wait clock stops, debt is frozen. */
  rest(pid: string, t: number, reason = 'voluntary rest'): void {
    const p = this.player(pid);
    if (p.status === 'playing') throw new FairnessError('a playing participant must resolve the match first');
    this.event(t, 'rest', { player: pid, reason });
    if (p.status === 'reserved') this.cancelMatch(this.matches.get(p.match!)!, t, 'player became unavailable');
    this.endWait(p, t);
    p.status = 'resting';
    p.consecutive = 0;
  }

  /** Declining an assignment makes the player unavailable until they say they are ready. It never earns priority. */
  decline(pid: string, t: number): void {
    this.rest(pid, t, 'declined assignment');
    this.player(pid).status = 'unavailable';
  }

  returnFromRest(pid: string, t: number): void {
    const p = this.player(pid);
    if (p.status !== 'resting' && p.status !== 'unavailable') throw new FairnessError(`${pid} is not resting`);
    this.event(t, 'return', { player: pid });
    this.beginWait(p, t);
  }

  depart(pid: string, t: number): void {
    const p = this.player(pid);
    if (p.status === 'playing') throw new FairnessError('a playing participant must resolve the match first');
    this.event(t, 'depart', { player: pid });
    if (p.status === 'reserved') this.cancelMatch(this.matches.get(p.match!)!, t, 'player departed');
    this.endWait(p, t);
    p.status = 'departed';
  }

  setPlannedDeparture(pid: string, when: number | null, t: number): void {
    this.event(t, 'planned_departure', { player: pid, when });
    this.player(pid).plannedDeparture = when;
  }

  noShow(pid: string, t: number): void {
    this.event(t, 'no_show', { player: pid });
    this.player(pid).status = 'no_show';
  }

  // ------------------------------------------------------------------ court events
  /** Booking change or approved extension. Reservations that no longer fit are cancelled (no debit). */
  setWindows(cid: string, windows: [number, number][], t: number, drop = true): void {
    this.event(t, 'court_windows', { court: cid, windows });
    let c = this.courts.get(cid);
    if (!c) {
      c = { id: cid, windows: [], blocked: false, match: null, state: 'free' };
      this.courts.set(cid, c);
    }
    c.windows = [...windows].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    if (drop) this.dropImpossible(c, t); // drop=false replays history: a cancellation is its own recorded event
  }

  blockCourt(cid: string, t: number, reason: string): void {
    this.event(t, 'court_blocked', { court: cid, reason });
    const c = this.courts.get(cid)!;
    c.blocked = true;
    this.dropImpossible(c, t);
  }

  private dropImpossible(c: Court, t: number): void {
    if (c.state !== 'reserved') return;
    const w = this.windowAt(c, t);
    if (c.blocked || w === null || w[1] - t < this.cutoffMs) this.cancelMatch(this.matches.get(c.match!)!, t, 'court no longer available');
  }

  pause(t: number, reason: string): void {
    this.event(t, 'pause', { reason });
    this.paused = true;
  }

  resume(t: number): void {
    this.event(t, 'resume');
    this.paused = false;
  }

  // ------------------------------------------------------------------ eligibility and priority
  canFinish(p: FrePlayer, t: number): boolean {
    return p.plannedDeparture === null || p.plannedDeparture - t >= this.cutoffMs;
  }

  /** Players who may be chosen now: checked in, waiting, not reserved or playing, and able to finish a full set. */
  assignable(t: number): string[] {
    return [...this.players.values()].filter((p) => p.status === 'waiting' && this.canFinish(p, t)).map((p) => p.id).sort();
  }

  isProtected(p: FrePlayer): boolean {
    return p.skips >= this.p.protectedBypasses;
  }

  waitMs(p: FrePlayer, t: number): number {
    return p.waitSince === null ? 0 : Math.max(0, t - p.waitSince);
  }

  private othersWaiting(): boolean {
    for (const p of this.players.values()) if (p.status === 'waiting') return true;
    return false;
  }

  /**
   * Lexicographic fairness vector (docs/11.8). Larger compares as higher priority. Two players are
   * fairness-equivalent exactly when their tiers are equal (same buckets), which is transitive.
   * No skill, win or rating field appears here.
   */
  fairnessTier(pid: string, t: number): FairnessTier {
    const p = this.player(pid);
    const prot = this.isProtected(p);
    const wb = new Frac(this.waitMs(p, t), MIN).bucket(new Frac(this.p.waitBucketMin));
    const opening = this.dispatches === 0;
    const hist = this.openingHistory[pid] ?? {};
    return [
      prot ? 1 : 0,
      prot ? p.skips : 0,
      prot ? wb : 0,
      prot ? -(p.protectedSince ?? 0) : 0, // older protection first
      p.starts === 0 ? 1 : 0,
      matchDebt(p).bucket(this.p.matchBucket),
      timeDebt(p).bucket(new Frac(this.p.timeBucketMin)),
      wb,
      this.othersWaiting() ? -p.consecutive : 0,
      p.incomplete,
      opening ? -(hist.starts_last_openings ?? 0) : 0,
      opening ? (hist.previous_opening_wait_ms ?? 0) : 0,
    ].map((x) => (Object.is(x, -0) ? 0 : x));
  }

  /** Deterministic tie seed from session seed, dispatch number and the stable id. */
  tie(pid: string): number {
    return hash53(`${this.seed}|${this.dispatches}|${pid}`);
  }

  priorityOrder(t: number): string[] {
    const keyed = this.assignable(t).map((q) => ({ q, tier: this.fairnessTier(q, t), tie: this.tie(q) }));
    keyed.sort((a, b) => cmpTier(b.tier, a.tier) || a.tie - b.tie || (a.q < b.q ? -1 : a.q > b.q ? 1 : 0));
    return keyed.map((k) => k.q);
  }

  /**
   * Deterministic fairness-first choice of who plays next (the fallback of docs/12.1, no quality terms).
   * Fills as many legal courts as there are complete quartets, taking players strictly in priority order.
   */
  selectFair(t: number, slots: number | null = null): { courts: string[]; players: string[]; groups: string[][]; protected_unserved: { player: string; reason: string }[] } {
    const courts = this.startableCourts(t);
    const order = this.priorityOrder(t);
    const k = slots === null ? Math.min(courts.length, Math.floor(order.length / 4)) : Math.min(slots, courts.length, Math.floor(order.length / 4));
    const chosen = order.slice(0, 4 * k);
    const left = order.slice(4 * k).filter((q) => this.isProtected(this.player(q)));
    return {
      courts: courts.slice(0, k),
      players: chosen,
      groups: Array.from({ length: k }, (_, i) => chosen.slice(4 * i, 4 * i + 4)),
      protected_unserved: left.map((q) => ({ player: q, reason: k ? 'more protected players than places' : 'no court can legally start a full set' })),
    };
  }

  // ------------------------------------------------------------------ assignment events
  /** Organizer-approved reservation. Atomic: either all four players and the court are reserved or nothing is. */
  confirm(mid: string, cid: string, players: string[], t: number, teams: FreMatch['teams'] = null, ranked = true, force = false): void {
    this.advance(t);
    const c = this.courts.get(cid);
    if (!c) throw new FairnessError(`unknown court ${cid}`);
    if (this.matches.has(mid)) throw new FairnessError('duplicate match id');
    if (!force) {
      // force=true records an assignment that actually happened: the ledger follows the facts.
      if (new Set(players).size !== 4) throw new FairnessError('a match needs four distinct players');
      if (!this.courtCanStart(c, t)) throw new FairnessError(`court ${cid} cannot legally start a full set now: ${this.idleReason(cid, t) ?? c.state}`);
      const ok = new Set(this.assignable(t));
      const bad = players.filter((q) => !ok.has(q));
      if (bad.length) throw new FairnessError(`not assignable: ${bad.join(', ')}`);
    }
    this.event(t, 'confirm', { match: mid, court: cid, players: [...players], ranked });
    this.matches.set(mid, { id: mid, court: cid, players: [...players], teams, ranked, state: 'confirmed', confirmedAt: t, startedAt: null, endedAt: null });
    c.state = 'reserved';
    c.match = mid;
    for (const q of players) {
      const p = this.player(q);
      p.status = 'reserved'; // still waiting: the wait clock runs until the actual start
      p.match = mid;
    }
  }

  private cancelMatch(m: FreMatch, t: number, reason: string): void {
    m.state = 'canceled';
    m.endedAt = t;
    const c = this.courts.get(m.court)!;
    c.state = 'free';
    c.match = null;
    for (const q of m.players) {
      const p = this.player(q);
      if (p.status === 'reserved') {
        p.status = 'waiting'; // back in the queue; wait spell continues; no debit
        p.match = null;
      }
    }
    this.log.push({ t, seq: this.log.length + 1, kind: 'canceled', match: m.id, reason });
  }

  cancel(mid: string, t: number, reason = 'canceled before start'): void {
    this.advance(t);
    const m = this.matches.get(mid);
    if (!m || m.state !== 'confirmed') throw new FairnessError('only a confirmed reservation can be canceled');
    this.cancelMatch(m, t, reason);
  }

  /** Reservations not started within the grace window are released. The organizer must approve what follows. */
  expireGrace(t: number): string[] {
    this.advance(t);
    const out: string[] = [];
    for (const m of [...this.matches.values()])
      if (m.state === 'confirmed' && t - m.confirmedAt >= this.p.assignmentGraceMin * MIN) {
        this.cancelMatch(m, t, 'grace window expired');
        out.push(m.id);
      }
    return out;
  }

  /**
   * Actual start of one or more matches at the same instant: one dispatch. Debits happen here and only here.
   * Bypass counts rise once per dispatch for waiting players who could feasibly have been included.
   */
  start(mids: string[], t: number, force = false): void {
    this.advance(t);
    const ms = mids.map((i) => {
      const m = this.matches.get(i);
      if (!m) throw new FairnessError(`unknown match ${i}`);
      return m;
    });
    for (const m of ms) {
      if (m.state !== 'confirmed') throw new FairnessError(`match ${m.id} is not a confirmed reservation`);
      const c = this.courts.get(m.court)!;
      if (!force && (this.windowAt(c, t) === null || c.blocked || this.paused)) throw new FairnessError(`court ${m.court} cannot be used now`);
    }
    const ranked = ms.filter((m) => m.ranked);
    const elig = [...this.players.values()].filter((p) => ELIGIBLE.has(p.status));
    const bystanders = ranked.length ? [...this.players.values()].filter((p) => p.status === 'waiting' && this.canFinish(p, t)) : [];
    this.event(t, 'start', { matches: [...mids], ranked_starts: ranked.length, eligible: elig.length });
    if (ranked.length && elig.length) {
      const share = new Frac(4 * ranked.length, elig.length);
      for (const p of elig) p.eStarts = p.eStarts.add(share);
    }
    for (const m of ms) {
      m.state = 'playing';
      m.startedAt = t;
      this.courts.get(m.court)!.state = 'occupied';
      for (const q of m.players) {
        const p = this.player(q);
        this.endWait(p, t);
        p.status = 'playing';
        if (m.ranked) {
          p.starts += 1;
          p.consecutive += 1;
          p.skips = 0; // served
          p.protectedSince = null;
        }
      }
    }
    if (ranked.length) {
      this.dispatches += 1;
      for (const p of bystanders) {
        p.skips += 1;
        p.consecutive = 0;
        if (p.skips >= this.p.protectedBypasses && p.protectedSince === null) p.protectedSince = t;
      }
    }
  }

  /** A match in play moves to another court with the same players: one match, play continues (docs/15). */
  relocate(mid: string, cid: string, t: number): void {
    this.advance(t);
    const m = this.matches.get(mid);
    if (!m || m.state !== 'playing') throw new FairnessError('only a match in play can be relocated');
    const dest = this.courts.get(cid);
    if (!dest) throw new FairnessError(`unknown court ${cid}`);
    if (dest.state !== 'free') throw new FairnessError(`court ${cid} is in use`);
    this.event(t, 'relocate', { match: mid, court: cid });
    const old = this.courts.get(m.court)!;
    old.state = 'free';
    old.match = null;
    dest.state = 'occupied';
    dest.match = mid;
    m.court = cid;
  }

  /** An independent copy (fractions are immutable and shared). Used to look ahead without touching the ledger. */
  clone(): FreSession {
    const c = new FreSession({ params: this.p, cutoffMin: this.cutoffMs / MIN, openingHistory: this.openingHistory, seed: this.seed });
    for (const [k, v] of this.players) c.players.set(k, { ...v });
    for (const [k, v] of this.courts) c.courts.set(k, { ...v, windows: v.windows.map((w) => [w[0], w[1]] as [number, number]) });
    for (const [k, v] of this.matches) c.matches.set(k, { ...v, players: [...v.players] });
    c.clock = this.clock;
    c.paused = this.paused;
    c.dispatches = this.dispatches;
    c.log.push(...this.log);
    c.bookedCourtMs = this.bookedCourtMs;
    c.usableCourtMs = this.usableCourtMs;
    c.occupiedCourtMs = this.occupiedCourtMs;
    for (const [k, v] of this.idleReasons) c.idleReasons.set(k, v);
    return c;
  }

  /**
   * End of play at the actual end time (not the time the score was entered). completed=false is an
   * abandoned or cut-off set: the start already consumed the opportunity, the minutes count, there is no result.
   */
  finish(mid: string, t: number, completed = true, winners: string[] | null = null, reason = ''): void {
    this.advance(t);
    const m = this.matches.get(mid);
    if (!m || m.state !== 'playing') throw new FairnessError('only a match in play can finish');
    this.event(t, 'finish', { match: mid, completed, reason });
    m.state = completed ? 'finalized' : 'abandoned';
    m.endedAt = t;
    const c = this.courts.get(m.court)!;
    c.state = 'free';
    c.match = null;
    for (const q of m.players) {
      const p = this.player(q);
      p.match = null;
      p.releasedAt = t;
      if (m.ranked) {
        if (completed) {
          p.completed += 1;
          if (m.teams && winners) {
            const team = m.teams[0].includes(q) ? m.teams[0] : m.teams[1];
            p.lastRankedPartner = team.find((x) => x !== q)!;
            p.lastRankedWon = winners.includes(q);
          }
        } else p.incomplete += 1;
      }
      this.beginWait(p, t);
    }
  }

  // ------------------------------------------------------------------ report
  report(t: number) {
    this.advance(t);
    const rows = [...this.players.values()]
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((p) => ({
        player: p.id,
        status: p.status,
        expected_min: p.eTime.toString(),
        expected_min_booked: p.eTimeBooked.toString(),
        actual_min: p.actualMin.toString(),
        time_debt: timeDebt(p).toString(),
        expected_starts: p.eStarts.toString(),
        starts: p.starts,
        match_debt: matchDebt(p).toString(),
        completed: p.completed,
        incomplete: p.incomplete,
        max_wait_min: new Frac(Math.max(p.maxWaitMs, this.waitMs(p, t)), MIN).toString(),
        feasible_wait_min: new Frac(p.feasibleWaitMs, MIN).toString(),
        tail_wait_min: new Frac(p.tailWaitMs, MIN).toString(),
        skips: p.skips,
        protected: this.isProtected(p),
      }));
    return {
      players: rows,
      booked_utilization: this.bookedCourtMs ? new Frac(this.occupiedCourtMs, this.bookedCourtMs).toString() : null,
      usable_utilization: this.usableCourtMs ? new Frac(this.occupiedCourtMs, this.usableCourtMs).toString() : null,
      idle_reasons_min: Object.fromEntries([...this.idleReasons.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, v]) => [k, new Frac(v, MIN).toString()])),
      dispatches: this.dispatches,
    };
  }
}
