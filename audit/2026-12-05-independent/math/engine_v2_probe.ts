// Engine-level probes with V2 rotation switched on (decide + SessionEngine + advisor), through the test harness.
import { Harness, at, ids, win } from '../../../tests/domain/helpers';
import { defaultContext } from '../../../src/domain/engine';
import { v2LedgerView, recommendV2, APP_AME_PARAMS } from '../../../src/domain/v2/advisor';
import { propose, NO_SKILLS, type History } from '../../../src/domain/v2/ame';
import { FreSession, MIN } from '../../../src/domain/v2/fre';
import { DEFAULT_OPERATIONAL_RULES, V2_ROTATION_RULES, MINUTE } from '../../../src/domain/types';
import { Rng } from '../../../src/domain/v2/det';

const out: string[] = []; const log = (s: string) => out.push(s);
const tryCmd = (f: () => any): any => { try { return f(); } catch (e: any) { return { err: `${e.code ?? 'Error'}: ${e.message}` }; } };
const v2ctx = () => { const c = defaultContext(Object.fromEntries(ids(30).map((id) => [id, id]))); c.ruleVersions = [{ effectiveAt: 0, rules: { ...DEFAULT_OPERATIONAL_RULES, ...V2_ROTATION_RULES } }]; return c; };
const led = (h: Harness, m: number) => Object.fromEntries(v2LedgerView(h.eng, at(m))!.players.map((p) => [p.id, p]));

// E1 two courts started at the same instant through the app path
{
  const h = Harness.live({ players: ids(9), courts: [[win(0, 240)], [win(0, 240)]], ctx: v2ctx() });
  const r = h.recs(0);
  log(`E1 9 players, 2 courts, V2 on: proposals ${r.proposals.map((p) => `court ${p.court}: ${p.players.join(',')}`).join(' | ')} engine=${r.proposals[0].snapshot.engine}`);
  const a = h.cmd({ type: 'reserve', kind: 'ranked', court: r.proposals[0].court, players: r.proposals[0].players, teams: r.proposals[0].teams, basisVersion: r.basisVersion }, 0);
  const b = tryCmd(() => h.cmd({ type: 'reserve', kind: 'ranked', court: r.proposals[1].court, players: r.proposals[1].players, teams: r.proposals[1].teams, basisVersion: r.basisVersion }, 0));
  log(`E1 second half of the joint proposal after reserving the first: ${b.err ?? 'accepted'}`);
  let bId = b.matchId;
  if (b.err) { const r2 = h.recs(0); log(`E1 refreshed proposal for the other court: ${r2.proposals.map((p) => `court ${p.court}: ${p.players.join(',')}`).join(' | ')} (original second quartet was ${r.proposals[1].players.join(',')})`); bId = h.cmd({ type: 'reserve', kind: 'ranked', court: r2.proposals[0].court, players: r2.proposals[0].players, teams: r2.proposals[0].teams, basisVersion: r2.basisVersion }, 0).matchId; }
  h.cmd({ type: 'start', matchId: a.matchId! }, 0); h.cmd({ type: 'start', matchId: bId! }, 0);
  const waiting = ids(9).find((p) => h.eng.state.players[p].status === 'ready')!;
  const l = led(h, 0)[waiting];
  log(`E1 both sets started at the same timestamp; the one waiting player ${waiting}: skips=${l.skips} protected=${l.protected} (docs/12.1: simultaneous starts count ONE bypass); dispatches=${v2LedgerView(h.eng, at(0))!.dispatches}`);
}
// E2 override that bypasses a protected player
{
  const h = Harness.live({ players: ids(6), courts: [[win(0, 240)]], ctx: v2ctx() });
  const m1 = h.startRec(1, 0); const g1 = h.eng.state.matches[m1].players; h.done(m1, 30);
  const rest = ids(6).filter((p) => !g1.includes(p));
  // organizer overrides and sends the same four on again -> the two waiting players are bypassed a second time
  const o1 = tryCmd(() => h.cmd({ type: 'reserve', kind: 'ranked', court: 1, players: g1, basisVersion: h.eng.state.lastSeq, override: { reason: 'they asked' } }, 30));
  log(`E2 override #1 (same four go on again, waiting ${rest} never played): ${o1.err ?? 'ACCEPTED'} warnings=${JSON.stringify(o1.warnings)}`);
  h.cmd({ type: 'start', matchId: o1.matchId }, 30); h.done(o1.matchId, 60);
  const l = led(h, 60);
  log(`E2 at 60: ${rest.map((p) => `${p} skips=${l[p].skips} protected=${l[p].protected}`).join('; ')}`);
  const o2 = tryCmd(() => h.cmd({ type: 'reserve', kind: 'ranked', court: 1, players: g1, basisVersion: h.eng.state.lastSeq, override: { reason: 'again' } }, 60));
  log(`E2 override #2 excluding two PROTECTED waiting players: ${o2.err ?? 'ACCEPTED'} warnings=${JSON.stringify(o2.warnings)}`);
  if (!o2.err) { h.cmd({ type: 'start', matchId: o2.matchId }, 60); const l2 = led(h, 60); log(`E2 after it starts: ${rest.map((p) => `${p} skips=${l2[p].skips} waited ${l2[p].waitMin} min, starts ${l2[p].starts}`).join('; ')}; sets of the favoured four: ${g1.map((p) => l2[p].starts)}`); }
}
// E3 winning pair kept together: explicit teams without / with reason; via override; via swap
{
  const h = Harness.live({ players: ids(4), courts: [[win(0, 240)]], ctx: v2ctx() });
  const m1 = h.startRec(1, 0); const t = h.eng.state.matches[m1].teams!; h.done(m1, 30, { gamesA: 6, gamesB: 2 });
  const r = h.recs(30); const p = r.proposals[0];
  log(`E3 set 1 ${t[0].join('+')} beat ${t[1].join('+')}; next proposal ${p.teams!.map((x) => x.join('+')).join(' v ')} :: ${p.summary}`);
  const same = tryCmd(() => h.cmd({ type: 'reserve', kind: 'ranked', court: 1, players: p.players, teams: t, basisVersion: r.basisVersion }, 30));
  log(`E3 organizer re-picks the winning pair together, no reason: ${same.err ?? 'ACCEPTED'}`);
  const ov = tryCmd(() => h.cmd({ type: 'reserve', kind: 'ranked', court: 1, players: p.players, teams: t, basisVersion: r.basisVersion, override: { reason: 'x' } }, 30));
  log(`E3 same teams through the generic override with reason 'x': ${ov.err ?? 'ACCEPTED'} warnings=${JSON.stringify(ov.warnings)} snapshot.summary='${ov.err ? '' : h.eng.state.matches[ov.matchId].snapshot.summary}'`);
}
{
  const h = Harness.live({ players: ids(5), courts: [[win(0, 240)]], ctx: v2ctx() });
  const m1 = h.startRec(1, 0); const t = h.eng.state.matches[m1].teams!; h.done(m1, 30, { gamesA: 6, gamesB: 2 });
  const r = h.recs(30); const p = r.proposals[0];
  const id = h.cmd({ type: 'reserve', kind: 'ranked', court: 1, players: p.players, teams: p.teams, basisVersion: r.basisVersion }, 30).matchId!;
  const tm = h.eng.state.matches[id].teams!;
  log(`E3b winners ${t[0]}; reserved teams ${tm.map((x) => x.join('+')).join(' v ')}`);
  // find a swap that reunites winners: both winners are in the match on opposite sides (if both selected)
  const [w1, w2] = t[0];
  if (tm.flat().includes(w1) && tm.flat().includes(w2)) {
    const partnerOfW1 = tm.find((x) => x.includes(w1))!.find((x) => x !== w1)!;
    const s1 = tryCmd(() => h.cmd({ type: 'swapPlayers', matchId: id, outPlayer: partnerOfW1, inPlayer: ids(5).find((q) => !tm.flat().includes(q))! }, 30));
    log(`E3b swap in the waiting player for ${partnerOfW1}: ${s1.err ?? 'accepted'} warnings=${JSON.stringify(s1.warnings)}`);
  } else log('E3b (both winners not in the same next match; skip)');
}
// E4 reservation expiry under V2 rules (2 minutes)
{
  const h = Harness.live({ players: ids(5), courts: [[win(0, 240)]], ctx: v2ctx() });
  const id = h.reserveRec(1, 0);
  const m = h.eng.state.matches[id];
  log(`E4 reservation at 0 expires at +${(m.expiresAt - at(0)) / MINUTE} min`);
  const s1 = tryCmd(() => h.cmd({ type: 'start', matchId: id }, 2));
  log(`E4 start exactly at expiry (2:00): ${s1.err ?? 'accepted'}`);
  const sw = h.cmd({ type: 'sweep' }, 2);
  const l = led(h, 2);
  log(`E4 sweep at 2:00 -> ${sw.events.map((e: any) => e.type + (e.expired ? '(expired)' : ''))}; players ${m.players.map((p) => `${p}:${h.eng.state.players[p].status}/starts ${l[p].starts}/skips ${l[p].skips}/wait ${l[p].waitMin}`).join(' ')}`);
  const id2 = h.reserveRec(1, 2); const s2 = tryCmd(() => h.cmd({ type: 'start', matchId: id2 }, 3.99));
  log(`E4 new reservation, start at +1:59.4: ${s2.err ?? 'accepted'}`);
}
// E5 last 38 minutes through the app path
{
  const h = Harness.live({ players: ids(4), courts: [[win(0, 240)]], ctx: v2ctx() });
  for (const m of [201.9, 202, 202.01]) { const r = h.recs(m); log(`E5 minute ${m} (${(240 - m).toFixed(2)} left): proposals=${r.proposals.length} idle=${JSON.stringify(r.idle.map((x) => x.reason))}`); }
  const h2 = Harness.live({ players: ids(4), courts: [[win(0, 240)]], ctx: v2ctx() });
  const id = h2.reserveRec(1, 201); const s = tryCmd(() => h2.cmd({ type: 'start', matchId: id }, 202.5));
  log(`E5 reserved at 201 (39 left), start pressed at 202.5 (37.5 left): ${s.err ?? 'accepted'}`);
  const ov = tryCmd(() => h.cmd({ type: 'reserve', kind: 'ranked', court: 1, players: ids(4), basisVersion: h.eng.state.lastSeq, override: { reason: 'squeeze one in' } }, 210));
  log(`E5 override at 210 (30 left): ${ov.err ?? 'ACCEPTED'}`);
}
// E6 what the organizer is told when the search is bounded
{
  const h = Harness.live({ players: ids(16), courts: [[win(0, 240)], [win(0, 240)], [win(0, 240)]], ctx: v2ctx() });
  const r = h.recs(0);
  const a = r.proposals[0].snapshot.ame as any;
  log(`E6 16 players/3 courts: stored record exact=${a.exact} approximate_reason='${a.approximate_reason}' evaluated=${a.evaluated}`);
  log(`E6 text shown to the organizer: summary='${r.proposals[0].summary}' notes=${JSON.stringify(r.notes)} snapshot.fallback=${r.proposals[0].snapshot.fallback}`);
}
// E7 non-determinism under the wall-clock budget (app limits), state with history so candidates differ in quality
{
  const mk = () => { const s = new FreSession({ seed: 'nd' }); for (let c = 1; c <= 4; c++) s.addCourt(String(c), [[0, 600 * MIN]]); for (const p of ids(20)) { s.addPlayer(p); s.checkIn(p, 0); } return s; };
  const r = new Rng(7); const hist: History = { partners: {}, opponents: {}, sidePref: {} };
  for (let i = 0; i < 60; i++) { const f = r.sample(ids(20), 4); const k = (a: string, b: string) => (a <= b ? `${a}|${b}` : `${b}|${a}`); (hist.partners[k(f[0], f[1])] ??= []).push(7 * (1 + r.below(4))); (hist.partners[k(f[2], f[3])] ??= []).push(7); for (const x of f.slice(0, 2)) for (const y of f.slice(2)) (hist.opponents[k(x, y)] ??= []).push(7); }
  const seen = new Map<string, number>(); const qs: number[] = []; const ev: number[] = [];
  for (let i = 0; i < 12; i++) { const p = propose(mk(), 0, NO_SKILLS, hist, APP_AME_PARAMS); const key = JSON.stringify(p.assignments.map((x) => [x.team_a, x.team_b])); seen.set(key, (seen.get(key) ?? 0) + 1); qs.push(p.objective[3]); ev.push(p.evaluated); }
  log(`E7 20 players/4 courts with partner history, identical input 12 times, app limits: ${seen.size} distinct proposals; total quality ${Math.min(...qs).toFixed(4)}..${Math.max(...qs).toFixed(4)}; assignments evaluated ${Math.min(...ev)}..${Math.max(...ev)}`);
  let ticks = 0; const big = propose(mk(), 0, NO_SKILLS, hist, { ...APP_AME_PARAMS, solverBudgetMs: 1e9, restarts: 400 }, null, () => ticks++ / 1e6);
  log(`E7 same input, generous search (400 restarts, no time limit): total quality ${big.objective[3].toFixed(4)} after ${big.evaluated} assignments`);
}
console.log(out.join('\n'));
