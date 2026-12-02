// Exact set-score likelihood with a match-level random effect (docs/11 section 11.2).
// TypeScript port of reference-engine/v2/mmc_ref/likelihood.py; parity is tested against fixtures.
//
//   P(a, b | p) = c(a, b) * p^a * q^b      c = C(5+l, l) for 6-l;  C(10,5) for 7-5;  2*C(10,5) for 7-6
//   L(d) = sum_j omega_j * P(a, b | sigmoid(d + sqrt(2) * sigma_match * z_j)),  omega_j = w_j / sqrt(pi)

import { GH } from './gh';

export const WIN_SCORES: [number, number][] = [[6, 0], [6, 1], [6, 2], [6, 3], [6, 4], [7, 5], [7, 6]];
export const LEGAL_SCORES: [number, number][] = [...WIN_SCORES, ...WIN_SCORES.map(([a, b]) => [b, a] as [number, number])];

const comb = (n: number, k: number): number => {
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return Math.round(r);
};

export const isLegal = (a: number, b: number): boolean => LEGAL_SCORES.some(([x, y]) => x === a && y === b);

export function logConst(a: number, b: number): number {
  if (!isLegal(a, b)) throw new Error(`illegal set score ${a}-${b}`);
  const w = Math.max(a, b);
  const l = Math.min(a, b);
  if (w === 6) return Math.log(comb(5 + l, l));
  if (l === 5) return Math.log(comb(10, 5));
  return Math.log(2 * comb(10, 5));
}

const logSigmoid = (x: number): number => (x >= 0 ? -Math.log1p(Math.exp(-x)) : x - Math.log1p(Math.exp(x)));
const sigmoid = (x: number): number => (x >= 0 ? 1 / (1 + Math.exp(-x)) : Math.exp(x) / (1 + Math.exp(x)));

export function gaussHermite(order: number): { z: number[]; lw: number[] } {
  const g = GH[order];
  if (!g) throw new Error(`no Gauss-Hermite table for order ${order}`);
  return { z: g.z, lw: g.w.map((w) => Math.log(w) - 0.5 * Math.log(Math.PI)) };
}

/** Marginal log-likelihood of score (a, b) at team contrast d, with first and second derivatives in d. */
export function matchLoglik(d: number, a: number, b: number, sigmaMatch: number, order = 24): { logL: number; d1: number; d2: number } {
  const c = logConst(a, b);
  const { z, lw } = sigmaMatch > 0 ? gaussHermite(order) : { z: [0], lw: [0] };
  const ell: number[] = [];
  const g: number[] = [];
  const h: number[] = [];
  let m = -Infinity;
  for (let j = 0; j < z.length; j++) {
    const eta = d + Math.SQRT2 * sigmaMatch * z[j];
    const p = sigmoid(eta);
    const v = c + a * logSigmoid(eta) + b * logSigmoid(-eta) + lw[j];
    ell.push(v);
    g.push(a - (a + b) * p);
    h.push(-(a + b) * p * (1 - p));
    if (v > m) m = v;
  }
  let sum = 0;
  for (const v of ell) sum += Math.exp(v - m);
  const logL = m + Math.log(sum);
  let d1 = 0;
  let s2 = 0;
  for (let j = 0; j < ell.length; j++) {
    const r = Math.exp(ell[j] - logL);
    d1 += r * g[j];
    s2 += r * (g[j] * g[j] + h[j]);
  }
  return { logL, d1, d2: s2 - d1 * d1 };
}

/** Probability Team A wins the set at fixed game probability p (tiebreak probability equal to p). */
export function setWinGivenP(p: number): number {
  const q = 1 - p;
  let out = 0;
  for (const [a, b] of WIN_SCORES) out += Math.exp(logConst(a, b)) * p ** a * q ** b;
  return out;
}

/**
 * Posterior-predictive set-win probability (docs/11.4): d ~ Normal(mean, var) is skill uncertainty and
 * u ~ Normal(0, sigma_match^2) the match shock; d + u is integrated in one quadrature.
 */
export function setWinProbability(dMean: number, dVar: number, sigmaMatch: number, order = 48): number {
  const s = Math.sqrt(Math.max(dVar, 0) + sigmaMatch * sigmaMatch);
  if (s === 0) return setWinGivenP(sigmoid(dMean));
  const { z, lw } = gaussHermite(order);
  let out = 0;
  for (let j = 0; j < z.length; j++) out += Math.exp(lw[j]) * setWinGivenP(sigmoid(dMean + Math.SQRT2 * s * z[j]));
  return out;
}
