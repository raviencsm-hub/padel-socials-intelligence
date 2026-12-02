import { z } from 'zod';

const instant = z.number().int().nonnegative();
const playerId = z.string().min(1).max(64);
const court = z.number().int().min(1).max(5);
const reason = z.string().trim().max(500);
const score = z.object({ gamesA: z.number().int().min(0).max(7), gamesB: z.number().int().min(0).max(7) });
const windowSchema = z.object({
  start: instant,
  end: instant,
  status: z.enum(['confirmed', 'provisional']),
  purpose: z.enum(['league', 'development']).default('league'),
});
const teams = z.tuple([z.tuple([playerId, playerId]), z.tuple([playerId, playerId])]);

export const commandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('configure'), scheduledStart: instant, scheduledEnd: instant, boundaryPolicy: z.enum(['interrupt', 'relocate', 'grace']), boundaryPolicyConfirmed: z.boolean(), demoAssumptions: z.boolean().optional() }),
  z.object({ type: z.literal('setWindows'), court: z.number().int(), windows: z.array(windowSchema).max(12), reason: reason.optional() }),
  z.object({ type: z.literal('withdrawCourt'), court, reason }),
  z.object({ type: z.literal('setCoach'), available: z.boolean(), from: instant.nullable(), until: instant.nullable() }),
  z.object({ type: z.literal('setCoaching'), enabled: z.boolean() }),
  z.object({ type: z.literal('setConsent'), playerId, consent: z.boolean(), source: reason }),
  z.object({ type: z.literal('setRsvp'), playerId, status: z.enum(['yes', 'maybe', 'no']), expectedArrival: instant.nullable(), expectedDeparture: instant.nullable() }),
  z.object({ type: z.literal('activate') }),
  z.object({ type: z.literal('close'), reason: reason.optional() }),
  z.object({ type: z.literal('reopen'), reason }),
  z.object({ type: z.literal('checkIn'), playerId, plannedDeparture: instant.nullable().optional(), occurredAt: instant.optional() }),
  z.object({ type: z.literal('setDeparture'), playerId, plannedDeparture: instant.nullable() }),
  z.object({ type: z.literal('startRest'), playerId, occurredAt: instant.optional(), reason: reason.optional() }),
  z.object({ type: z.literal('endRest'), playerId, occurredAt: instant.optional() }),
  z.object({ type: z.literal('leave'), playerId, occurredAt: instant.optional() }),
  z.object({ type: z.literal('refuse'), playerId, reason, rest: z.boolean() }),
  z.object({
    type: z.literal('reserve'),
    kind: z.enum(['ranked', 'coach']),
    court,
    players: z.array(playerId).min(3).max(4),
    teams: teams.nullable().optional(),
    basisVersion: z.number().int(),
    override: z.object({ reason }).nullable().optional(),
    teamsReason: z.string().max(500).optional(),
  }),
  z.object({ type: z.literal('cancel'), matchId: z.string(), reason }),
  z.object({ type: z.literal('start'), matchId: z.string() }),
  z.object({ type: z.literal('complete'), matchId: z.string(), score: score.nullable(), occurredAt: instant.optional() }),
  z.object({ type: z.literal('interrupt'), matchId: z.string(), reason, occurredAt: instant.optional() }),
  z.object({ type: z.literal('relocate'), matchId: z.string(), toCourt: court, reason }),
  z.object({ type: z.literal('extend'), matchId: z.string(), until: instant, reason, venueConfirmation: reason }),
  z.object({ type: z.literal('hold'), court }),
  z.object({ type: z.literal('recordResult'), matchId: z.string(), score }),
  z.object({ type: z.literal('correctResult'), matchId: z.string(), score, reason }),
  z.object({ type: z.literal('voidResult'), matchId: z.string(), reason }),
  z.object({ type: z.literal('correctAttendance'), targetEventId: z.string(), newOccurredAt: instant, reason }),
  z.object({ type: z.literal('backdateRest'), playerId, start: instant, end: instant, reason }),
  z.object({ type: z.literal('correctParticipation'), matchId: z.string(), outPlayer: playerId, inPlayer: playerId, reason }),
  z.object({ type: z.literal('swapPlayers'), matchId: z.string(), outPlayer: playerId, inPlayer: playerId, reason: z.string().max(500).optional() }),
]);

export const commandEnvelope = z.object({
  idempotencyKey: z.string().min(8).max(100),
  command: commandSchema,
});

export const forecastSchema = z.object({
  trajectories: z.number().int().min(10).max(1000).optional(),
  seed: z.number().int().optional(),
  restProbability: z.number().min(0).max(1).optional(),
  restMinMinutes: z.number().min(0).max(120).optional(),
  restMaxMinutes: z.number().min(0).max(180).optional(),
  transitionMinutes: z.number().min(0).max(30).optional(),
  includeProvisional: z.boolean().optional(),
  includeMaybe: z.boolean().optional(),
  coachPolicy: z.enum(['as_configured', 'off']).optional(),
});

export const rulesChangeSchema = z.object({
  reason: z.string().trim().min(3).max(500),
  effectiveAt: instant.optional(),
  settings: z.object({
    flexTolerance: z.number().min(0).max(5).optional(),
    maxAlternatives: z.number().int().min(3).max(15).optional(),
    startBufferMinutes: z.number().int().min(20).max(180).optional(),
    reservationTtlMinutes: z.number().int().min(2).max(30).optional(),
    holdingMinutes: z.number().int().min(0).max(20).optional(),
    boundaryWarningMinutes: z.number().int().min(1).max(60).optional(),
    durationMedianMinutes: z.number().min(15).max(120).optional(),
    durationLogSd: z.number().min(0.05).max(1.5).optional(),
    durationLabel: z.string().max(200).optional(),
  }),
});

export const scoringConfirmSchema = z.object({
  tiePolicy: z.enum(['shared', 'raw_rate_tiebreak']),
  acknowledgeRawRateLossEffect: z.boolean().optional(),
});

export const createSessionSchema = z.object({
  label: z.string().trim().min(1).max(80),
  localDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
});

export const playerCreateSchema = z.object({ displayName: z.string().trim().min(1).max(60) });
export const playerUpdateSchema = z.object({ displayName: z.string().trim().min(1).max(60).optional(), status: z.enum(['active', 'archived']).optional() });
export const clockSchema = z.object({ advanceMinutes: z.number().min(-600).max(600).optional(), setTo: instant.optional(), mode: z.enum(['real', 'demo']).optional() });
export const coachTradeoffSchema = z.object({ court, players: z.array(playerId).length(3) });
export const seasonCreateSchema = z.object({ name: z.string().trim().min(1).max(80) });
