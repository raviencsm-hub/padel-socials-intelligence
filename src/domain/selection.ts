// Next-match selection (flexible opportunity fairness) and team partitioning.
// Pure functions over plain candidate records: deterministic for identical input.

import type { ExplanationReason, Instant, PlayerId, Teams } from './types';
import { MINUTE } from './types';

export interface Candidate {
  id: PlayerId;
  balance: number; // D = assigned - credit (lower = more owed)
  readySince: Instant;
  band: 1 | -1 | 0;
  partners: Record<PlayerId, number>; // season partner counts
  opponents: Record<PlayerId, number>;
  lastPartner: PlayerId | null; // most recent partner this Monday
  form: { w: number; m: number }; // validated season results
}

export interface SelectionResult {
  four: Candidate[];
  anchor: Candidate;
  fallback: boolean;
  poolSize: number;
  combosConsidered: number;
  sameBand: boolean;
  partnerRepeats: number;
  totalWaitMinutes: number;
  reasons: ExplanationReason[];
}

const EPS = 1e-9;
const cmpId = (a: PlayerId, b: PlayerId) => (a < b ? -1 : a > b ? 1 : 0);

/** Sort by lowest D, then longest ready wait, then stable player ID. */
export function orderCandidates(cands: Candidate[]): Candidate[] {
  return [...cands].sort((x, y) => {
    if (Math.abs(x.balance - y.balance) > EPS) return x.balance - y.balance;
    if (x.readySince !== y.readySince) return x.readySince - y.readySince;
    return cmpId(x.id, y.id);
  });
}

function partitions(q: Candidate[]): [[Candidate, Candidate], [Candidate, Candidate]][] {
  const [a, b, c, d] = q;
  return [
    [[a, b], [c, d]],
    [[a, c], [b, d]],
    [[a, d], [b, c]],
  ];
}

function pairRepeats(x: Candidate, y: Candidate): number {
  return x.partners[y.id] ?? 0;
}

function canonical(q: Candidate[]): string {
  return q.map((p) => p.id).sort(cmpId).join('|');
}

function isSameBand(q: Candidate[]): boolean {
  return q.every((p) => p.band !== 0 && p.band === q[0].band);
}

function cmpKeys(a: (number | string)[], b: (number | string)[]): number {
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (typeof x === 'number' && typeof y === 'number') {
      if (Math.abs(x - y) > EPS) return x - y;
    } else if (x !== y) return String(x) < String(y) ? -1 : 1;
  }
  return 0;
}

/**
 * Choose four players. The most-owed eligible player is the mandatory anchor;
 * up to `maxAlternatives` next candidates within `tolerance` of the anchor's balance
 * form the pool; all 3-combinations are scored lexicographically. If fewer than
 * three alternatives qualify, fall back to the strict first four.
 */
export function selectFour(cands: Candidate[], now: Instant, tolerance: number, maxAlternatives: number): SelectionResult | null {
  if (cands.length < 4) return null;
  const ordered = orderCandidates(cands);
  const anchor = ordered[0];
  const pool = ordered.slice(1).filter((p) => p.balance <= anchor.balance + tolerance + EPS).slice(0, maxAlternatives);
  const wait = (p: Candidate) => Math.max(0, now - p.readySince) / MINUTE;
  const reasons: ExplanationReason[] = [{ code: 'anchor', playerId: anchor.id, balance: anchor.balance }];
  let four: Candidate[];
  let fallback = false;
  let combos = 0;
  if (pool.length < 3) {
    fallback = true;
    four = ordered.slice(0, 4);
    reasons.push({ code: 'strict_fallback', poolSize: pool.length, tolerance });
  } else {
    let best: { q: Candidate[]; key: (number | string)[] } | null = null;
    for (let i = 0; i < pool.length; i++)
      for (let j = i + 1; j < pool.length; j++)
        for (let k = j + 1; k < pool.length; k++) {
          combos++;
          const q = [anchor, pool[i], pool[j], pool[k]];
          const repeats = Math.min(...partitions(q).map(([[a, b], [c, d]]) => pairRepeats(a, b) + pairRepeats(c, d)));
          const key = [isSameBand(q) ? 0 : 1, repeats, -q.reduce((s, p) => s + wait(p), 0), canonical(q)];
          if (!best || cmpKeys(key, best.key) < 0) best = { q, key };
        }
    four = best!.q;
    reasons.push({ code: 'tolerance_pool', tolerance, poolSize: pool.length, considered: combos });
  }
  const sameBand = isSameBand(four);
  const partnerRepeats = Math.min(...partitions(four).map(([[a, b], [c, d]]) => pairRepeats(a, b) + pairRepeats(c, d)));
  const totalWaitMinutes = four.reduce((s, p) => s + wait(p), 0);
  if (sameBand) reasons.push({ code: 'same_result_group', band: four[0].band as 1 | -1 });
  else if (four.every((p) => p.band === 0)) reasons.push({ code: 'no_results_yet' });
  else reasons.push({ code: 'mixed_result_group' });
  reasons.push({ code: 'partner_repeats', count: partnerRepeats });
  reasons.push({ code: 'total_wait', minutes: Math.round(totalWaitMinutes) });
  return { four, anchor, fallback, poolSize: pool.length, combosConsidered: combos, sameBand, partnerRepeats, totalWaitMinutes, reasons };
}

export interface TeamChoice {
  teams: Teams;
  immediateRepeats: number;
  seasonRepeats: number;
  opponentRepeats: number;
  bandImbalance: number;
  formImbalance: number;
}

const smoothedForm = (p: Candidate) => (p.form.w + 0.5) / (p.form.m + 1);

/**
 * Split four into two teams. Lexicographic: fewest immediate former-partner repeats,
 * fewest seasonal partner repeats, fewest repeated opponents, best result-band balance
 * between teams (mixed groups), best smoothed-form balance, stable canonical order.
 */
export function chooseTeams(four: Candidate[]): TeamChoice {
  const sorted = [...four].sort((a, b) => cmpId(a.id, b.id));
  let best: { c: TeamChoice; key: (number | string)[] } | null = null;
  for (const [t1, t2] of partitions(sorted)) {
    const immediate = [t1, t2].reduce((s, [x, y]) => s + (x.lastPartner === y.id ? 1 : 0), 0);
    const seasonRepeats = [t1, t2].reduce((s, [x, y]) => s + pairRepeats(x, y), 0);
    let opp = 0;
    for (const x of t1) for (const y of t2) opp += x.opponents[y.id] ?? 0;
    const bandImbalance = Math.abs(t1[0].band + t1[1].band - (t2[0].band + t2[1].band));
    const formImbalance = Math.abs(smoothedForm(t1[0]) + smoothedForm(t1[1]) - smoothedForm(t2[0]) - smoothedForm(t2[1]));
    const teams: Teams = [
      [t1[0].id, t1[1].id],
      [t2[0].id, t2[1].id],
    ];
    const key = [immediate, seasonRepeats, opp, bandImbalance, Math.round(formImbalance * 1e9) / 1e9, teams.flat().join('|')];
    const c: TeamChoice = { teams, immediateRepeats: immediate, seasonRepeats, opponentRepeats: opp, bandImbalance, formImbalance };
    if (!best || cmpKeys(key, best.key) < 0) best = { c, key };
  }
  return best!.c;
}
