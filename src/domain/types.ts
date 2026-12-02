// Pure domain types. No I/O, no framework imports.
// All instants are epoch milliseconds (UTC). Durations in the engine are minutes.

export type Instant = number;
export type PlayerId = string;
export type MatchId = string;
export type CourtNo = number; // 1..5

export const MAX_COURTS = 5;
export const MINUTE = 60_000;

export type WindowStatus = 'confirmed' | 'provisional';
export type WindowPurpose = 'league' | 'development';

export interface CourtWindow {
  start: Instant;
  end: Instant;
  status: WindowStatus;
  purpose: WindowPurpose;
}

export type BoundaryPolicy = 'interrupt' | 'relocate' | 'grace';
export type TiePolicy = 'shared' | 'raw_rate_tiebreak';
export type SetFormat = 'six_game_tiebreak';

/** Frozen before the first ranked match of a season starts. */
export interface ScoringRules {
  standings: 'total_wins';
  tiePolicy: TiePolicy;
  adjustedK: number; // fixed common k, pilot default 4
  qualification: 'none';
  setFormat: SetFormat;
  minRankedResultsForNumericRank: 1;
}

export interface DurationModel {
  kind: 'lognormal';
  medianMinutes: number;
  logSd: number;
  label: string;
}

/** Operational scheduler settings. Versioned; changes apply prospectively. */
export interface OperationalRules {
  version: number;
  meanSetMinutes: number; // mu used for credit accrual
  durationModel: DurationModel;
  flexTolerance: number;
  maxAlternatives: number;
  startBufferMinutes: number;
  /** Which rotation engine recommends who plays next. Absent means the legacy engine. Versioned like every rule. */
  rotationEngine?: 'legacy' | 'v2';
  /** 'block' (default): no new set inside the start buffer. 'warn': allowed, with a warning to the organizer. */
  bufferMode?: 'block' | 'warn';
  /** Minutes a reservation is held before it releases itself. 0 = held until started or cancelled. */
  reservationTtlMinutes: number;
  holdingMinutes: number; // 0 = holding off
  boundaryWarningMinutes: number;
}

export const DEFAULT_DURATION_MODEL: DurationModel = {
  kind: 'lognormal',
  medianMinutes: 42,
  logSd: 0.32,
  label: 'Uncalibrated pilot assumption (not measured at ProSmash)',
};

export function lognormalMean(m: DurationModel): number {
  return m.medianMinutes * Math.exp((m.logSd * m.logSd) / 2);
}

export const DEFAULT_OPERATIONAL_RULES: OperationalRules = {
  version: 1,
  meanSetMinutes: Math.round(lognormalMean(DEFAULT_DURATION_MODEL) * 10) / 10, // ~44.2
  durationModel: DEFAULT_DURATION_MODEL,
  flexTolerance: 1.0,
  maxAlternatives: 9,
  startBufferMinutes: 65,
  reservationTtlMinutes: 10,
  holdingMinutes: 0,
  boundaryWarningMinutes: 15,
};

/** Minutes inside which a new set is refused outright. Zero when the buffer only warns. */
export const blockingBufferMinutes = (r: OperationalRules): number => (r.bufferMode === 'warn' ? 0 : r.startBufferMinutes);

/** Simplified time rules for a single organizer: the buffer warns instead of blocking, reservations do not time out. */
export const SIMPLE_TIME_RULES: Pick<OperationalRules, 'bufferMode' | 'reservationTtlMinutes'> = { bufferMode: 'warn', reservationTtlMinutes: 0 };

/**
 * Rule changes applied when the V2 Fair Rotation Engine is switched on (ADR-003 Q3, Q4; docs/13):
 * the V2 cutoff of 38 minutes blocks late starts, and an approved assignment is held for 2 minutes.
 */
export const V2_ROTATION_RULES: Pick<OperationalRules, 'rotationEngine' | 'bufferMode' | 'startBufferMinutes' | 'reservationTtlMinutes'> = { rotationEngine: 'v2', bufferMode: 'block', startBufferMinutes: 38, reservationTtlMinutes: 2 };

/** Stand-in expiry for a reservation that never times out. */
export const NO_EXPIRY_MS = 3650 * 24 * 60 * 60_000;

export const DEFAULT_SCORING_RULES: ScoringRules = {
  standings: 'total_wins',
  tiePolicy: 'shared',
  adjustedK: 4,
  qualification: 'none',
  setFormat: 'six_game_tiebreak',
  minRankedResultsForNumericRank: 1,
};

export interface SetScore {
  gamesA: number;
  gamesB: number;
}

export type MatchKind = 'ranked' | 'coach';
export type Teams = [[PlayerId, PlayerId], [PlayerId, PlayerId]];

/** Snapshot of the recommendation that was valid when the reservation was made. */
export interface ProposalSnapshot {
  basisVersion: number;
  generatedAt: Instant;
  ruleVersion: number;
  summary: string;
  reasons: ExplanationReason[];
  balances: { playerId: PlayerId; credit: number; assigned: number; balance: number; band?: 1 | -1 | 0 }[];
  fallback: boolean;
  override?: { reason: string; fairnessEffect: string } | null;
  /** Which rotation engine produced the recommendation. Absent means the legacy engine. */
  engine?: 'v2-fre' | 'v2-ame';
  /** V2 matchmaking record frozen when the proposal was made (docs/16). Organizer-side evidence; never shown publicly. */
  ame?: Record<string, unknown> | null;
}

export type ExplanationReason =
  | { code: 'anchor'; playerId: PlayerId; balance: number }
  | { code: 'tolerance_pool'; tolerance: number; poolSize: number; considered: number }
  | { code: 'strict_fallback'; poolSize: number; tolerance: number }
  | { code: 'same_result_group'; band: 1 | -1 }
  | { code: 'mixed_result_group' }
  | { code: 'no_results_yet' }
  | { code: 'partner_repeats'; count: number }
  | { code: 'total_wait'; minutes: number }
  | { code: 'team_split'; immediateRepeats: number; seasonRepeats: number; opponentRepeats: number; bandImbalance: number; formImbalance: number }
  | { code: 'coach_standby'; readyCount: number }
  | { code: 'development_court' }
  | { code: 'override'; reason: string }
  | { code: 'v2_fairness'; lines: string[] };

// ---------------------------------------------------------------- events

interface EventBase {
  id: string;
  seq: number;
  sessionId: string;
  occurredAt: Instant;
  recordedAt: Instant;
  actor: string;
}

export type EventBody =
  | { type: 'session.configured'; scheduledStart: Instant; scheduledEnd: Instant; boundaryPolicy: BoundaryPolicy; boundaryPolicyConfirmed: boolean; demoAssumptions: boolean }
  | { type: 'session.activated' }
  | { type: 'session.closed'; reason?: string }
  | { type: 'session.reopened'; reason: string }
  | { type: 'session.coaching_set'; enabled: boolean }
  | { type: 'court.windows_set'; court: CourtNo; windows: CourtWindow[]; reason?: string }
  | { type: 'court.withdrawn'; court: CourtNo; reason: string }
  | { type: 'court.hold_started'; court: CourtNo; until: Instant }
  | { type: 'coach.availability_set'; available: boolean; from: Instant | null; until: Instant | null }
  | { type: 'coach.consent_set'; playerId: PlayerId; consent: boolean; source: string }
  | { type: 'player.rsvp_set'; playerId: PlayerId; status: 'yes' | 'maybe' | 'no'; expectedArrival: Instant | null; expectedDeparture: Instant | null }
  | { type: 'player.checked_in'; playerId: PlayerId; plannedDeparture: Instant | null }
  | { type: 'player.departure_planned'; playerId: PlayerId; plannedDeparture: Instant | null }
  | { type: 'player.rest_started'; playerId: PlayerId; reason?: string }
  | { type: 'player.rest_ended'; playerId: PlayerId }
  | { type: 'player.left'; playerId: PlayerId }
  | { type: 'player.ranked_refusal'; playerId: PlayerId; reason: string }
  | { type: 'match.reserved'; matchId: MatchId; kind: MatchKind; court: CourtNo; players: PlayerId[]; teams: Teams | null; expiresAt: Instant; snapshot: ProposalSnapshot }
  | { type: 'match.cancelled'; matchId: MatchId; reason: string; expired: boolean }
  | { type: 'match.started'; matchId: MatchId }
  | { type: 'match.completed'; matchId: MatchId; score: SetScore | null }
  | { type: 'match.interrupted'; matchId: MatchId; reason: string }
  | { type: 'match.relocated'; matchId: MatchId; toCourt: CourtNo; reason: string }
  | { type: 'match.extension_granted'; matchId: MatchId; until: Instant; reason: string; venueConfirmation: string }
  | { type: 'result.recorded'; matchId: MatchId; score: SetScore; reason?: string }
  | { type: 'result.corrected'; matchId: MatchId; score: SetScore; reason: string }
  | { type: 'result.voided'; matchId: MatchId; reason: string }
  | { type: 'attendance.corrected'; targetEventId: string; newOccurredAt: Instant; reason: string }
  | { type: 'rest.backdated'; playerId: PlayerId; start: Instant; end: Instant; reason: string }
  | { type: 'participation.corrected'; matchId: MatchId; outPlayer: PlayerId; inPlayer: PlayerId; reason: string };

export type DomainEvent = EventBase & EventBody;
export type EventType = EventBody['type'];

export class DomainError extends Error {
  constructor(
    public code: string,
    message: string,
    public details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

/** Error code meaning the client should refresh and re-review. */
export const AVAILABILITY_CHANGED = 'availability_changed';
