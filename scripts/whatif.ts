// What-if for one session: how many sets does each player get for a given number of players and courts?
// Uses the real app engine with the personal app's simple time rules. Set lengths are an assumption
// (median 42 min, the pilot default), not measured at the venue.
//   npx tsx scripts/whatif.ts --players 11,12,13,14,15,16 --courts 3 --minutes 180 --runs 300
import { SessionEngine, defaultContext } from '../src/domain/engine';
import { runTrajectory, coinFlipOutcome, type PlanPlayer } from '../src/domain/runner';
import { mix, rng, mean as meanOrNull } from '../src/domain/rng';

const mean = (x: number[]) => meanOrNull(x) ?? 0;
import { DEFAULT_OPERATIONAL_RULES, SIMPLE_TIME_RULES, MINUTE, type DomainEvent } from '../src/domain/types';

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const PLAYERS = arg('players', '11,12,13,14,15,16').split(',').map(Number);
const COURTS = arg('courts', '3').split(',').map(Number);
const MIN = Number(arg('minutes', '180'));
const RUNS = Number(arg('runs', '300'));
const T0 = Date.UTC(2030, 0, 7, 3, 0);

console.log(`Session ${MIN} min, ${RUNS} simulated sessions per row, everyone on time, nobody resting.`);
console.log('players courts | sets finished | sets per player (fewest / average / most) | players with the fewest vs most differ by | cut off at the end');
for (const c of COURTS)
  for (const n of PLAYERS) {
    const done: number[] = [];
    const lo: number[] = [];
    const hi: number[] = [];
    const cut: number[] = [];
    for (let rep = 0; rep < RUNS; rep++) {
      const ids = Array.from({ length: n }, (_, i) => `p${String(i + 1).padStart(2, '0')}`);
      const ctx = defaultContext(Object.fromEntries(ids.map((id) => [id, id])));
      ctx.ruleVersions = [{ effectiveAt: 0, rules: { ...DEFAULT_OPERATIONAL_RULES, ...SIMPLE_TIME_RULES } }];
      const eng = SessionEngine.create('s', ctx, {});
      let seq = 0;
      const ap = (b: object, m: number) => eng.apply({ id: `e${seq}`, seq: ++seq, sessionId: 's', occurredAt: T0 + m * MINUTE, recordedAt: T0 + m * MINUTE, actor: 'sim', ...b } as DomainEvent);
      ap({ type: 'session.configured', scheduledStart: T0, scheduledEnd: T0 + MIN * MINUTE, boundaryPolicy: 'interrupt', boundaryPolicyConfirmed: true, demoAssumptions: false }, -10);
      for (let k = 1; k <= c; k++) ap({ type: 'court.windows_set', court: k, windows: [{ start: T0, end: T0 + MIN * MINUTE, status: 'confirmed', purpose: 'league' }] }, -10);
      ap({ type: 'session.activated' }, 0);
      const plan: PlanPlayer[] = ids.map((id) => ({ id, arrival: T0, departure: null }));
      const res = runTrajectory(eng, plan, { rng: rng(mix(7, rep, n, c)), endAt: T0 + MIN * MINUTE, restProbability: 0, restMinMinutes: 10, restMaxMinutes: 30, transitionMinutes: 3, durationMedian: 42, durationLogSd: 0.32, outcome: coinFlipOutcome, idPrefix: 'm-' });
      const per = ids.map((id) => res.perPlayer[id] ?? 0);
      done.push(res.rankedCompleted);
      lo.push(Math.min(...per));
      hi.push(Math.max(...per));
      cut.push(res.interrupted);
    }
    const f = (x: number[]) => mean(x).toFixed(1);
    console.log(`${String(n).padStart(4)}    ${c}     |     ${f(done).padStart(5)}     |        ${f(lo)} / ${((mean(done) * 4) / n).toFixed(1)} / ${f(hi)}                 |        ${(mean(hi) - mean(lo)).toFixed(1)} sets                         |  ${f(cut)}`);
  }
