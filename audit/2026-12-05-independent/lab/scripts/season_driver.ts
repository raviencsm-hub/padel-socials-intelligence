// Auditor's driver: runs lab seasons with settings the lab CLI does not expose (number of sessions, courts,
// late/early/rest rates, V2 last-start cutoff) by calling the unmodified lab/season.ts runSeason().
// Nothing in src/ or lab/ is edited; the exported RULES / DEFAULT_FRE_PARAMS objects are changed in this
// process's memory only, and only when a cutoff experiment asks for it.
//   npx tsx season_driver.ts '<json>'   json: {out, first, count, weeks, rosterSize, courts, sessionMinutes, lateRate, earlyRate, restRate, engines, generator, cutoff}
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_FRE_PARAMS } from '../../../../src/domain/v2/fre';
import type { Generator } from '../../../../lab/model';
import { DEFAULT_LAB, RULES, runSeason, type EngineArm } from '../../../../lab/season';

const a = JSON.parse(process.argv[2]);
const out = path.resolve(a.out);
fs.mkdirSync(path.join(out, 'traces'), { recursive: true });
if (a.cutoff !== undefined) {
  (DEFAULT_FRE_PARAMS as { initialCutoffMin: number }).initialCutoffMin = a.cutoff; // FRE ledger cutoff (src/domain/v2/fre.ts:43)
  (RULES.v2 as { startBufferMinutes: number }).startBufferMinutes = a.cutoff; // decider's blocking buffer
}
const rosterSize = a.rosterSize ?? 16;
const roster = Array.from({ length: rosterSize }, (_, i) => `L${String(i + 1).padStart(2, '0')}`);
const engines: EngineArm[] = a.engines ?? ['v2', 'legacy'];
const cfg = { ...DEFAULT_LAB, roster, weeks: a.weeks ?? 4, courts: a.courts ?? 3, sessionMinutes: a.sessionMinutes ?? 240, lateRate: a.lateRate ?? DEFAULT_LAB.lateRate, earlyRate: a.earlyRate ?? DEFAULT_LAB.earlyRate, restRate: a.restRate ?? DEFAULT_LAB.restRate };
const first = a.first ?? 2026120500000;
const count = a.count ?? 40;
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify({ what: 'Independent audit driver (season_driver.ts) calling lab/season.ts runSeason', args: a, config: { ...cfg, roster: `${rosterSize} aliases + N01, N02` }, rulesV2: RULES.v2, rulesLegacy: RULES.legacy, freCutoff: DEFAULT_FRE_PARAMS.initialCutoffMin, node: process.version }, null, 2));
const jsonl = fs.createWriteStream(path.join(out, 'runs.jsonl'));
const t0 = Date.now();
for (let i = 0; i < count; i++) {
  const seed = first + i;
  const generator: Generator = a.generator && a.generator !== 'mix' ? a.generator : i % 2 === 0 ? 'independent' : 'misspecified';
  for (const engine of engines) {
    const run = runSeason(seed, { ...cfg, engine, generator, keepEvents: true });
    fs.writeFileSync(path.join(out, 'traces', `${seed}-${engine}.json`), JSON.stringify({ seed, engine, generator, digest: run.result.digest, note: 'Synthetic. Aliases only.', sets: run.sets, sessions: run.events }));
    jsonl.write(JSON.stringify(run.result) + '\n');
  }
}
jsonl.end();
console.log(`${a.out}: ${count} seeds x ${engines.length} engines, ${cfg.weeks} sessions, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
