import { randomBytes, randomUUID } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { and, asc, desc, eq } from 'drizzle-orm';
import type { z } from 'zod';
import type { Auth } from './auth';
import * as t from './db/schema';
import { HttpError, Service, type Actor, type SeasonData } from './service';
import { auditView, liveView, playerHistory, reviewView, standingsView } from './views';
import { publicView } from './publicView';
import {
  clockSchema,
  coachTradeoffSchema,
  commandEnvelope,
  commandSchema,
  createSessionSchema,
  forecastSchema,
  playerCreateSchema,
  playerUpdateSchema,
  rulesChangeSchema,
  scoringConfirmSchema,
  seasonCreateSchema,
} from './schemas';
import { coachWhatIf, prepareForecast, runForecastChunk, summarizeForecast, type ForecastResult, type TrajectoryBatch } from '../domain/forecast';
import { formFor } from '../domain/replay';
import { activationChecklist } from '../domain/decide';
import { DEFAULT_OPERATIONAL_RULES, DEFAULT_SCORING_RULES, lognormalMean, type OperationalRules } from '../domain/types';
import type { Command } from '../domain/decide';
import { zonedToInstant } from '../shared/time';
import { describeEvent } from '../shared/describe';
import { computeMetrics } from '../domain/metrics';

type Vars = { Variables: { actor: Actor | null } };

async function body<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new HttpError(400, 'bad_request', 'Request body must be JSON.');
  }
  const r = schema.safeParse(raw);
  if (!r.success) throw new HttpError(400, 'invalid_input', r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  return r.data;
}

const yieldNow = () => new Promise<void>((r) => setImmediate(r));

export function createApp(svc: Service, auth: Auth) {
  const app = new Hono<Vars>();
  const db = svc.db;
  const forecastGen = new Map<string, number>();
  const forecastCache = new Map<string, ForecastResult>();

  app.onError((err, c) => {
    if (err instanceof HttpError) return c.json({ error: { code: err.code, message: err.message, details: err.details } }, err.status as 400);
    console.error(err);
    return c.json({ error: { code: 'server_error', message: 'Something went wrong on the server. Your last change may not have been saved; refresh to see the current state.' } }, 500);
  });

  app.on(['GET', 'POST'], '/api/auth/*', (c) => auth.handler(c.req.raw));

  app.use('/api/*', async (c, next) => {
    const s = await auth.api.getSession({ headers: c.req.raw.headers }).catch(() => null);
    c.set('actor', s ? { userId: s.user.id, name: s.user.name } : null);
    await next();
  });

  const actorOf = (c: Context<Vars>): Actor => {
    const a = c.get('actor');
    if (!a) throw new HttpError(401, 'unauthenticated', 'Please sign in.');
    return a;
  };

  const seasonFor = async (c: Context<Vars>, seasonId: string, role: 'organizer' | 'viewer' = 'viewer'): Promise<SeasonData> => {
    const season = await svc.seasonRow(seasonId);
    await svc.requireRole(actorOf(c).userId, season.leagueId, role);
    return svc.loadSeason(seasonId);
  };

  // ------------------------------------------------------------------ me
  app.get('/api/me', async (c) => {
    const a = actorOf(c);
    const rows = await db
      .select({ leagueId: t.leagues.id, name: t.leagues.name, role: t.leagueMembers.role, clockMode: t.leagues.clockMode, timezone: t.leagues.timezone })
      .from(t.leagueMembers)
      .innerJoin(t.leagues, eq(t.leagues.id, t.leagueMembers.leagueId))
      .where(eq(t.leagueMembers.userId, a.userId));
    return c.json({ user: a, leagues: rows });
  });

  // -------------------------------------------------------------- leagues
  app.get('/api/leagues/:id', async (c) => {
    const a = actorOf(c);
    const leagueId = c.req.param('id');
    const role = await svc.membership(a.userId, leagueId);
    if (!role) throw new HttpError(403, 'forbidden', 'You do not have access to this league.');
    const [league] = await db.select().from(t.leagues).where(eq(t.leagues.id, leagueId));
    const seasons = await db.select().from(t.seasons).where(eq(t.seasons.leagueId, leagueId)).orderBy(desc(t.seasons.createdAt));
    return c.json({
      league: { id: league.id, name: league.name, timezone: league.timezone, clockMode: league.clockMode, now: svc.now(league), publicToken: role === 'organizer' ? league.publicToken : null },
      role,
      seasons: seasons.map((s) => ({ id: s.id, name: s.name, demoAssumptions: s.demoAssumptions })),
    });
  });

  app.post('/api/leagues/:id/clock', async (c) => {
    const a = actorOf(c);
    const leagueId = c.req.param('id');
    await svc.requireRole(a.userId, leagueId, 'organizer');
    const b = await body(c, clockSchema);
    const [league] = await db.select().from(t.leagues).where(eq(t.leagues.id, leagueId));
    if (league.clockMode !== 'demo' && b.mode !== 'demo') throw new HttpError(422, 'not_demo', 'The clock can only be adjusted in demo mode.');
    let offset = league.demoOffsetMs;
    if (b.setTo !== undefined) offset = b.setTo - Date.now();
    if (b.advanceMinutes !== undefined) {
      if (b.advanceMinutes < 0) throw new HttpError(422, 'invalid_time', 'The demo clock only moves forward (history is append-only).');
      offset += b.advanceMinutes * 60_000;
    }
    const now = Date.now() + offset;
    const current = svc.now(league);
    if (b.setTo !== undefined && b.setTo < current && b.mode !== 'real') throw new HttpError(422, 'invalid_time', 'The demo clock only moves forward.');
    await db.update(t.leagues).set({ demoOffsetMs: Math.round(offset), clockMode: b.mode ?? league.clockMode }).where(eq(t.leagues.id, leagueId));
    return c.json({ ok: true, now: b.mode === 'real' ? Date.now() : now });
  });

  app.post('/api/leagues/:id/public-link', async (c) => {
    const a = actorOf(c);
    const leagueId = c.req.param('id');
    await svc.requireRole(a.userId, leagueId, 'organizer');
    const { enabled } = (await c.req.json().catch(() => ({}))) as { enabled?: boolean };
    const token = enabled === false ? null : randomBytes(18).toString('base64url');
    await db.update(t.leagues).set({ publicToken: token }).where(eq(t.leagues.id, leagueId));
    return c.json({ publicToken: token });
  });

  app.post('/api/leagues/:id/seasons', async (c) => {
    const a = actorOf(c);
    const leagueId = c.req.param('id');
    await svc.requireRole(a.userId, leagueId, 'organizer');
    const b = await body(c, seasonCreateSchema);
    const id = randomUUID();
    await db.transaction(async (tx) => {
      await tx.insert(t.seasons).values({ id, leagueId, name: b.name, scoringRules: DEFAULT_SCORING_RULES });
      await tx.insert(t.ruleVersions).values({ seasonId: id, version: 1, effectiveAt: new Date(0), settings: DEFAULT_OPERATIONAL_RULES, authorId: a.userId, reason: 'Pilot defaults' });
    });
    return c.json({ id });
  });

  // -------------------------------------------------------------- seasons
  app.get('/api/seasons/:id', async (c) => {
    const data = await seasonFor(c, c.req.param('id'));
    const role = await svc.membership(actorOf(c).userId, data.league.id);
    const now = svc.now(data.league);
    const rv = await db.select().from(t.ruleVersions).where(eq(t.ruleVersions.seasonId, data.season.id)).orderBy(asc(t.ruleVersions.version));
    const allPlayers = await db.select().from(t.players).where(eq(t.players.leagueId, data.league.id)).orderBy(asc(t.players.displayName));
    const enrolled = new Set(data.players.map((p) => p.id));
    return c.json({
      now,
      role,
      league: { id: data.league.id, name: data.league.name, timezone: data.league.timezone, clockMode: data.league.clockMode },
      season: {
        id: data.season.id,
        name: data.season.name,
        phase: 'pilot' as const,
        demoAssumptions: data.season.demoAssumptions,
        scoring: data.ctx.scoring,
        scoringConfirmedAt: data.season.scoringConfirmedAt?.getTime() ?? null,
        scoringFrozenAt: data.season.scoringFrozenAt?.getTime() ?? null,
        version: data.season.version,
      },
      ruleVersions: rv.map((r) => ({ version: r.version, effectiveAt: r.effectiveAt.getTime(), settings: r.settings, reason: r.reason, author: r.authorId, createdAt: r.createdAt.getTime() })),
      currentRules: data.ctx.ruleVersions.filter((v) => v.effectiveAt <= now).at(-1)?.rules ?? DEFAULT_OPERATIONAL_RULES,
      sessions: data.sessions.map((s) => {
        const eng = data.replay.engines[s.id];
        const st = eng.state;
        const completed = st.matchOrder.filter((id) => st.matches[id].kind === 'ranked' && st.matches[id].status === 'completed' && st.matches[id].completion !== 'overrun').length;
        const ready = activationChecklist(eng, data.ctx.scoringConfirmed).every((x) => x.ok);
        return {
          id: s.id,
          label: s.label,
          localDate: s.localDate,
          scheduledStart: st.config.scheduledStart ?? s.scheduledStart.getTime(),
          scheduledEnd: st.config.scheduledEnd ?? s.scheduledEnd.getTime(),
          status: st.status,
          displayStatus: st.status === 'draft' && ready ? 'ready' : st.status,
          attendance: Object.values(st.players).filter((p) => p.intervals.length > 0).length,
          rsvpYes: Object.values(st.players).filter((p) => p.rsvp?.status === 'yes').length,
          rankedCompleted: completed,
          boundaryPolicy: st.config.boundaryPolicy,
          boundaryPolicyConfirmed: st.config.boundaryPolicyConfirmed,
          demoAssumptions: st.config.demoAssumptions,
        };
      }),
      roster: allPlayers.map((p) => ({ id: p.id, name: p.displayName, status: p.status, enrolled: enrolled.has(p.id) })),
      standings: standingsView(data),
    });
  });

  app.post('/api/seasons/:id/confirm-scoring', async (c) => {
    const a = actorOf(c);
    const b = await body(c, scoringConfirmSchema);
    if (b.tiePolicy === 'raw_rate_tiebreak' && !b.acknowledgeRawRateLossEffect)
      throw new HttpError(422, 'acknowledgement_required', 'Acknowledge that with a raw-rate tiebreak an extra loss can lower a player’s tied rank even though total wins are unchanged.');
    await svc.seasonMutation(a, c.req.param('id'), async (tx, season, now) => {
      if (season.scoringFrozenAt) throw new HttpError(409, 'scoring_frozen', 'Scoring rules are frozen: ranked play has started this season.');
      await tx
        .update(t.seasons)
        .set({ scoringRules: { ...DEFAULT_SCORING_RULES, ...(season.scoringRules as object), tiePolicy: b.tiePolicy }, scoringConfirmedAt: new Date(now), scoringConfirmedBy: a.userId })
        .where(eq(t.seasons.id, season.id));
    });
    return c.json({ ok: true });
  });

  app.post('/api/seasons/:id/rules', async (c) => {
    const a = actorOf(c);
    const b = await body(c, rulesChangeSchema);
    const out = await svc.seasonMutation(a, c.req.param('id'), async (tx, season, now) => {
      const effectiveAt = b.effectiveAt ?? now;
      if (effectiveAt < now - 1000) throw new HttpError(422, 'prospective_only', 'Rule changes apply prospectively; the effective time cannot be in the past.');
      const versions = await tx.select().from(t.ruleVersions).where(eq(t.ruleVersions.seasonId, season.id)).orderBy(desc(t.ruleVersions.version));
      const cur = (versions[0]?.settings as OperationalRules) ?? DEFAULT_OPERATIONAL_RULES;
      const s = b.settings;
      const durationModel = {
        ...cur.durationModel,
        ...(s.durationMedianMinutes !== undefined ? { medianMinutes: s.durationMedianMinutes } : {}),
        ...(s.durationLogSd !== undefined ? { logSd: s.durationLogSd } : {}),
        ...(s.durationLabel ? { label: s.durationLabel } : {}),
      };
      const next: OperationalRules = {
        ...cur,
        version: (versions[0]?.version ?? 0) + 1,
        flexTolerance: s.flexTolerance ?? cur.flexTolerance,
        maxAlternatives: s.maxAlternatives ?? cur.maxAlternatives,
        startBufferMinutes: s.startBufferMinutes ?? cur.startBufferMinutes,
        reservationTtlMinutes: s.reservationTtlMinutes ?? cur.reservationTtlMinutes,
        holdingMinutes: s.holdingMinutes ?? cur.holdingMinutes,
        boundaryWarningMinutes: s.boundaryWarningMinutes ?? cur.boundaryWarningMinutes,
        durationModel,
        meanSetMinutes: Math.round(lognormalMean(durationModel) * 10) / 10,
      };
      await tx.insert(t.ruleVersions).values({ seasonId: season.id, version: next.version, effectiveAt: new Date(effectiveAt), settings: next, authorId: a.userId, reason: b.reason });
      return next;
    });
    return c.json({ ok: true, rules: out });
  });

  app.post('/api/seasons/:id/players', async (c) => {
    const a = actorOf(c);
    const b = await body(c, playerCreateSchema);
    const id = await svc.seasonMutation(a, c.req.param('id'), async (tx, season) => {
      const [p] = await tx.insert(t.players).values({ leagueId: season.leagueId, displayName: b.displayName }).returning();
      await tx.insert(t.seasonPlayers).values({ seasonId: season.id, playerId: p.id });
      return p.id;
    });
    return c.json({ id });
  });

  app.post('/api/seasons/:id/enroll/:playerId', async (c) => {
    const a = actorOf(c);
    await svc.seasonMutation(a, c.req.param('id'), async (tx, season) => {
      const [p] = await tx.select().from(t.players).where(and(eq(t.players.id, c.req.param('playerId')), eq(t.players.leagueId, season.leagueId)));
      if (!p) throw new HttpError(404, 'not_found', 'Player not found.');
      await tx.insert(t.seasonPlayers).values({ seasonId: season.id, playerId: p.id }).onConflictDoNothing();
    });
    return c.json({ ok: true });
  });

  app.patch('/api/seasons/:id/players/:playerId', async (c) => {
    const a = actorOf(c);
    const b = await body(c, playerUpdateSchema);
    await svc.seasonMutation(a, c.req.param('id'), async (tx, season) => {
      const r = await tx
        .update(t.players)
        .set({ ...(b.displayName ? { displayName: b.displayName } : {}), ...(b.status ? { status: b.status } : {}) })
        .where(and(eq(t.players.id, c.req.param('playerId')), eq(t.players.leagueId, season.leagueId)))
        .returning();
      if (!r.length) throw new HttpError(404, 'not_found', 'Player not found.');
    });
    return c.json({ ok: true });
  });

  app.post('/api/seasons/:id/sessions', async (c) => {
    const a = actorOf(c);
    const b = await body(c, createSessionSchema);
    const seasonId = c.req.param('id');
    const id = randomUUID();
    await svc.seasonMutation(a, seasonId, async (tx, season, now) => {
      const [league] = await tx.select().from(t.leagues).where(eq(t.leagues.id, season.leagueId));
      const start = zonedToInstant(b.localDate, b.startTime, league.timezone);
      const end = zonedToInstant(b.localDate, b.endTime, league.timezone);
      if (!(end > start)) throw new HttpError(422, 'invalid_time', 'The session must end after it starts.');
      await tx.insert(t.sessions).values({ id, seasonId, leagueId: league.id, label: b.label, localDate: b.localDate, timezone: league.timezone, scheduledStart: new Date(start), scheduledEnd: new Date(end), lastSeq: 1, version: 1 });
      await tx.insert(t.domainEvents).values({
        id: randomUUID(),
        leagueId: league.id,
        seasonId,
        sessionId: id,
        seq: 1,
        type: 'session.configured',
        payload: { scheduledStart: start, scheduledEnd: end, boundaryPolicy: 'interrupt', boundaryPolicyConfirmed: false, demoAssumptions: season.demoAssumptions },
        occurredAt: new Date(now),
        recordedAt: new Date(now),
        actorId: a.userId,
      });
    });
    return c.json({ id });
  });

  app.get('/api/seasons/:id/standings', async (c) => c.json(standingsView(await seasonFor(c, c.req.param('id')))));
  app.get('/api/seasons/:id/players/:playerId', async (c) => {
    const data = await seasonFor(c, c.req.param('id'));
    if (!(c.req.param('playerId') in data.ctx.names)) throw new HttpError(404, 'not_found', 'Player not found in this season.');
    return c.json({ timezone: data.league.timezone, ...playerHistory(data, c.req.param('playerId')) });
  });
  app.get('/api/seasons/:id/audit', async (c) => {
    const data = await seasonFor(c, c.req.param('id'));
    return c.json({ timezone: data.league.timezone, ...auditView(data) });
  });
  app.get('/api/seasons/:id/review', async (c) => {
    const data = await seasonFor(c, c.req.param('id'));
    const fc = await db.select().from(t.forecasts);
    const ids = new Set(data.sessions.map((s) => s.id));
    return c.json(
      reviewView(
        data,
        fc.filter((f) => ids.has(f.sessionId)).map((f) => ({ sessionId: f.sessionId, generatedAt: f.generatedAt.getTime(), result: f.result as never })),
      ),
    );
  });

  app.get('/api/seasons/:id/export', async (c) => {
    const data = await seasonFor(c, c.req.param('id'), 'organizer');
    const kind = c.req.query('kind') ?? 'events';
    const format = c.req.query('format') ?? 'csv';
    const tz = data.league.timezone;
    const label = Object.fromEntries(data.sessions.map((s) => [s.id, s.label]));
    const csv = (rows: (string | number | boolean | null | undefined)[][]) =>
      rows.map((r) => r.map((x) => { const s = String(x ?? ''); return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; }).join(',')).join('\n') + '\n';
    let rows: Record<string, unknown>[] = [];
    if (kind === 'events')
      rows = data.logs.flatMap((l) => l.events).sort((a, b) => a.recordedAt - b.recordedAt || a.seq - b.seq).map((e) => ({ session: label[e.sessionId], seq: e.seq, type: e.type, occurred_at: new Date(e.occurredAt).toISOString(), recorded_at: new Date(e.recordedAt).toISOString(), actor: e.actor, description: describeEvent(e, data.ctx.names, tz), payload: JSON.stringify(e) }));
    else if (kind === 'players') {
      const st = standingsView(data);
      rows = st.rows.map((r) => {
        const l = data.replay.ledger[r.playerId];
        return { player_id: r.playerId, name: r.name, rank: r.rank ?? 'No ranked results', wins: r.wins, losses: r.losses, validated_appearances: r.appearances, raw_rate: r.rawRate, adjusted_rate_k4: r.adjustedRate, delivered_opportunities: r.delivered, opportunity_credit: l?.credit ?? 0, opportunity_balance: r.balance, attendance_mondays: r.attendance, eligible_minutes: l?.eligibleMinutes ?? 0, ready_wait_minutes: l?.readyWait ?? 0, reserved_wait_minutes: l?.reservedWait ?? 0, rest_minutes: l?.rest ?? 0, ranked_minutes: l?.rankedMinutes ?? 0, coach_minutes: l?.coachMinutes ?? 0, partial_minutes: l?.partialMinutes ?? 0, coach_sets: r.coachSets };
      });
    } else if (kind === 'matches') {
      for (const sid of data.replay.order) {
        const eng = data.replay.engines[sid];
        for (const id of eng.state.matchOrder) {
          const m = eng.state.matches[id];
          const r = m.results.at(-1);
          rows.push({ session: label[sid], match_id: m.id, kind: m.kind, court: m.court, status: m.status, completion: m.completion, counts_in_standings: m.status === 'completed' && m.kind === 'ranked' && (m.completion === 'within' || m.completion === 'grace') && r?.kind !== 'voided' && !!r, team_a: m.teams ? m.teams[0].map((p) => eng.name(p)).join(' & ') : m.players.map((p) => eng.name(p)).join(', '), team_b: m.teams ? m.teams[1].map((p) => eng.name(p)).join(' & ') : '', score: r?.score ? `${r.score.gamesA}-${r.score.gamesB}` : '', result_revisions: m.results.length, reserved_at: new Date(m.reservedAt).toISOString(), started_at: m.startedAt ? new Date(m.startedAt).toISOString() : '', ended_at: m.endedAt ? new Date(m.endedAt).toISOString() : '', end_reason: m.endReason ?? '', relocations: Math.max(0, m.segments.length - 1), suggestion: m.snapshot.summary });
        }
      }
    } else if (kind === 'metrics') {
      return c.json(computeMetrics(data.ctx, data.replay));
    } else throw new HttpError(400, 'bad_request', 'Unknown export kind.');
    if (format === 'json') return c.json(rows);
    const header = rows.length ? Object.keys(rows[0]) : [];
    c.header('Content-Type', 'text/csv; charset=utf-8');
    c.header('Content-Disposition', `attachment; filename="mmc-${kind}.csv"`);
    return c.body(csv([header, ...rows.map((r) => header.map((h) => r[h] as string))]));
  });

  // ------------------------------------------------------------- sessions
  app.get('/api/sessions/:id/live', async (c) => {
    const s = await svc.sessionRow(c.req.param('id'));
    const data = await seasonFor(c, s.seasonId);
    const now = svc.now(data.league);
    const eng = svc.liveEngine(data, s.id, now);
    const role = await svc.membership(actorOf(c).userId, data.league.id);
    const external = await svc.externalBusy(db, data.league.id, s.id);
    return c.json({ role, ...liveView(data, eng, now, external) });
  });

  app.post('/api/sessions/:id/commands', async (c) => {
    const a = actorOf(c);
    const b = await body(c, commandEnvelope);
    const r = await svc.executeCommand(a, c.req.param('id'), b.command as Command, b.idempotencyKey);
    return c.json(r.body, r.status as 200);
  });

  app.post('/api/sessions/:id/preview', async (c) => {
    const a = actorOf(c);
    const cmd = (await body(c, commandSchema)) as Command;
    const sessionId = c.req.param('id');
    const { data, before, after, warnings } = await svc.previewCommand(a, sessionId, cmd);
    const sb = standingsView({ ...data, replay: before });
    const sa = standingsView({ ...data, replay: after });
    const balances = data.players
      .map((p) => {
        const lb = before.ledger[p.id];
        const la = after.ledger[p.id];
        const bb = lb ? lb.delivered + lb.provisional - lb.credit : 0;
        const ba = la ? la.delivered + la.provisional - la.credit : 0;
        return { playerId: p.id, name: p.displayName, creditBefore: lb?.credit ?? 0, creditAfter: la?.credit ?? 0, balanceBefore: bb, balanceAfter: ba, deliveredBefore: lb?.delivered ?? 0, deliveredAfter: la?.delivered ?? 0, rankedMinutesBefore: lb?.rankedMinutes ?? 0, rankedMinutesAfter: la?.rankedMinutes ?? 0 };
      })
      .filter((x) => Math.abs(x.balanceBefore - x.balanceAfter) > 0.005 || x.deliveredBefore !== x.deliveredAfter || Math.abs(x.rankedMinutesBefore - x.rankedMinutesAfter) > 0.01);
    const standings = sa.rows
      .map((r) => {
        const old = sb.rows.find((x) => x.playerId === r.playerId)!;
        return { playerId: r.playerId, name: r.name, winsBefore: old.wins, winsAfter: r.wins, appsBefore: old.appearances, appsAfter: r.appearances, rankBefore: old.rank, rankAfter: r.rank };
      })
      .filter((x) => x.winsBefore !== x.winsAfter || x.appsBefore !== x.appsAfter || x.rankBefore !== x.rankAfter);
    return c.json({ warnings, balances, standings, note: 'Actual assignments and the original suggestion snapshots are unchanged; only the accounting below is replayed.' });
  });

  async function runForecast(c: Context<Vars>, sessionId: string, opts: z.infer<typeof forecastSchema>, whatIf?: Parameters<typeof prepareForecast>[0]['whatIf'], store = true) {
    const s = await svc.sessionRow(sessionId);
    const data = await seasonFor(c, s.seasonId);
    const now = svc.now(data.league);
    const eng = svc.liveEngine(data, sessionId, now);
    const minuteBucket = Math.floor(now / 60_000);
    const key = JSON.stringify({ sessionId, v: data.season.version, opts, minuteBucket, w: !!whatIf });
    const hit = forecastCache.get(key);
    if (hit && !whatIf) return hit;
    const gen = (forecastGen.get(sessionId) ?? 0) + 1;
    if (!whatIf) forecastGen.set(sessionId, gen);
    const t0 = performance.now();
    const form = formFor(data.replay, sessionId);
    const p = prepareForecast({ engine: eng, now, form, assumptions: opts, whatIf });
    const batch: TrajectoryBatch = { ranked: [], coach: [], interrupted: [], perPlayer: {} };
    const chunk = 5;
    for (let i = 0; i < p.a.trajectories; i += chunk) {
      runForecastChunk(p, form, i, Math.min(i + chunk, p.a.trajectories), batch);
      await yieldNow(); // never block live organizer commands
      if (!whatIf && forecastGen.get(sessionId) !== gen) throw new HttpError(409, 'superseded', 'A newer forecast request replaced this one.');
    }
    const res = summarizeForecast(p, batch, now, performance.now() - t0);
    const names = data.ctx.names;
    const out = { ...res, perPlayer: res.perPlayer.map((x) => ({ ...x, name: names[x.playerId] ?? x.playerId })) } as ForecastResult;
    if (!whatIf) {
      forecastCache.set(key, out);
      if (forecastCache.size > 50) forecastCache.delete(forecastCache.keys().next().value!);
      if (store) await db.insert(t.forecasts).values({ sessionId, generatedAt: new Date(now), basisVersion: data.season.version, scenario: out.scenario, mode: out.mode, seed: out.seed, result: out });
    }
    return out;
  }

  app.post('/api/sessions/:id/forecast', async (c) => {
    const opts = await body(c, forecastSchema);
    return c.json(await runForecast(c, c.req.param('id'), opts));
  });

  app.post('/api/sessions/:id/coach-tradeoff', async (c) => {
    const b = await body(c, coachTradeoffSchema);
    const opts = { trajectories: 100, seed: 4242 };
    const sessionId = c.req.param('id');
    const without = await runForecast(c, sessionId, opts, undefined, false);
    const withCoach = await runForecast(c, sessionId, opts, coachWhatIf(b.court, b.players), false);
    return c.json({
      without: without.ranked,
      with: withCoach.ranked,
      coachSets: withCoach.coach,
      difference: without.ranked.mean !== null && withCoach.ranked.mean !== null ? withCoach.ranked.mean - without.ranked.mean : null,
      trajectories: 100,
      note: 'Same seeded trajectories with and without the proposed coach set (common random numbers). A projection, not a guarantee.',
    });
  });

  // --------------------------------------------------------- public read-only
  app.get('/api/public/:token', async (c) => {
    const token = c.req.param('token');
    if (token.length < 16) throw new HttpError(404, 'not_found', 'Link not found.');
    const [league] = await db.select().from(t.leagues).where(eq(t.leagues.publicToken, token));
    if (!league) throw new HttpError(404, 'not_found', 'Link not found or revoked.');
    const [season] = await db.select().from(t.seasons).where(eq(t.seasons.leagueId, league.id)).orderBy(desc(t.seasons.createdAt)).limit(1);
    if (!season) return c.json({ league: { name: league.name }, season: null });
    const data = await svc.loadSeason(season.id);
    const st = standingsView(data);
    return c.json({
      league: { name: league.name, timezone: league.timezone },
      season: { name: data.season.name, tiePolicy: data.ctx.scoring.tiePolicy, adjustedK: data.ctx.scoring.adjustedK },
      sessions: data.sessions.map((s) => ({ label: s.label, localDate: s.localDate, scheduledStart: s.scheduledStart.getTime(), scheduledEnd: s.scheduledEnd.getTime(), status: data.replay.engines[s.id].state.status })),
      standings: st.rows.map((r) => ({ name: r.name, rank: r.rank, wins: r.wins, losses: r.losses, appearances: r.appearances, rawRate: r.rawRate, adjustedRate: r.adjustedRate, attendance: r.attendance })),
      view: publicView(data, svc.now(league)),
    });
  });

  app.all('/api/*', (c) => c.json({ error: { code: 'not_found', message: 'Unknown API route.' } }, 404));
  return app;
}
