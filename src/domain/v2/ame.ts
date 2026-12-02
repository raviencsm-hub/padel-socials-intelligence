// Adaptive Matchmaking Engine V2 (docs/03, docs/11 sections 11.5, 11.6, 11.8, docs/12.1).
// TypeScript port of reference-engine/v2/mmc_ref/ame.py. Parity with the reference is tested against
// fixtures/ame_vectors.json. Keep the two files in step.
//
// Fairness comes from the Fair Rotation Engine and is never traded for match quality or rating.
// Decided here, in strict lexicographic order (docs/11.8):
//   1-3  fixed by the fairness tiers: players above the boundary tier are mandatory; the remaining places
//        can only be filled from the single boundary tier, whose members are fairness-equivalent
//   4    fewest immediate repeats of a winning partnership
//   5    most winner continuation, only among fairness-equivalent players just released by the triggering court
//   6    fewest immediate repeats of a losing partnership
//   7    highest total match quality   Q = .30 B + .25 S + .20 K + .10 P + .10 I + .05 V
//   8    a seeded, stable tie-break

import { hash53, Rng } from './det';
import { cmpTier, type FairnessTier, type FreSession } from './fre';
import { LEGAL_SCORES, gaussHermite, matchLoglik, setWinProbability } from './likelihood';

export const AME_VERSION = 'ame-ts-2.0-candidate.1';

export interface AmeParams {
  compatibilityScale: number;
  challengeScale: number;
  partnerHalfLifeDays: number;
  partnerScale: number;
  opponentScale: number;
  infoRef: number;
  weights: [number, number, number, number, number, number]; // B S K P I V
  sigmaMatch: number;
  solverBudgetMs: number;
  proposalTtlSec: number;
  exhaustiveLimit: number;
  restarts: number;
  quadratureOrder: number;
}

export const DEFAULT_AME_PARAMS: AmeParams = {
  compatibilityScale: 0.5,
  challengeScale: 0.4,
  partnerHalfLifeDays: 28,
  partnerScale: 2,
  opponentScale: 4,
  infoRef: 0.25,
  weights: [0.3, 0.25, 0.2, 0.1, 0.1, 0.05],
  sigmaMatch: 0.25,
  solverBudgetMs: 1500,
  proposalTtlSec: 30,
  exhaustiveLimit: 400_000,
  restarts: 24,
  quadratureOrder: 24,
};

const pairKey = (a: string, b: string) => (a <= b ? `${a}|${b}` : `${b}|${a}`);

/** Proposal-time skill snapshot. With no published or live estimate everyone is 0 with the entry prior. */
export interface Skills {
  x: Record<string, number>;
  sci: Record<string, number>;
  /** Covariances keyed "a|b" with a <= b; missing pairs are 0, missing variances are defaultVar. */
  cov: Record<string, number>;
  defaultVar: number;
  validCov: boolean;
  version: string;
}
export const NO_SKILLS: Skills = { x: {}, sci: {}, cov: {}, defaultVar: 0.25, validCov: true, version: 'none' };

/** Past ranked partnerships and oppositions as ages in days, keyed "a|b" with a <= b. Past data only. */
export interface History {
  partners: Record<string, number[]>;
  opponents: Record<string, number[]>;
  sidePref: Record<string, { side: 'left' | 'right' | 'either'; mandatory: boolean }>;
}
export const NO_HISTORY: History = { partners: {}, opponents: {}, sidePref: {} };

const xi = (s: Skills, p: string) => s.x[p] ?? 0;
const scii = (s: Skills, p: string) => s.sci[p] ?? xi(s, p);

function contrastVar(s: Skills, ta: string[], tb: string[]): number {
  const ps: [string, number][] = [[ta[0], 1], [ta[1], 1], [tb[0], -1], [tb[1], -1]];
  let v = 0;
  for (const [i, si] of ps)
    for (const [j, sj] of ps) {
      if (i === j) v += s.cov[pairKey(i, i)] ?? s.defaultVar;
      else v += si * sj * (s.cov[pairKey(i, j)] ?? 0);
    }
  return Math.max(v, 0);
}

const repeats = (table: Record<string, number[]>, a: string, b: string, halfLife: number) => (table[pairKey(a, b)] ?? []).reduce((sum, age) => sum + 2 ** (-age / halfLife), 0);

// ---------------------------------------------------------------- tabulated likelihood quantities
class Tables {
  readonly grid: number[] = [];
  readonly qset: number[] = [];
  readonly fisher: number[] = [];
  constructor(sigmaMatch: number, order: number) {
    const N = 4000;
    const step = 20 / N;
    for (let i = 0; i <= N; i++) {
      const d = i === N ? 10 : -10 + i * step;
      this.grid.push(d);
      this.qset.push(setWinProbability(d, 0, sigmaMatch));
      let f = 0;
      for (const [a, b] of LEGAL_SCORES) {
        const { logL, d1 } = matchLoglik(d, a, b, sigmaMatch, order);
        f += Math.exp(logL) * d1 * d1;
      }
      this.fisher.push(f);
    }
  }
  private interp(x: number, fp: number[]): number {
    const xp = this.grid;
    if (x <= xp[0]) return fp[0];
    if (x >= xp[xp.length - 1]) return fp[fp.length - 1];
    let lo = 0;
    let hi = xp.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (xp[mid] <= x) lo = mid;
      else hi = mid;
    }
    return ((fp[lo + 1] - fp[lo]) / (xp[lo + 1] - xp[lo])) * (x - xp[lo]) + fp[lo];
  }
  q(d: number): number {
    return this.interp(d, this.qset);
  }
  info(d: number): number {
    return this.interp(d, this.fisher);
  }
}
const TABLES = new Map<string, Tables>();
export function tables(p: AmeParams): Tables {
  const key = `${p.sigmaMatch}|${p.quadratureOrder}`;
  let t = TABLES.get(key);
  if (!t) TABLES.set(key, (t = new Tables(p.sigmaMatch, p.quadratureOrder)));
  return t;
}

// ---------------------------------------------------------------- quality of one match
function sideScore(team: string[], hist: History): { total: number; sides: Record<string, string> } | null {
  let best: { total: number; sides: Record<string, string> } | null = null;
  for (const [left, right] of [[team[0], team[1]], [team[1], team[0]]]) {
    let total = 0;
    let ok = true;
    for (const [player, side] of [[left, 'left'], [right, 'right']] as [string, string][]) {
      const pref = hist.sidePref[player] ?? { side: 'either', mandatory: false };
      if (pref.side === 'either' || pref.side === side) total += 1;
      else if (pref.mandatory) ok = false;
      else total += 0.5;
    }
    if (ok && (best === null || total > best.total)) best = { total, sides: { [left]: 'left', [right]: 'right' } };
  }
  return best;
}

export interface MatchQuality {
  Q: number;
  terms: { B: number; S: number; K: number; P: number; I: number; V: number };
  d: number;
  d_var: number;
  set_win_a: number;
  sides: Record<string, string>;
  info_available: boolean;
}

/** Quality terms for team ta against team tb. Null when a hard side requirement cannot be met. */
export function matchQuality(ta: string[], tb: string[], skills: Skills, hist: History, p: AmeParams = DEFAULT_AME_PARAMS): MatchQuality | null {
  const sa = sideScore(ta, hist);
  const sb = sideScore(tb, hist);
  if (sa === null || sb === null) return null;
  const T = tables(p);
  const four = [...ta, ...tb];
  const x: Record<string, number> = {};
  for (const q of four) x[q] = xi(skills, q);
  const d = x[ta[0]] + x[ta[1]] - x[tb[0]] - x[tb[1]];
  const v = skills.validCov ? contrastVar(skills, ta, tb) : 0;
  let B: number;
  if (v > 0) {
    const { z, lw } = gaussHermite(p.quadratureOrder);
    let e = 0;
    for (let j = 0; j < z.length; j++) e += Math.exp(lw[j]) * Math.abs(T.q(d + Math.sqrt(2 * v) * z[j]) - 0.5);
    B = 1 - 2 * e;
  } else B = 1 - 2 * Math.abs(T.q(d) - 0.5);
  const xs = four.map((q) => x[q]);
  const S = Math.exp(-(Math.max(...xs) - Math.min(...xs)) / p.compatibilityScale);
  let K = 0;
  for (const i of four) {
    let others = 0;
    for (const j of four) if (j !== i) others += x[j];
    K += Math.exp(-Math.abs(others / 3 - scii(skills, i)) / p.challengeScale);
  }
  K /= 4;
  const P = (Math.exp(-repeats(hist.partners, ta[0], ta[1], p.partnerHalfLifeDays) / p.partnerScale) + Math.exp(-repeats(hist.partners, tb[0], tb[1], p.partnerHalfLifeDays) / p.partnerScale)) / 2;
  let O = 0;
  for (const i of ta) for (const j of tb) O += Math.exp(-repeats(hist.opponents, i, j, p.partnerHalfLifeDays) / p.opponentScale);
  O /= 4;
  const side = (sa.total + sb.total) / 4;
  const V = (O + side) / 2;
  const I = skills.validCov ? Math.min(1, (0.5 * Math.log(1 + T.info(d) * v)) / p.infoRef) : 0; // no valid covariance: unavailable, never invented
  const w = p.weights;
  return { Q: w[0] * B + w[1] * S + w[2] * K + w[3] * P + w[4] * I + w[5] * V, terms: { B, S, K, P, I, V }, d, d_var: v, set_win_a: setWinProbability(d, v, p.sigmaMatch), sides: { ...sa.sides, ...sb.sides }, info_available: skills.validCov };
}

const PAIRINGS: [[number, number], [number, number]][] = [
  [[0, 1], [2, 3]],
  [[0, 2], [1, 3]],
  [[0, 3], [1, 2]],
];

function repeat(sess: FreSession, a: string, b: string, won: boolean): boolean {
  const pa = sess.players.get(a)!;
  const pb = sess.players.get(b)!;
  return pa.lastRankedPartner === b && pb.lastRankedPartner === a && pa.lastRankedWon === won && pb.lastRankedWon === won;
}

export interface Assignment {
  court: string;
  team_a: string[];
  team_b: string[];
  quality: MatchQuality | { Q: null; terms: null };
}

type Objective = [number, number, number, number, number];
interface Option {
  wr: number;
  lr: number;
  negQ: number;
  ta: string[];
  tb: string[];
  q: MatchQuality;
}
type Candidate = { obj: Objective; chosen: Option[]; groups: string[][] };

export interface Proposal {
  version: string;
  input_version: number;
  at: number;
  expires_at: number;
  assignments: Assignment[];
  objective: number[];
  exact: boolean;
  approximate_reason: string | null;
  mandatory: string[];
  boundary_tier_pool: string[];
  fairness: Record<string, FairnessTier>;
  relaxations: { type: string; pair: string[]; reason?: string; requires_organizer_approval: boolean }[];
  waiting_reason: string | null;
  protected_unserved: { player: string; reason: string }[];
  alternatives: { objective: number[]; matches: { team_a: string[]; team_b: string[]; Q: number }[] }[];
  explanation: string[];
  skill_version: string;
  evaluated: number;
  elapsed_ms: number;
}

export class StaleProposal extends Error {}

const cmpStr = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const cmpArr = (a: string[], b: string[]) => cmpStr(a[0], b[0]) || cmpStr(a[1], b[1]);
const cmpObj = (a: number[], b: number[]) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  return 0;
};
const round9 = (x: number) => Math.round(x * 1e9) / 1e9;

function tieOf(seed: string, groups: [string[], string[]][]): number {
  const canon = groups.map(([a, b]) => [...a, '/', ...b].sort(cmpStr).join(',')).sort(cmpStr).join('|');
  return hash53(`${seed}#${canon}`);
}

function* combinations<T>(xs: T[], k: number, start = 0, acc: T[] = []): Generator<T[]> {
  if (acc.length === k) {
    yield [...acc];
    return;
  }
  for (let i = start; i <= xs.length - (k - acc.length); i++) {
    acc.push(xs[i]);
    yield* combinations(xs, k, i + 1, acc);
    acc.pop();
  }
}

function* partitions(players: string[]): Generator<string[][]> {
  const ps = [...players].sort(cmpStr);
  if (!ps.length) {
    yield [];
    return;
  }
  const [first, ...rest] = ps;
  for (const trio of combinations(rest, 3)) {
    const remaining = rest.filter((x) => !trio.includes(x));
    for (const tail of partitions(remaining)) yield [[first, ...trio], ...tail];
  }
}

function countPartitions(n: number): number {
  let c = 1;
  let m = n;
  while (m > 0) {
    c *= ((m - 1) * (m - 2) * (m - 3)) / 6;
    m -= 4;
  }
  return c;
}

function comb(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return Math.round(r);
}

/** Joint proposal for every court that can legally start now. Previewing changes nothing in the session passed in. */
export function propose(source: FreSession, t: number, skills: Skills = NO_SKILLS, hist: History = NO_HISTORY, p: AmeParams = DEFAULT_AME_PARAMS, exhaustive: boolean | null = null, clock: () => number = () => performance.now()): Proposal {
  const t0 = clock();
  const sess = source.clone();
  sess.advance(Math.max(t, sess.clock ?? t));
  const courts = sess.startableCourts(t);
  const order = sess.priorityOrder(t);
  const tiers: Record<string, FairnessTier> = {};
  for (const q of order) tiers[q] = sess.fairnessTier(q, t);
  const k = Math.min(courts.length, Math.floor(order.length / 4));
  const base = { version: AME_VERSION, input_version: source.log.length, at: t, expires_at: t + p.proposalTtlSec * 1000, fairness: tiers, skill_version: skills.version };
  if (k === 0) {
    const reason = !courts.length ? 'no court can legally start a full set' : `only ${order.length} player(s) available; a set needs four`;
    return { ...base, assignments: [], objective: [], exact: true, approximate_reason: null, mandatory: [], boundary_tier_pool: [], relaxations: [], waiting_reason: reason, protected_unserved: order.filter((q) => sess.isProtected(sess.players.get(q)!)).map((q) => ({ player: q, reason })), alternatives: [], explanation: [reason], evaluated: 0, elapsed_ms: 0 };
  }
  const need = 4 * k;
  const boundary = tiers[order[need - 1]];
  const mandatory = order.filter((q) => cmpTier(tiers[q], boundary) > 0);
  const pool = order.filter((q) => cmpTier(tiers[q], boundary) === 0);
  const r = need - mandatory.length;
  const justReleasedWinner = new Set(pool.filter((q) => sess.players.get(q)!.releasedAt === t && sess.players.get(q)!.lastRankedWon === true));
  const tieSeed = sess.seed + String(sess.dispatches);

  const cache = new Map<string, Option[]>();
  const bestPairing = (four: string[]): Option[] => {
    const key = [...four].sort(cmpStr);
    const id = key.join('|');
    let opts = cache.get(id);
    if (!opts) {
      opts = [];
      for (const [[i, j], [m, n]] of PAIRINGS) {
        const ta = [key[i], key[j]];
        const tb = [key[m], key[n]];
        const q = matchQuality(ta, tb, skills, hist, p);
        if (q === null) continue; // hard side requirement: never relaxed
        const wr = Number(repeat(sess, ta[0], ta[1], true)) + Number(repeat(sess, tb[0], tb[1], true));
        const lr = Number(repeat(sess, ta[0], ta[1], false)) + Number(repeat(sess, tb[0], tb[1], false));
        opts.push({ wr, lr, negQ: -round9(q.Q), ta, tb, q }); // 9 dp: a symmetric tie must not hang on the last bit
      }
      opts.sort((a, b) => a.wr - b.wr || a.lr - b.lr || a.negQ - b.negQ || cmpArr(a.ta, b.ta) || cmpArr(a.tb, b.tb));
      cache.set(id, opts);
    }
    return opts;
  };

  const evaluate = (groups: string[][]): { obj: Objective; chosen: Option[] } | null => {
    const chosen: Option[] = [];
    let wr = 0;
    let lr = 0;
    let q = 0;
    for (const g of groups) {
      const opts = bestPairing(g);
      if (!opts.length) return null;
      const o = opts[0];
      wr += o.wr;
      lr += o.lr;
      q -= o.negQ;
      chosen.push(o);
    }
    let cont = 0;
    for (const g of groups) for (const x of g) if (justReleasedWinner.has(x)) cont++;
    return { obj: [-wr, cont, -lr, round9(q), -tieOf(tieSeed, chosen.map((o) => [o.ta, o.tb]))], chosen };
  };

  const total = comb(pool.length, r) * countPartitions(need);
  let exact = exhaustive !== null ? exhaustive : total <= p.exhaustiveLimit;
  let evaluated = 0;
  let best: Candidate | null = null;
  let runners: Candidate[] = [];
  const deadline = t0 + p.solverBudgetMs;
  let approx: string | null = null;

  const consider = (groups: string[][]): boolean => {
    evaluated++;
    const res = evaluate(groups);
    if (res === null) return false;
    if (best === null || cmpObj(res.obj, best.obj) > 0) {
      if (best !== null) runners.push(best);
      best = { obj: res.obj, chosen: res.chosen, groups };
      return true;
    }
    runners.push({ obj: res.obj, chosen: res.chosen, groups });
    if (runners.length > 60) {
      runners.sort((a, b) => cmpObj(b.obj, a.obj));
      runners = runners.slice(0, 20);
    }
    return false;
  };

  let timedOut = false;
  if (exact) {
    outer: for (const extra of combinations(pool, r)) {
      for (const groups of partitions([...mandatory, ...extra])) {
        consider(groups);
        if (evaluated % 256 === 0 && clock() >= deadline) {
          timedOut = true;
          break outer;
        }
      }
    }
    if (timedOut) {
      exact = false;
      approx = `exhaustive search stopped at the ${p.solverBudgetMs} ms budget after ${evaluated} of ${total} assignments`;
    }
  }
  if (!exact && !timedOut) {
    approx = `${total} candidate assignments exceed the exhaustive limit of ${p.exhaustiveLimit}; bounded exchange search used`;
    const climb = () => {
      let improved = true;
      while (improved && clock() < deadline) {
        improved = false;
        const cur = best!.groups.map((g) => [...g]);
        const outPool = pool.filter((q) => cur.every((g) => !g.includes(q)));
        const moves: (['swap', number, number, number, number] | ['in', number, number, string])[] = [];
        for (let gi = 0; gi < k; gi++) for (let gj = gi + 1; gj < k; gj++) for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) moves.push(['swap', gi, a, gj, b]);
        for (let gi = 0; gi < k; gi++) for (let a = 0; a < 4; a++) if (pool.includes(cur[gi][a])) for (const q of outPool) moves.push(['in', gi, a, q]);
        for (const mv of moves) {
          if (clock() >= deadline) return;
          const trial = cur.map((g) => [...g]);
          if (mv[0] === 'swap') {
            const [, gi, a, gj, b] = mv;
            [trial[gi][a], trial[gj][b]] = [trial[gj][b], trial[gi][a]];
          } else {
            const [, gi, a, q] = mv;
            trial[gi][a] = q;
          }
          if (consider(trial)) {
            improved = true;
            break;
          }
        }
      }
    };
    const pick = [...pool].sort((a, b) => Number(!justReleasedWinner.has(a)) - Number(!justReleasedWinner.has(b)) || order.indexOf(a) - order.indexOf(b)).slice(0, r);
    let sel = [...mandatory, ...pick];
    consider(Array.from({ length: k }, (_, i) => sel.slice(4 * i, 4 * i + 4)));
    climb();
    const rng = new Rng(tieOf(tieSeed, [[mandatory, pool]]));
    let overall: Candidate | null = best;
    for (let i = 0; i < p.restarts; i++) {
      if (clock() >= deadline) {
        approx += '; time budget reached';
        break;
      }
      const extra = rng.sample(pool, r);
      sel = [...mandatory, ...extra];
      rng.shuffle(sel);
      best = null;
      consider(Array.from({ length: k }, (_, j) => sel.slice(4 * j, 4 * j + 4)));
      if (best === null) {
        best = overall;
        continue;
      }
      climb();
      const found = best as Candidate | null;
      if (found !== null && (overall === null || cmpObj(found.obj, overall.obj) > 0)) overall = found;
      best = overall;
    }
  }

  const elapsed = () => clock() - t0;
  if (best === null) {
    const reason = 'no pairing satisfies the mandatory side requirements';
    return { ...base, assignments: [], objective: [], exact, approximate_reason: approx, mandatory, boundary_tier_pool: pool, relaxations: [], waiting_reason: reason, protected_unserved: [], alternatives: [], explanation: [reason], evaluated, elapsed_ms: elapsed() };
  }
  const win = best as Candidate;
  // courts are interchangeable: a seeded order, so no quartet is entitled to a particular court
  const courtOrder = courts.slice(0, k).sort((a, b) => hash53(`${sess.seed}|${sess.dispatches}|${a}`) - hash53(`${sess.seed}|${sess.dispatches}|${b}`) || cmpStr(a, b));
  const assignments: Assignment[] = win.chosen.map((o, i) => ({ court: courtOrder[i], team_a: o.ta, team_b: o.tb, quality: o.q }));
  const relaxations: Proposal['relaxations'] = [];
  for (const o of win.chosen)
    for (const pair of [o.ta, o.tb]) if (repeat(sess, pair[0], pair[1], true)) relaxations.push({ type: 'winning_pair_not_split', pair: [...pair], reason: 'no admissible assignment at this fairness splits them', requires_organizer_approval: true });
  const selected = new Set(win.groups.flat());
  const protLeft = order.filter((q) => !selected.has(q) && sess.isProtected(sess.players.get(q)!)).map((q) => ({ player: q, reason: 'more protected players than places' }));
  const sig = (c: Option[]) => c.map((o) => `${o.ta.join(',')}~${o.tb.join(',')}`).sort(cmpStr).join(';');
  const seen = new Set([sig(win.chosen)]);
  const alternatives: Proposal['alternatives'] = [];
  for (const alt of [...runners].sort((a, b) => cmpObj(b.obj, a.obj))) {
    const key = sig(alt.chosen);
    if (seen.has(key)) continue;
    seen.add(key);
    alternatives.push({ objective: alt.obj, matches: alt.chosen.map((o) => ({ team_a: o.ta, team_b: o.tb, Q: o.q.Q })) });
    if (alternatives.length === 2) break;
  }
  const explanation: string[] = [];
  for (const q of [...selected].sort((a, b) => order.indexOf(a) - order.indexOf(b))) {
    const pl = sess.players.get(q)!;
    if (sess.isProtected(pl)) explanation.push(`${q}: protected after ${pl.skips} missed turns`);
    else if (pl.starts === 0) explanation.push(`${q}: waiting for a first match`);
  }
  if (win.obj[0] === 0) explanation.push('no winning pair plays together again');
  if (win.obj[1] > 0) explanation.push(`${win.obj[1]} winner(s) continue, at equal fairness only`);
  return { ...base, assignments, objective: win.obj, exact, approximate_reason: approx, mandatory, boundary_tier_pool: pool, relaxations, waiting_reason: null, protected_unserved: protLeft, alternatives, explanation, evaluated, elapsed_ms: elapsed() };
}

/** Deterministic fairness-first fallback (docs/03 AME-006, docs/12.1), for use when the optimiser is unavailable. */
export function fallback(source: FreSession, t: number, skills: Skills = NO_SKILLS, p: AmeParams = DEFAULT_AME_PARAMS): Proposal {
  const sess = source.clone();
  sess.advance(Math.max(t, sess.clock ?? t));
  const pick = sess.selectFair(t);
  const order = sess.priorityOrder(t);
  const assignments: Assignment[] = [];
  const relaxations: Proposal['relaxations'] = [];
  pick.groups.forEach((g, gi) => {
    const four = [...g].sort(cmpStr);
    let bestOpt: { wr: number; lr: number; gap: number; ta: string[]; tb: string[] } | null = null;
    for (const [[i, j], [m, n]] of PAIRINGS) {
      const ta = [four[i], four[j]];
      const tb = [four[m], four[n]];
      const wr = Number(repeat(sess, ta[0], ta[1], true)) + Number(repeat(sess, tb[0], tb[1], true));
      const lr = Number(repeat(sess, ta[0], ta[1], false)) + Number(repeat(sess, tb[0], tb[1], false));
      const gap = Math.round(Math.abs(xi(skills, ta[0]) + xi(skills, ta[1]) - xi(skills, tb[0]) - xi(skills, tb[1])) * 1e12) / 1e12;
      const o = { wr, lr, gap, ta, tb };
      if (bestOpt === null || (o.wr - bestOpt.wr || o.lr - bestOpt.lr || o.gap - bestOpt.gap || cmpArr(o.ta, bestOpt.ta) || cmpArr(o.tb, bestOpt.tb)) < 0) bestOpt = o;
    }
    const b = bestOpt!;
    if (b.wr) relaxations.push({ type: 'winning_pair_not_split', pair: [...(repeat(sess, b.ta[0], b.ta[1], true) ? b.ta : b.tb)], requires_organizer_approval: true });
    assignments.push({ court: pick.courts[gi], team_a: b.ta, team_b: b.tb, quality: { Q: null, terms: null } });
  });
  const fairness: Record<string, FairnessTier> = {};
  for (const q of order) fairness[q] = sess.fairnessTier(q, t);
  return { version: `${AME_VERSION}+fallback`, input_version: source.log.length, at: t, expires_at: t + p.proposalTtlSec * 1000, assignments, objective: [], exact: false, approximate_reason: 'deterministic fairness-first fallback', mandatory: pick.players, boundary_tier_pool: [], fairness, relaxations, waiting_reason: assignments.length ? null : 'no feasible quartet', protected_unserved: pick.protected_unserved, alternatives: [], explanation: ['fallback: fairness order, winners split'], skill_version: skills.version, evaluated: assignments.length * 3, elapsed_ms: 0 };
}

/** Organizer approval: revalidates and reserves the whole batch atomically, or nothing (docs/12.1). */
export function approve(sess: FreSession, prop: Proposal, t: number, matchIds: string[]): string[] {
  if (sess.log.length !== prop.input_version) throw new StaleProposal('the session changed after this proposal was made; refresh');
  if (t > prop.expires_at) throw new StaleProposal('the proposal expired; refresh');
  const ok = new Set(sess.assignable(t));
  const legal = new Set(sess.startableCourts(t));
  for (const a of prop.assignments) if (!legal.has(a.court) || [...a.team_a, ...a.team_b].some((q) => !ok.has(q))) throw new StaleProposal('a court or player in this proposal is no longer available; refresh');
  prop.assignments.forEach((a, i) => sess.confirm(matchIds[i], a.court, [...a.team_a, ...a.team_b], t, [a.team_a, a.team_b] as never));
  return matchIds;
}

/** Immutable pre-match record stored at the actual start (docs/16). Never recomputed with later data. */
export function freezePrediction(prop: Proposal, a: Assignment) {
  const q = a.quality as MatchQuality;
  return {
    ame_version: prop.version,
    skill_version: prop.skill_version,
    proposal_input_version: prop.input_version,
    team_a: [...a.team_a],
    team_b: [...a.team_b],
    contrast_mean: q.d ?? null,
    contrast_var: q.d_var ?? null,
    set_win_a: q.set_win_a ?? null,
    quality: q.Q ?? null,
    terms: q.terms ?? null,
    info_available: q.info_available ?? null,
    fairness_objective: [...prop.objective],
    relaxations: prop.relaxations,
    public: false, // predicted probabilities are not shown publicly before play (docs/03 AME-005)
  };
}
