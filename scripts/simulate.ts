// Seeded stress simulations against the ACTUAL application engine (decider +
// recommender + reducer). Synthetic latent skill drives outcomes only; the
// matchmaker never sees it. Every season asserts hard invariants.
//
//   npm run sim          quick deterministic suite (CI-sized)
//   npm run sim:full     reference-scale suite (500 seasons per scenario)
//   flags: --runs N --seed S --only ID1,ID2 --out dir

import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { SessionEngine, defaultContext, type LedgerEntry } from '../src/domain/engine';
import { runTrajectory, scoreFromWinner, assertNoOverlap, type PlanPlayer } from '../src/domain/runner';
import { computeMetrics } from '../src/domain/metrics';
import { mix, normal, rng, mean, quantile } from '../src/domain/rng';
import { DEFAULT_OPERATIONAL_RULES, MINUTE, type CourtWindow, type DomainEvent, type Teams } from '../src/domain/types';
import type { SeasonReplay } from '../src/domain/replay';

const argv = process.argv.slice(2);
const arg = (k: string) => {
  const i = argv.indexOf(`--${k}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const FULL = argv.includes('--full');
const RUNS = Number(arg('runs') ?? (FULL ? 500 : 12));
const SEED = Number(arg('seed') ?? 20261110);
const OUT = path.resolve(arg('out') ?? 'sim-results');

interface Scenario {
  id: string;
  n: number;
  c: number;
  ideal?: boolean;
  late?: number;
  lateMax?: number;
  rest?: number;
  early?: number;
  coach?: boolean;
  buffer?: number;
  windows?: [number, number][][];
  mixed?: boolean;
  loss?: boolean;
  long?: boolean;
  hold?: number;
}
const S: Scenario[] = [];
const add = (id: string, n: number, c: number, x: Partial<Scenario> = {}) => S.push({ id, n, c, ...x });
for (const n of [12, 15, 20, 25, 30]) for (const c of [3, 4, 5]) add(`N${n}_C${c}`, n, c, { ideal: true });
for (const n of [20, 25]) for (const c of [3, 4, 5]) add(`LIVE_N${n}_C${c}`, n, c);
add('LIVE_N20_C5_COACH', 20, 5, { coach: true });
add('MIXED_COURTS', 25, 3, { mixed: true });
add('BOOKING_WINDOWS', 25, 5, { windows: [[[0, 240]], [[0, 240]], [[0, 240]], [[60, 180]], [[0, 120], [180, 240]]] });
add('SURPRISE_LOSS', 25, 5, { loss: true });
add('LATE_CLUSTER', 25, 4, { late: 0.65, lateMax: 90 });
add('HIGH_REST', 25, 4, { rest: 0.55 });
add('LONG_SETS', 25, 4, { long: true });
add('BUFFER45', 25, 4, { buffer: 45 });
add('BUFFER75', 25, 4, { buffer: 75 });
add('FLEX_HOLD8', 25, 4, { hold: 8 });
add('FLEX_HOLD8_N12_C3', 12, 3, { hold: 8, ideal: true });
const only = arg('only')?.split(',');
const scenarios = only ? S.filter((s) => only.includes(s.id)) : S;

const T0 = Date.UTC(2030, 0, 7, 2, 0);
const at = (w: number, m: number) => T0 + w * 7 * 24 * 60 * MINUTE + m * MINUTE;

function season(sc: Scenario, rep: number) {
  const N = sc.mixed ? 30 : sc.n;
  const ids = Array.from({ length: N }, (_, i) => `p${String(i + 1).padStart(2, '0')}`);
  const skill = Object.fromEntries(ids.map((id) => [id, normal(rng(mix(SEED, rep, 'player', id)))])); // synthetic, outcomes only
  const attendP = Object.fromEntries(ids.map((id) => [id, 0.6 + 0.35 * rng(mix(SEED, rep, 'att', id))()]));
  const ctx = defaultContext(Object.fromEntries(ids.map((id) => [id, id])));
  const rules = { ...DEFAULT_OPERATIONAL_RULES, startBufferMinutes: sc.buffer ?? 65, holdingMinutes: sc.hold ?? 0 };
  ctx.ruleVersions = [{ effectiveAt: 0, rules }];
  const ledger: Record<string, LedgerEntry> = {};
  const engines: Record<string, SessionEngine> = {};
  const order: string[] = [];
  let starts = 0;
  let same = 0;
  for (let w = 0; w < 4; w++) {
    const sid = `w${w}`;
    const r = rng(mix(SEED, rep, 'plans', w));
    const target = sc.mixed ? [15, 20, 25, 18][w] : sc.n;
    const attended = ids.map((id) => ({ id, key: r() ** (1 / attendP[id]) })).sort((a, b) => b.key - a.key).slice(0, target).map((x) => x.id);
    const late = sc.late ?? 0.2;
    const early = sc.early ?? 0.1;
    const plan: PlanPlayer[] = attended.map((id) => {
      const q = rng(mix(SEED, rep, 'availability', w, id));
      const isLate = !sc.ideal && q() < late;
      const arrival = isLate ? 10 + (sc.lateMax ?? 45) * q() : 0;
      const leave = !sc.ideal && q() < early ? 240 - (15 + 30 * q()) : null;
      return { id, arrival: at(w, arrival), departure: leave === null ? null : at(w, leave) };
    });
    const courts = sc.mixed ? [3, 4, 5, 3][w] : sc.c;
    const wins: [number, number][][] = sc.windows ?? Array.from({ length: courts }, () => [[0, 240]]);
    const eng = SessionEngine.create(sid, ctx, ledger);
    let seq = 0;
    const ap = (b: object, m: number) => eng.apply({ id: `${sid}s${seq}`, seq: ++seq, sessionId: sid, occurredAt: at(w, m), recordedAt: at(w, m), actor: 'sim', ...b } as DomainEvent);
    ap({ type: 'session.configured', scheduledStart: at(w, 0), scheduledEnd: at(w, 240), boundaryPolicy: 'interrupt', boundaryPolicyConfirmed: true, demoAssumptions: false }, -10);
    wins.forEach((ws, ci) => ws.length && ap({ type: 'court.windows_set', court: ci + 1, windows: ws.map(([a, b]): CourtWindow => ({ start: at(w, a), end: at(w, b), status: 'confirmed', purpose: 'league' })) }, -10));
    if (sc.coach) {
      ap({ type: 'session.coaching_set', enabled: true }, -10);
      ap({ type: 'coach.availability_set', available: true, from: null, until: null }, -10);
      for (const id of attended) ap({ type: 'coach.consent_set', playerId: id, consent: true, source: 'sim' }, -10);
    }
    ap({ type: 'session.activated' }, 0);
    const res = runTrajectory(eng, plan, {
      rng: rng(mix(SEED, rep, w, 'trajectory')),
      endAt: at(w, 240),
      restProbability: sc.ideal ? 0 : (sc.rest ?? 0.15),
      restMinMinutes: 10,
      restMaxMinutes: 30,
      transitionMinutes: 0,
      durationMedian: sc.long ? 42 * 1.3 : 42,
      durationLogSd: sc.long ? 0.55 : 0.32,
      outcome: (teams: Teams, rr) => {
        const s = (t: string[]) => t.reduce((x, id) => x + skill[id], 0);
        return scoreFromWinner(rr() < 1 / (1 + Math.exp(-(s(teams[0]) - s(teams[1])) / 1.5)) ? 0 : 1, rr);
      },
      surpriseLoss: sc.loss ? { at: at(w, 80 + r() * 60), courts: [4, 5] } : null,
      assertInvariants: true,
      idPrefix: `${sid}-`,
    });
    starts += res.starts;
    same += res.sameBandStarts;
    // hard invariants per session
    assertNoOverlap(eng);
    assert.equal(eng.state.status, 'closed');
    for (const p of Object.values(eng.state.players)) {
      const attendedMin = p.intervals.reduce((s, iv) => s + (iv.end! - iv.start) / MINUTE, 0);
      const sum = p.readyWait + p.reservedWait + p.rankedPlay + p.coachPlay + p.partialPlay + p.rest;
      assert(Math.abs(attendedMin - sum) < 1e-6, `time reconciliation ${p.id}`);
    }
    for (const l of Object.values(ledger)) assert.equal(l.provisional, 0, 'no dangling provisional debits');
    // no overlapping physical occupancy per court / player / coach
    const segs = Object.values(eng.state.matches).filter((m) => m.startedAt !== null);
    for (let i = 0; i < segs.length; i++)
      for (let j = i + 1; j < segs.length; j++) {
        const a = segs[i];
        const b = segs[j];
        const overlap = a.startedAt! < b.endedAt! && b.startedAt! < a.endedAt!;
        if (!overlap) continue;
        assert(!a.players.some((p) => b.players.includes(p)), 'player overlap');
        assert(!(a.kind === 'coach' && b.kind === 'coach'), 'coach overlap');
        for (const sa of a.segments) for (const sb of b.segments) if (sa.court === sb.court) assert(!(sa.start < sb.end! && sb.start < sa.end!), 'court overlap');
      }
    engines[sid] = eng;
    order.push(sid);
  }
  const replay: SeasonReplay = { ledger, engines, order };
  const m = computeMetrics(ctx, replay);
  assert(m.totals.reconciles, 'wins = 2 x validated, appearances = 4 x validated');
  const attempts = Object.values(engines).reduce((s, e) => s + Object.values(e.state.matches).filter((x) => x.startedAt !== null).length, 0);
  return {
    ranked: m.totals.rankedCompleted,
    interruptedRate: m.totals.interrupted / Math.max(1, attempts),
    coachSets: m.totals.coachSets,
    sameResult: starts ? same / starts : 0,
    repeatPartner: m.repeatPartnerRate ?? 0,
    dailyGap: mean(m.sessions.map((s) => s.cohortGap).filter((x): x is number => x !== null)),
    waitP90: m.waitP90 ?? 0,
    gini: m.giniPerEligibleHour,
  };
}

const refPath = 'docs/mmc/evidence/scenario_summary.json';
const ref: { scenario: string; metric: string; mean: number }[] = fs.existsSync(refPath) ? JSON.parse(fs.readFileSync(refPath, 'utf8')) : [];
const refOf = (id: string, metric: string) => ref.find((r) => r.scenario === id && r.metric === metric)?.mean ?? null;

fs.mkdirSync(OUT, { recursive: true });
const t0 = performance.now();
const rows: Record<string, unknown>[] = [];
console.log(`Simulating ${scenarios.length} scenarios x ${RUNS} seasons (seed ${SEED}) on the application engine${FULL ? ' [FULL]' : ''}`);
console.log('scenario                 ranked  ref.ranked  interr%  sameRes%  repeat%  dayGap  waitP90  coach');
for (const sc of scenarios) {
  const res = Array.from({ length: RUNS }, (_, rep) => season(sc, rep));
  const avg = (k: keyof (typeof res)[number]) => mean(res.map((r) => r[k] as number).filter(Number.isFinite));
  const row = {
    scenario: sc.id,
    runs: RUNS,
    ranked: avg('ranked'),
    rankedP05: quantile(res.map((r) => r.ranked), 0.05),
    rankedP95: quantile(res.map((r) => r.ranked), 0.95),
    referenceRanked: refOf(sc.id.replace('_COACH', ''), 'ranked'),
    interruptedRate: avg('interruptedRate'),
    sameResult: avg('sameResult'),
    repeatPartner: avg('repeatPartner'),
    dailyGap: avg('dailyGap'),
    waitP90: avg('waitP90'),
    coachSets: avg('coachSets'),
  };
  rows.push(row);
  const f = (x: number | null, d = 1) => (x === null || x === undefined ? '—' : x.toFixed(d));
  console.log(
    `${sc.id.padEnd(24)} ${f(row.ranked).padStart(6)}  ${f(row.referenceRanked).padStart(10)}  ${f(row.interruptedRate! * 100).padStart(7)}  ${f(row.sameResult! * 100).padStart(8)}  ${f(row.repeatPartner! * 100).padStart(7)}  ${f(row.dailyGap, 2).padStart(6)}  ${f(row.waitP90).padStart(7)}  ${f(row.coachSets).padStart(5)}`,
  );
}
const seconds = (performance.now() - t0) / 1000;
fs.writeFileSync(path.join(OUT, `summary${FULL ? '-full' : ''}.json`), JSON.stringify({ seed: SEED, runs: RUNS, seconds, engine: 'application domain engine', allInvariantsPassed: true, rows }, null, 2));
console.log(`All invariants passed (overlap, reconciliation, debits, time buckets). ${seconds.toFixed(1)} s. Wrote ${OUT}`);
console.log('Reference values come from a different scheduler policy mix (mostly strict order, automatic standby coaching); they are comparisons, not targets.');
