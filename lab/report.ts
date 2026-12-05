// Turns a lab run folder into REPORT.md (tables only; every number comes from summary.json of that run).
//   npx tsx lab/report.ts lab/runs/<name>
import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve(process.argv[2] ?? '');
const s = JSON.parse(fs.readFileSync(path.join(dir, 'summary.json'), 'utf8'));
const man = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
type Stat = { n: number; mean: number; sd: number; min: number; p05: number; p50: number; p95: number; max: number } | null;
const engines: string[] = man.engines;
const gens = [...new Set(Object.keys(s.groups).map((k) => k.split('/')[1]))].filter((g) => g !== 'all');
const M = (g: string, k: string): Stat => s.groups[g]?.metrics[k] ?? null;
const f = (x: number | null | undefined, d = 2) => (x === null || x === undefined ? 'n/a' : x.toFixed(d));
const pct = (x: number | null | undefined, d = 1) => (x === null || x === undefined ? 'n/a' : `${(100 * x).toFixed(d)}%`);
const cell = (st: Stat, d = 2, p = false) => (st ? `${p ? pct(st.mean) : f(st.mean, d)} (${p ? pct(st.p05) : f(st.p05, d)} to ${p ? pct(st.p95) : f(st.p95, d)})` : 'n/a');
const table = (title: string, rows: [string, string, number?, boolean?][], groups: string[]) =>
  `### ${title}\n\n| Measure | ${groups.join(' | ')} |\n|---|${groups.map(() => '---').join('|')}|\n${rows.map(([label, key, d, p]) => `| ${label} | ${groups.map((g) => cell(M(g, key), d ?? 2, p ?? false)).join(' | ')} |`).join('\n')}\n`;
const all = engines.map((e) => `${e}/all`);
const byGen = engines.flatMap((e) => gens.map((g) => `${e}/${g}`));

const out: string[] = [];
out.push(`# Simulation lab report: ${path.basename(dir)}\n`);
out.push(`Synthetic data only. Every figure below was produced by the command in this folder's \`manifest.json\`; cells show the mean across runs with the 5th to 95th percentile in brackets.\n`);
out.push(`- Command: \`${man.command}\`\n- Code: commit \`${man.commit}\` on \`${man.branch}\`${man.codeHasUncommittedChanges ? ' (with uncommitted code changes)' : ''}\n- Seeds: ${man.seeds.count} starting at ${man.seeds.first} (set "${man.seedSet}"); generator: ${man.generatorRule}\n- Runs: ${Object.entries(s.groups).filter(([k]) => k.endsWith('/all')).map(([k, v]) => `${k.split('/')[0]} ${(v as { runs: number }).runs}`).join(', ')}; ${f(s.seconds, 0)} s\n- Each run: ${man.config.weeks} sessions, ${man.config.courts} courts, ${man.config.sessionMinutes} minutes, ${man.config.roster}\n`);
out.push(`## What was actually running\n\n${Object.entries(man.activeEngines).map(([k, v]) => `- **${k}**: ${v}`).join('\n')}\n- Matchmaking skill input: ${man.versions.matchmakingSkillInput}\n- Rating candidate \`${man.versions.ratingCandidate}\`${man.versions.ratingConfigIsExperiment ? ' with EXPERIMENTAL parameters' : ''} (sigma0 ${man.versions.ratingConfig.sigma0}, tau ${man.versions.ratingConfig.tau}, sigmaMatch ${man.versions.ratingConfig.sigmaMatch}); Performance Index \`${man.versions.performanceIndex}\`; generator \`${man.versions.labModel}\`\n- ${man.determinism}\n- ${man.isolation}\n`);

out.push(`## Hard invariants (must be zero)\n\n| Engine | Runs | Runs with a hard-invariant failure | Points = 2 x sets, recount equal | Replay rebuilds the same state |\n|---|---|---|---|---|\n${engines.map((e) => `| ${e} | ${s.groups[`${e}/all`].runs} | ${Math.round((M(`${e}/all`, 'hardFailures')?.max ?? 0) > 0 ? Object.values(s.failuresByCode as Record<string, { engine: string; kind: string; runsAffected: number }>).filter((x) => x.engine === e && x.kind === 'hard-invariant').reduce((a, x) => Math.max(a, x.runsAffected), 0) : 0)} | ${Object.keys(s.failuresByCode).some((k) => k.startsWith(`${e}|COMP-`)) ? 'FAILED' : 'yes, every run'} | ${pct(M(`${e}/all`, 'replayEqual')?.mean, 0)} of runs |`).join('\n')}\n`);
out.push(`Checked in every run: no double booking, attended time reconciles, only legal scores, no duplicate result, one point per finalized win (recounted from the generator's own record, after score corrections), full replay of the event log equals the live state, the V2 ledger followed every event, and (V2 arm) no protected player passed over without a stated reason.\n`);
const fb = Object.values(s.failuresByCode as Record<string, { engine: string; code: string; kind: string; occurrences: number; runsAffected: number; runs: number; example: string }>);
out.push(`## Failures and target misses by type\n\n| Engine | Code | Kind | Occurrences | Runs affected | Example id |\n|---|---|---|---|---|---|\n${fb.map((x) => `| ${x.engine} | ${x.code} | ${x.kind} | ${x.occurrences} | ${x.runsAffected} of ${x.runs} | \`${x.example}\` |`).join('\n') || '| (none) | | | | | |'}\n\nAn id is \`code/seed/engine/n\`; \`npx tsx lab/run.ts --replay <seed> --engine <engine> --generator <generator>\` reproduces the run with its full event trace.\n`);

out.push(`## Fair rotation\n`);
out.push(table('By engine', [
  ['Players attending per session', 'attendanceMean', 1],
  ['Sets completed per session', 'setsPerSession', 1],
  ['Sets interrupted per session', 'interruptedPerSession', 2],
  ['Largest gap in sets started among full-window players (worst session)', 'startSpreadMax', 2],
  ['Same gap, mean of sessions', 'startSpreadMean', 2],
  ['Gap in court minutes among full-window players, mean (min)', 'courtMinuteSpreadMean', 1],
  ['Same gap, worst session (min)', 'courtMinuteSpreadMax', 1],
  ['Mean absolute time debt (min)', 'absTimeDebtMeanMin', 1],
  ['Largest absolute time debt (min)', 'absTimeDebtMaxMin', 1],
  ['Total waiting per player per session, mean (min)', 'waitTotalMeanMin', 1],
  ['Longest single wait in the run (min)', 'waitSpellMaxMin', 1],
  ['90th percentile single wait (min)', 'waitSpellP90Min', 1],
  ['Most sets in a row by one player', 'maxConsecutiveSets', 1],
  ['Court use, share of booked time', 'utilizationBooked', 1, true],
  ['Court use, share of usable time', 'utilizationUsable', 1, true],
  ['Free court while four waited and a set could start (court-min per session)', 'idleAvoidableMin', 1],
  ['Free court inside the last-start cutoff (court-min per session)', 'idleCutoffMin', 1],
  ['Protected players passed over without a reason (per run)', 'protectedBypass', 1],
], all));
out.push(`Usable time = booked time minus time a court was free with fewer than four assignable players, minus time a court was free inside the last ${38} minutes of the booking (the V2 cutoff, applied to both arms for comparison). This definition is a candidate; docs/08 names the target but does not define it.\n`);

out.push(`## Matchmaking as realized (no skill input)\n`);
out.push(table('By engine', [
  ['Winning pairs kept together in their next set (per run)', 'winnersKeptTogether', 2],
  ['Partnerships repeated within a session', 'repeatPartnerInSession', 1, true],
  ['Distinct partnerships / all partnerships (season)', 'distinctPartnerships', 1, true],
  ['Sets where three or four players came straight from the same previous set', 'sameGroupShare', 1, true],
  ['Most sets two players shared in one session (worst session)', 'maxSetsSharedByTwoPlayers', 1],
  ['Close sets (margin of two games or fewer)', 'closeShare', 1, true],
  ['Blowouts (6-0 or 6-1)', 'blowoutShare', 1, true],
  ['Mean margin (games)', 'meanMarginGames', 2],
  ['Hidden imbalance: mean distance of the true win chance from 50%', 'hiddenImbalance', 3],
  ['Suggestions from the fallback instead of the matchmaking engine (per run)', 'proposalsFallback', 1],
  ['Suggestions found by bounded search rather than exact search', 'proposalsApproximateShare', 1, true],
  ['Time to compute a suggestion, median (ms, this machine)', 'latencyMsP50', 2],
  ['Same, 95th percentile (ms)', 'latencyMsP95', 1],
  ['Same, slowest (ms)', 'latencyMsMax', 1],
], all));

out.push(`## Rating candidate in shadow (never shown, never used for scheduling)\n\nPredictions are frozen before each session from earlier sessions only. Lower log loss is better; a coin flip scores 0.693. Week 1 is always exactly even, so the comparison uses weeks 2 to ${man.config.weeks}.\n`);
out.push(table('By engine and generator', [
  ['Candidate log loss, weeks 2+', 'acrLogLossW2plus', 3],
  ['Score-aware Elo (frozen per session), weeks 2+', 'eloScoreFrozenLogLossW2plus', 3],
  ['Winner-only Elo (frozen per session), weeks 2+', 'eloWinFrozenLogLossW2plus', 3],
  ['Candidate Brier score, weeks 2+', 'acrBrierW2plus', 3],
  ['Rank agreement with hidden skill after week 1', 'spearmanW1', 2],
  ['after week 2', 'spearmanW2', 2],
  ['after week 3', 'spearmanW3', 2],
  ['after week 4', 'spearmanW4', 2],
  ['95% interval contains hidden skill, after week 1', 'coverageW1', 1, true],
  ['after week 4', 'coverageW4', 1, true],
  ['Largest rating change after the first session (rating starts at 1.00)', 'firstWeekMaxRatingMove', 2],
  ['Estimates of absent players that moved (per run)', 'absentPlayersMoved', 1],
  ['Rating rose after a losing week (player-weeks per run)', 'roseAfterLosingWeek', 1],
  ['Rating fell after a winning week (player-weeks per run)', 'fellAfterWinningWeek', 1],
], byGen));
out.push(`### Calibration of the candidate\n\n${Object.entries(s.calibration as Record<string, { from: number; to: number; sets: number; meanPredicted: number | null; observed: number | null }[]>).map(([k, bins]) => `**${k}**\n\n| Predicted chance of the favourite | Sets | Mean predicted | Favourite actually won |\n|---|---|---|---|\n${bins.map((b) => `| ${pct(b.from, 0)} to ${pct(b.to, 0)} | ${b.sets} | ${pct(b.meanPredicted)} | ${pct(b.observed)} |`).join('\n')}\n`).join('\n')}`);
out.push(`Hidden skill exists only in the simulator. These figures say how the candidate behaves on synthetic players; they do not show accuracy for real people.\n`);

out.push(`## Performance Index (experimental candidate, not a rule)\n\nPI = mean of (won - predicted chance) over a player's completed sets, with the frozen prediction above. A team-result residual; it feeds nothing.\n`);
out.push(table('By engine and generator', [
  ['Mean PI across players (0 = predictions unbiased)', 'piMean', 3],
  ['Spread of PI across players (standard deviation)', 'piSd', 3],
  ['Players flagged (PI beyond two standard errors), weeks 2+; about 5% expected if predictions were exact', 'piFlaggedShare', 1, true],
  ['Correlation of PI (weeks 2+) with how far the week-1 rating was below hidden skill', 'piCorrUnderRating', 2],
  ['Correlation of PI (weeks 2+) with hidden skill', 'piCorrHiddenSkill', 2],
  ['Correlation of week-1 PI (all predictions 50%) with hidden skill', 'piWeek1CorrHiddenSkill', 2],
], byGen));

out.push(`## Competition\n\n| Group | Sessions | Shared title | Champion's sets minus the median player's | Gap between most and fewest sets played in a session | Champion was the strongest by hidden skill |\n|---|---|---|---|---|---|\n${Object.entries(s.champions as Record<string, { sessions: number; sharedTitleShare: number; championSetsMinusMedianMean: number; setsPlayedGapMean: number; championIsStrongestByHiddenSkillShare: number }>).map(([k, c]) => `| ${k} | ${c.sessions} | ${pct(c.sharedTitleShare)} | ${f(c.championSetsMinusMedianMean)} | ${f(c.setsPlayedGapMean)} | ${pct(c.championIsStrongestByHiddenSkillShare)} |`).join('\n')}\n\nThe champion is the player with the most victories, as the rules say. The table reports unequal opportunity next to it; it does not propose a different champion.\n`);
out.push(table('Score corrections', [['Mis-keyed scores corrected by revision (per run)', 'corrections', 2], ['Sets counted (per run)', 'sets', 1]], all));
out.push(`### Score distribution\n\n| Group | ${['6-0', '6-1', '6-2', '6-3', '6-4', '7-5', '7-6'].join(' | ')} |\n|---|---|---|---|---|---|---|---|\n${Object.entries(s.scoreDistribution as Record<string, Record<string, number>>).map(([k, d]) => { const t = Object.values(d).reduce((a, b) => a + b, 0); return `| ${k} | ${['6-0', '6-1', '6-2', '6-3', '6-4', '7-5', '7-6'].map((x) => pct((d[x] ?? 0) / t)).join(' | ')} |`; }).join('\n')}\n`);
fs.writeFileSync(path.join(dir, 'REPORT.md'), out.join('\n'));
// A small sample of the raw register, so the committed folder shows what an entry looks like.
if (fs.existsSync(path.join(dir, 'failures.csv'))) {
  const lines = fs.readFileSync(path.join(dir, 'failures.csv'), 'utf8').trim().split('\n');
  const seen = new Map<string, number>();
  const keep = lines.slice(1).filter((l) => {
    const [id, , , , engine] = l.split(',');
    const k = `${id.split('/')[0]}|${engine}`;
    seen.set(k, (seen.get(k) ?? 0) + 1);
    return seen.get(k)! <= 3;
  });
  fs.writeFileSync(path.join(dir, 'failures-sample.csv'), [lines[0], ...keep].join('\n') + '\n');
}
console.log(`Wrote ${path.join(dir, 'REPORT.md')}`);
