import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  doublePrecision,
} from 'drizzle-orm/pg-core';

const id = () => text('id').primaryKey().$defaultFn(() => crypto.randomUUID());
const created = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

// ------------------------------------------------------------ better-auth
export const authUser = pgTable('auth_user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const authSession = pgTable('auth_session', {
  id: text('id').primaryKey(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  token: text('token').notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: text('user_id')
    .notNull()
    .references(() => authUser.id, { onDelete: 'cascade' }),
});

export const authAccount = pgTable('auth_account', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id')
    .notNull()
    .references(() => authUser.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
  refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
  scope: text('scope'),
  password: text('password'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const authVerification = pgTable('auth_verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// ------------------------------------------------------------ league scope
export const leagues = pgTable('leagues', {
  id: id(),
  name: text('name').notNull(),
  timezone: text('timezone').notNull().default('Asia/Manila'),
  /** 'real' = wall clock; 'demo' = wall clock + demo offset (clearly labeled demo mode). */
  clockMode: text('clock_mode').notNull().default('real'),
  demoOffsetMs: bigint('demo_offset_ms', { mode: 'number' }).notNull().default(0),
  publicToken: text('public_token').unique(),
  createdAt: created(),
});

export const leagueMembers = pgTable(
  'league_members',
  {
    leagueId: text('league_id')
      .notNull()
      .references(() => leagues.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => authUser.id, { onDelete: 'cascade' }),
    role: text('role').notNull(), // 'organizer' | 'viewer'
    createdAt: created(),
  },
  (t) => [primaryKey({ columns: [t.leagueId, t.userId] }), check('league_members_role', sql`${t.role} in ('organizer','viewer')`)],
);

export const players = pgTable(
  'players',
  {
    id: id(),
    leagueId: text('league_id')
      .notNull()
      .references(() => leagues.id, { onDelete: 'cascade' }),
    displayName: text('display_name').notNull(),
    status: text('status').notNull().default('active'),
    createdAt: created(),
  },
  (t) => [index('players_league').on(t.leagueId), check('players_status', sql`${t.status} in ('active','archived')`)],
);

export const courts = pgTable(
  'courts',
  {
    leagueId: text('league_id')
      .notNull()
      .references(() => leagues.id, { onDelete: 'cascade' }),
    number: integer('number').notNull(),
    label: text('label').notNull(),
  },
  (t) => [primaryKey({ columns: [t.leagueId, t.number] }), check('courts_number', sql`${t.number} between 1 and 5`)],
);

export const coaches = pgTable('coaches', {
  id: id(),
  leagueId: text('league_id')
    .notNull()
    .unique() // one shared coach in the pilot
    .references(() => leagues.id, { onDelete: 'cascade' }),
  displayName: text('display_name').notNull(),
});

export const seasons = pgTable('seasons', {
  id: id(),
  leagueId: text('league_id')
    .notNull()
    .references(() => leagues.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  scoringRules: jsonb('scoring_rules').notNull(),
  scoringConfirmedAt: timestamp('scoring_confirmed_at', { withTimezone: true }),
  scoringConfirmedBy: text('scoring_confirmed_by'),
  scoringFrozenAt: timestamp('scoring_frozen_at', { withTimezone: true }),
  demoAssumptions: boolean('demo_assumptions').notNull().default(false),
  version: integer('version').notNull().default(0),
  createdAt: created(),
});

export const seasonPlayers = pgTable(
  'season_players',
  {
    seasonId: text('season_id')
      .notNull()
      .references(() => seasons.id, { onDelete: 'cascade' }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id),
    enrolledAt: timestamp('enrolled_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.seasonId, t.playerId] })],
);

export const ruleVersions = pgTable(
  'rule_versions',
  {
    id: id(),
    seasonId: text('season_id')
      .notNull()
      .references(() => seasons.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    effectiveAt: timestamp('effective_at', { withTimezone: true }).notNull(),
    settings: jsonb('settings').notNull(),
    authorId: text('author_id').notNull(),
    reason: text('reason').notNull(),
    createdAt: created(),
  },
  (t) => [uniqueIndex('rule_versions_season_version').on(t.seasonId, t.version)],
);

export const sessions = pgTable(
  'sessions',
  {
    id: id(),
    seasonId: text('season_id')
      .notNull()
      .references(() => seasons.id, { onDelete: 'cascade' }),
    leagueId: text('league_id')
      .notNull()
      .references(() => leagues.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    localDate: text('local_date').notNull(), // YYYY-MM-DD in league timezone
    timezone: text('timezone').notNull(),
    scheduledStart: timestamp('scheduled_start', { withTimezone: true }).notNull(),
    scheduledEnd: timestamp('scheduled_end', { withTimezone: true }).notNull(),
    status: text('status').notNull().default('draft'),
    boundaryPolicy: text('boundary_policy').notNull().default('interrupt'),
    boundaryPolicyConfirmedBy: text('boundary_policy_confirmed_by'),
    boundaryPolicyConfirmedAt: timestamp('boundary_policy_confirmed_at', { withTimezone: true }),
    actualStart: timestamp('actual_start', { withTimezone: true }),
    actualEnd: timestamp('actual_end', { withTimezone: true }),
    lastSeq: integer('last_seq').notNull().default(0),
    version: integer('version').notNull().default(0),
    createdAt: created(),
  },
  (t) => [index('sessions_season').on(t.seasonId), check('sessions_status', sql`${t.status} in ('draft','ready','live','closed','reopened')`)],
);

/** Append-only domain event / audit log. Source of truth for replay. */
export const domainEvents = pgTable(
  'domain_events',
  {
    id: text('id').primaryKey(),
    leagueId: text('league_id')
      .notNull()
      .references(() => leagues.id, { onDelete: 'cascade' }),
    seasonId: text('season_id')
      .notNull()
      .references(() => seasons.id, { onDelete: 'cascade' }),
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    type: text('type').notNull(),
    payload: jsonb('payload').notNull(),
    payloadVersion: integer('payload_version').notNull().default(1),
    occurredAt: timestamp('occurred_at', { withTimezone: true, precision: 3 }).notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true, precision: 3 }).notNull(),
    actorId: text('actor_id').notNull(),
    commandId: text('command_id'),
  },
  (t) => [uniqueIndex('domain_events_session_seq').on(t.sessionId, t.seq), index('domain_events_season').on(t.seasonId)],
);

export const idempotencyKeys = pgTable('idempotency_keys', {
  key: text('key').primaryKey(),
  leagueId: text('league_id')
    .notNull()
    .references(() => leagues.id, { onDelete: 'cascade' }),
  actorId: text('actor_id').notNull(),
  commandHash: text('command_hash').notNull(),
  status: integer('status').notNull(),
  response: jsonb('response').notNull(),
  createdAt: created(),
});

// ------------------------------------------------- rebuildable projections
export const courtWindows = pgTable(
  'court_windows',
  {
    id: id(),
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    leagueId: text('league_id').notNull(),
    courtNumber: integer('court_number').notNull(),
    startAt: timestamp('start_at', { withTimezone: true }).notNull(),
    endAt: timestamp('end_at', { withTimezone: true }).notNull(),
    status: text('status').notNull(),
    purpose: text('purpose').notNull(),
    revision: integer('revision').notNull(),
  },
  (t) => [check('court_windows_court', sql`${t.courtNumber} between 1 and 5`), check('court_windows_order', sql`${t.endAt} > ${t.startAt}`)],
);

export const coachAvailability = pgTable('coach_availability', {
  sessionId: text('session_id')
    .primaryKey()
    .references(() => sessions.id, { onDelete: 'cascade' }),
  available: boolean('available').notNull(),
  fromAt: timestamp('from_at', { withTimezone: true }),
  untilAt: timestamp('until_at', { withTimezone: true }),
  coachingEnabled: boolean('coaching_enabled').notNull(),
});

export const participation = pgTable(
  'participation',
  {
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id),
    state: text('state').notNull(),
    rsvpStatus: text('rsvp_status'),
    expectedArrival: timestamp('expected_arrival', { withTimezone: true }),
    expectedDeparture: timestamp('expected_departure', { withTimezone: true }),
    plannedDeparture: timestamp('planned_departure', { withTimezone: true }),
    coachConsent: boolean('coach_consent').notNull().default(false),
    readyWaitMinutes: doublePrecision('ready_wait_minutes').notNull().default(0),
    reservedWaitMinutes: doublePrecision('reserved_wait_minutes').notNull().default(0),
    rankedMinutes: doublePrecision('ranked_minutes').notNull().default(0),
    coachMinutes: doublePrecision('coach_minutes').notNull().default(0),
    partialMinutes: doublePrecision('partial_minutes').notNull().default(0),
    restMinutes: doublePrecision('rest_minutes').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.playerId] })],
);

export const matches = pgTable(
  'matches',
  {
    id: text('id').primaryKey(),
    leagueId: text('league_id')
      .notNull()
      .references(() => leagues.id, { onDelete: 'cascade' }),
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    courtNumber: integer('court_number').notNull(),
    status: text('status').notNull(),
    resultStatus: text('result_status').notNull(),
    completion: text('completion'),
    teams: jsonb('teams'),
    snapshot: jsonb('snapshot').notNull(),
    reservedAt: timestamp('reserved_at', { withTimezone: true }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    endReason: text('end_reason'),
  },
  (t) => [
    check('matches_kind', sql`${t.kind} in ('ranked','coach')`),
    check('matches_status', sql`${t.status} in ('reserved','in_progress','completed','interrupted','cancelled')`),
    // A physical court can hold at most one active assignment across all sessions.
    uniqueIndex('matches_active_court').on(t.leagueId, t.courtNumber).where(sql`status in ('reserved','in_progress')`),
    // One shared coach: at most one active coach assignment per league.
    uniqueIndex('matches_active_coach').on(t.leagueId).where(sql`kind = 'coach' and status in ('reserved','in_progress')`),
    index('matches_session').on(t.sessionId),
  ],
);

export const matchPlayers = pgTable(
  'match_players',
  {
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id),
    team: integer('team'),
    active: boolean('active').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.matchId, t.playerId] }),
    // A player can be in at most one active assignment anywhere.
    uniqueIndex('match_players_active_player').on(t.playerId).where(sql`active`),
  ],
);

export const occupancySegments = pgTable('occupancy_segments', {
  id: id(),
  matchId: text('match_id')
    .notNull()
    .references(() => matches.id, { onDelete: 'cascade' }),
  courtNumber: integer('court_number').notNull(),
  startAt: timestamp('start_at', { withTimezone: true }).notNull(),
  endAt: timestamp('end_at', { withTimezone: true }),
  reason: text('reason'),
});

export const resultRevisions = pgTable(
  'result_revisions',
  {
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    revision: integer('revision').notNull(),
    kind: text('kind').notNull(),
    gamesA: integer('games_a'),
    gamesB: integer('games_b'),
    winnerTeam: integer('winner_team'),
    reason: text('reason'),
    authorId: text('author_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.matchId, t.revision] })],
);

export const opportunityProjection = pgTable(
  'opportunity_projection',
  {
    seasonId: text('season_id')
      .notNull()
      .references(() => seasons.id, { onDelete: 'cascade' }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id),
    credit: doublePrecision('credit').notNull(),
    delivered: integer('delivered').notNull(),
    provisional: integer('provisional').notNull(),
    eligibleMinutes: doublePrecision('eligible_minutes').notNull(),
    rankedMinutes: doublePrecision('ranked_minutes').notNull(),
    coachMinutes: doublePrecision('coach_minutes').notNull(),
    partialMinutes: doublePrecision('partial_minutes').notNull(),
    readyWaitMinutes: doublePrecision('ready_wait_minutes').notNull(),
    restMinutes: doublePrecision('rest_minutes').notNull(),
    throughSeasonVersion: integer('through_season_version').notNull(),
    computedAt: timestamp('computed_at', { withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.seasonId, t.playerId] })],
);

export const forecasts = pgTable('forecasts', {
  id: id(),
  sessionId: text('session_id')
    .notNull()
    .references(() => sessions.id, { onDelete: 'cascade' }),
  generatedAt: timestamp('generated_at', { withTimezone: true }).notNull(),
  basisVersion: integer('basis_version').notNull(),
  scenario: text('scenario').notNull(),
  mode: text('mode').notNull(),
  seed: integer('seed').notNull(),
  result: jsonb('result').notNull(),
});
