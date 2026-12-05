import { FreSession, MIN } from '../../../src/domain/v2/fre';
import { propose, NO_SKILLS, NO_HISTORY } from '../../../src/domain/v2/ame';
import { APP_AME_PARAMS } from '../../../src/domain/v2/advisor';
const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${String(i + 1).padStart(2, '0')}`);
for (const [n, c] of [[20, 4], [24, 5], [30, 5]] as [number, number][]) {
  const seen = new Map<string, number>(); const ev: number[] = [];
  for (let i = 0; i < 15; i++) {
    const s = new FreSession({ seed: 'nd' }); for (let k = 1; k <= c; k++) s.addCourt(String(k), [[0, 600 * MIN]]); for (const p of ids(n)) { s.addPlayer(p); s.checkIn(p, 0); }
    const p = propose(s, 0, NO_SKILLS, NO_HISTORY, APP_AME_PARAMS); const key = JSON.stringify(p.assignments.map((x) => [x.team_a, x.team_b])); seen.set(key, (seen.get(key) ?? 0) + 1); ev.push(p.evaluated);
  }
  console.log(`${n} players/${c} courts, opening, identical input x15, app limits (300 ms wall clock): ${seen.size} distinct proposals (counts ${[...seen.values()].join(',')}); evaluated ${Math.min(...ev)}..${Math.max(...ev)}`);
}
