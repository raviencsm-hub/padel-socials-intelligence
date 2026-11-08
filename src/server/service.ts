// Application service: authorized, transactional, idempotent commands over the
// pure domain engine, plus cached season replays for read models.

import { createHash, randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm';
import type { DB } from './db/client';
import * as t from './db/schema';
import { decide, NO_EXTERNAL, type Command, type ExternalBusy, type NewEvent } from '../domain/decide';
import { formFor, replaySeason, type SeasonReplay, type SessionLog } from '../domain/replay';
import { SessionEngine, type SeasonContext, type RuleVersionEntry } from '../domain/engine';
import {
  AVAILABILITY_CHANGED,
  DEFAULT_OPERATIONAL_RULES,
  DEFAULT_SCORING_RULES,
  DomainError,
  type DomainEvent,
  type OperationalRules,
  type ScoringRules,
} from '../domain/types';

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export interface Actor {
  userId: string;
  name: string;
}

export type Clock = (league: { id: string; clockMode: string; demoOffsetMs: number }) => number;

export const defaultClock: Clock = (league) => Date.now() + (league.clockMode === 'demo' ? league.demoOffsetMs : 0);

type Tx = Parameters<Parameters<DB['transaction']>[0]>[0];
type Q = DB | Tx;

const STATUS_FOR: Record<string, number> = {
  [AVAILABILITY_CHANGED]: 409,
  court_busy: 409,
  player_busy: 409,
  coach_busy: 409,
  already_started: 409,
  already_completed: 409,
  already_recorded: 409,
  duplicate: 409,
  not_found: 404,
};

export function domainToHttp(e: DomainError): HttpError {
  return new HttpError(STATUS_FOR[e.code] ?? 422, e.code, e.message, e.details);
}

export function rowToEvent(r: typeof t.domainEvents.$inferSelect): DomainEvent {
  return {
    ...(r.payload as object),
    id: r.id,
    seq: r.seq,
    sessionId: r.sessionId,
    type: r.type,
    occurredAt: r.occurredAt.getTime(),
    recordedAt: r.recordedAt.getTime(),
    actor: r.actorId,
  } as DomainEvent;
}

function eventPayload(e: NewEvent): Record<string, unknown> {
  const { type: _type, occurredAt: _o, ...rest } = e as NewEvent & Record<string, unknown>;
  return rest;
}

export interface SeasonData {
  season: typeof t.seasons.$inferSelect;
  league: typeof t.leagues.$inferSelect;
  sessions: (typeof t.sessions.$inferSelect)[];
  ctx: SeasonContext;
  logs: SessionLog[];
  replay: SeasonReplay;
  players: { id: string; displayName: string; status: string }[];
}

export class Service {
  private cache = new Map<string, { version: number; data: SeasonData }>();

  constructor(
    public db: DB,
    public clock: Clock = defaultClock,
  ) {}

  now(league: { id: string; clockMode: string; demoOffsetMs: number }): number {
    return this.clock(league);
  }

  // ------------------------------------------------------------ authorization
  async membership(userId: string, leagueId: string): Promise<'organizer' | 'viewer' | null> {
    const [m] = await this.db
      .select()
      .from(t.leagueMembers)
      .where(and(eq(t.leagueMembers.userId, userId), eq(t.leagueMembers.leagueId, leagueId)));
    return (m?.role as 'organizer' | 'viewer') ?? null;
  }

  async requireRole(userId: string, leagueId: string, role: 'organizer' | 'viewer'): Promise<void> {
    const m = await this.membership(userId, leagueId);
    if (!m) throw new HttpError(403, 'forbidden', 'You do not have access to this league.');
    if (role === 'organizer' && m !== 'organizer') throw new HttpError(403, 'forbidden', 'Only organizers can make changes.');
  }

  async sessionRow(sessionId: string) {
    const [s] = await this.db.select().from(t.sessions).where(eq(t.sessions.id, sessionId));
    if (!s) throw new HttpError(404, 'not_found', 'Session not found.');
    return s;
  }

  async seasonRow(seasonId: string, q: Q = this.db) {
    const [s] = await q.select().from(t.seasons).where(eq(t.seasons.id, seasonId));
    if (!s) throw new HttpError(404, 'not_found', 'Season not found.');
    return s;
  }

  // ---------------------------------------------------------------- loading
  async loadSeason(seasonId: string, q: Q = this.db, useCache = true): Promise<SeasonData> {
    const season = await this.seasonRow(seasonId, q);
    const cached = this.cache.get(seasonId);
    if (useCache && cached && cached.version === season.version) {
      // The league row (demo clock offset) can change without a season version bump.
      const [league] = await q.select().from(t.leagues).where(eq(t.leagues.id, season.leagueId));
      return { ...cached.data, league };
    }
    const [league] = await q.select().from(t.leagues).where(eq(t.leagues.id, season.leagueId));
    const sessions = await q.select().from(t.sessions).where(eq(t.sessions.seasonId, seasonId)).orderBy(asc(t.sessions.scheduledStart));
    const roster = await q
      .select({ id: t.players.id, displayName: t.players.displayName, status: t.players.status })
      .from(t.seasonPlayers)
      .innerJoin(t.players, eq(t.players.id, t.seasonPlayers.playerId))
      .where(eq(t.seasonPlayers.seasonId, seasonId))
      .orderBy(asc(t.players.displayName));
    const rv = await q.select().from(t.ruleVersions).where(eq(t.ruleVersions.seasonId, seasonId)).orderBy(asc(t.ruleVersions.effectiveAt), asc(t.ruleVersions.version));
    const ruleVersions: RuleVersionEntry[] = rv.length
      ? rv.map((r) => ({ effectiveAt: r.effectiveAt.getTime(), rules: r.settings as OperationalRules }))
      : [{ effectiveAt: 0, rules: DEFAULT_OPERATIONAL_RULES }];
    ruleVersions[0] = { ...ruleVersions[0], effectiveAt: 0 }; // the first version governs from the start
    const ctx: SeasonContext = {
      names: Object.fromEntries(roster.map((p) => [p.id, p.displayName])),
      scoring: { ...DEFAULT_SCORING_RULES, ...(season.scoringRules as Partial<ScoringRules>) },
      ruleVersions,
      scoringConfirmed: season.scoringConfirmedAt !== null,
      timezone: league.timezone,
    };
    const rows = await q.select().from(t.domainEvents).where(eq(t.domainEvents.seasonId, seasonId)).orderBy(asc(t.domainEvents.seq));
    const bySession = new Map<string, DomainEvent[]>();
    for (const r of rows) {
      const list = bySession.get(r.sessionId) ?? [];
      list.push(rowToEvent(r));
      bySession.set(r.sessionId, list);
    }
    const logs: SessionLog[] = sessions.map((s) => ({ sessionId: s.id, scheduledStart: s.scheduledStart.getTime(), events: bySession.get(s.id) ?? [] }));
    const replay = replaySeason(ctx, logs);
    const data: SeasonData = { season, league, sessions, ctx, logs, replay, players: roster };
    if (useCache) this.cache.set(seasonId, { version: season.version, data });
    return data;
  }

  /** A live engine clone advanced to the league's current instant. */
  liveEngine(data: SeasonData, sessionId: string, now: number): SessionEngine {
    const eng = data.replay.engines[sessionId]?.clone();
    if (!eng) throw new HttpError(404, 'not_found', 'Session not found.');
    if ((eng.state.status === 'live' || eng.state.status === 'reopened') && now > eng.state.clock) eng.advanceTo(now);
    return eng;
  }

  async externalBusy(q: Q, leagueId: string, sessionId: string): Promise<ExternalBusy> {
    const busyPlayers = await q
      .select({ playerId: t.matchPlayers.playerId })
      .from(t.matchPlayers)
      .innerJoin(t.matches, eq(t.matches.id, t.matchPlayers.matchId))
      .where(and(eq(t.matchPlayers.active, true), eq(t.matches.leagueId, leagueId), ne(t.matches.sessionId, sessionId)));
    const busyCourts = await q
      .select({ court: t.matches.courtNumber, kind: t.matches.kind })
      .from(t.matches)
      .where(and(eq(t.matches.leagueId, leagueId), ne(t.matches.sessionId, sessionId), inArray(t.matches.status, ['reserved', 'in_progress'])));
    const present = await q
      .select({ playerId: t.participation.playerId })
      .from(t.participation)
      .innerJoin(t.sessions, eq(t.sessions.id, t.participation.sessionId))
      .where(and(ne(t.participation.sessionId, sessionId), eq(t.sessions.leagueId, leagueId), eq(t.sessions.status, 'live'), inArray(t.participation.state, ['ready', 'reserved', 'playing', 'resting'])));
    return {
      players: new Set(busyPlayers.map((r) => r.playerId)),
      courts: new Set(busyCourts.map((r) => r.court)),
      coachBusy: busyCourts.some((r) => r.kind === 'coach'),
      present: new Set(present.map((r) => r.playerId)),
    };
  }

  // ---------------------------------------------------------------- commands
  /**
   * Execute an organizer command for a session. One transaction:
   * lock season → idempotency → replay → expire stale reservations → decide →
   * validate by full replay → append events → rebuild projections.
   */
  async executeCommand(actor: Actor, sessionId: string, cmd: Command, idempotencyKey: string): Promise<{ status: number; body: Record<string, unknown> }> {
    const session = await this.sessionRow(sessionId);
    await this.requireRole(actor.userId, session.leagueId, 'organizer');
    if (!idempotencyKey || idempotencyKey.length < 8) throw new HttpError(400, 'idempotency_required', 'An idempotency key is required.');
    const hash = createHash('sha256').update(JSON.stringify({ sessionId, cmd })).digest('hex');
    try {
      return await this.db.transaction(async (tx) => {
        await tx.execute(sql`select id from seasons where id = ${session.seasonId} for update`);
        const [prior] = await tx.select().from(t.idempotencyKeys).where(eq(t.idempotencyKeys.key, idempotencyKey));
        if (prior) {
          if (prior.commandHash !== hash) throw new HttpError(422, 'idempotency_mismatch', 'This request key was already used for a different action.');
          return { status: prior.status, body: { ...(prior.response as Record<string, unknown>), replayed: true } };
        }
        const data = await this.loadSeason(session.seasonId, tx, false);
        const now = this.now(data.league);
        const eng = data.replay.engines[sessionId];
        const external = await this.externalBusy(tx, session.leagueId, sessionId);
        const sessionEvents = data.logs.find((l) => l.sessionId === sessionId)!.events;
        let seq = Math.max(session.lastSeq, eng.state.lastSeq);
        const stamp = (ne: NewEvent, commandId: string): DomainEvent =>
          ({ ...ne, id: randomUUID(), seq: ++seq, sessionId, recordedAt: now, actor: actor.userId, commandId }) as DomainEvent & { commandId: string };

        // 1. Expire stale reservations (persisted even if the command itself is rejected).
        const sweepId = randomUUID();
        const sweep = decide({ type: 'sweep' }, { engine: eng, now, actor: actor.userId, newId: randomUUID }).events.map((e) => stamp(e, sweepId));
        for (const e of sweep) eng.apply(e);
        if ((eng.state.status === 'live' || eng.state.status === 'reopened') && now > eng.state.clock) eng.advanceTo(now);

        // 2. Decide.
        let decided: DomainEvent[] = [];
        let result: { matchId?: string; warnings: string[] } = { warnings: [] };
        let failure: HttpError | null = null;
        try {
          const form = formFor(data.replay, sessionId);
          const d = decide(cmd, { engine: eng, now, actor: actor.userId, newId: randomUUID, form, external, events: sessionEvents });
          decided = d.events.map((e) => stamp(e, idempotencyKey));
          result = { matchId: d.matchId, warnings: d.warnings };
        } catch (e) {
          if (e instanceof DomainError) failure = domainToHttp(e);
          else throw e;
        }

        // 3. Validate the complete history by deterministic replay (catches conflicts from back-dated entries).
        const all = [...sweep, ...decided];
        let finalReplay: SeasonReplay | null = null;
        if (all.length) {
          const logs = data.logs.map((l) => (l.sessionId === sessionId ? { ...l, events: [...l.events, ...all] } : l));
          try {
            finalReplay = replaySeason(data.ctx, logs);
          } catch (e) {
            if (!(e instanceof DomainError)) throw e;
            failure = new HttpError(409, 'history_conflict', `This change conflicts with recorded history: ${e.message}`);
            decided = [];
            finalReplay = sweep.length ? replaySeason(data.ctx, data.logs.map((l) => (l.sessionId === sessionId ? { ...l, events: [...l.events, ...sweep] } : l))) : null;
          }
        }
        const persist = failure ? sweep : [...sweep, ...decided];
        if (persist.length && finalReplay) await this.persist(tx, data, sessionId, persist, finalReplay, now, actor);
        if (failure) {
          if (!persist.length) throw failure;
          return { status: failure.status, body: { error: { code: failure.code, message: failure.message, details: failure.details } } };
        }
        const [after] = await tx.select({ version: t.sessions.version }).from(t.sessions).where(eq(t.sessions.id, sessionId));
        const body = { ok: true, matchId: result.matchId ?? null, warnings: result.warnings, version: after?.version ?? null, events: decided.map((e) => e.type) };
        await tx.insert(t.idempotencyKeys).values({ key: idempotencyKey, leagueId: session.leagueId, actorId: actor.userId, commandHash: hash, status: 200, response: body });
        return { status: 200, body };
      });
    } catch (e) {
      if (e instanceof HttpError) throw e;
      const code = (e as { code?: string; cause?: { code?: string } }).code ?? (e as { cause?: { code?: string } }).cause?.code;
      if (code === '23505') throw new HttpError(409, AVAILABILITY_CHANGED, 'Availability changed—refresh. Another assignment already holds one of these players, the court or the coach.');
      if (code === '40001' || code === '40P01') throw new HttpError(409, AVAILABILITY_CHANGED, 'Another organizer changed this session at the same moment—refresh.');
      throw e;
    }
  }

  /** Dry-run a command and return the replayed projection (for correction impact previews). */
  async previewCommand(actor: Actor, sessionId: string, cmd: Command) {
    const session = await this.sessionRow(sessionId);
    await this.requireRole(actor.userId, session.leagueId, 'organizer');
    const data = await this.loadSeason(session.seasonId);
    const now = this.now(data.league);
    const eng = data.replay.engines[sessionId].clone();
    if ((eng.state.status === 'live' || eng.state.status === 'reopened') && now > eng.state.clock) eng.advanceTo(now);
    const sessionEvents = data.logs.find((l) => l.sessionId === sessionId)!.events;
    let seq = eng.state.lastSeq;
    let d;
    try {
      d = decide(cmd, { engine: eng, now, actor: actor.userId, newId: randomUUID, form: formFor(data.replay, sessionId), events: sessionEvents });
    } catch (e) {
      if (e instanceof DomainError) throw domainToHttp(e);
      throw e;
    }
    const added = d.events.map((ne) => ({ ...ne, id: randomUUID(), seq: ++seq, sessionId, recordedAt: now, actor: actor.userId }) as DomainEvent);
    const logs = data.logs.map((l) => (l.sessionId === sessionId ? { ...l, events: [...l.events, ...added] } : l));
    let after: SeasonReplay;
    try {
      after = replaySeason(data.ctx, logs, { now });
    } catch (e) {
      if (e instanceof DomainError) throw new HttpError(409, 'history_conflict', `This change conflicts with recorded history: ${e.message}`);
      throw e;
    }
    const before = replaySeason(data.ctx, data.logs, { now });
    return { data, before, after, warnings: d.warnings, now };
  }

  private async persist(tx: Tx, data: SeasonData, sessionId: string, events: DomainEvent[], replay: SeasonReplay, now: number, actor: Actor) {
    const session = data.sessions.find((s) => s.id === sessionId)!;
    await tx.insert(t.domainEvents).values(
      events.map((e) => ({
        id: e.id,
        leagueId: session.leagueId,
        seasonId: session.seasonId,
        sessionId,
        seq: e.seq,
        type: e.type,
        payload: eventPayload(e as unknown as NewEvent),
        occurredAt: new Date(e.occurredAt),
        recordedAt: new Date(e.recordedAt),
        actorId: e.actor,
        commandId: (e as DomainEvent & { commandId?: string }).commandId ?? null,
      })),
    );
    const eng = replay.engines[sessionId];
    const st = eng.state;
    const lastSeq = events[events.length - 1].seq;
    const configured = events.find((e) => e.type === 'session.configured') as Extract<DomainEvent, { type: 'session.configured' }> | undefined;
    await tx
      .update(t.sessions)
      .set({
        status: st.status,
        lastSeq,
        version: sql`${t.sessions.version} + 1`,
        actualStart: st.activatedAt ? new Date(st.activatedAt) : null,
        actualEnd: st.closedAt ? new Date(st.closedAt) : null,
        boundaryPolicy: st.config.boundaryPolicy,
        ...(st.config.scheduledStart ? { scheduledStart: new Date(st.config.scheduledStart) } : {}),
        ...(st.config.scheduledEnd ? { scheduledEnd: new Date(st.config.scheduledEnd) } : {}),
        ...(configured?.boundaryPolicyConfirmed ? { boundaryPolicyConfirmedBy: actor.userId, boundaryPolicyConfirmedAt: new Date(now) } : {}),
      })
      .where(eq(t.sessions.id, sessionId));
    const seasonPatch: Partial<typeof t.seasons.$inferInsert> = {};
    if (!data.season.scoringFrozenAt && events.some((e) => e.type === 'match.started' && st.matches[e.matchId]?.kind === 'ranked')) seasonPatch.scoringFrozenAt = new Date(now);
    await tx
      .update(t.seasons)
      .set({ ...seasonPatch, version: sql`${t.seasons.version} + 1` })
      .where(eq(t.seasons.id, session.seasonId));
    await this.syncProjections(tx, data, sessionId, eng, replay);
  }

  /** Rebuild the session's relational projections from the replayed engine. */
  async syncProjections(tx: Q, data: SeasonData, sessionId: string, eng: SessionEngine, replay: SeasonReplay) {
    const leagueId = data.league.id;
    const st = eng.state;
    await tx.delete(t.courtWindows).where(eq(t.courtWindows.sessionId, sessionId));
    const windows = Object.values(st.courts).flatMap((c) =>
      c.windows.map((w) => ({ sessionId, leagueId, courtNumber: c.no, startAt: new Date(w.start), endAt: new Date(w.end), status: w.status, purpose: w.purpose, revision: c.revision })),
    );
    if (windows.length) await tx.insert(t.courtWindows).values(windows);
    await tx
      .insert(t.coachAvailability)
      .values({ sessionId, available: st.coach.available, fromAt: st.coach.from ? new Date(st.coach.from) : null, untilAt: st.coach.until ? new Date(st.coach.until) : null, coachingEnabled: st.coachingEnabled })
      .onConflictDoUpdate({
        target: t.coachAvailability.sessionId,
        set: { available: st.coach.available, fromAt: st.coach.from ? new Date(st.coach.from) : null, untilAt: st.coach.until ? new Date(st.coach.until) : null, coachingEnabled: st.coachingEnabled },
      });
    await tx.delete(t.participation).where(eq(t.participation.sessionId, sessionId));
    const parts = Object.values(st.players)
      .filter((p) => p.id in data.ctx.names)
      .map((p) => ({
        sessionId,
        playerId: p.id,
        state: p.status,
        rsvpStatus: p.rsvp?.status ?? null,
        expectedArrival: p.rsvp?.expectedArrival ? new Date(p.rsvp.expectedArrival) : null,
        expectedDeparture: p.rsvp?.expectedDeparture ? new Date(p.rsvp.expectedDeparture) : null,
        plannedDeparture: p.plannedDeparture ? new Date(p.plannedDeparture) : null,
        coachConsent: p.consent,
        readyWaitMinutes: p.readyWait,
        reservedWaitMinutes: p.reservedWait,
        rankedMinutes: p.rankedPlay,
        coachMinutes: p.coachPlay,
        partialMinutes: p.partialPlay,
        restMinutes: p.rest,
      }));
    if (parts.length) await tx.insert(t.participation).values(parts);
    await tx.delete(t.matches).where(eq(t.matches.sessionId, sessionId));
    const ms = st.matchOrder.map((id) => st.matches[id]);
    if (ms.length) {
      const { resultStatus } = await import('../domain/engine');
      await tx.insert(t.matches).values(
        ms.map((m) => ({
          id: m.id,
          leagueId,
          sessionId,
          kind: m.kind,
          courtNumber: m.court,
          status: m.status,
          resultStatus: resultStatus(m),
          completion: m.completion,
          teams: m.teams,
          snapshot: m.snapshot,
          reservedAt: new Date(m.reservedAt),
          expiresAt: new Date(m.expiresAt),
          startedAt: m.startedAt ? new Date(m.startedAt) : null,
          endedAt: m.endedAt ? new Date(m.endedAt) : null,
          endReason: m.endReason,
        })),
      );
      const mp = ms.flatMap((m) =>
        m.players.map((p) => ({
          matchId: m.id,
          playerId: p,
          team: m.teams ? (m.teams[0].includes(p) ? 0 : 1) : null,
          active: m.status === 'reserved' || m.status === 'in_progress',
        })),
      );
      await tx.insert(t.matchPlayers).values(mp);
      const segs = ms.flatMap((m) => m.segments.map((s) => ({ matchId: m.id, courtNumber: s.court, startAt: new Date(s.start), endAt: s.end ? new Date(s.end) : null, reason: s.reason })));
      if (segs.length) await tx.insert(t.occupancySegments).values(segs);
      const revs = ms.flatMap((m) =>
        m.results.map((r) => ({ matchId: m.id, revision: r.rev, kind: r.kind, gamesA: r.score?.gamesA ?? null, gamesB: r.score?.gamesB ?? null, winnerTeam: r.winnerTeam, reason: r.reason, authorId: r.actor, createdAt: new Date(r.at) })),
      );
      if (revs.length) await tx.insert(t.resultRevisions).values(revs);
    }
    const seasonId = data.season.id;
    const [sv] = await tx.select({ version: t.seasons.version }).from(t.seasons).where(eq(t.seasons.id, seasonId));
    const rows = Object.entries(replay.ledger)
      .filter(([id]) => id in data.ctx.names)
      .map(([playerId, l]) => ({
        seasonId,
        playerId,
        credit: l.credit,
        delivered: l.delivered,
        provisional: l.provisional,
        eligibleMinutes: l.eligibleMinutes,
        rankedMinutes: l.rankedMinutes,
        coachMinutes: l.coachMinutes,
        partialMinutes: l.partialMinutes,
        readyWaitMinutes: l.readyWait,
        restMinutes: l.rest,
        throughSeasonVersion: sv?.version ?? 0,
        computedAt: new Date(),
      }));
    await tx.delete(t.opportunityProjection).where(eq(t.opportunityProjection.seasonId, seasonId));
    if (rows.length) await tx.insert(t.opportunityProjection).values(rows);
  }

  /** Run a season-level mutation under the season lock and bump its version. */
  async seasonMutation<T>(actor: Actor, seasonId: string, fn: (tx: Tx, season: typeof t.seasons.$inferSelect, now: number) => Promise<T>): Promise<T> {
    const season = await this.seasonRow(seasonId);
    await this.requireRole(actor.userId, season.leagueId, 'organizer');
    const [league] = await this.db.select().from(t.leagues).where(eq(t.leagues.id, season.leagueId));
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`select id from seasons where id = ${seasonId} for update`);
      const fresh = await this.seasonRow(seasonId, tx);
      const out = await fn(tx, fresh, this.now(league));
      await tx.update(t.seasons).set({ version: sql`${t.seasons.version} + 1` }).where(eq(t.seasons.id, seasonId));
      return out;
    });
  }

  /** Expire reservations for every live session (also run after restart). */
  async sweepAll(systemActor: Actor): Promise<number> {
    const live = await this.db.select().from(t.sessions).where(eq(t.sessions.status, 'live'));
    let n = 0;
    for (const s of live) {
      const expired = await this.db
        .select({ id: t.matches.id })
        .from(t.matches)
        .where(and(eq(t.matches.sessionId, s.id), eq(t.matches.status, 'reserved')));
      if (!expired.length) continue;
      const [league] = await this.db.select().from(t.leagues).where(eq(t.leagues.id, s.leagueId));
      const now = this.now(league);
      const due = await this.db
        .select({ id: t.matches.id })
        .from(t.matches)
        .where(and(eq(t.matches.sessionId, s.id), eq(t.matches.status, 'reserved'), sql`${t.matches.expiresAt} <= ${new Date(now)}`));
      if (!due.length) continue;
      await this.systemSweep(s.id, s.seasonId, systemActor);
      n += due.length;
    }
    return n;
  }

  private async systemSweep(sessionId: string, seasonId: string, actor: Actor) {
    await this.db.transaction(async (tx) => {
      await tx.execute(sql`select id from seasons where id = ${seasonId} for update`);
      const data = await this.loadSeason(seasonId, tx, false);
      const now = this.now(data.league);
      const eng = data.replay.engines[sessionId];
      const [row] = await tx.select().from(t.sessions).where(eq(t.sessions.id, sessionId));
      let seq = Math.max(row.lastSeq, eng.state.lastSeq);
      const id = randomUUID();
      const events = decide({ type: 'sweep' }, { engine: eng, now, actor: actor.userId, newId: randomUUID }).events.map(
        (ne) => ({ ...ne, id: randomUUID(), seq: ++seq, sessionId, recordedAt: now, actor: actor.userId, commandId: id }) as unknown as DomainEvent,
      );
      if (!events.length) return;
      const logs = data.logs.map((l) => (l.sessionId === sessionId ? { ...l, events: [...l.events, ...events] } : l));
      await this.persist(tx, data, sessionId, events, replaySeason(data.ctx, logs), now, actor);
    });
  }
}

export { NO_EXTERNAL };
