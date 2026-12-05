// Task 3: Fair Rotation (FRE) and Matchmaking (AME) probes, incl. brute-force oracle.
import { FreSession, MIN, cmpTier, DEFAULT_FRE_PARAMS, conservativeDurationMin } from '../../../src/domain/v2/fre';
import { propose, fallback, matchQuality, DEFAULT_AME_PARAMS, NO_SKILLS, NO_HISTORY, type History, type Proposal } from '../../../src/domain/v2/ame';
import { APP_AME_PARAMS } from '../../../src/domain/v2/advisor';
import { Rng } from '../../../src/domain/v2/det';

const out: string[] = [];
const log = (s: string) => out.push(s);
const P = (n: number) => Array.from({ length: n }, (_, i) => `p${String(i + 1).padStart(2, '0')}`);
const mk = (n: number, courts: number, seed = 'S', end = 240) => { const s = new FreSession({ seed }); for (let c = 1; c <= courts; c++) s.addCourt(String(c), [[0, end * MIN]]); for (const p of P(n)) { s.addPlayer(p); s.checkIn(p, 0); } return s; };
const fixedClock = () => 0;
let mid = 0;
const playSet = (s: FreSession, court: string, four: string[], t0: number, t1: number, winners: string[] | null, completed = true) => { const id = `m${++mid}`; s.confirm(id, court, four, t0 * MIN, [[four[0], four[1]], [four[2], four[3]]]); s.start([id], t0 * MIN); s.finish(id, t1 * MIN, completed, winners); return id; };

// ---------------------------------------------------------------- F1 determinism and seeded ties
{
  const a = mk(9, 1, 'seedA'); const b = mk(9, 1, 'seedA'); const c = mk(9, 1, 'seedB');
  log(`F1 equal waits, opening: order seedA   = ${a.priorityOrder(0).join(' ')}`);
  log(`F1                       order seedA(2)= ${b.priorityOrder(0).join(' ')}  identical=${a.priorityOrder(0).join() === b.priorityOrder(0).join()}`);
  log(`F1                       order seedB   = ${c.priorityOrder(0).join(' ')}`);
  const p1 = propose(a, 0, NO_SKILLS, NO_HISTORY, DEFAULT_AME_PARAMS, null, fixedClock); const p2 = propose(b, 0, NO_SKILLS, NO_HISTORY, DEFAULT_AME_PARAMS, null, fixedClock);
  log(`F1 propose twice identical=${JSON.stringify(p1.assignments) === JSON.stringify(p2.assignments)}  teams ${p1.assignments.map((x) => x.team_a.join('+') + ' v ' + x.team_b.join('+'))} exact=${p1.exact} evaluated=${p1.evaluated} pool=${p1.boundary_tier_pool.length} mandatory=${p1.mandatory.length}`);
  // pairing tie: with neutral skills and no history all three pairings have equal Q. Which is chosen across seeds?
  const seen = new Map<string, number>();
  for (let i = 0; i < 200; i++) { const s = mk(4, 1, `seed${i}`); const pr = propose(s, 0, NO_SKILLS, NO_HISTORY, DEFAULT_AME_PARAMS, null, fixedClock); const k = pr.assignments[0].team_a.join('+') + ' v ' + pr.assignments[0].team_b.join('+'); seen.set(k, (seen.get(k) ?? 0) + 1); }
  log(`F1b first pairing of 4 identical players over 200 different session seeds: ${JSON.stringify([...seen])}`);
  const seenQ = new Map<string, number>();
  for (let i = 0; i < 200; i++) { const s = mk(8, 1, `seed${i}`); const pr = propose(s, 0, NO_SKILLS, NO_HISTORY, DEFAULT_AME_PARAMS, null, fixedClock); const four = [...pr.assignments[0].team_a, ...pr.assignments[0].team_b].sort(); const pair = pr.assignments[0].team_a.join('+') === four.slice(0, 2).join('+') ? 'lowest two ids partner' : 'other'; seenQ.set(pair, (seenQ.get(pair) ?? 0) + 1); }
  log(`F1c 8 identical players, 1 court, 200 seeds: quartet varies by seed, pairing inside quartet: ${JSON.stringify([...seenQ])}`);
}
// ---------------------------------------------------------------- F2 exactly 4/5/7/9 players, two courts free
for (const n of [3, 4, 5, 7, 8, 9]) {
  const s = mk(n, 2);
  const pr = propose(s, 0, NO_SKILLS, NO_HISTORY, DEFAULT_AME_PARAMS, null, fixedClock);
  log(`F2 ${n} players, 2 courts free at once: ${pr.assignments.length} match(es) on courts [${pr.assignments.map((a) => a.court)}], exact=${pr.exact}, waiting_reason=${pr.waiting_reason}, left out=${n - 4 * pr.assignments.length}`);
}
// ---------------------------------------------------------------- F3 late arrival / return from rest / just won
{
  const s = mk(8, 1);
  playSet(s, '1', ['p01', 'p02', 'p03', 'p04'], 0, 30, ['p01', 'p02']);
  s.addPlayer('late'); s.checkIn('late', 30 * MIN);
  const o = s.priorityOrder(30 * MIN);
  log(`F3 after set 1 (p01-p04 played, p05-p08 waited 30 min, 'late' arrives at 30): order ${o.join(' ')}`);
  for (const q of ['p05', 'late', 'p01']) log(`     tier ${q}: [${s.fairnessTier(q, 30 * MIN).join(', ')}]  (prot,skips,protWait,protSince,noStart,matchDebtB,timeDebtB,waitB,-consec,incomplete,open1,open2)`);
  const pr = propose(s, 30 * MIN, NO_SKILLS, NO_HISTORY, DEFAULT_AME_PARAMS, null, fixedClock);
  log(`     proposal: ${pr.assignments.map((a) => [...a.team_a, ...a.team_b].join(','))} mandatory=${pr.mandatory} pool=${pr.boundary_tier_pool}`);
  log(`     => the late arrival (0 min waited) is in the SAME 'no start yet' tier as four players who waited 30 min, separated only by match-debt bucket: p05 debt=${s.players.get('p05')!.eStarts.toString()} vs late=${s.players.get('late')!.eStarts.toString()}`);
}
{
  // 9 players 1 court: p09 waits; second set; a late arrival then outranks a once-skipped waiting player?
  const s = mk(9, 1);
  const pr0 = propose(s, 0, NO_SKILLS, NO_HISTORY, DEFAULT_AME_PARAMS, null, fixedClock);
  const g0 = [...pr0.assignments[0].team_a, ...pr0.assignments[0].team_b];
  playSet(s, '1', g0, 0, 30, [g0[0], g0[1]]);
  const pr1 = propose(s, 30 * MIN, NO_SKILLS, NO_HISTORY, DEFAULT_AME_PARAMS, null, fixedClock);
  const g1 = [...pr1.assignments[0].team_a, ...pr1.assignments[0].team_b];
  const left = P(9).filter((q) => !g0.includes(q) && !g1.includes(q));
  log(`F3b 9 players/1 court: set1 ${g0}; set2 ${g1}; never-played after two dispatches: ${left} (skips ${left.map((q) => s.players.get(q)!.skips)})`);
  playSet(s, '1', g1, 30, 60, [g1[0], g1[1]]);
  s.addPlayer('late'); s.checkIn('late', 60 * MIN);
  const o = s.priorityOrder(60 * MIN);
  log(`     at 60: order ${o.join(' ')} ; protected: ${o.filter((q) => s.isProtected(s.players.get(q)!))}`);
}
{
  const s = mk(6, 1);
  playSet(s, '1', ['p01', 'p02', 'p03', 'p04'], 0, 30, ['p01', 'p02']);
  s.rest('p05', 30 * MIN); // p05 waited 30 min, never played, rests 10 min
  playSet(s, '1', ['p06', 'p01', 'p02', 'p03'], 30, 60, ['p06', 'p01']);
  s.returnFromRest('p05', 40 * MIN > (s.clock ?? 0) ? 40 * MIN : 60 * MIN);
  const t = 60 * MIN;
  log(`F4 return from rest: p05 waited 30, rested, returned at 60: tier [${s.fairnessTier('p05', t).join(', ')}] wait=${s.waitMs(s.players.get('p05')!, t) / MIN} eStarts=${s.players.get('p05')!.eStarts.toString()} eTime=${s.players.get('p05')!.eTime.toString()} order ${s.priorityOrder(t).join(' ')}`);
}
// ---------------------------------------------------------------- F5 cutoff boundary
{
  for (const [label, t] of [['38:00.000 left', (240 - 38) * MIN], ['37:59.999 left', (240 - 38) * MIN + 1], ['38:00.001 left', (240 - 38) * MIN - 1]] as [string, number][]) {
    const s = mk(4, 1); s.advance(t);
    log(`F5 cutoff ${label}: startable=${JSON.stringify(s.startableCourts(t))} idle=${s.idleReason('1', t)}`);
  }
  const s = new FreSession({ seed: 'x' }); s.addCourt('1', [[0, 120 * MIN], [120 * MIN, 240 * MIN]]); for (const p of P(4)) { s.addPlayer(p); s.checkIn(p, 0); }
  log(`F5b booking entered as two back-to-back windows 0-120 and 120-240: at minute 90 startable=${JSON.stringify(s.startableCourts(90 * MIN))} reason=${s.idleReason('1', 90 * MIN)}`);
  const d = mk(4, 1); d.setPlannedDeparture('p01', 100 * MIN, 0);
  log(`F5c planned departure at 100: assignable at 62.0 -> ${d.assignable(62 * MIN).includes('p01')}, at 62.001 -> ${d.assignable(62 * MIN + 60).includes('p01')}`);
  log(`F5d conservative duration: 29 samples of 50 min -> ${conservativeDurationMin(Array(29).fill(50))}; 30 samples of 50 -> ${conservativeDurationMin(Array(30).fill(50))}  (FreSession fixes cutoff at construction: ${new FreSession().cutoffMs / MIN} min)`);
}
// ---------------------------------------------------------------- F6 simultaneous starts & bypass counting
{
  const a = mk(9, 2); a.confirm('a1', '1', P(9).slice(0, 4), 0); a.confirm('a2', '2', P(9).slice(4, 8), 0); a.start(['a1', 'a2'], 0);
  const b = mk(9, 2); b.confirm('a1', '1', P(9).slice(0, 4), 0); b.confirm('a2', '2', P(9).slice(4, 8), 0); b.start(['a1'], 0); b.start(['a2'], 0);
  log(`F6 9 players, 2 courts start at the same instant. One batch call: p09 skips=${a.players.get('p09')!.skips} protected=${a.isProtected(a.players.get('p09')!)} dispatches=${a.dispatches} eStarts=${a.players.get('p09')!.eStarts.toString()}`);
  log(`F6 same instant, but applied one match at a time (how SessionEngine.mirror applies match.started): p09 skips=${b.players.get('p09')!.skips} protected=${b.isProtected(b.players.get('p09')!)} dispatches=${b.dispatches} eStarts=${b.players.get('p09')!.eStarts.toString()}`);
}
// ---------------------------------------------------------------- F7 grace expiry
{
  const s = mk(4, 1); s.confirm('g', '1', P(4), 0);
  log(`F7 grace 2 min: expire at 1:59.999 -> ${JSON.stringify(s.clone().expireGrace(2 * MIN - 1))}; at 2:00.000 -> ${JSON.stringify(s.clone().expireGrace(2 * MIN))}`);
  const e = s.clone(); e.expireGrace(2 * MIN);
  log(`     after expiry: statuses ${P(4).map((q) => e.players.get(q)!.status)} starts ${P(4).map((q) => e.players.get(q)!.starts)} eStarts ${e.players.get('p01')!.eStarts.toString()} wait(min) ${e.waitMs(e.players.get('p01')!, 2 * MIN) / MIN} dispatches ${e.dispatches}`);
}
// ---------------------------------------------------------------- F8 court lost
{
  const s = mk(8, 2); s.confirm('c1', '1', P(8).slice(0, 4), 0); s.confirm('c2', '2', P(8).slice(4, 8), 0); s.start(['c1'], 0);
  s.blockCourt('2', 1 * MIN, 'flooded');
  log(`F8 court 2 lost while reserved: match state ${s.matches.get('c2')!.state}; players back to ${P(8).slice(4, 8).map((q) => s.players.get(q)!.status)}; starts ${s.players.get('p05')!.starts}; startable ${JSON.stringify(s.startableCourts(1 * MIN))}`);
  s.advance(31 * MIN);
  log(`     30 min later with 1 court for 8: p05 eTime=${s.players.get('p05')!.eTime.toString()} (should be 0.5/min*30 + first minute) ; p05 tier [${s.fairnessTier('p05', 31 * MIN).join(', ')}]`);
}
// ---------------------------------------------------------------- A1 winners split / continuation
{
  const s = mk(8, 1);
  playSet(s, '1', ['p01', 'p02', 'p03', 'p04'], 0, 30, ['p01', 'p02']);
  playSet(s, '1', ['p05', 'p06', 'p07', 'p08'], 30, 60, ['p05', 'p06']);
  // now p01..p04 waited 30; all have 1 start. Next: p01-p04 again (higher wait). p01+p02 last won together.
  const pr = propose(s, 60 * MIN, NO_SKILLS, NO_HISTORY, DEFAULT_AME_PARAMS, null, fixedClock);
  log(`A1 winners split (same four return): ${pr.assignments.map((a) => a.team_a.join('+') + ' v ' + a.team_b.join('+'))} objective=${JSON.stringify(pr.objective.slice(0, 4))} relaxations=${JSON.stringify(pr.relaxations)}`);
  const fb = fallback(s, 60 * MIN);
  log(`A1 fallback: ${fb.assignments.map((a) => a.team_a.join('+') + ' v ' + a.team_b.join('+'))} approx='${fb.approximate_reason}' relax=${JSON.stringify(fb.relaxations)}`);
}
{
  // winner continuation at equal fairness, and its dependence on the exact timestamp
  const s = mk(4, 1, 'K');
  playSet(s, '1', ['p01', 'p02', 'p03', 'p04'], 0, 30, ['p01', 'p02']);
  for (const q of ['p05', 'p06']) { s.addPlayer(q); }
  const at = (t: number) => { const pr = propose(s, t, NO_SKILLS, NO_HISTORY, DEFAULT_AME_PARAMS, null, fixedClock); return `selected ${pr.assignments.map((a) => [...a.team_a, ...a.team_b].sort().join(','))} objective[-winRepeat,continuation,-loseRepeat,Q]=${JSON.stringify(pr.objective.slice(0, 4))} pool=${pr.boundary_tier_pool}`; };
  log(`A2 4 players only, set just finished: at release instant: ${at(30 * MIN)}`);
  log(`A2                                     1 ms later:        ${at(30 * MIN + 1)}`);
}
{
  // 6 players, 1 court. p05,p06 waited. winners p01,p02 vs losers p03,p04 -- all four have same tier? who gets the 2 remaining places
  let cont0 = 0, cont1 = 0, n = 0;
  for (let i = 0; i < 100; i++) {
    const s = mk(6, 1, `c${i}`);
    playSet(s, '1', ['p01', 'p02', 'p03', 'p04'], 0, 30, ['p01', 'p02']);
    const sel = (t: number) => { const pr = propose(s, t, NO_SKILLS, NO_HISTORY, DEFAULT_AME_PARAMS, null, fixedClock); return [...pr.assignments[0].team_a, ...pr.assignments[0].team_b]; };
    const a = sel(30 * MIN), b = sel(30 * MIN + 1000);
    if (!a.includes('p05') || !a.includes('p06') || !b.includes('p05') || !b.includes('p06')) log(`A3 !!! waiting players bypassed seed c${i}: ${a} / ${b}`);
    cont0 += a.filter((q) => q === 'p01' || q === 'p02').length; cont1 += b.filter((q) => q === 'p01' || q === 'p02').length; n++;
  }
  log(`A3 6 players/1 court after set 1, 100 seeds: waiting p05,p06 always selected; the 2 other places go to winners ${cont0}/${2 * n} when proposed at the release instant, ${cont1}/${2 * n} when proposed 1 s later (winner continuation only fires at the exact release millisecond)`);
}
// ---------------------------------------------------------------- A4 brute-force oracle on random small states
type Tier = number[];
function oracle(s0: FreSession, t: number, hist: History) {
  const s = s0.clone(); s.advance(t);
  const courts = s.startableCourts(t); const players = s.assignable(t);
  const k = Math.min(courts.length, Math.floor(players.length / 4));
  if (!k) return null;
  const tier: Record<string, Tier> = {}; for (const q of players) tier[q] = s.fairnessTier(q, t);
  const rep = (a: string, b: string, won: boolean) => { const pa = s.players.get(a)!, pb = s.players.get(b)!; return pa.lastRankedPartner === b && pb.lastRankedPartner === a && pa.lastRankedWon === won && pb.lastRankedWon === won; };
  const jr = (q: string) => s.players.get(q)!.releasedAt === t && s.players.get(q)!.lastRankedWon === true;
  let best: { key: any[]; desc: string } | null = null; let count = 0;
  const cmpKey = (a: any[], b: any[]) => { // [tiersDesc (array of tiers), -wr, cont, -lr, Q]
    for (let i = 0; i < a[0].length; i++) { const c = cmpTier(a[0][i], b[0][i]); if (c) return c; }
    for (let i = 1; i < 4; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
    if (Math.abs(a[4] - b[4]) > 1e-9) return a[4] < b[4] ? -1 : 1;
    return 0;
  };
  const rec = (rem: string[], groups: string[][][], left: number) => {
    if (left === 0) {
      count++;
      const sel = groups.flat(2);
      const tiers = sel.map((q) => tier[q]).sort((a, b) => cmpTier(b, a));
      let wr = 0, lr = 0, Q = 0, cont = 0;
      for (const [ta, tb] of groups) { wr += +rep(ta[0], ta[1], true) + +rep(tb[0], tb[1], true); lr += +rep(ta[0], ta[1], false) + +rep(tb[0], tb[1], false); Q += matchQuality(ta, tb, NO_SKILLS, hist)!.Q; }
      for (const q of sel) if (jr(q)) cont++;
      const key = [tiers, -wr, cont, -lr, Q];
      if (!best || cmpKey(key, best.key) > 0) best = { key, desc: groups.map(([a, b]) => a.join('+') + ' v ' + b.join('+')).join(' | ') };
      return;
    }
    // choose the lowest remaining id's quartet? No: any subset allowed, so iterate first member over all positions
    for (let i = 0; i < rem.length; i++) for (let j = i + 1; j < rem.length; j++) for (let m = j + 1; m < rem.length; m++) for (let n = m + 1; n < rem.length; n++) {
      if (groups.length && rem[i] < groups[groups.length - 1][0][0]) continue; // canonical order of groups by smallest member
      const f = [rem[i], rem[j], rem[m], rem[n]]; const rest = rem.filter((q) => !f.includes(q));
      for (const [[a, b], [c, d]] of [[[0, 1], [2, 3]], [[0, 2], [1, 3]], [[0, 3], [1, 2]]]) rec(rest, [...groups, [[f[a], f[b]], [f[c], f[d]]]], left - 1);
    }
  };
  rec(players, [], k);
  return { best: best!, count, k };
}
function randomState(seed: number, n: number, courts: number) {
  const r = new Rng(seed); const u = () => r.nextU32() / 4294967296;
  const s = new FreSession({ seed: `rs${seed}` }); for (let c = 1; c <= courts; c++) s.addCourt(String(c), [[0, 600 * MIN]]);
  const ps = P(n); const arr = ps.map((p) => ({ p, at: u() < 0.25 ? Math.floor(u() * 20) * MIN : 0 })).sort((a, b) => a.at - b.at || (a.p < b.p ? -1 : 1)); for (const { p, at } of arr) { s.addPlayer(p); s.checkIn(p, at); }
  const hist: History = { partners: {}, opponents: {}, sidePref: {} };
  const playing: { id: string; end: number; four: string[] }[] = []; let t = 20 * MIN; const startTimes: { t: number; four: string[] }[] = [];
  const steps = 2 + r.below(7);
  for (let step = 0; step < steps; step++) {
    // start on any free court with a random feasible quartet (not necessarily fair: creates skips/protection)
    for (const c of s.startableCourts(t)) {
      const av = s.assignable(t); if (av.length < 4) break;
      const four = u() < 0.6 ? s.priorityOrder(t).slice(0, 4) : r.sample(av, 4);
      r.shuffle(four);
      const id = `x${seed}_${step}_${c}`; s.confirm(id, c, four, t, [[four[0], four[1]], [four[2], four[3]]]); s.start([id], t);
      playing.push({ id, end: t + (20 + r.below(25)) * MIN, four }); startTimes.push({ t, four });
    }
    if (!playing.length) break;
    playing.sort((a, b) => a.end - b.end);
    const m = playing.shift()!; t = Math.max(t, m.end);
    const done = u() < 0.9; const w = u() < 0.5 ? [m.four[0], m.four[1]] : [m.four[2], m.four[3]];
    s.finish(m.id, t, done, done ? w : null);
    if (u() < 0.2) { const w2 = s.assignable(t); if (w2.length > 4) s.rest(w2[r.below(w2.length)], t); }
    if (u() < 0.2) { const rs = [...s.players.values()].filter((p) => p.status === 'resting'); if (rs.length) s.returnFromRest(rs[0].id, t); }
  }
  const day = 86_400_000;
  const add = (tb: Record<string, number[]>, a: string, b: string, age: number) => { const k = a <= b ? `${a}|${b}` : `${b}|${a}`; (tb[k] ??= []).push(age); };
  for (const st of startTimes) if (st.t < t) { const age = (t - st.t) / day; add(hist.partners, st.four[0], st.four[1], age); add(hist.partners, st.four[2], st.four[3], age); for (const x of st.four.slice(0, 2)) for (const y of st.four.slice(2)) add(hist.opponents, x, y, age); }
  return { s, t, hist };
}
{
  let cases = 0, agree = 0, fairDiff = 0, lowerDiff = 0, bAgree = 0, bCases = 0, bWorse = 0; const examples: string[] = [];
  const cmpNum = (a: number[], b: number[]) => { for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1; if (Math.abs(a[3] - b[3]) > 1e-8) return a[3] < b[3] ? -1 : 1; return 0; };
  for (let seed = 1; seed <= 400; seed++) {
    const n = 5 + (seed % 6); const courts = n >= 8 ? 1 + (seed % 2) : 1;
    const { s, t, hist } = randomState(seed, n, courts);
    const o = oracle(s, t, hist); if (!o) continue;
    const pr = propose(s, t, NO_SKILLS, hist, DEFAULT_AME_PARAMS, true, fixedClock);
    if (pr.assignments.length !== o.k) { examples.push(`seed ${seed}: propose ${pr.assignments.length} matches vs oracle ${o.k}`); continue; }
    cases++;
    const sc = s.clone(); sc.advance(t);
    const selTiers = pr.assignments.flatMap((a) => [...a.team_a, ...a.team_b]).map((q) => sc.fairnessTier(q, t)).sort((a, b) => cmpTier(b, a));
    let fd = 0; for (let i = 0; i < selTiers.length && !fd; i++) fd = cmpTier(selTiers[i], o.best.key[0][i]);
    const mine = [o.best.key[1], o.best.key[2], o.best.key[3], o.best.key[4]];
    const theirs = pr.objective.slice(0, 4);
    theirs[1] += pr.mandatory.filter((q) => sc.players.get(q)!.releasedAt === t && sc.players.get(q)!.lastRankedWon === true).length; // code counts continuation only inside the boundary tier; mandatory winners are a constant
    const c = fd || cmpNum(theirs, mine);
    if (fd) { fairDiff++; examples.push(`seed ${seed} FAIRNESS differs (${fd}) n=${n} courts=${courts}`); }
    else if (c) { lowerDiff++; examples.push(`seed ${seed} n=${n} c=${courts}: propose ${JSON.stringify(theirs)} vs oracle ${JSON.stringify(mine)} (${o.best.desc}) vs (${pr.assignments.map((a) => a.team_a.join('+') + ' v ' + a.team_b.join('+')).join(' | ')})`); }
    else agree++;
    // bounded search on the same instance
    const pb = propose(s, t, NO_SKILLS, hist, DEFAULT_AME_PARAMS, false, fixedClock);
    bCases++; const pbo = pb.objective.slice(0, 4); pbo[1] += theirs[1] - pr.objective[1]; const cb = cmpNum(pbo, mine); if (cb === 0) bAgree++; else { bWorse++; if (bWorse <= 5) examples.push(`seed ${seed} bounded search (n=${n}, c=${courts}) ${JSON.stringify(pb.objective.slice(0, 4))} vs optimum ${JSON.stringify(mine)}; reason='${pb.approximate_reason}'`); }
  }
  log(`A4 brute force (all subsets x partitions x pairings of ALL assignable players, full 11.8 key) vs propose(exhaustive): ${cases} random states (5-10 players, 1-2 courts); identical optimum ${agree}; fairness-tier vector differs ${fairDiff}; lower objective differs ${lowerDiff}`);
  log(`A4 bounded exchange search forced on the same states: optimum reached ${bAgree}/${bCases}, worse ${bWorse}`);
  for (const e of examples.slice(0, 14)) log('     ' + e);
}
// ---------------------------------------------------------------- A5 search limits, time budget, determinism, disclosure
{
  for (const [n, c] of [[12, 3], [16, 3], [16, 4], [20, 4], [20, 5], [13, 3], [9, 2]] as [number, number][]) {
    const s = mk(n, c);
    const t0 = performance.now();
    const pa = propose(s, 0, NO_SKILLS, NO_HISTORY, APP_AME_PARAMS);
    const ms = performance.now() - t0;
    const pb = propose(s, 0, NO_SKILLS, NO_HISTORY, APP_AME_PARAMS);
    const same = JSON.stringify(pa.assignments.map((a) => [a.team_a, a.team_b])) === JSON.stringify(pb.assignments.map((a) => [a.team_a, a.team_b]));
    log(`A5 opening, ${n} players/${c} courts, app limits (20,000 / 300 ms): exact=${pa.exact} evaluated=${pa.evaluated} pool=${pa.boundary_tier_pool.length} wall=${ms.toFixed(0)}ms repeat-identical=${same} reason='${pa.approximate_reason}'`);
  }
  // exhaustive timeout path: big exhaustive limit, tiny budget, real clock
  const s = mk(12, 3);
  const big = { ...DEFAULT_AME_PARAMS, solverBudgetMs: 5 };
  const runs = new Set<string>(); let ex = 0; const evs: number[] = [];
  for (let i = 0; i < 8; i++) { const p = propose(s, 0, NO_SKILLS, NO_HISTORY, big); runs.add(JSON.stringify(p.assignments.map((a) => [a.team_a, a.team_b]))); if (p.exact) ex++; evs.push(p.evaluated); if (i === 0) log(`A5b 12/3 with a 5 ms budget: exact=${p.exact} reason='${p.approximate_reason}'`); }
  log(`A5b same input 8 times under the wall-clock budget: ${runs.size} distinct proposals; evaluated counts ${evs.join(',')}`);
  // after the exhaustive search times out there is NO further search: result is whatever prefix of the enumeration was seen
  let ticks = 0; const p1 = propose(mk(12, 3), 0, NO_SKILLS, NO_HISTORY, { ...DEFAULT_AME_PARAMS, solverBudgetMs: 1 }, null, () => ticks++);
  log(`A5c counted clock, budget hit after 1 reading: evaluated=${p1.evaluated} exact=${p1.exact} first group=${[...p1.assignments[0].team_a, ...p1.assignments[0].team_b]} (enumeration prefix: lowest ids first)`);
}
console.log(out.join('\n'));
