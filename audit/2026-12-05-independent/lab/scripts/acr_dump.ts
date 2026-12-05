// Auditor's extraction script. Reads MY recounted finalized sets (recount.py -> sets.csv), runs the rating
// candidate under test (src/domain/v2/acr.ts fit, unmodified) on the sets of earlier weeks only, and writes
// its frozen pre-match probability for every set plus the per-player estimates after each week and the
// generator's hidden skill (lab/model.ts buildWorld). Scoring is done elsewhere (acr_eval.py), not here.
//   npx tsx acr_dump.ts <recount-dir> <out-dir> [weeks=4] [rosterSize=16] ['{"sigmaMatch":0.45}']
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_ACR_CONFIG, fit, type AcrMatch } from '../../../../src/domain/v2/acr';
import { buildWorld, type Generator } from '../../../../lab/model';

const [recDir, outDir, weeksArg, rosterArg, cfgArg] = process.argv.slice(2);
const weeks = Number(weeksArg ?? 4);
const rosterSize = Number(rosterArg ?? 16);
const cfg = { ...DEFAULT_ACR_CONFIG, ...(cfgArg ? JSON.parse(cfgArg) : {}) };
fs.mkdirSync(outDir, { recursive: true });
const lines = fs.readFileSync(path.join(recDir, 'sets.csv'), 'utf8').trim().split('\n');
const head = lines[0].split(',');
const col = (r: string[], k: string) => r[head.indexOf(k)];
const runs = new Map<string, string[][]>();
for (const l of lines.slice(1)) {
  const r = l.split(',');
  if (col(r, 'final') !== '1') continue;
  const k = `${col(r, 'seed')}|${col(r, 'engine')}|${col(r, 'generator')}`;
  if (!runs.has(k)) runs.set(k, []);
  runs.get(k)!.push(r);
}
const pred: string[] = ['seed,engine,generator,week,match,pA,dMean,dVar,known,wonA,converged,covValid'];
const est: string[] = ['seed,engine,generator,afterWeek,player,archetype,x,rating,sigma,sets,status,hiddenSkill,hiddenDay,playedThisWeek'];
const roster = Array.from({ length: rosterSize }, (_, i) => `L${String(i + 1).padStart(2, '0')}`);
for (const [k, rows] of runs) {
  const [seed, engine, generator] = k.split('|');
  const world = buildWorld(Number(seed), generator as Generator, roster, weeks);
  const evidence: AcrMatch[] = [];
  for (let w = 0; w <= weeks; w++) {
    const r = fit(evidence, Math.min(w, weeks - 1), cfg);
    const ms = rows.filter((x) => Number(col(x, 'week')) === w + 1);
    if (w > 0) {
      const played = new Set(rows.filter((x) => Number(col(x, 'week')) === w).flatMap((x) => [col(x, 'a1'), col(x, 'a2'), col(x, 'b1'), col(x, 'b2')]));
      for (const p of Object.keys(r.players)) {
        const e = r.players[p];
        if (e.sets > 0) est.push([seed, engine, generator, w, p, world.traits[p].archetype, e.x, e.rating, e.sigma ?? '', e.sets, e.status, world.skill[w - 1][p], world.day[w - 1][p], played.has(p) ? 1 : 0].join(','));
      }
    }
    if (w === weeks) break;
    for (const x of ms) {
      const a: [string, string] = [col(x, 'a1'), col(x, 'a2')];
      const b: [string, string] = [col(x, 'b1'), col(x, 'b2')];
      const known = [...a, ...b].some((p) => p in r.players);
      const pA = known ? r.predictSetWin(a, b) : 0.5;
      const c = known ? r.contrast(a, b) : { mean: 0, variance: null };
      pred.push([seed, engine, generator, w + 1, col(x, 'match'), pA, c.mean, c.variance ?? '', known ? 1 : 0, Number(col(x, 'gamesA')) > Number(col(x, 'gamesB')) ? 1 : 0, r.converged ? 1 : 0, r.covarianceValid ? 1 : 0].join(','));
      evidence.push({ id: col(x, 'match'), week: w, teamA: a, teamB: b, gamesA: Number(col(x, 'gamesA')), gamesB: Number(col(x, 'gamesB')) });
    }
  }
}
fs.writeFileSync(path.join(outDir, 'acr_predictions.csv'), pred.join('\n') + '\n');
fs.writeFileSync(path.join(outDir, 'acr_estimates.csv'), est.join('\n') + '\n');
console.log(`${runs.size} runs, ${pred.length - 1} predictions, ${est.length - 1} player-week estimates -> ${outDir}`);
