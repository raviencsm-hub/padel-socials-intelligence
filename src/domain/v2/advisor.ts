// V2 rotation and matchmaking in the app, taken from the V2 Fair Rotation Engine ledger that shadows every
// recorded event of the session (SessionEngine.v2).
//
// Who plays next is bounded by V2 fairness tiers (protected first, then bands of match debt, time debt and
// waiting). Inside those bounds the Adaptive Matchmaking Engine (./ame, Milestone 02) chooses quartets and
// teams jointly for all startable courts: split the last winning partners, winner continuation only at equal
// fairness, split the last losing partners, then match quality. No skill estimate is supplied while official
// ACR is unreleased, so quality separates candidates only by partner and opponent variety. If the engine
// fails, the deterministic fallback below is used (priority order, split winners, then losers, seeded tie).

import type { SessionEngine } from '../engine';
import type { Proposal, Recommendations } from '../decide';
import type { CourtNo, Instant, PlayerId, Teams } from '../types';
import { DEFAULT_AME_PARAMS, NO_SKILLS, freezePrediction, propose, type AmeParams, type History, type MatchQuality, type Proposal as AmeProposal } from './ame';
import { hash53 } from './det';
import { MIN, type FreSession } from './fre';

const PAIRINGS: [[number, number], [number, number]][] = [
  [[0, 1], [2, 3]],
  [[0, 2], [1, 3]],
  [[0, 3], [1, 2]],
];

/** a and b were partners in the last ranked set of both, with that result, and neither has played ranked since. */
function repeat(fre: FreSession, a: string, b: string, won: boolean): boolean {
  const pa = fre.players.get(a)!;
  const pb = fre.players.get(b)!;
  return pa.lastRankedPartner === b && pb.lastRankedPartner === a && pa.lastRankedWon === won && pb.lastRankedWon === won;
}

/** Pairs in these teams who won their last ranked set together (and have not played ranked since). */
export function winningPairsTogether(eng: SessionEngine, teams: Teams): [string, string][] {
  const fre = eng.v2;
  if (!fre || eng.v2Error) return [];
  return teams.filter((t) => fre.players.has(t[0]) && fre.players.has(t[1]) && repeat(fre, t[0], t[1], true)).map((t) => [t[0], t[1]]);
}

/** Waiting players with protected priority (passed over twice or more) at this instant. */
export function protectedWaiting(eng: SessionEngine, at: Instant): string[] {
  if (!eng.v2 || eng.v2Error) return [];
  const now = Math.round(at);
  const fre = eng.v2.clone();
  fre.advance(Math.max(now, fre.clock ?? now));
  return fre.assignable(now).filter((q) => fre.isProtected(fre.players.get(q)!));
}

/** Fallback pairing (docs/12.1): split winners if possible, then losers, then a seeded stable choice. */
export function fallbackTeams(fre: FreSession, group: string[]): { teams: Teams; winnersTogether: number; losersTogether: number } {
  const four = [...group].sort();
  let best: { key: [number, number, number, string]; teams: Teams } | null = null;
  for (const [[i, j], [m, n]] of PAIRINGS) {
    const ta: [string, string] = [four[i], four[j]];
    const tb: [string, string] = [four[m], four[n]];
    const wr = Number(repeat(fre, ta[0], ta[1], true)) + Number(repeat(fre, tb[0], tb[1], true));
    const lr = Number(repeat(fre, ta[0], ta[1], false)) + Number(repeat(fre, tb[0], tb[1], false));
    const label = `${ta.join('&')} v ${tb.join('&')}`;
    const key: [number, number, number, string] = [wr, lr, hash53(`${fre.seed}|${fre.dispatches}|${label}`), label];
    const better = !best || key[0] < best.key[0] || (key[0] === best.key[0] && (key[1] < best.key[1] || (key[1] === best.key[1] && (key[2] < best.key[2] || (key[2] === best.key[2] && key[3] < best.key[3])))));
    if (better) best = { key, teams: [ta, tb] };
  }
  return { teams: best!.teams, winnersTogether: best!.key[0], losersTogether: best!.key[1] };
}

const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** Plain-language reasons for a V2 fairness selection. Describes fairness facts only; never skill or wins. */
export function explainFairness(eng: SessionEngine, fre: FreSession, group: string[], t: Instant, pairing: { winnersTogether: number; losersTogether: number }): { summary: string; lines: string[] } {
  const n = (id: string) => eng.name(id);
  const lines: string[] = [];
  const prot = group.filter((q) => fre.isProtected(fre.players.get(q)!));
  const first = group.filter((q) => !prot.includes(q) && fre.players.get(q)!.starts === 0);
  const rest = group.filter((q) => !prot.includes(q) && !first.includes(q));
  if (prot.length) lines.push(`${list(prot.map(n))} ${prot.length === 1 ? 'has' : 'have'} been passed over twice or more, so ${prot.length === 1 ? 'goes' : 'go'} first.`);
  if (first.length) lines.push(`${list(first.map(n))} ${first.length === 1 ? 'has' : 'have'} not played yet today.`);
  if (rest.length) {
    const waited = Math.max(...rest.map((q) => fre.waitMs(fre.players.get(q)!, t)));
    lines.push(`${list(rest.map(n))} ${rest.length === 1 ? 'is' : 'are'} next by fair share of play${waited >= 5 * MIN ? `, after waiting up to ${Math.floor(waited / MIN)} minutes` : ''}.`);
  }
  if (pairing.winnersTogether) lines.push('The last winning pair could not be split with these four.');
  else if (group.some((q) => fre.players.get(q)!.lastRankedWon === true)) lines.push('Partners who won their last set together are on opposite sides.');
  return { summary: lines.join(' '), lines };
}

/**
 * Matchmaking settings used inside the app. The mathematical parameters are the reference defaults; only the
 * search limits differ, because the app computes on the organizer's phone: up to 20,000 assignments are
 * enumerated exactly, larger problems use the seeded exchange search, and both stop at 300 ms.
 */
export const APP_AME_PARAMS: AmeParams = { ...DEFAULT_AME_PARAMS, exhaustiveLimit: 20_000, solverBudgetMs: 300 };

/** Partner and opponent history as ages in days: earlier sessions of the season plus this session, before `now`. */
export function pairHistory(eng: SessionEngine, now: Instant): History {
  const h: History = { partners: {}, opponents: {}, sidePref: {} };
  const add = (t: Record<string, number[]>, a: string, b: string, age: number) => {
    const k = a <= b ? `${a}|${b}` : `${b}|${a}`;
    (t[k] ??= []).push(age);
  };
  const one = (at: Instant, teams: Teams) => {
    if (at >= now) return;
    const age = (now - at) / 86_400_000;
    add(h.partners, teams[0][0], teams[0][1], age);
    add(h.partners, teams[1][0], teams[1][1], age);
    for (const x of teams[0]) for (const y of teams[1]) add(h.opponents, x, y, age);
  };
  for (const p of eng.priorPairs) one(p.at, p.teams);
  for (const id of eng.state.matchOrder) {
    const m = eng.state.matches[id];
    if (m.kind === 'ranked' && m.teams && m.startedAt !== null) one(m.startedAt, m.teams);
  }
  return h;
}

// The lab replaces the wall-clock search budget with a count of clock readings, so that a simulated run is
// reproducible from its seed. The app never calls this.
let runtime: { params: AmeParams; clock?: () => number } = { params: APP_AME_PARAMS };
export function configureAmeRuntime(next: { params?: AmeParams; clock?: () => number } | null): void {
  runtime = next ? { params: next.params ?? APP_AME_PARAMS, clock: next.clock } : { params: APP_AME_PARAMS };
  memo = null;
}

// One proposal is kept per session state, so repeated reads of the live screen do not repeat the search.
let memo: { key: string; prop: AmeProposal } | null = null;

/**
 * The Adaptive Matchmaking Engine's joint proposal for the courts that can start now (Milestone 02).
 * No skill estimate is supplied: official ACR is not released, so every player is treated identically and the
 * quality score separates candidates only by partner and opponent variety. Returns null if the engine fails,
 * in which case the caller uses the deterministic fairness-first fallback.
 */
export function ameProposal(eng: SessionEngine, fre: FreSession, now: Instant): AmeProposal | null {
  try {
    const order = fre.priorityOrder(now);
    const key = [eng.state.sessionId, eng.state.lastSeq, fre.startableCourts(now).join(','), order.map((q) => `${q}:${fre.fairnessTier(q, now).join('/')}`).join(','), eng.priorPairs.length].join('#');
    if (memo?.key === key) return memo.prop;
    const prop = propose(fre, now, NO_SKILLS, pairHistory(eng, now), runtime.params, null, runtime.clock);
    memo = { key, prop };
    return prop;
  } catch {
    return null;
  }
}

/** Recommendations from the V2 ledger, in the same shape the legacy recommender returns. Changes no state. */
export function recommendV2(eng: SessionEngine, at: Instant): Recommendations | null {
  if (!eng.v2 || eng.v2Error) return null;
  const now = Math.round(at);
  const s = eng.state;
  const rules = eng.rules(now);
  const basisVersion = s.lastSeq;
  const fre = eng.v2.clone();
  fre.advance(Math.max(now, fre.clock ?? now));
  const allReady = Object.values(s.players).filter((p) => p.present && p.status === 'ready').length;
  const empty = (notes: string[]): Recommendations => ({ proposals: [], idle: [], readyCount: allReady, eligibleCount: fre.assignable(now).length, notes, basisVersion, generatedAt: now });
  if (s.status !== 'live') return empty(['Session is not live.']);
  const ame = ameProposal(eng, fre, now);
  const useAme = ame !== null && ame.assignments.length > 0;
  const pick = useAme
    ? { courts: ame.assignments.map((a) => a.court), groups: ame.assignments.map((a) => [...a.team_a, ...a.team_b]), protected_unserved: ame.protected_unserved }
    : fre.selectFair(now);
  const proposals: Proposal[] = [];
  pick.groups.forEach((group, i) => {
    const court = Number(pick.courts[i]) as CourtNo;
    const a = useAme ? ame.assignments[i] : null;
    const pairing = a
      ? { teams: [a.team_a, a.team_b] as Teams, winnersTogether: ame!.relaxations.filter((r) => r.type === 'winning_pair_not_split' && group.includes(r.pair[0])).length, losersTogether: 0 }
      : fallbackTeams(fre, group);
    const why = explainFairness(eng, fre, group, now, pairing);
    if (a) {
      const q = a.quality as MatchQuality;
      if (q.terms.P < 0.999 || q.terms.V < 0.999) why.lines.push('Teams were chosen to mix partners and opponents as much as these four allow.');
      else why.lines.push('None of these pairs has played together recently.');
      why.summary = why.lines.join(' ');
    }
    proposals.push({
      kind: 'ranked',
      court,
      players: group as PlayerId[],
      teams: pairing.teams,
      summary: why.summary,
      holdAdvice: null,
      tradeoff: null,
      lateStart: null,
      snapshot: {
        basisVersion,
        generatedAt: now,
        ruleVersion: rules.version,
        summary: why.summary,
        reasons: [{ code: 'v2_fairness', lines: why.lines }],
        balances: group.map((q) => {
          const p = fre.players.get(q)!;
          return { playerId: q, credit: p.eStarts.toNumber(), assigned: p.starts, balance: p.starts - p.eStarts.toNumber() };
        }),
        fallback: false,
        engine: a ? 'v2-ame' : 'v2-fre',
        ame: a ? { ...freezePrediction(ame!, a), exact: ame!.exact, approximate_reason: ame!.approximate_reason, evaluated: ame!.evaluated } : null,
      },
    });
  });
  const used = new Set(pick.courts);
  const idle: { court: CourtNo; reason: string }[] = [];
  const words: Record<string, (c: string) => string> = {
    'session paused': (c) => `Court ${c}: the session is paused.`,
    'court blocked': (c) => `Court ${c} is not available.`,
    'outside the booking': (c) => `Court ${c} is outside its booking.`,
    'too close to the end of the booking for a full set': (c) => `Court ${c} is too close to the end of its booking for a full set (${Math.round(fre.cutoffMs / MIN)} minutes are needed).`,
    'fewer than four players available': (c) => `Court ${c} is free, but fewer than four players are waiting.`,
    'awaiting organizer approval': (c) => `Court ${c} is free.`,
  };
  for (const c of fre.courts.values()) {
    if (used.has(c.id) || c.state !== 'free') continue;
    const r = fre.idleReason(c.id, now);
    if (r && r !== 'awaiting organizer approval') idle.push({ court: Number(c.id) as CourtNo, reason: (words[r] ?? ((x) => `Court ${x}: ${r}.`))(c.id) });
  }
  const notes = pick.protected_unserved.map((x) => `${eng.name(x.player)} has priority but could not be placed: ${x.reason}.`);
  return { proposals, idle, readyCount: allReady, eligibleCount: fre.assignable(now).length, notes, basisVersion, generatedAt: now };
}

/** The V2 ledger of a session, for the organizer's fairness view and for tests. Read-only. */
export function v2LedgerView(eng: SessionEngine, at: Instant) {
  if (!eng.v2) return null;
  const now = Math.round(at);
  if (eng.v2Error) return { error: eng.v2Error, players: [], order: [] as string[] };
  const fre = eng.v2.clone();
  fre.advance(Math.max(now, fre.clock ?? now));
  const order = fre.priorityOrder(now);
  return {
    error: null as string | null,
    order,
    dispatches: fre.dispatches,
    cutoffMin: fre.cutoffMs / MIN,
    players: [...fre.players.values()].map((p) => ({
      id: p.id,
      status: p.status,
      expectedMin: p.eTime.toNumber(),
      actualMin: p.actualMin.toNumber(),
      timeDebtMin: p.eTime.sub(p.actualMin).toNumber(),
      expectedStarts: p.eStarts.toNumber(),
      starts: p.starts,
      matchDebt: p.eStarts.toNumber() - p.starts,
      completed: p.completed,
      incomplete: p.incomplete,
      waitMin: fre.waitMs(p, now) / MIN,
      skips: p.skips,
      protected: fre.isProtected(p),
      consecutive: p.consecutive,
    })),
  };
}
