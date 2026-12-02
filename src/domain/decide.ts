// Command decider: validates a command against the engine state at `now` and
// returns the events to append. Shared by live server operations, forecasts and
// simulations. Hard eligibility checks happen here, before preferences.

import {
  AVAILABILITY_CHANGED,
  DomainError,
  MINUTE,
  NO_EXPIRY_MS,
  blockingBufferMinutes,
  type BoundaryPolicy,
  type CourtNo,
  type CourtWindow,
  type DomainEvent,
  type EventBody,
  type Instant,
  type MatchId,
  type MatchKind,
  type PlayerId,
  type ProposalSnapshot,
  type SetScore,
  type Teams,
} from './types';
import { SessionEngine, validateWindows, windowAt, type PlayerSession } from './engine';
import { chooseTeams, selectFour, type Candidate, type TeamChoice } from './selection';
import { validateSetScore } from './scoring';
import { fmtClock } from '../shared/time';
import { protectedWaiting, recommendV2, winningPairsTogether } from './v2/advisor';

export type Command =
  | { type: 'configure'; scheduledStart: Instant; scheduledEnd: Instant; boundaryPolicy: BoundaryPolicy; boundaryPolicyConfirmed: boolean; demoAssumptions?: boolean }
  | { type: 'setWindows'; court: CourtNo; windows: CourtWindow[]; reason?: string }
  | { type: 'withdrawCourt'; court: CourtNo; reason: string }
  | { type: 'setCoach'; available: boolean; from: Instant | null; until: Instant | null }
  | { type: 'setCoaching'; enabled: boolean }
  | { type: 'setConsent'; playerId: PlayerId; consent: boolean; source: string }
  | { type: 'setRsvp'; playerId: PlayerId; status: 'yes' | 'maybe' | 'no'; expectedArrival: Instant | null; expectedDeparture: Instant | null }
  | { type: 'activate' }
  | { type: 'close'; reason?: string }
  | { type: 'reopen'; reason: string }
  | { type: 'checkIn'; playerId: PlayerId; plannedDeparture?: Instant | null; occurredAt?: Instant }
  | { type: 'setDeparture'; playerId: PlayerId; plannedDeparture: Instant | null }
  | { type: 'startRest'; playerId: PlayerId; occurredAt?: Instant; reason?: string }
  | { type: 'endRest'; playerId: PlayerId; occurredAt?: Instant }
  | { type: 'leave'; playerId: PlayerId; occurredAt?: Instant }
  | { type: 'refuse'; playerId: PlayerId; reason: string; rest: boolean }
  | { type: 'reserve'; kind: MatchKind; court: CourtNo; players: PlayerId[]; teams?: Teams | null; basisVersion: number; override?: { reason: string } | null; teamsReason?: string }
  | { type: 'cancel'; matchId: MatchId; reason: string }
  | { type: 'start'; matchId: MatchId }
  | { type: 'complete'; matchId: MatchId; score: SetScore | null; occurredAt?: Instant }
  | { type: 'interrupt'; matchId: MatchId; reason: string; occurredAt?: Instant }
  | { type: 'relocate'; matchId: MatchId; toCourt: CourtNo; reason: string }
  | { type: 'extend'; matchId: MatchId; until: Instant; reason: string; venueConfirmation: string }
  | { type: 'hold'; court: CourtNo }
  | { type: 'recordResult'; matchId: MatchId; score: SetScore }
  | { type: 'correctResult'; matchId: MatchId; score: SetScore; reason: string }
  | { type: 'voidResult'; matchId: MatchId; reason: string }
  | { type: 'correctAttendance'; targetEventId: string; newOccurredAt: Instant; reason: string }
  | { type: 'backdateRest'; playerId: PlayerId; start: Instant; end: Instant; reason: string }
  | { type: 'correctParticipation'; matchId: MatchId; outPlayer: PlayerId; inPlayer: PlayerId; reason: string }
  /** Record who is really on a court: one player out, another in. If the incoming player is on another active court, the two trade places. */
  | { type: 'swapPlayers'; matchId: MatchId; outPlayer: PlayerId; inPlayer: PlayerId; reason?: string }
  | { type: 'sweep' };

export type CommandType = Command['type'];

export type NewEvent = EventBody & { occurredAt: Instant };

export interface ExternalBusy {
  players: Set<PlayerId>; // assigned in another session
  present: Set<PlayerId>; // checked in to another live session
  courts: Set<CourtNo>; // physically occupied by another session's match
  coachBusy: boolean;
}

export const NO_EXTERNAL: ExternalBusy = { players: new Set(), present: new Set(), courts: new Set(), coachBusy: false };

export interface DecideInput {
  engine: SessionEngine;
  now: Instant;
  actor: string;
  newId: () => string;
  form?: Record<PlayerId, { w: number; m: number }>;
  external?: ExternalBusy;
  events?: DomainEvent[]; // session history, for correction targets
}

export interface Decision {
  events: NewEvent[];
  matchId?: MatchId;
  warnings: string[];
}

// ------------------------------------------------------------------ helpers

let messageTz = 'Asia/Manila';
const fmtTime = (t: Instant) => fmtClock(t, messageTz);

export function departureOk(p: PlayerSession, now: Instant, bufferMin: number): boolean {
  return p.plannedDeparture === null || p.plannedDeparture - now >= bufferMin * MINUTE;
}

export interface CourtAvailability {
  court: CourtNo;
  canStartRanked: boolean;
  canStartCoach: boolean;
  development: boolean;
  reason: string | null;
  windowEnd: Instant | null;
}

export function courtAvailability(eng: SessionEngine, court: CourtNo, now: Instant, external: ExternalBusy = NO_EXTERNAL, opts: { ignoreHold?: boolean } = {}): CourtAvailability {
  messageTz = eng.ctx.timezone ?? messageTz;
  const c = eng.state.courts[court];
  const buffer = blockingBufferMinutes(eng.rules(now));
  const base = { court, canStartRanked: false, canStartCoach: false, development: false, windowEnd: null as Instant | null };
  if (!c) return { ...base, reason: 'Courts are numbered 1 to 5.' };
  if (c.matchId) return { ...base, reason: `Court ${court} is already assigned.` };
  if (external.courts.has(court)) return { ...base, reason: `Court ${court} is in use by another session.` };
  if (!opts.ignoreHold && c.holdUntil !== null && c.holdUntil > now) return { ...base, reason: `Court ${court} is held until ${fmtTime(c.holdUntil)}.` };
  const w = windowAt(c, now, { purpose: 'any' });
  if (!w) {
    const prov = c.windows.find((x) => x.status === 'provisional' && x.start <= now && now < x.end);
    if (prov) return { ...base, reason: `Court ${court} is not confirmed by the venue yet (provisional).` };
    const next = c.windows.filter((x) => x.status === 'confirmed' && x.start > now).sort((a, b) => a.start - b.start)[0];
    if (c.withdrawnAt !== null && c.withdrawnAt <= now) return { ...base, reason: `Court ${court} was withdrawn.` };
    return { ...base, reason: next ? `Court ${court} opens at ${fmtTime(next.start)}.` : `Court ${court} has no confirmed window now.` };
  }
  const remaining = (w.end - now) / MINUTE;
  if (remaining < buffer)
    return { ...base, windowEnd: w.end, development: w.purpose === 'development', reason: `Court ${court} has ${Math.floor(remaining)} minutes left on its booking. A new set needs ${buffer}.` };
  return {
    court,
    canStartRanked: w.purpose === 'league',
    canStartCoach: true,
    development: w.purpose === 'development',
    reason: null,
    windowEnd: w.end,
  };
}

export function readyCandidates(eng: SessionEngine, now: Instant, form: Record<PlayerId, { w: number; m: number }> = {}, external: ExternalBusy = NO_EXTERNAL): Candidate[] {
  // A planned departure always uses the full start buffer: "warn instead of block" applies to court bookings only.
  const buffer = eng.rules(now).startBufferMinutes;
  const out: Candidate[] = [];
  for (const p of Object.values(eng.state.players)) {
    if (!p.present || p.status !== 'ready' || p.readySince === null) continue;
    if (!departureOk(p, now, buffer)) continue;
    if (external.players.has(p.id)) continue;
    const l = eng.led(p.id);
    out.push({
      id: p.id,
      balance: eng.balance(p.id).balance,
      readySince: p.readySince,
      band: eng.band(p.id),
      partners: l.partners,
      opponents: l.opponents,
      lastPartner: p.lastPartner,
      form: form[p.id] ?? { w: 0, m: 0 },
    });
  }
  return out;
}

// ------------------------------------------------------------ explanations

const fmtBal = (b: number) => (b < 0 ? `owed ${Math.abs(b).toFixed(1)}` : b > 0 ? `ahead ${b.toFixed(1)}` : 'even');

function listNames(names: string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Why these four, in plain words. Built only from the fields that actually drove the choice. */
export function explainRanked(eng: SessionEngine, sel: NonNullable<ReturnType<typeof selectFour>>, teams: TeamChoice, _tolerance: number): string {
  const n = (id: PlayerId) => eng.name(id);
  const others = sel.four.filter((p) => p.id !== sel.anchor.id).map((p) => n(p.id));
  const parts: string[] = [];
  parts.push(`${n(sel.anchor.id)} has had the least play for the time spent here, so plays next.`);
  parts.push(sel.fallback ? `${listNames(others)} are next in line.` : `${listNames(others)} are close behind.`);
  if (sel.sameBand) parts.push(sel.four[0].band === 1 ? 'All four won their last set today.' : 'All four lost their last set today.');
  else if (sel.four.every((p) => p.band === 0)) parts.push('None of them has finished a set yet today.');
  else parts.push('They are a mix of winners and losers from their last sets.');
  parts.push(sel.partnerRepeats === 0 ? 'Nobody is paired with a past partner.' : `${sel.partnerRepeats} pairing${sel.partnerRepeats === 1 ? '' : 's'} could not avoid a past partner.`);
  if (teams.immediateRepeats === 0 && sel.four.some((p) => p.lastPartner && sel.four.some((q) => q.id === p.lastPartner))) parts.push('Today’s partners are on opposite sides.');
  if (teams.bandImbalance === 0 && sel.four.some((p) => p.band === 1) && sel.four.some((p) => p.band === -1)) parts.push('Each side has one recent winner and one recent loser.');
  return parts.join(' ');
}

export interface Proposal {
  kind: MatchKind;
  court: CourtNo;
  players: PlayerId[];
  teams: Teams | null;
  summary: string;
  snapshot: ProposalSnapshot;
  holdAdvice: { minutes: number; reason: string } | null;
  tradeoff: string | null;
  /** Set when the court has less than the start buffer left: the set may not finish before the booking ends. */
  lateStart?: { minutesLeft: number; windowEnd: Instant } | null;
}

export interface Recommendations {
  proposals: Proposal[];
  idle: { court: CourtNo; reason: string }[];
  readyCount: number;
  eligibleCount: number;
  notes: string[];
  basisVersion: number;
  generatedAt: Instant;
}

/** Compute proposals for every idle court. Previewing changes no state. */
export function recommend(eng: SessionEngine, now: Instant, form: Record<PlayerId, { w: number; m: number }> = {}, external: ExternalBusy = NO_EXTERNAL): Recommendations {
  // V2 rotation (Milestone 01), when the season's rules say so. If the V2 ledger could not follow the
  // session's history, the legacy recommender below is used and the reason is reported in the notes.
  if (eng.rules(now).rotationEngine === 'v2') {
    const v2 = recommendV2(eng, now);
    if (v2) return v2;
  }
  const rules = eng.rules(now);
  const s = eng.state;
  const basisVersion = s.lastSeq;
  let pool = readyCandidates(eng, now, form, external);
  const allReady = Object.values(s.players).filter((p) => p.present && p.status === 'ready').length;
  const proposals: Proposal[] = [];
  const idle: { court: CourtNo; reason: string }[] = [];
  const notes: string[] = [];
  const nearDeparture = allReady - pool.length;
  if (nearDeparture > 0) notes.push(`${nearDeparture} waiting ${nearDeparture === 1 ? 'player is' : 'players are'} leaving within ${rules.startBufferMinutes} minutes, so will not be put into a new set.`);
  if (s.status !== 'live') return { proposals, idle, readyCount: allReady, eligibleCount: pool.length, notes: ['Session is not live.'], basisVersion, generatedAt: now };
  const devCourts: CourtNo[] = [];
  const coachCourts: CourtNo[] = [];
  for (let court = 1; court <= 5; court++) {
    if (s.courts[court].matchId) continue;
    const av = courtAvailability(eng, court, now, external);
    if (!av.canStartRanked && !av.canStartCoach) {
      if (s.courts[court].windows.length || s.courts[court].withdrawnAt) idle.push({ court, reason: av.reason ?? 'Unavailable' });
      continue;
    }
    if (av.development) {
      devCourts.push(court);
      continue;
    }
    if (pool.length < 4) {
      coachCourts.push(court);
      continue;
    }
    const sel = selectFour(pool, now, rules.flexTolerance, rules.maxAlternatives)!;
    const teams = chooseTeams(sel.four);
    const summary = explainRanked(eng, sel, teams, rules.flexTolerance);
    const reasons = [...sel.reasons, { code: 'team_split' as const, immediateRepeats: teams.immediateRepeats, seasonRepeats: teams.seasonRepeats, opponentRepeats: teams.opponentRepeats, bandImbalance: teams.bandImbalance, formImbalance: Math.round(teams.formImbalance * 1000) / 1000 }];
    let holdAdvice: Proposal['holdAdvice'] = null;
    if (rules.holdingMinutes > 0 && !sel.sameBand && sel.four.some((p) => p.band !== 0) && !s.courts[court].holdUsed) {
      const otherRanked = eng.activeMatches().some((m) => m.kind === 'ranked' && m.status === 'in_progress');
      const remaining = av.windowEnd !== null ? (av.windowEnd - now) / MINUTE : 0;
      if (otherRanked && remaining >= blockingBufferMinutes(rules) + rules.holdingMinutes)
        holdAdvice = { minutes: rules.holdingMinutes, reason: `Experimental holding policy: wait up to ${rules.holdingMinutes} min for another court to finish so a same-result group may form. Holding costs court time.` };
    }
    proposals.push({
      kind: 'ranked',
      court,
      players: sel.four.map((p) => p.id),
      teams: teams.teams,
      summary,
      holdAdvice,
      tradeoff: null,
      snapshot: {
        basisVersion,
        generatedAt: now,
        ruleVersion: rules.version,
        summary,
        reasons,
        balances: sel.four.map((p) => ({ playerId: p.id, ...eng.balance(p.id), band: p.band })),
        fallback: sel.fallback,
        override: null,
      },
    });
    const used = new Set(sel.four.map((p) => p.id));
    pool = pool.filter((p) => !used.has(p.id));
  }
  const coachFree = s.coachingEnabled && !eng.coachMatch() && !external.coachBusy && coachAvailableAt(eng, now);
  const coachReason = !s.coachingEnabled ? 'Coaching is off for this session.' : !coachAvailableAt(eng, now) ? 'The coach is not available now.' : eng.coachMatch() || external.coachBusy ? 'The coach is already assigned.' : null;
  // Development courts: intentional coach use, deducted from ranked capacity.
  for (const court of devCourts) {
    const consenting = pool.filter((p) => s.players[p.id].consent);
    if (coachFree && consenting.length >= 3 && !proposals.some((p) => p.kind === 'coach')) {
      const three = [...consenting].sort((a, b) => s.players[a.id].coachSets - s.players[b.id].coachSets || a.readySince - b.readySince || (a.id < b.id ? -1 : 1)).slice(0, 3);
      proposals.push(coachProposal(eng, court, three.map((p) => p.id), now, basisVersion, true));
      const used = new Set(three.map((p) => p.id));
      pool = pool.filter((p) => !used.has(p.id));
    } else idle.push({ court, reason: `Development court: ${coachReason ?? (consenting.length < 3 ? 'fewer than three consenting ready players.' : 'coach already proposed.')}` });
  }
  // Standby coaching: exactly three ready consenting players and no ranked foursome possible.
  for (const court of coachCourts) {
    if (pool.length === 3 && coachFree && pool.every((p) => s.players[p.id].consent) && !proposals.some((p) => p.kind === 'coach')) {
      proposals.push(coachProposal(eng, court, pool.map((p) => p.id), now, basisVersion, false));
      pool = [];
    } else {
      let reason = pool.length === 0 ? `Court ${court} is free, but nobody is waiting to play.` : `Court ${court} is free, but only ${pool.length} ${pool.length === 1 ? 'player is' : 'players are'} waiting. A set needs four.`;
      if (pool.length === 3 && s.coachingEnabled) {
        if (coachReason) reason += ` ${coachReason}`;
        else if (!pool.every((p) => s.players[p.id].consent)) reason += ' Not all three have said yes to a practice set with the coach.';
      }
      idle.push({ court, reason });
    }
  }
  for (const p of proposals) {
    const w = windowAt(s.courts[p.court], now, { purpose: 'any' });
    const left = w ? Math.floor((w.end - now) / MINUTE) : null;
    p.lateStart = w && left !== null && left < rules.startBufferMinutes ? { minutesLeft: left, windowEnd: w.end } : null;
  }
  return { proposals, idle, readyCount: allReady, eligibleCount: readyCandidates(eng, now, form, external).length, notes, basisVersion, generatedAt: now };
}

function coachAvailableAt(eng: SessionEngine, now: Instant): boolean {
  const c = eng.state.coach;
  if (!c.available) return false;
  if (c.from !== null && now < c.from) return false;
  if (c.until !== null && now >= c.until) return false;
  return true;
}

function coachProposal(eng: SessionEngine, court: CourtNo, players: PlayerId[], now: Instant, basisVersion: number, development: boolean): Proposal {
  const names = listNames(players.map((id) => eng.name(id)));
  const summary = development
    ? `${names} can have a practice set with the coach on Court ${court}, which is kept for coaching.`
    : `Only three players are waiting (${names}), so no league set can start. They said yes to a practice set with the coach. It does not count in the standings.`;
  const tradeoff = development
    ? 'This court is kept for coaching, so it is not available for ranked league sets.'
    : 'While this practice set is on, these three cannot join a ranked league set, even if a fourth player becomes free.';
  return {
    kind: 'coach',
    court,
    players,
    teams: null,
    summary,
    holdAdvice: null,
    tradeoff,
    snapshot: {
      basisVersion,
      generatedAt: now,
      ruleVersion: eng.rules(now).version,
      summary,
      reasons: [development ? { code: 'development_court' } : { code: 'coach_standby', readyCount: 3 }],
      balances: players.map((id) => ({ playerId: id, ...eng.balance(id) })),
      fallback: false,
      override: null,
    },
  };
}

// ------------------------------------------------------------------ decide

function err(code: string, message: string, details?: Record<string, unknown>): never {
  throw new DomainError(code, message, details);
}

function requireLive(eng: SessionEngine) {
  if (eng.state.status !== 'live') err('session_not_live', 'This action needs a live session.');
}

function requireCorrectable(eng: SessionEngine) {
  if (eng.state.status !== 'live' && eng.state.status !== 'reopened')
    err('session_closed', 'Closed sessions are read-only. Reopen the session (with a reason) to make corrections.');
}

function effective(now: Instant, occurredAt: Instant | undefined, eng: SessionEngine): Instant {
  if (occurredAt === undefined) return now;
  if (occurredAt > now + 1000) err('invalid_time', 'An occurred-at time cannot be in the future.');
  const start = eng.state.activatedAt ?? eng.state.config.scheduledStart ?? 0;
  if (occurredAt < start - 6 * 60 * MINUTE) err('invalid_time', 'That time is too far before the session.');
  return Math.min(occurredAt, now);
}

export function activationChecklist(eng: SessionEngine, scoringConfirmed: boolean): { ok: boolean; label: string }[] {
  const s = eng.state;
  const confirmedLeague = Object.values(s.courts).some((c) => c.windows.some((w) => w.status === 'confirmed' && w.purpose === 'league'));
  return [
    { ok: s.config.scheduledStart !== null && s.config.scheduledEnd !== null, label: 'Session start and end times entered' },
    { ok: confirmedLeague, label: 'At least one court window confirmed with ProSmash' },
    { ok: s.config.boundaryPolicyConfirmed || s.config.demoAssumptions, label: 'Booking-boundary policy recorded (launch decision B)' },
    { ok: scoringConfirmed, label: 'Standings and tie rules confirmed for the season (launch decision A)' },
  ];
}

export function decide(cmd: Command, input: DecideInput): Decision {
  const { engine: eng, now, newId } = input;
  const external = input.external ?? NO_EXTERNAL;
  const s = eng.state;
  const rules = eng.rules(now);
  const warnings: string[] = [];
  const ev = (body: EventBody, occurredAt: Instant = now): NewEvent => ({ ...body, occurredAt }) as NewEvent;
  const player = (id: PlayerId) => {
    if (!(id in eng.ctx.names)) err('unknown_player', 'That player is not enrolled in this season.');
    return eng.player(id);
  };

  switch (cmd.type) {
    case 'configure': {
      if (s.status === 'closed') err('session_closed', 'Closed sessions cannot be reconfigured.');
      if (!(cmd.scheduledEnd > cmd.scheduledStart)) err('invalid_time', 'The session must end after it starts.');
      if (s.status === 'live' && cmd.boundaryPolicy !== s.config.boundaryPolicy) warnings.push('The boundary policy change applies from now on.');
      return {
        events: [ev({ type: 'session.configured', scheduledStart: cmd.scheduledStart, scheduledEnd: cmd.scheduledEnd, boundaryPolicy: cmd.boundaryPolicy, boundaryPolicyConfirmed: cmd.boundaryPolicyConfirmed, demoAssumptions: cmd.demoAssumptions ?? false })],
        warnings,
      };
    }
    case 'setWindows': {
      if (s.status === 'closed') err('session_closed', 'Closed sessions cannot be edited.');
      if (!Number.isInteger(cmd.court) || cmd.court < 1 || cmd.court > 5) err('invalid_court', 'ProSmash has five physical courts: Court 1 to Court 5.');
      const e = validateWindows(cmd.windows);
      if (e) err('invalid_windows', e);
      if (s.status === 'live') {
        // Never rewrite the past: the windows up to now must be unchanged.
        const clip = (ws: CourtWindow[]) =>
          JSON.stringify(
            ws
              .filter((w) => w.start < now)
              .map((w) => ({ ...w, end: Math.min(w.end, now) }))
              .sort((a, b) => a.start - b.start),
          );
        if (clip(cmd.windows) !== clip(s.courts[cmd.court].windows))
          err('invalid_windows', 'Windows before now are history and cannot be changed. Edit only future times, or use “Court withdrawn”.');
        const m = s.courts[cmd.court].matchId ? s.matches[s.courts[cmd.court].matchId!] : null;
        if (m && m.status === 'reserved') {
          const w = cmd.windows.find((x) => x.status === 'confirmed' && x.start <= now && now < x.end);
          if (!w || w.end - now < blockingBufferMinutes(rules) * MINUTE)
            return {
              events: [ev({ type: 'match.cancelled', matchId: m.id, reason: 'Court window changed; reservation no longer valid', expired: false }), ev({ type: 'court.windows_set', court: cmd.court, windows: cmd.windows, reason: cmd.reason })],
              warnings: ['A pending reservation on this court was cancelled.'],
            };
        }
      }
      return { events: [ev({ type: 'court.windows_set', court: cmd.court, windows: cmd.windows, reason: cmd.reason })], warnings };
    }
    case 'withdrawCourt': {
      requireLive(eng);
      if (!cmd.reason.trim()) err('reason_required', 'Give a reason for the withdrawal.');
      const c = s.courts[cmd.court];
      if (!c) err('invalid_court', 'Courts are numbered 1 to 5.');
      const events: NewEvent[] = [];
      const m = c.matchId ? s.matches[c.matchId] : null;
      if (m?.status === 'reserved') events.push(ev({ type: 'match.cancelled', matchId: m.id, reason: `Court ${cmd.court} withdrawn: ${cmd.reason}`, expired: false }));
      if (m?.status === 'in_progress') warnings.push(`A set is in progress on Court ${cmd.court}. Record what physically happens: interrupt, relocate, or a venue-approved finish.`);
      events.push(ev({ type: 'court.withdrawn', court: cmd.court, reason: cmd.reason }));
      return { events, warnings };
    }
    case 'setCoach':
      return { events: [ev({ type: 'coach.availability_set', available: cmd.available, from: cmd.from, until: cmd.until })], warnings };
    case 'setCoaching':
      return { events: [ev({ type: 'session.coaching_set', enabled: cmd.enabled })], warnings };
    case 'setConsent': {
      const p = player(cmd.playerId);
      if (!cmd.source.trim()) err('source_required', 'Record how consent was confirmed (for example “asked in person”).');
      const events: NewEvent[] = [];
      const m = p.matchId ? s.matches[p.matchId] : null;
      if (!cmd.consent && m && m.kind === 'coach') {
        if (m.status === 'in_progress') err('invalid_state', `${eng.name(p.id)} is playing a coach set. Stop or interrupt it first.`);
        events.push(ev({ type: 'match.cancelled', matchId: m.id, reason: `${eng.name(p.id)} withdrew coaching consent`, expired: false }));
      }
      events.push(ev({ type: 'coach.consent_set', playerId: p.id, consent: cmd.consent, source: cmd.source }));
      return { events, warnings };
    }
    case 'setRsvp':
      player(cmd.playerId);
      return { events: [ev({ type: 'player.rsvp_set', playerId: cmd.playerId, status: cmd.status, expectedArrival: cmd.expectedArrival, expectedDeparture: cmd.expectedDeparture })], warnings };
    case 'activate': {
      if (s.status !== 'draft' && s.status !== 'ready') err('invalid_state', 'Only a draft session can be activated.');
      const missing = activationChecklist(eng, eng.ctx.scoringConfirmed).filter((x) => !x.ok);
      if (missing.length) err('not_ready', `Complete setup first: ${missing.map((m) => m.label).join('; ')}.`, { missing: missing.map((m) => m.label) });
      return { events: [ev({ type: 'session.activated' })], warnings };
    }
    case 'close': {
      if (s.status !== 'live' && s.status !== 'reopened') err('invalid_state', 'Only a live or reopened session can be closed.');
      const inProgress = eng.activeMatches().filter((m) => m.status === 'in_progress');
      if (inProgress.length) err('invalid_state', `Resolve ${inProgress.length} match(es) in progress first (complete, interrupt or relocate).`);
      const events = eng.activeMatches().map((m) => ev({ type: 'match.cancelled', matchId: m.id, reason: 'Session closed', expired: false }));
      events.push(ev({ type: 'session.closed', reason: cmd.reason }));
      return { events, warnings };
    }
    case 'reopen':
      if (s.status !== 'closed') err('invalid_state', 'Only a closed session can be reopened.');
      if (!cmd.reason.trim()) err('reason_required', 'Reopening for corrections needs a reason.');
      return { events: [ev({ type: 'session.reopened', reason: cmd.reason })], warnings };
    case 'checkIn': {
      requireLive(eng);
      const p = player(cmd.playerId);
      if (p.present) err('invalid_state', `${eng.name(p.id)} is already checked in.`);
      if (external.present.has(p.id)) err('invalid_state', `${eng.name(p.id)} is checked in to another live session.`);
      const at = effective(now, cmd.occurredAt, eng);
      if (at < s.clock) warnings.push('Back-dated check-in: opportunity credit for the elapsed interval will be replayed.');
      return { events: [ev({ type: 'player.checked_in', playerId: p.id, plannedDeparture: cmd.plannedDeparture ?? p.rsvp?.expectedDeparture ?? null }, at)], warnings };
    }
    case 'setDeparture':
      player(cmd.playerId);
      return { events: [ev({ type: 'player.departure_planned', playerId: cmd.playerId, plannedDeparture: cmd.plannedDeparture })], warnings };
    case 'startRest':
    case 'leave': {
      requireLive(eng);
      const p = player(cmd.playerId);
      const at = effective(now, cmd.occurredAt, eng);
      const events: NewEvent[] = [];
      const m = p.matchId ? s.matches[p.matchId] : null;
      if (m?.status === 'in_progress') err('invalid_state', `${eng.name(p.id)} is playing on Court ${m.court}. Complete or interrupt that match first.`);
      if (m?.status === 'reserved') {
        events.push(ev({ type: 'match.cancelled', matchId: m.id, reason: `${eng.name(p.id)} ${cmd.type === 'leave' ? 'left' : 'started a rest'}`, expired: false }, at));
        warnings.push(`The reservation on Court ${m.court} was cancelled.`);
      }
      if (cmd.type === 'startRest') {
        if (p.status !== 'ready' && p.status !== 'reserved') err('invalid_state', `${eng.name(p.id)} is ${p.status}, not ready.`);
        events.push(ev({ type: 'player.rest_started', playerId: p.id, reason: cmd.reason }, at));
      } else {
        if (!p.present) err('invalid_state', `${eng.name(p.id)} is not checked in.`);
        events.push(ev({ type: 'player.left', playerId: p.id }, at));
      }
      return { events, warnings };
    }
    case 'endRest': {
      requireLive(eng);
      const p = player(cmd.playerId);
      if (p.status !== 'resting') err('invalid_state', `${eng.name(p.id)} is not resting.`);
      return { events: [ev({ type: 'player.rest_ended', playerId: p.id }, effective(now, cmd.occurredAt, eng))], warnings };
    }
    case 'refuse': {
      requireLive(eng);
      const p = player(cmd.playerId);
      const events: NewEvent[] = [ev({ type: 'player.ranked_refusal', playerId: p.id, reason: cmd.reason })];
      if (cmd.rest) {
        const m = p.matchId ? s.matches[p.matchId] : null;
        if (m?.status === 'in_progress') err('invalid_state', 'Player is already playing.');
        if (m?.status === 'reserved') events.push(ev({ type: 'match.cancelled', matchId: m.id, reason: `${eng.name(p.id)} declined the ranked set`, expired: false }));
        events.push(ev({ type: 'player.rest_started', playerId: p.id, reason: 'Declined ranked set (voluntary unavailability)' }));
      }
      return { events, warnings };
    }
    case 'reserve':
      return decideReserve(cmd, input, external, warnings);
    case 'cancel': {
      const m = eng.match(cmd.matchId);
      if (m.status !== 'reserved') err('invalid_state', 'Only a reservation that has not started can be cancelled.');
      return { events: [ev({ type: 'match.cancelled', matchId: m.id, reason: cmd.reason || 'Cancelled by organizer', expired: false })], warnings };
    }
    case 'start': {
      requireLive(eng);
      const m = eng.match(cmd.matchId);
      if (m.status === 'in_progress') err('already_started', 'This match has already started.');
      if (m.status !== 'reserved') err(AVAILABILITY_CHANGED, `This reservation is ${m.status}. Refresh for a new suggestion.`);
      if (now >= m.expiresAt) err(AVAILABILITY_CHANGED, 'The reservation expired. Refresh for a new suggestion.');
      if (m.kind === 'ranked' && !eng.ctx.scoringConfirmed) err('scoring_not_frozen', 'Confirm the season standings rules before ranked play.');
      const av = courtAvailability(eng, m.court, now, external, { ignoreHold: true });
      // The court is reserved by this same match; check its window and buffer directly.
      const c = s.courts[m.court];
      const w = windowAt(c, now, { purpose: m.kind === 'ranked' ? 'league' : 'any' });
      if (!w) err(AVAILABILITY_CHANGED, `Court ${m.court} is no longer confirmed open. ${av.reason ?? ''}`.trim());
      if (w.end - now < blockingBufferMinutes(rules) * MINUTE)
        err(AVAILABILITY_CHANGED, `Only ${Math.floor((w.end - now) / MINUTE)} min remain before Court ${m.court}'s boundary; the start buffer is ${blockingBufferMinutes(rules)} min.`);
      for (const id of m.players) {
        const p = eng.player(id);
        if (p.matchId !== m.id || p.status !== 'reserved') err(AVAILABILITY_CHANGED, `${eng.name(id)} is no longer reserved for this match.`);
        if (!departureOk(p, now, rules.startBufferMinutes)) err(AVAILABILITY_CHANGED, `${eng.name(id)} plans to leave within the ${rules.startBufferMinutes}-min buffer.`);
      }
      if (m.kind === 'coach' && !coachAvailableAt(eng, now)) err(AVAILABILITY_CHANGED, 'The coach is no longer available.');
      return { events: [ev({ type: 'match.started', matchId: m.id })], matchId: m.id, warnings };
    }
    case 'complete': {
      requireCorrectable(eng);
      const m = eng.match(cmd.matchId);
      if (m.status === 'completed') err('already_completed', 'This match is already completed.');
      if (m.status !== 'in_progress') err('invalid_state', `This match is ${m.status}.`);
      const at = effective(now, cmd.occurredAt, eng);
      if (m.startedAt !== null && at < m.startedAt) err('invalid_time', 'Completion cannot be before the start.');
      if (cmd.score && m.kind === 'ranked') {
        const v = validateSetScore(cmd.score, eng.ctx.scoring.setFormat);
        if (!v.ok) err('invalid_score', v.message);
      }
      const authEnd = eng.authorizedEnd(m);
      if (at > authEnd)
        warnings.push('This set finished after the booking boundary without recorded permission. It is logged as an overrun incident with no ranked result.');
      return { events: [ev({ type: 'match.completed', matchId: m.id, score: m.kind === 'ranked' ? cmd.score : null }, at)], matchId: m.id, warnings };
    }
    case 'interrupt': {
      requireCorrectable(eng);
      const m = eng.match(cmd.matchId);
      if (m.status !== 'in_progress') err('invalid_state', `This match is ${m.status}.`);
      if (!cmd.reason.trim()) err('reason_required', 'Give an interruption reason.');
      const at = effective(now, cmd.occurredAt, eng);
      if (m.startedAt !== null && at < m.startedAt) err('invalid_time', 'Interruption cannot be before the start.');
      return { events: [ev({ type: 'match.interrupted', matchId: m.id, reason: cmd.reason }, at)], matchId: m.id, warnings };
    }
    case 'relocate': {
      requireLive(eng);
      const m = eng.match(cmd.matchId);
      if (m.status !== 'in_progress') err('invalid_state', 'Only a match in progress can be relocated.');
      if (cmd.toCourt === m.court) err('invalid_court', 'Choose a different court.');
      const dest = s.courts[cmd.toCourt];
      if (!dest) err('invalid_court', 'Courts are numbered 1 to 5.');
      if (dest.matchId || external.courts.has(cmd.toCourt)) err(AVAILABILITY_CHANGED, `Court ${cmd.toCourt} is in use.`);
      const w = windowAt(dest, now, { purpose: m.kind === 'ranked' ? 'league' : 'any' });
      if (!w) err(AVAILABILITY_CHANGED, `Court ${cmd.toCourt} is not confirmed open right now.`);
      const remaining = (w.end - now) / MINUTE;
      warnings.push(`Court ${cmd.toCourt} is confirmed for ${Math.floor(remaining)} more minutes.`);
      return { events: [ev({ type: 'match.relocated', matchId: m.id, toCourt: cmd.toCourt, reason: cmd.reason || 'Relocated' })], matchId: m.id, warnings };
    }
    case 'extend': {
      requireLive(eng);
      const m = eng.match(cmd.matchId);
      if (m.status !== 'in_progress') err('invalid_state', 'Extensions apply to a match in progress.');
      if (!cmd.reason.trim() || !cmd.venueConfirmation.trim()) err('reason_required', 'Record the reason and who at ProSmash approved the extra time.');
      if (!(cmd.until > now)) err('invalid_time', 'The extension must end in the future.');
      if (s.config.boundaryPolicy !== 'grace') warnings.push('This session’s recorded policy is not “grace window”; this extension is logged as an explicit venue permission.');
      return { events: [ev({ type: 'match.extension_granted', matchId: m.id, until: cmd.until, reason: cmd.reason, venueConfirmation: cmd.venueConfirmation })], matchId: m.id, warnings };
    }
    case 'hold': {
      requireLive(eng);
      if (rules.holdingMinutes <= 0) err('holding_off', 'Court holding is off in the current rules.');
      const av = courtAvailability(eng, cmd.court, now, external);
      if (!av.canStartRanked) err(AVAILABILITY_CHANGED, av.reason ?? 'Court unavailable.');
      if (s.courts[cmd.court].holdUsed) err('invalid_state', 'This court has already been held since its last match.');
      return { events: [ev({ type: 'court.hold_started', court: cmd.court, until: now + rules.holdingMinutes * MINUTE })], warnings };
    }
    case 'recordResult': {
      requireCorrectable(eng);
      const m = eng.match(cmd.matchId);
      if (m.kind !== 'ranked' || m.status !== 'completed') err('invalid_state', 'Results are recorded only for completed ranked sets.');
      if (m.results.length) err('already_recorded', 'A result already exists. Use a correction with a reason.');
      const v = validateSetScore(cmd.score, eng.ctx.scoring.setFormat);
      if (!v.ok) err('invalid_score', v.message);
      if (m.completion === 'overrun') warnings.push('Stored with the overrun incident; it creates no ranked result.');
      return { events: [ev({ type: 'result.recorded', matchId: m.id, score: cmd.score })], matchId: m.id, warnings };
    }
    case 'correctResult': {
      requireCorrectable(eng);
      const m = eng.match(cmd.matchId);
      if (m.kind !== 'ranked' || m.status !== 'completed') err('invalid_state', 'Only completed ranked results can be corrected.');
      if (!cmd.reason.trim()) err('reason_required', 'Corrections need a reason.');
      const v = validateSetScore(cmd.score, eng.ctx.scoring.setFormat);
      if (!v.ok) err('invalid_score', v.message);
      return { events: [ev({ type: 'result.corrected', matchId: m.id, score: cmd.score, reason: cmd.reason })], matchId: m.id, warnings };
    }
    case 'voidResult': {
      requireCorrectable(eng);
      const m = eng.match(cmd.matchId);
      if (m.kind !== 'ranked' || m.status !== 'completed') err('invalid_state', 'Only completed ranked results can be voided.');
      if (!cmd.reason.trim()) err('reason_required', 'Voiding needs a reason.');
      warnings.push('The delivered opportunity and physical minutes stay on record; only the standings effect is removed.');
      return { events: [ev({ type: 'result.voided', matchId: m.id, reason: cmd.reason })], matchId: m.id, warnings };
    }
    case 'correctAttendance': {
      requireCorrectable(eng);
      if (!cmd.reason.trim()) err('reason_required', 'Corrections need a reason.');
      const target = input.events?.find((e) => e.id === cmd.targetEventId);
      if (!target) err('not_found', 'The attendance entry to correct was not found in this session.');
      if (!['player.checked_in', 'player.left', 'player.rest_started', 'player.rest_ended'].includes(target.type))
        err('invalid_target', 'Only check-in, departure and rest entries can be re-timed.');
      if (cmd.newOccurredAt > now) err('invalid_time', 'A corrected time cannot be in the future.');
      return { events: [ev({ type: 'attendance.corrected', targetEventId: cmd.targetEventId, newOccurredAt: cmd.newOccurredAt, reason: cmd.reason })], warnings };
    }
    case 'backdateRest': {
      requireCorrectable(eng);
      player(cmd.playerId);
      if (!cmd.reason.trim()) err('reason_required', 'Corrections need a reason.');
      if (!(cmd.end > cmd.start) || cmd.end > now) err('invalid_time', 'The rest must end after it starts and not in the future.');
      return { events: [ev({ type: 'rest.backdated', playerId: cmd.playerId, start: cmd.start, end: cmd.end, reason: cmd.reason })], warnings };
    }
    case 'correctParticipation': {
      requireCorrectable(eng);
      const m = eng.match(cmd.matchId);
      if (m.startedAt === null) err('invalid_state', 'Only matches that actually started have participants to correct.');
      if (!m.players.includes(cmd.outPlayer)) err('invalid_players', 'That player is not recorded in this match.');
      if (m.players.includes(cmd.inPlayer)) err('invalid_players', 'That player is already recorded in this match.');
      player(cmd.inPlayer);
      if (!cmd.reason.trim()) err('reason_required', 'Corrections need a reason.');
      return { events: [ev({ type: 'participation.corrected', matchId: m.id, outPlayer: cmd.outPlayer, inPlayer: cmd.inPlayer, reason: cmd.reason })], warnings };
    }
    case 'swapPlayers': {
      requireCorrectable(eng);
      const m = eng.match(cmd.matchId);
      if (m.status === 'cancelled') err('invalid_state', 'That reservation was cancelled.');
      if (cmd.outPlayer === cmd.inPlayer) err('invalid_players', 'Choose two different players.');
      if (!m.players.includes(cmd.outPlayer)) err('invalid_players', `${eng.name(cmd.outPlayer)} is not on Court ${m.court}.`);
      if (m.players.includes(cmd.inPlayer)) err('invalid_players', `${eng.name(cmd.inPlayer)} is already on Court ${m.court}.`);
      player(cmd.inPlayer);
      const reason = cmd.reason?.trim() || 'Players swapped at the court';
      const active = m.status === 'reserved' || m.status === 'in_progress';
      const other = eng.activeMatches().find((y) => y.id !== m.id && y.players.includes(cmd.inPlayer));
      const events = [ev({ type: 'participation.corrected', matchId: m.id, outPlayer: cmd.outPlayer, inPlayer: cmd.inPlayer, reason })];
      const swapIn = (t: Teams | null, a: PlayerId, b: PlayerId): Teams | null => (t ? (t.map((team) => team.map((x) => (x === a ? b : x))) as Teams) : null);
      const pairs: [string, string][] = [];
      if (other) {
        if (other.kind !== m.kind) err('invalid_players', 'A ranked set and a coach set cannot trade players.');
        events.push(ev({ type: 'participation.corrected', matchId: other.id, outPlayer: cmd.inPlayer, inPlayer: cmd.outPlayer, reason }));
        const t2 = swapIn(other.teams, cmd.inPlayer, cmd.outPlayer);
        if (t2) pairs.push(...winningPairsTogether(eng, t2));
      } else if (active) {
        const pin = eng.player(cmd.inPlayer);
        if (!pin.present || pin.status !== 'ready') err('invalid_players', `${eng.name(cmd.inPlayer)} is not waiting (currently ${pin.status}). Change their real state first.`);
        // someone from the waiting list takes a place: say so if a player with priority is still waiting
        const prot = protectedWaiting(eng, now).filter((q) => q !== cmd.inPlayer);
        if (prot.length && !protectedWaiting(eng, now).includes(cmd.inPlayer)) warnings.push(`${prot.map((q) => eng.name(q)).join(' and ')} ${prot.length === 1 ? 'has' : 'have'} priority after being passed over and ${prot.length === 1 ? 'is' : 'are'} still waiting.`);
      }
      const t1 = swapIn(m.teams, cmd.outPlayer, cmd.inPlayer);
      if (t1 && active) pairs.push(...winningPairsTogether(eng, t1));
      for (const [a, b] of pairs) warnings.push(`${eng.name(a)} and ${eng.name(b)} won their last set together and are now on the same side.`);
      return { events, warnings };
    }
    case 'sweep': {
      const events = eng
        .activeMatches()
        .filter((m) => m.status === 'reserved' && m.expiresAt <= now)
        .sort((a, b) => a.expiresAt - b.expiresAt)
        .map((m) => ev({ type: 'match.cancelled', matchId: m.id, reason: 'Reservation expired before start', expired: true }, Math.max(m.expiresAt, s.clock)));
      return { events, warnings };
    }
  }
}

function decideReserve(cmd: Extract<Command, { type: 'reserve' }>, input: DecideInput, external: ExternalBusy, warnings: string[]): Decision {
  const { engine: eng, now, newId } = input;
  const s = eng.state;
  const rules = eng.rules(now);
  requireLive(eng);
  if (cmd.kind === 'ranked' && !eng.ctx.scoringConfirmed) err('scoring_not_frozen', 'Confirm the season standings rules before ranked play.');
  const need = cmd.kind === 'ranked' ? 4 : 3;
  if (cmd.players.length !== need || new Set(cmd.players).size !== need) err('invalid_players', `A ${cmd.kind} match needs ${need} different players.`);
  const av = courtAvailability(eng, cmd.court, now, external, { ignoreHold: !!cmd.override });
  if (cmd.kind === 'ranked' && !av.canStartRanked) err(AVAILABILITY_CHANGED, av.reason ?? `Court ${cmd.court} cannot host a ranked set now.`);
  if (cmd.kind === 'coach' && !av.canStartCoach) err(AVAILABILITY_CHANGED, av.reason ?? `Court ${cmd.court} is unavailable.`);
  for (const id of cmd.players) {
    if (!(id in eng.ctx.names)) err('unknown_player', 'That player is not enrolled in this season.');
    const p = eng.player(id);
    if (!p.present || p.status !== 'ready') err(AVAILABILITY_CHANGED, `${eng.name(id)} is no longer ready (${p.status}). Refresh for a new suggestion.`);
    if (external.players.has(id)) err(AVAILABILITY_CHANGED, `${eng.name(id)} is assigned in another session.`);
    if (!departureOk(p, now, rules.startBufferMinutes)) err(AVAILABILITY_CHANGED, `${eng.name(id)} plans to leave within the ${rules.startBufferMinutes}-min start buffer.`);
  }
  const form = input.form ?? {};
  const recs = recommend(eng, now, form, external);
  const recommended = recs.proposals.find((p) => p.court === cmd.court && p.kind === cmd.kind);
  const sameSet = (a: PlayerId[], b: PlayerId[]) => a.length === b.length && [...a].sort().join('|') === [...b].sort().join('|');
  let snapshot: ProposalSnapshot;
  let teams: Teams | null = null;
  if (cmd.kind === 'coach') {
    if (!s.coachingEnabled) err('coaching_off', 'Coaching is off for this session.');
    if (!coachAvailableAt(eng, now)) err(AVAILABILITY_CHANGED, 'The coach is not available now.');
    if (eng.coachMatch() || external.coachBusy) err(AVAILABILITY_CHANGED, 'The coach is already assigned.');
    for (const id of cmd.players) if (!eng.player(id).consent) err('no_consent', `${eng.name(id)} has not consented to coach play this session.`);
    if (!av.development) {
      // Rank-first: a coach set must not reduce the number of ranked groups that can start right now.
      const ready = readyCandidates(eng, now, form, external);
      const rankedCourts = [1, 2, 3, 4, 5].filter((c) => courtAvailability(eng, c, now, external).canStartRanked).length;
      const before = Math.min(rankedCourts, Math.floor(ready.length / 4));
      const after = Math.min(rankedCourts - 1, Math.floor((ready.length - 3) / 4));
      if (after < before) err('ranked_priority', 'Ranked play takes priority: these players can form a ranked foursome now. A coach set may not divert them.');
    }
  } else {
    teams = cmd.teams ?? null;
    if (teams) {
      const flat = teams.flat();
      if (!sameSet(flat, cmd.players)) err('invalid_teams', 'Teams must contain exactly the four selected players.');
    }
  }
  if (cmd.override) {
    if (!cmd.override.reason.trim()) err('reason_required', 'An override needs a reason.');
    const fairnessEffect = describeOverride(eng, cmd.players, recommended?.players ?? null, now, form, external);
    if (cmd.kind === 'ranked' && !teams) {
      const cands = readyCandidates(eng, now, form, external).filter((c) => cmd.players.includes(c.id));
      teams = chooseTeams(cands).teams;
    }
    const summary = `Organizer override: ${cmd.override.reason}`;
    snapshot = {
      basisVersion: s.lastSeq,
      generatedAt: now,
      ruleVersion: rules.version,
      summary,
      reasons: [{ code: 'override', reason: cmd.override.reason }],
      balances: cmd.players.map((id) => ({ playerId: id, ...eng.balance(id) })),
      fallback: false,
      override: { reason: cmd.override.reason, fairnessEffect },
    };
    warnings.push(fairnessEffect);
  } else {
    if (!recommended) err(AVAILABILITY_CHANGED, 'There is no current suggestion for this court. Refresh.');
    if (!sameSet(recommended.players, cmd.players)) {
      err(AVAILABILITY_CHANGED, cmd.basisVersion !== s.lastSeq ? 'Availability changed since this suggestion was made. Review the updated suggestion.' : 'These players differ from the current suggestion. Use an override with a reason to choose them.', {
        current: recommended.players,
      });
    }
    snapshot = recommended.snapshot;
    if (cmd.kind === 'ranked') {
      if (teams) {
        const key = (t: Teams) => t.map((x) => [...x].sort().join('&')).sort().join(' v ');
        if (key(teams) !== key(recommended.teams!)) {
          // Players may arrange their own pairs. The one exception: partners who just won together stay on
          // opposite sides unless the organizer says why not.
          const kept = winningPairsTogether(eng, teams).filter(([a, b]) => !winningPairsTogether(eng, recommended.teams!).some(([x, y]) => (x === a && y === b) || (x === b && y === a)));
          if (kept.length && !cmd.teamsReason?.trim())
            err('reason_required', `${kept.map(([a, b]) => `${eng.name(a)} and ${eng.name(b)}`).join('; ')} won their last set together, so they go on opposite sides. To keep them together, give a reason.`, { winnersTogether: kept });
          if (kept.length) snapshot = { ...snapshot, summary: `${snapshot.summary} Winning pair kept together by organizer: ${cmd.teamsReason!.trim()}.` };
          // the engine's frozen record describes the teams it proposed; mark that the organizer played different ones
          snapshot = { ...snapshot, summary: `${snapshot.summary} Teams adjusted by organizer.`, ...(snapshot.ame ? { ame: { ...snapshot.ame, teams_adjusted_by_organizer: true } } : {}) };
        }
      } else teams = recommended.teams;
    }
  }
  const matchId = newId();
  const expiresAt = now + (rules.reservationTtlMinutes > 0 ? rules.reservationTtlMinutes * MINUTE : NO_EXPIRY_MS);
  return {
    events: [{ type: 'match.reserved', matchId, kind: cmd.kind, court: cmd.court, players: [...cmd.players], teams, expiresAt, snapshot, occurredAt: now }],
    matchId,
    warnings,
  };
}

function describeOverride(eng: SessionEngine, chosen: PlayerId[], recommended: PlayerId[] | null, now: Instant, form: Record<PlayerId, { w: number; m: number }>, external: ExternalBusy): string {
  if (!recommended) return 'No automatic suggestion existed for this court; the organizer chose the players.';
  const skipped = recommended.filter((id) => !chosen.includes(id));
  const added = chosen.filter((id) => !recommended.includes(id));
  if (!skipped.length) return 'Same players as the suggestion.';
  const b = (id: PlayerId) => eng.balance(id).balance;
  const fmt = (id: PlayerId) => `${eng.name(id)} (${fmtBal(b(id))})`;
  void now;
  void form;
  void external;
  return `Fairness effect: skips ${skipped.map(fmt).join(', ')} in favour of ${added.map(fmt).join(', ')}.`;
}
