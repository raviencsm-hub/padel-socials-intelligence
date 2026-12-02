// Apex Competitive Rating V2 (docs/02, docs/11 sections 11.1 to 11.5, docs/12.2).
// TypeScript port of reference-engine/v2/mmc_ref/acr.py; parity is tested against fixtures/acr_vectors.json.
//
// STATUS: candidate, shadow only. The validation gate has not been passed and release is not approved, so
// nothing computed here may be shown to players, published as an official rating, or used to choose who
// plays with whom. It exists so the candidate can be checked on real results without affecting anyone.
//
// Model: latent skill x per player per active week; rating R = exp(x); everyone starts from the same prior
// N(0, sigma0^2); week-to-week random walk with SD tau per week; evidence is the exact set score through the
// match-effect likelihood. The estimate is the joint MAP (damped Newton) with a Laplace covariance.
//
// Not ported (reference-only comparators, never part of V2): the static and legacy-tempered variants.

import { Frac } from './frac';
import { hash53 } from './det';
import { isLegal, matchLoglik, setWinProbability } from './likelihood';

export const ACR_MODEL_VERSION = 'acr-ts-2.0-candidate.1';

export interface AcrConfig {
  sigma0: number;
  tau: number;
  sigmaMatch: number;
  quadratureOrder: number;
  gradientTol: number;
  solverTol: number;
  maxIterations: number;
  maxCondition: number;
  minEstablishedMatches: number;
  minDevelopingMatches: number;
  minEstablishedPartners: number;
  minEstablishedOpponents: number;
  establishedSigmaMax: number;
}

export const DEFAULT_ACR_CONFIG: AcrConfig = {
  sigma0: 0.5,
  tau: 0.05,
  sigmaMatch: 0.25,
  quadratureOrder: 24,
  gradientTol: 1e-5,
  solverTol: 1e-9,
  maxIterations: 200,
  maxCondition: 1e10,
  minEstablishedMatches: 25,
  minDevelopingMatches: 10,
  minEstablishedPartners: 5,
  minEstablishedOpponents: 8,
  establishedSigmaMax: 0.25,
};

export interface AcrMatch {
  id: string;
  week: number;
  teamA: [string, string];
  teamB: [string, string];
  gamesA: number;
  gamesB: number;
  revision?: number;
}

export class AcrInputError extends Error {}

const cmpStr = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Validate and sort evidence deterministically. Each match id may appear once (its current revision). */
export function canonicalize(matches: AcrMatch[]): AcrMatch[] {
  const seen = new Set<string>();
  for (const m of matches) {
    if (seen.has(m.id)) throw new AcrInputError(`duplicate match id ${m.id}: a corrected result replaces the evidence, it is not added`);
    seen.add(m.id);
    if (new Set([...m.teamA, ...m.teamB]).size !== 4) throw new AcrInputError(`match ${m.id} does not have four distinct players`);
    if (!isLegal(m.gamesA, m.gamesB)) throw new AcrInputError(`match ${m.id} has an illegal set score ${m.gamesA}-${m.gamesB}`);
  }
  return [...matches].sort((a, b) => a.week - b.week || cmpStr(a.id, b.id) || (a.revision ?? 1) - (b.revision ?? 1));
}

export interface PlayerEstimate {
  player: string;
  x: number;
  rating: number;
  sigma: number | null;
  interval: [number, number] | null;
  sets: number;
  partners: number;
  opponents: number;
  component: number | null;
  weakContrast: boolean;
  status: 'provisional' | 'developing' | 'established';
  statusReasons: string[];
  history: [number, number][];
}

export interface FitResult {
  modelVersion: string;
  configHash: string;
  inputChecksum: string;
  asOfWeek: number;
  players: Record<string, PlayerEstimate>;
  converged: boolean;
  covarianceValid: boolean;
  diagnostics: { states: number; matches: number; iterations: number; objective: number; gradientInfNorm: number; maxDamping: number; hessianMinEigenvalue: number | null; hessianCondition: number | null; sigma0: number };
  components: string[][];
  comparableGlobally: boolean;
  /** Fitted skill of a player at a week (latest state at or before it). Unknown or before entry: 0. */
  state(player: string, week?: number): number;
  /** Mean and variance of d = x_A + x_B - x_C - x_D at the as-of states. Variance is null without a valid covariance. */
  contrast(teamA: [string, string], teamB: [string, string]): { mean: number; variance: number | null };
  /** Posterior-predictive probability that Team A wins the set. */
  predictSetWin(teamA: [string, string], teamB: [string, string]): number;
}

// ---------------------------------------------------------------- dense linear algebra (small systems)
type Mat = Float64Array[];
const zeros = (n: number): Mat => Array.from({ length: n }, () => new Float64Array(n));

/** Lower Cholesky factor of A + lam*I, or null when it is not positive definite. */
function cholesky(A: Mat, lam: number): Mat | null {
  const n = A.length;
  const L = zeros(n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = A[i][j] + (i === j ? lam : 0);
      const Li = L[i];
      const Lj = L[j];
      for (let k = 0; k < j; k++) s -= Li[k] * Lj[k];
      if (i === j) {
        if (!(s > 0) || !Number.isFinite(s)) return null;
        Li[j] = Math.sqrt(s);
      } else Li[j] = s / Lj[j];
    }
  }
  return L;
}

function cholSolve(L: Mat, b: Float64Array): Float64Array {
  const n = L.length;
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = b[i];
    for (let k = 0; k < i; k++) s -= L[i][k] * y[k];
    y[i] = s / L[i][i];
  }
  const x = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let s = y[i];
    for (let k = i + 1; k < n; k++) s -= L[k][i] * x[k];
    x[i] = s / L[i][i];
  }
  return x;
}

/** Eigenvalues of a symmetric matrix by cyclic Jacobi rotations. */
function symmetricEigenvalues(A: Mat): number[] {
  const n = A.length;
  const a = A.map((r) => Float64Array.from(r));
  for (let sweep = 0; sweep < 100; sweep++) {
    let off = 0;
    let diag = 0;
    for (let i = 0; i < n; i++) {
      diag += a[i][i] * a[i][i];
      for (let j = i + 1; j < n; j++) off += a[i][j] * a[i][j];
    }
    if (off <= 1e-30 * Math.max(diag, 1e-300)) break;
    for (let p = 0; p < n - 1; p++)
      for (let q = p + 1; q < n; q++) {
        const apq = a[p][q];
        if (apq === 0) continue;
        const theta = (a[q][q] - a[p][p]) / (2 * apq);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          const akp = a[k][p];
          const akq = a[k][q];
          a[k][p] = c * akp - s * akq;
          a[k][q] = s * akp + c * akq;
        }
        for (let k = 0; k < n; k++) {
          const apk = a[p][k];
          const aqk = a[q][k];
          a[p][k] = c * apk - s * aqk;
          a[q][k] = s * apk + c * aqk;
        }
      }
  }
  return a.map((r, i) => r[i]);
}

// ---------------------------------------------------------------- evidence structure
function components(players: string[], matches: AcrMatch[]): Record<string, number> {
  const parent: Record<string, string> = {};
  for (const p of players) parent[p] = p;
  const find = (a: string): string => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]];
      a = parent[a];
    }
    return a;
  };
  const inMatch = new Set<string>();
  for (const m of matches) {
    const ps = [...m.teamA, ...m.teamB];
    for (const p of ps) inMatch.add(p);
    for (const p of ps.slice(1)) {
      const ra = find(ps[0]);
      const rb = find(p);
      if (ra !== rb) parent[ra < rb ? rb : ra] = ra < rb ? ra : rb;
    }
  }
  const roots = [...new Set(players.filter((p) => inMatch.has(p)).map(find))].sort(cmpStr);
  const label: Record<string, number> = {};
  roots.forEach((r, i) => (label[r] = i));
  const out: Record<string, number> = {};
  for (const p of players) if (find(p) in label) out[p] = label[find(p)];
  return out;
}

/**
 * Players the evidence cannot separate from someone else (for example partners who have never been split).
 * Within a component the team contrasts span at most n - 1 directions; a common shift never changes any
 * contrast. A player is weak when some other direction the evidence does not inform moves them. The reference
 * finds that numerically (SVD); here the null space of the integer contrast matrix is computed exactly.
 */
function weakContrasts(players: string[], matches: AcrMatch[], comp: Record<string, number>): Set<string> {
  const weak = new Set<string>();
  const labels = [...new Set(Object.values(comp))].sort((a, b) => a - b);
  for (const c of labels) {
    const ps = players.filter((p) => comp[p] === c).sort(cmpStr);
    const n = ps.length;
    const col: Record<string, number> = {};
    ps.forEach((p, i) => (col[p] = i));
    // echelon basis of the row space, built row by row; stop once the rank reaches n - 1
    const basis: { pivot: number; row: Frac[] }[] = [];
    const seen = new Set<string>();
    for (const m of matches) {
      if (comp[m.teamA[0]] !== c) continue;
      const r = new Array<number>(n).fill(0);
      for (const p of m.teamA) r[col[p]] += 1;
      for (const p of m.teamB) r[col[p]] -= 1;
      const first = r.find((v) => v !== 0)!;
      const key = r.map((v) => v * first).join(',');
      if (seen.has(key)) continue;
      seen.add(key);
      const row = r.map((v) => Frac.of(v));
      for (const b of basis) {
        if (row[b.pivot].isZero()) continue;
        const f = row[b.pivot];
        for (let j = b.pivot; j < n; j++) if (!b.row[j].isZero()) row[j] = row[j].sub(f.mul(b.row[j]));
      }
      const pivot = row.findIndex((v) => !v.isZero());
      if (pivot < 0) continue;
      const inv = row[pivot];
      const norm = row.map((v) => v.div(inv));
      for (const b of basis) {
        if (b.row[pivot].isZero()) continue;
        const f = b.row[pivot];
        for (let j = pivot; j < n; j++) if (!norm[j].isZero()) b.row[j] = b.row[j].sub(f.mul(norm[j]));
      }
      basis.push({ pivot, row: norm });
      if (basis.length >= n - 1) break;
    }
    if (n - basis.length <= 1) continue;
    // null-space basis from the reduced echelon form: one vector per free column
    const pivots = new Set(basis.map((b) => b.pivot));
    for (let free = 0; free < n; free++) {
      if (pivots.has(free)) continue;
      const vec = new Array<Frac>(n).fill(Frac.of(0));
      vec[free] = Frac.of(1);
      for (const b of basis) vec[b.pivot] = b.row[free].neg();
      let sum = Frac.of(0);
      for (const v of vec) sum = sum.add(v);
      const mean = sum.div(Frac.of(n));
      vec.forEach((v, i) => {
        if (!v.sub(mean).isZero()) weak.add(ps[i]);
      });
    }
  }
  return weak;
}

// ---------------------------------------------------------------- fit
/** Fit the full history as of a week. Uses only matches with week <= asOfWeek (no future evidence). */
export function fit(matches: AcrMatch[], asOfWeek: number, cfg: AcrConfig = DEFAULT_ACR_CONFIG, entryWeeksIn: Record<string, number> = {}, x0: Record<string, number> | null = null): FitResult {
  const entryWeeks: Record<string, number> = { ...entryWeeksIn };
  const ms = canonicalize(matches).filter((m) => m.week <= asOfWeek);
  const playerSet = new Set<string>();
  for (const m of ms) for (const p of [...m.teamA, ...m.teamB]) playerSet.add(p);
  for (const [p, w] of Object.entries(entryWeeksIn)) if (w <= asOfWeek) playerSet.add(p);
  const players = [...playerSet].sort(cmpStr);
  const firstMatch: Record<string, number> = {};
  for (const m of ms) for (const p of [...m.teamA, ...m.teamB]) firstMatch[p] ??= m.week;
  for (const p of players) entryWeeks[p] = Math.min(entryWeeks[p] ?? firstMatch[p] ?? asOfWeek, firstMatch[p] ?? asOfWeek);

  // states, in a deterministic order: player id, then week
  const index = new Map<string, number>();
  const key = (p: string, w: number) => `${p}\u0000${w}`;
  const weeksOf: Record<string, number[]> = {};
  const playedWeeks: Record<string, Set<number>> = {};
  for (const m of ms) for (const p of [...m.teamA, ...m.teamB]) (playedWeeks[p] ??= new Set()).add(m.week);
  for (const p of players) {
    const wk = [...new Set([entryWeeks[p], asOfWeek, ...(playedWeeks[p] ?? [])])].sort((a, b) => a - b);
    weeksOf[p] = wk;
    for (const w of wk) index.set(key(p, w), index.size);
  }
  const n = index.size;
  const M = ms.length;
  const idx = ms.map((m) => [...m.teamA, ...m.teamB].map((p) => index.get(key(p, m.week))!));
  const sign = [1, 1, -1, -1];

  // prior precision (constant, tridiagonal per player)
  const P = zeros(n);
  for (const p of players) {
    const wk = weeksOf[p];
    const i0 = index.get(key(p, wk[0]))!;
    P[i0][i0] += 1 / cfg.sigma0 ** 2;
    for (let s = 0; s + 1 < wk.length; s++) {
      const k = 1 / (cfg.tau ** 2 * (wk[s + 1] - wk[s]));
      const i = index.get(key(p, wk[s]))!;
      const j = index.get(key(p, wk[s + 1]))!;
      P[i][i] += k;
      P[j][j] += k;
      P[i][j] -= k;
      P[j][i] -= k;
    }
  }
  const mulP = (x: Float64Array) => {
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0;
      const row = P[i];
      for (let j = 0; j < n; j++) if (row[j] !== 0) s += row[j] * x[j];
      out[i] = s;
    }
    return out;
  };
  const dot = (a: Float64Array, b: Float64Array) => {
    let s = 0;
    for (let i = 0; i < a.length; i++) s += a[i] * b[i];
    return s;
  };
  const infNorm = (a: Float64Array) => {
    let m = 0;
    for (const v of a) m = Math.max(m, Math.abs(v));
    return m;
  };

  const objective = (x: Float64Array): { J: number; g: Float64Array; H: Mat } => {
    const g = mulP(x);
    const H = P.map((r) => Float64Array.from(r));
    let J = 0.5 * dot(x, g);
    for (let mi = 0; mi < M; mi++) {
      const ix = idx[mi];
      const d = x[ix[0]] + x[ix[1]] - x[ix[2]] - x[ix[3]];
      const { logL, d1, d2 } = matchLoglik(d, ms[mi].gamesA, ms[mi].gamesB, cfg.sigmaMatch, cfg.quadratureOrder);
      J -= logL;
      for (let r = 0; r < 4; r++) {
        g[ix[r]] -= d1 * sign[r];
        for (let c = 0; c < 4; c++) H[ix[r]][ix[c]] -= d2 * sign[r] * sign[c];
      }
    }
    return { J, g, H };
  };

  let x: Float64Array = new Float64Array(n);
  if (x0) for (const [k, v] of Object.entries(x0)) if (index.has(k)) x[index.get(k)!] = v;
  let { J, g, H } = objective(x);
  let iterations = 0;
  let maxDamping = 0;
  for (iterations = 1; iterations <= cfg.maxIterations; iterations++) {
    if (n === 0 || infNorm(g) <= cfg.solverTol) break;
    let lam = 0;
    let L = cholesky(H, lam);
    while (L === null) {
      lam = Math.max(1e-8, lam ? lam * 10 : 1e-8);
      L = cholesky(H, lam);
    }
    maxDamping = Math.max(maxDamping, lam);
    const step = cholSolve(L, g).map((v) => -v);
    const slope = dot(g, step);
    let t = 1;
    let next: { J: number; g: Float64Array; H: Mat };
    let xn: Float64Array;
    for (;;) {
      xn = Float64Array.from(x, (v, i) => v + t * step[i]);
      next = objective(xn);
      if (Number.isFinite(next.J) && next.J <= J + 1e-4 * t * slope) break;
      t *= 0.5;
      if (t < 1e-12) break;
    }
    if (t < 1e-12) break;
    const stalled = J - next.J <= 1e-14 * Math.max(1, Math.abs(J)) && infNorm(next.g) <= cfg.gradientTol;
    x = xn;
    ({ J, g, H } = next);
    if (stalled) break; // floating-point floor reached, already inside the acceptance tolerance
  }
  if (iterations > cfg.maxIterations) iterations = cfg.maxIterations;
  const gradInf = n ? infNorm(g) : 0;
  const converged = (n === 0 || gradInf <= cfg.gradientTol) && x.every((v) => Number.isFinite(v));

  // covariance (Laplace), with validity checks: never fabricate confidence
  let cov: Mat | null = null;
  let covValid = false;
  let cond: number | null = null;
  let minEig: number | null = null;
  if (n) {
    const eig = symmetricEigenvalues(H);
    if (eig.every((v) => Number.isFinite(v))) {
      minEig = Math.min(...eig);
      cond = minEig > 0 ? Math.max(...eig) / minEig : Infinity;
      if (minEig > 0 && cond <= cfg.maxCondition && converged) {
        const L = cholesky(H, 0);
        if (L) {
          cov = zeros(n);
          const e = new Float64Array(n);
          for (let j = 0; j < n; j++) {
            e.fill(0);
            e[j] = 1;
            const colj = cholSolve(L, e);
            for (let i = 0; i < n; i++) cov[i][j] = colj[i];
          }
          for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) cov[i][j] = cov[j][i] = 0.5 * (cov[i][j] + cov[j][i]);
          covValid = cov.every((r, i) => r[i] > 0);
          if (!covValid) cov = null;
        }
      }
    }
  }

  const comp = components(players, ms);
  const weak = weakContrasts(players, ms, comp);
  const partners: Record<string, Set<string>> = {};
  const opponents: Record<string, Set<string>> = {};
  const sets: Record<string, number> = {};
  for (const p of players) {
    partners[p] = new Set();
    opponents[p] = new Set();
    sets[p] = 0;
  }
  for (const m of ms)
    for (const [team, other] of [[m.teamA, m.teamB], [m.teamB, m.teamA]])
      for (const p of team) {
        sets[p] += 1;
        for (const q of team) if (q !== p) partners[p].add(q);
        for (const q of other) opponents[p].add(q);
      }

  const out: Record<string, PlayerEstimate> = {};
  for (const p of players) {
    const i = index.get(key(p, asOfWeek))!;
    const xi = x[i];
    const sig = cov ? Math.sqrt(cov[i][i]) : null;
    let status: PlayerEstimate['status'];
    let reasons: string[];
    if (sets[p] < cfg.minDevelopingMatches) {
      status = 'provisional';
      reasons = [`${sets[p]} valid sets (provisional below ${cfg.minDevelopingMatches})`];
    } else {
      const checks: [boolean, string][] = [
        [sets[p] >= cfg.minEstablishedMatches, `${sets[p]} of ${cfg.minEstablishedMatches} sets`],
        [partners[p].size >= cfg.minEstablishedPartners, `${partners[p].size} of ${cfg.minEstablishedPartners} distinct partners`],
        [opponents[p].size >= cfg.minEstablishedOpponents, `${opponents[p].size} of ${cfg.minEstablishedOpponents} distinct opponents`],
        [sig !== null && sig <= cfg.establishedSigmaMax, sig === null ? 'uncertainty not yet valid' : `uncertainty ${sig.toFixed(3)} vs limit ${cfg.establishedSigmaMax}`],
        [!weak.has(p), 'cannot yet be separated from another player by the evidence'],
      ];
      status = checks.every(([ok]) => ok) ? 'established' : 'developing';
      reasons = checks.filter(([ok]) => !ok).map(([, text]) => text);
      if (!reasons.length) reasons = ['all evidence thresholds met'];
    }
    out[p] = {
      player: p,
      x: xi,
      rating: Math.exp(xi),
      sigma: sig,
      interval: sig !== null ? [Math.exp(xi - 1.96 * sig), Math.exp(xi + 1.96 * sig)] : null,
      sets: sets[p],
      partners: partners[p].size,
      opponents: opponents[p].size,
      component: comp[p] ?? null,
      weakContrast: weak.has(p),
      status,
      statusReasons: reasons,
      history: weeksOf[p].map((w) => [w, x[index.get(key(p, w))!]]),
    };
  }

  const groups: Record<number, string[]> = {};
  for (const [p, c] of Object.entries(comp)) (groups[c] ??= []).push(p);
  const componentsList = Object.keys(groups).map(Number).sort((a, b) => a - b).map((c) => groups[c].sort(cmpStr));
  const xFinal = x;
  const state = (player: string, week?: number): number => {
    const weeks = weeksOf[player];
    if (!weeks) return 0;
    const wk = week ?? asOfWeek;
    const usable = weeks.filter((w) => w <= wk);
    return usable.length ? xFinal[index.get(key(player, usable[usable.length - 1]))!] : 0;
  };
  const contrast = (teamA: [string, string], teamB: [string, string]) => {
    const v: [number, number][] = [];
    let mean = 0;
    let extra = 0; // players with no state: independent prior, mean 0
    for (const [s, team] of [[1, teamA], [-1, teamB]] as [number, [string, string]][])
      for (const p of team) {
        const i = index.get(key(p, asOfWeek));
        if (i !== undefined) {
          v.push([i, s]);
          mean += s * xFinal[i];
        } else extra += cfg.sigma0 ** 2;
      }
    if (!cov) return { mean, variance: null };
    let q = 0;
    for (const [i, si] of v) for (const [j, sj] of v) q += si * sj * cov[i][j];
    return { mean, variance: q + extra };
  };
  const canon = JSON.stringify({ m: ms.map((m) => [m.id, m.revision ?? 1, m.week, m.teamA, m.teamB, m.gamesA, m.gamesB]), e: players.map((p) => [p, entryWeeks[p]]), a: asOfWeek });
  return {
    modelVersion: ACR_MODEL_VERSION,
    configHash: hash53(JSON.stringify(Object.entries(cfg).sort(([a], [b]) => cmpStr(a, b)))).toString(16),
    inputChecksum: `${hash53(canon).toString(16)}-${hash53(canon, 1).toString(16)}`,
    asOfWeek,
    players: out,
    converged,
    covarianceValid: covValid,
    diagnostics: { states: n, matches: M, iterations, objective: J, gradientInfNorm: gradInf, maxDamping, hessianMinEigenvalue: minEig, hessianCondition: cond, sigma0: cfg.sigma0 },
    components: componentsList,
    comparableGlobally: componentsList.length <= 1,
    state,
    contrast,
    predictSetWin: (teamA, teamB) => {
      const { mean, variance } = contrast(teamA, teamB);
      return setWinProbability(mean, variance ?? 0, cfg.sigmaMatch);
    },
  };
}

/** SCI = x_open + clip(alpha * (x_live - x_open), -cap, cap), in latent units (docs/11.5). Resets each session. */
export function sessionChallengeIndex(xOpen: number, xLive: number, playedThisSession: boolean, alpha = 0.5, cap = 0.3): number {
  const delta = playedThisSession ? xLive - xOpen : 0;
  return xOpen + Math.max(-cap, Math.min(cap, alpha * delta));
}

export interface Publication {
  version: number;
  watermark: number;
  modelVersion: string;
  configHash: string;
  inputChecksum: string;
  asOfWeek: number;
  ratings: { player: string; x: number; sigma: number | null; status: string }[];
}
export class PublicationRefused extends Error {}

/** Append an official snapshot atomically, or refuse and leave the previous one in force (docs/12.2, 16). */
export function publish(history: Publication[], result: FitResult, runWatermark: number, currentWatermark: number): Publication[] {
  if (runWatermark !== currentWatermark) throw new PublicationRefused(`stale run: fitted on watermark ${runWatermark}, authoritative is ${currentWatermark}`);
  if (!result.converged) throw new PublicationRefused('fit did not converge');
  if (!result.covarianceValid) throw new PublicationRefused('covariance is not valid: no confidence is published');
  const list = Object.values(result.players).sort((a, b) => cmpStr(a.player, b.player));
  if (!list.every((p) => Number.isFinite(p.x) && p.rating > 0)) throw new PublicationRefused('non-finite estimate');
  return [...history, { version: history.length + 1, watermark: runWatermark, modelVersion: result.modelVersion, configHash: result.configHash, inputChecksum: result.inputChecksum, asOfWeek: result.asOfWeek, ratings: list.map((p) => ({ player: p.player, x: p.x, sigma: p.sigma, status: p.status })) }];
}
