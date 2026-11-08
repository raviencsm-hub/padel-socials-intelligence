// Deterministic seeded random numbers (mulberry32) and stream mixing (FNV-1a),
// matching the approach of the reference simulator so runs are reproducible.

export type Rng = () => number;

export function rng(seed: number): Rng {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function mix(...parts: (string | number)[]): number {
  let h = 2166136261;
  for (const x of parts)
    for (const c of String(x)) {
      h ^= c.charCodeAt(0);
      h = Math.imul(h, 16777619);
    }
  return h >>> 0;
}

export function normal(r: Rng): number {
  return Math.sqrt(-2 * Math.log(Math.max(r(), 1e-12))) * Math.cos(2 * Math.PI * r());
}

export function lognormal(r: Rng, median: number, logSd: number): number {
  return median * Math.exp(logSd * normal(r));
}

export function quantile(values: number[], p: number): number | null {
  const a = values.filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return null;
  const i = (a.length - 1) * p;
  const l = Math.floor(i);
  return a[l] + (a[Math.ceil(i)] - a[l]) * (i - l);
}

export function mean(values: number[]): number | null {
  const a = values.filter(Number.isFinite);
  return a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
}

export function gini(values: number[]): number | null {
  const a = values.filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return null;
  const s = a.reduce((t, x) => t + x, 0);
  return s ? a.reduce((t, x, i) => t + (2 * i + 1 - a.length) * x, 0) / (a.length * s) : 0;
}
