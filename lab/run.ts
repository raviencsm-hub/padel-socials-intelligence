// Simulation lab, track B: many independent four-week runs on the real engines with a virtual clock.
//
//   npx tsx lab/run.ts --set dev --runs 100 --out lab/runs/<name>
//   npx tsx lab/run.ts --set heldout --runs 100 --out lab/runs/<name>     (final validation only)
//   npx tsx lab/run.ts --replay <seed> --engine v2 --generator independent --out lab/runs/<name>
//
// Isolation: this program reads no app storage, no account backup, no network and no real player data. The
// roster is a list of aliases (L01, L02, ...); only its size is taken from the real league. It writes only
// inside --out.

import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_ACR_CONFIG, ACR_MODEL_VERSION } from '../src/domain/v2/acr';
import { APP_AME_PARAMS } from '../src/domain/v2/advisor';
import { PI_VERSION } from '../src/domain/v2/performance';
import { LAB_MODEL_VERSION, type Generator } from './model';
import { DEFAULT_LAB, RULES, runSeason, type EngineArm, type Failure, type LabConfig } from './season';

const argv = process.argv.slice(2);
const arg = (k: string) => {
  const i = argv.indexOf(`--${k}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
/** Development seeds may be used to find and fix failures. Held-out seeds are run once, at the end, and never tuned on. */
export const SEED_SETS: Record<string, number> = { dev: 2026120500000, heldout: 2027010100000, smoke: 2026120400000 };
const set = arg('set') ?? 'smoke';
const replaySeed = arg('replay') ? Number(arg('replay')) : null;
const runs = Number(arg('runs') ?? (set === 'smoke' ? 6 : 100));
const rosterSize = Number(arg('roster-size') ?? 16);
const engines = (arg('engine') ?? arg('engines') ?? 'v2,legacy').split(',') as EngineArm[];
const genArg = arg('generator') ?? 'mix';
const traceN = Number(arg('trace') ?? 2);
const out = path.resolve(arg('out') ?? `lab/runs/${set}`);
if (!(set in SEED_SETS)) throw new Error(`unknown seed set ${set}`);
const roster = Array.from({ length: rosterSize }, (_, i) => `L${String(i + 1).padStart(2, '0')}`);
const seeds = replaySeed !== null ? [replaySeed] : Array.from({ length: runs }, (_, i) => SEED_SETS[set] + i);
const generatorOf = (i: number): Generator => (genArg === 'mix' ? (i % 2 === 0 ? 'independent' : 'misspecified') : (genArg as Generator));

fs.mkdirSync(path.join(out, 'traces'), { recursive: true });
const git = (c: string) => {
  try {
    return execSync(c, { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
};
const acrOverride = arg('acr') ? (JSON.parse(arg('acr')!) as LabConfig['acr']) : undefined;
const base: Omit<LabConfig, 'engine' | 'generator'> = { ...DEFAULT_LAB, roster, ...(acrOverride ? { acr: acrOverride } : {}) };
const manifest = {
  what: 'Monday Morning Crew simulation lab, track B (engine simulation on a virtual clock). Synthetic data only.',
  command: `npx tsx lab/run.ts ${argv.join(' ')}`,
  commit: git('git rev-parse HEAD'),
  branch: git('git rev-parse --abbrev-ref HEAD'),
  codeHasUncommittedChanges: git('git status --porcelain --untracked-files=no -- src lab reference-engine fixtures package.json') !== '',
  node: process.version,
  seedSet: set,
  seeds: { first: seeds[0], count: seeds.length, rule: 'seed = first + run index' },
  generatorRule: genArg === 'mix' ? 'even run index: independent; odd: misspecified' : genArg,
  engines,
  config: { ...base, roster: `${roster.length} aliases L01..L${String(roster.length).padStart(2, '0')} plus two synthetic entrants N01 (week 2) and N02 (week 3)` },
  rules: Object.fromEntries(engines.map((e) => [e, RULES[e]])),
  versions: { labModel: LAB_MODEL_VERSION, ratingCandidate: ACR_MODEL_VERSION, ratingConfig: { ...DEFAULT_ACR_CONFIG, ...(acrOverride ?? {}) }, ratingConfigIsExperiment: !!acrOverride, performanceIndex: PI_VERSION, matchmakingParams: APP_AME_PARAMS, matchmakingSkillInput: 'none (official rating not released): quality separates candidates by partner and opponent variety only' },
  activeEngines: {
    v2: 'V2 Fair Rotation Engine + Adaptive Matchmaking Engine (src/domain/v2/fre.ts, ame.ts via advisor.ts), switched on by rule rotationEngine = v2',
    legacy: 'Rotation of the live app as deployed today (src/domain/decide.ts recommend, selection.ts). NOT V2.',
    rating: 'ACR candidate in shadow only: fitted after each session, used to score predictions; never given to the scheduler, never an official rating.',
    comparators: 'Winner-only Elo and score-aware Elo with the reference benchmark settings. Comparators, not V2.',
  },
  determinism: 'The matchmaking search budget of 300 ms is replaced by 30,000 clock readings so a run depends only on its seed. Latency figures are wall-clock on this machine and are excluded from the run digest.',
  isolation: 'No app storage, account backup, credentials, network or real player data is read or written. Output goes only to the --out directory.',
};
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2));

const flat = (r: ReturnType<typeof runSeason>['result']) => {
  const s = r.sessions as Record<string, number | null>[];
  const avg = (k: string) => {
    const xs = s.map((x) => x[k]).filter((x): x is number => typeof x === 'number');
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
  };
  const mx = (k: string) => {
    const xs = s.map((x) => x[k]).filter((x): x is number => typeof x === 'number');
    return xs.length ? Math.max(...xs) : null;
  };
  const wk = (i: number, k: string) => (r.acr.weekly[i] as Record<string, number | null> | undefined)?.[k] ?? null;
  return {
    seed: r.seed,
    engine: r.engine,
    generator: r.generator,
    digest: r.digest,
    hardFailures: r.failures.filter((f) => f.kind === 'hard-invariant').length,
    targetMisses: r.failures.filter((f) => f.kind === 'target').length,
    sets: r.competition.sets,
    corrections: r.competition.corrections,
    replayEqual: r.competition.replayEqual ? 1 : 0,
    attendanceMean: avg('attendance'),
    setsPerSession: avg('setsCompleted'),
    interruptedPerSession: avg('setsInterrupted'),
    startSpreadMax: mx('startSpreadFullWindow'),
    startSpreadMean: avg('startSpreadFullWindow'),
    courtMinuteSpreadMean: avg('courtMinuteSpreadFullWindow'),
    courtMinuteSpreadMax: mx('courtMinuteSpreadFullWindow'),
    sameGroupShare: avg('sameGroupShare'),
    maxSetsSharedByTwoPlayers: mx('maxSetsSharedByTwoPlayers'),
    maxConsecutiveSets: mx('maxConsecutiveSets'),
    waitTotalMeanMin: avg('waitTotalMeanMin'),
    waitTotalMaxMin: mx('waitTotalMaxMin'),
    waitSpellP90Min: r.fre.waitP90,
    waitSpellMaxMin: r.fre.waitMax,
    absTimeDebtMeanMin: avg('absTimeDebtMeanMin'),
    absTimeDebtMaxMin: mx('absTimeDebtMaxMin'),
    utilizationBooked: avg('utilizationBooked'),
    utilizationUsable: avg('utilizationUsable'),
    idleAvoidableMin: avg('idleAvoidableMin'),
    idleCutoffMin: avg('idleCutoffMin'),
    protectedBypass: r.fre.protectedBypass,
    giniPerEligibleHour: r.fre.giniPerEligibleHour,
    winnersKeptTogether: r.ame.winnersKeptTogether,
    repeatPartnerInSession: r.ame.repeatPartnerInSessionShare,
    distinctPartnerships: r.ame.distinctPartnershipsShare,
    closeShare: r.ame.closeShare,
    blowoutShare: r.ame.blowoutShare,
    meanMarginGames: r.ame.meanMarginGames,
    hiddenImbalance: r.ame.hiddenImbalanceMean,
    proposalsFallback: r.ame.proposalsFallback,
    proposalsApproximateShare: r.ame.proposalsAme ? r.ame.proposalsApproximate / r.ame.proposalsAme : null,
    latencyMsP50: r.ame.latencyMsP50,
    latencyMsP95: r.ame.latencyMsP95,
    latencyMsMax: r.ame.latencyMsMax,
    acrLogLoss: r.acr.all.logLoss,
    acrLogLossW2plus: r.acr.weeks2plus.logLoss,
    acrBrierW2plus: r.acr.weeks2plus.brier,
    eloScoreFrozenLogLossW2plus: r.acr.eloScoreFrozenWeeks2plus.logLoss,
    eloWinFrozenLogLossW2plus: r.acr.eloWinFrozenWeeks2plus.logLoss,
    eloScoreOnlineLogLoss: r.acr.eloScoreOnline.logLoss,
    eloWinOnlineLogLoss: r.acr.eloWinOnline.logLoss,
    spearmanW1: wk(0, 'spearmanHidden'),
    spearmanW2: wk(1, 'spearmanHidden'),
    spearmanW3: wk(2, 'spearmanHidden'),
    spearmanW4: wk(3, 'spearmanHidden'),
    coverageW1: wk(0, 'interval95Coverage'),
    coverageW4: wk(3, 'interval95Coverage'),
    rmseW4: wk(3, 'rmseCentered'),
    firstWeekMaxRatingMove: r.acr.firstWeekMaxRatingMove,
    absentPlayersMoved: r.acr.absentPlayersMoved,
    roseAfterLosingWeek: r.acr.roseAfterLosingWeek,
    fellAfterWinningWeek: r.acr.fellAfterWinningWeek,
    piMean: r.pi.meanPi,
    piSd: r.pi.sdPi,
    piFlaggedShare: r.pi.laterFlaggedShare,
    piCorrHiddenSkill: r.pi.laterCorrWithHiddenSkill,
    piCorrUnderRating: r.pi.laterCorrWithUnderRating,
    piWeek1CorrHiddenSkill: r.pi.week1CorrWithHiddenSkill,
  };
};
type Row = ReturnType<typeof flat>;
const csv = (rows: Record<string, unknown>[]) => {
  if (!rows.length) return '';
  const head = Object.keys(rows[0]);
  const cell = (v: unknown) => (v === null || v === undefined ? '' : typeof v === 'number' ? String(Math.round(v * 1e6) / 1e6) : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  return [head.join(','), ...rows.map((r) => head.map((h) => cell(r[h])).join(','))].join('\n') + '\n';
};

const rows: Row[] = [];
const register: (Failure & { id: string; seed: number; engine: string; generator: string; reproduce: string })[] = [];
const traj: Record<string, unknown>[] = [];
const cal: Record<string, { from: number; to: number; sets: number; predictedSum: number; wonSum: number }[]> = {};
const scores: Record<string, Record<string, number>> = {};
const champs: Record<string, { sessions: number; shared: number; championSetsMinusMedian: number; topIsStrongest: number; exposureGapSum: number }> = {};
const jsonl = fs.createWriteStream(path.join(out, 'runs.jsonl'));
const t0 = performance.now();
seeds.forEach((seed, i) => {
  const generator = replaySeed !== null ? ((arg('generator') as Generator) ?? 'independent') : generatorOf(i);
  for (const engine of engines) {
    const keep = replaySeed !== null || i < traceN;
    let run = runSeason(seed, { ...base, engine, generator, keepEvents: keep });
    const hard = run.result.failures.some((f) => f.kind === 'hard-invariant');
    if (hard && !keep) run = runSeason(seed, { ...base, engine, generator, keepEvents: true });
    if (run.events) fs.writeFileSync(path.join(out, 'traces', `${seed}-${engine}.json`), JSON.stringify({ seed, engine, generator, digest: run.result.digest, note: 'Synthetic. Aliases only.', sets: run.sets, sessions: run.events }));
    jsonl.write(JSON.stringify(run.result) + '\n');
    rows.push(flat(run.result));
    run.result.failures.forEach((f, n) => register.push({ id: `${f.code}/${seed}/${engine}/${n + 1}`, seed, engine, generator, ...f, reproduce: `npx tsx lab/run.ts --replay ${seed} --engine ${engine} --generator ${generator} --out lab/runs/replay-${seed}` }));
    for (const t of run.trajectories) traj.push({ seed, engine, generator, ...t });
    const k = `${engine}/${generator}`;
    cal[k] ??= run.result.acr.calibration.map((c) => ({ ...c, sets: 0, predictedSum: 0, wonSum: 0 }));
    run.result.acr.calibration.forEach((c, j) => {
      cal[k][j].sets += c.sets;
      cal[k][j].predictedSum += c.predictedSum;
      cal[k][j].wonSum += c.wonSum;
    });
    scores[k] ??= {};
    for (const [s, n] of Object.entries(run.result.ame.scoreCounts)) scores[k][s] = (scores[k][s] ?? 0) + n;
    champs[k] ??= { sessions: 0, shared: 0, championSetsMinusMedian: 0, topIsStrongest: 0, exposureGapSum: 0 };
    for (const c of run.result.competition.champions) {
      if (c.championSets === null || c.medianSets === null) continue;
      champs[k].sessions++;
      if (c.champions > 1) champs[k].shared++;
      champs[k].championSetsMinusMedian += c.championSets - c.medianSets;
      champs[k].exposureGapSum += c.maxSets! - c.minSets!;
      if (c.topIsStrongestByTruth) champs[k].topIsStrongest++;
    }
  }
  if ((i + 1) % 10 === 0) console.log(`${i + 1}/${seeds.length} seeds, ${((performance.now() - t0) / 1000).toFixed(0)} s`);
});
jsonl.end();

// ---- aggregate by engine and generator
const stat = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.reduce((a, b) => a + b, 0) / s.length;
  const pick = (p: number) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return { n: s.length, mean: m, sd: Math.sqrt(s.reduce((a, b) => a + (b - m) ** 2, 0) / s.length), min: s[0], p05: pick(0.05), p50: pick(0.5), p95: pick(0.95), max: s[s.length - 1] };
};
const groups: Record<string, Row[]> = {};
for (const r of rows) for (const k of [`${r.engine}/all`, `${r.engine}/${r.generator}`]) (groups[k] ??= []).push(r);
const numeric = Object.keys(rows[0]).filter((k) => !['seed', 'engine', 'generator', 'digest'].includes(k)) as (keyof Row)[];
const summary = {
  manifest: { commit: manifest.commit, seedSet: set, seeds: manifest.seeds, command: manifest.command },
  seconds: (performance.now() - t0) / 1000,
  groups: Object.fromEntries(Object.entries(groups).map(([k, rs]) => [k, { runs: rs.length, metrics: Object.fromEntries(numeric.map((m) => [m, stat(rs.map((r) => r[m]).filter((x): x is number => typeof x === 'number'))])) }])),
  failuresByCode: Object.fromEntries(
    [...new Set(register.map((f) => `${f.engine}|${f.code}|${f.kind}`))].sort().map((k) => {
      const [engine, code, kind] = k.split('|');
      const fs_ = register.filter((f) => f.engine === engine && f.code === code);
      return [k, { engine, code, kind, occurrences: fs_.length, runsAffected: new Set(fs_.map((f) => f.seed)).size, runs: rows.filter((r) => r.engine === engine).length, example: fs_[0].id }];
    }),
  ),
  calibration: Object.fromEntries(Object.entries(cal).map(([k, bins]) => [k, bins.map((b) => ({ from: b.from, to: b.to, sets: b.sets, meanPredicted: b.sets ? b.predictedSum / b.sets : null, observed: b.sets ? b.wonSum / b.sets : null }))])),
  scoreDistribution: scores,
  champions: Object.fromEntries(Object.entries(champs).map(([k, c]) => [k, { sessions: c.sessions, sharedTitleShare: c.sessions ? c.shared / c.sessions : null, championSetsMinusMedianMean: c.sessions ? c.championSetsMinusMedian / c.sessions : null, setsPlayedGapMean: c.sessions ? c.exposureGapSum / c.sessions : null, championIsStrongestByHiddenSkillShare: c.sessions ? c.topIsStrongest / c.sessions : null }])),
};
fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify(summary, null, 2));
fs.writeFileSync(path.join(out, 'metrics.csv'), csv(rows));
fs.writeFileSync(path.join(out, 'trajectories.csv'), csv(traj));
fs.writeFileSync(path.join(out, 'failures.csv'), csv(register.map((f) => ({ id: f.id, severity: f.severity, kind: f.kind, seed: f.seed, engine: f.engine, generator: f.generator, session: f.session, requirement: f.requirement, observed: f.detail, reproduce: f.reproduce }))));
console.log(`Done: ${rows.length} runs in ${summary.seconds.toFixed(0)} s. Hard-invariant failures: ${register.filter((f) => f.kind === 'hard-invariant').length}. Target misses: ${register.filter((f) => f.kind === 'target').length}. Wrote ${out}`);
for (const [k, v] of Object.entries(summary.failuresByCode)) console.log(`  ${k}: ${v.occurrences} in ${v.runsAffected}/${v.runs} runs`);
