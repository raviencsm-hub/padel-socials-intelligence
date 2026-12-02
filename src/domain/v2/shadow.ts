// Shadow evaluation of the ACR candidate on real results (docs/14, docs/16, docs/20).
//
// For every session, the candidate is fitted on the sets of EARLIER sessions only and asked, before looking
// at the session, how likely each team was to win each set. Those frozen predictions are then scored against
// what happened. The output is aggregate accuracy only: no rating, rank or status of any player leaves this
// file, because official ACR is not validated or released and must not give anyone an advantage or a label.
//
// This is evidence for the release gate, not a validation result: a handful of pilot sessions is far too
// little data to accept or reject the model, and the report says so.

import type { CompMatch } from '../competition';
import { DEFAULT_ACR_CONFIG, fit, ACR_MODEL_VERSION, type AcrMatch } from './acr';

export interface ShadowReport {
  notice: string;
  modelVersion: string;
  parameters: { sigma0: number; tau: number; sigmaMatch: number };
  sessions: { date: string; sets: number; evidenceSetsBefore: number; converged: boolean; covarianceValid: boolean; scored: number; meanLogLoss: number | null }[];
  scoredSets: number;
  /** Sets predicted from the entry prior alone (no earlier evidence about anyone on court): always 50/50. */
  priorOnlySets: number;
  meanLogLoss: number | null;
  coinFlipLogLoss: number;
  brier: number | null;
  /** Of sets where the candidate leaned to one side, how often that side won. */
  favouriteWinRate: number | null;
  informativeSets: number;
  calibration: { from: number; to: number; sets: number; meanPredicted: number | null; observed: number | null }[];
  evidenceClasses: { provisional: number; developing: number; established: number };
  enoughData: boolean;
}

const dayNumber = (date: string) => Math.floor(Date.parse(`${date}T00:00:00Z`) / 86_400_000);

/** `matches` in season order (as competitionMatches returns them); `sessionOrder` lists session ids in play order. */
export function shadowEvaluation(matches: CompMatch[], sessionOrder: string[]): ShadowReport {
  const cfg = DEFAULT_ACR_CONFIG;
  const bySession = new Map<string, CompMatch[]>();
  for (const m of matches) (bySession.get(m.sessionId) ?? bySession.set(m.sessionId, []).get(m.sessionId)!).push(m);
  const played = sessionOrder.filter((s) => bySession.has(s));
  const day0 = played.length ? Math.min(...played.map((s) => dayNumber(bySession.get(s)![0].date))) : 0;
  const week = (s: string) => Math.floor((dayNumber(bySession.get(s)![0].date) - day0) / 7);
  const toAcr = (m: CompMatch, w: number): AcrMatch => ({ id: m.id, week: w, teamA: [m.teams[0][0], m.teams[0][1]], teamB: [m.teams[1][0], m.teams[1][1]], gamesA: m.gamesA, gamesB: m.gamesB });

  const bins = [0.5, 0.55, 0.6, 0.65, 0.7, 0.8, 0.9, 1.0000001];
  const cal = bins.slice(0, -1).map((from, i) => ({ from, to: Math.min(1, bins[i + 1]), n: 0, p: 0, won: 0 }));
  const sessions: ShadowReport['sessions'] = [];
  const evidence: AcrMatch[] = [];
  let scored = 0;
  let priorOnly = 0;
  let ll = 0;
  let brier = 0;
  let informative = 0;
  let favWon = 0;
  let lastClasses = { provisional: 0, developing: 0, established: 0 };

  for (const sid of played) {
    const w = week(sid);
    const ms = bySession.get(sid)!;
    const r = fit(evidence, w, cfg);
    const usable = r.converged && (r.covarianceValid || evidence.length === 0);
    let sLl = 0;
    let sN = 0;
    if (usable)
      for (const m of ms) {
        const a: [string, string] = [m.teams[0][0], m.teams[0][1]];
        const b: [string, string] = [m.teams[1][0], m.teams[1][1]];
        const known = [...a, ...b].some((p) => p in r.players);
        const p = known ? r.predictSetWin(a, b) : 0.5; // identical priors: exactly even
        if (!known) priorOnly++;
        const won = m.gamesA > m.gamesB ? 1 : 0;
        const pc = Math.min(1 - 1e-12, Math.max(1e-12, p));
        const loss = -(won ? Math.log(pc) : Math.log(1 - pc));
        sLl += loss;
        sN++;
        brier += (p - won) ** 2;
        const fav = Math.max(p, 1 - p);
        const favWin = p >= 0.5 ? won : 1 - won;
        if (Math.abs(p - 0.5) > 1e-9) {
          informative++;
          favWon += favWin;
        }
        const bin = cal.find((c) => fav >= c.from && fav < bins[cal.indexOf(c) + 1])!;
        bin.n++;
        bin.p += fav;
        bin.won += Math.abs(p - 0.5) > 1e-9 ? favWin : 0.5;
      }
    scored += sN;
    ll += sLl;
    sessions.push({ date: ms[0].date, sets: ms.length, evidenceSetsBefore: evidence.length, converged: r.converged, covarianceValid: r.covarianceValid, scored: sN, meanLogLoss: sN ? sLl / sN : null });
    for (const m of ms) evidence.push(toAcr(m, w));
  }
  if (evidence.length) {
    const last = fit(evidence, Math.max(...evidence.map((m) => m.week)), cfg);
    lastClasses = { provisional: 0, developing: 0, established: 0 };
    for (const p of Object.values(last.players)) lastClasses[p.status]++;
  }
  return {
    notice:
      'Shadow evaluation of a candidate rating model. Not an official rating, not validated, not approved for release. It contains no rating for any player. Predictions were frozen before each session using earlier sessions only.',
    modelVersion: ACR_MODEL_VERSION,
    parameters: { sigma0: cfg.sigma0, tau: cfg.tau, sigmaMatch: cfg.sigmaMatch },
    sessions,
    scoredSets: scored,
    priorOnlySets: priorOnly,
    meanLogLoss: scored ? ll / scored : null,
    coinFlipLogLoss: Math.log(2),
    brier: scored ? brier / scored : null,
    favouriteWinRate: informative ? favWon / informative : null,
    informativeSets: informative,
    calibration: cal.map((c) => ({ from: c.from, to: c.to, sets: c.n, meanPredicted: c.n ? c.p / c.n : null, observed: c.n ? c.won / c.n : null })),
    evidenceClasses: lastClasses,
    enoughData: informative >= 300, // below this the numbers above are noise; the release gate needs far more
  };
}
