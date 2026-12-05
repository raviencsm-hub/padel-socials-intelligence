// Task 2: adversarial competition sequences + independent recount from the raw event log.
import { Harness, at, ids, win, T0 } from '../../../tests/domain/helpers';
import { SessionEngine, defaultContext, countsInStandings, currentResult, type SeasonContext } from '../../../src/domain/engine';
import { replaySeason, type SessionLog } from '../../../src/domain/replay';
import { decide, type Command } from '../../../src/domain/decide';
import { runTrajectory, scoreFromWinner } from '../../../src/domain/runner';
import { rng } from '../../../src/domain/rng';
import { pointsBoard, performanceBoard, champions, type CompMatch } from '../../../src/domain/competition';
import { competitionMatches } from '../../../src/server/views';
import { DEFAULT_OPERATIONAL_RULES, V2_ROTATION_RULES, MINUTE, type DomainEvent, type EventBody } from '../../../src/domain/types';

const out: string[] = [];
let fails = 0;
const check = (name: string, ok: boolean, detail = '') => { out.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  :: ' + detail : ''}`); if (!ok) fails++; };
const tryCmd = (f: () => unknown): string => { try { f(); return 'ok'; } catch (e: any) { return `ERR(${e.code ?? e.message})`; } };

/** points per player straight from engine state via the app's own path */
function appPoints(logs: SessionLog[], ctx: SeasonContext, dates: Record<string, string>) {
  const replay = replaySeason(ctx, logs);
  const data: any = { replay, sessions: logs.map((l) => ({ id: l.sessionId, localDate: dates[l.sessionId] })) };
  const ms = competitionMatches(data);
  return { ms, replay };
}
const pts = (ms: CompMatch[]) => Object.fromEntries(pointsBoard(ms).rows.map((r) => [r.player, r.points]));

// ---------------------------------------------------------------- independent recount from raw events only
interface RM { kind: string; teams: any; players: string[]; court: number; started: number | null; completedAt: number | null; interrupted: boolean; cancelled: boolean; results: { score: any; voided: boolean }[]; ext: number | null; segStart: number | null; winAtStart: [number, number] | null }
function recount(events: DomainEvent[]): { id: string; teams: string[][]; a: number; b: number }[] {
  const evs = [...events].sort((x, y) => x.seq - y.seq); // generated logs here have no back-dated entries except result events
  const timeline = [...evs].sort((x, y) => x.occurredAt - y.occurredAt || x.seq - y.seq);
  const windows: Record<number, { start: number; end: number; status: string; purpose: string }[]> = {};
  const M: Record<string, RM> = {};
  const subs: Record<string, [string, string][]> = {};
  for (const e of evs) if (e.type === 'participation.corrected') (subs[e.matchId] ??= []).push([e.outPlayer, e.inPlayer]);
  for (const e of timeline) {
    switch (e.type) {
      case 'court.windows_set': windows[e.court] = e.windows.map((w) => ({ ...w })); break;
      case 'court.withdrawn': windows[e.court] = (windows[e.court] ?? []).filter((w) => w.start < e.occurredAt).map((w) => (w.end > e.occurredAt ? { ...w, end: e.occurredAt } : w)); break;
      case 'match.reserved': {
        const sw = (p: string) => { let x = p; for (const [o, i] of subs[e.matchId] ?? []) if (x === o) x = i; return x; };
        M[e.matchId] = { kind: e.kind, teams: e.teams ? e.teams.map((t) => t.map(sw)) : null, players: e.players.map(sw), court: e.court, started: null, completedAt: null, interrupted: false, cancelled: false, results: [], ext: null, segStart: null, winAtStart: null };
        break;
      }
      case 'match.cancelled': M[e.matchId].cancelled = true; break;
      case 'match.started': { const m = M[e.matchId]; m.started = e.occurredAt; m.segStart = e.occurredAt; break; }
      case 'match.relocated': { const m = M[e.matchId]; m.court = e.toCourt; m.segStart = e.occurredAt; m.ext = null; break; }
      case 'match.extension_granted': M[e.matchId].ext = e.until; break;
      case 'match.interrupted': M[e.matchId].interrupted = true; break;
      case 'match.completed': {
        const m = M[e.matchId];
        m.completedAt = e.occurredAt;
        const w = (windows[m.court] ?? []).find((w) => w.status === 'confirmed' && w.start <= m.segStart! && m.segStart! < w.end);
        const end = Math.max(w ? w.end : m.segStart!, m.ext ?? -Infinity);
        (m as any).inTime = e.occurredAt <= end;
        if (e.score && m.kind === 'ranked') m.results.push({ score: e.score, voided: false });
        break;
      }
      case 'result.recorded': case 'result.corrected': M[e.matchId].results.push({ score: e.score, voided: false }); break;
      case 'result.voided': M[e.matchId].results.push({ score: null, voided: true }); break;
    }
  }
  const res = [];
  for (const [id, m] of Object.entries(M)) {
    if (m.kind !== 'ranked' || m.cancelled || m.interrupted || m.completedAt === null || !(m as any).inTime || !m.teams) continue;
    const last = m.results[m.results.length - 1];
    if (!last || last.voided) continue;
    res.push({ id, teams: m.teams, a: last.score.gamesA, b: last.score.gamesB });
  }
  return res;
}
function myBoard(ms: { teams: string[][]; a: number; b: number }[]) {
  const t: Record<string, { w: number; m: number; gd: number }> = {};
  for (const m of ms) m.teams.forEach((team, ti) => team.forEach((p) => { const r = (t[p] ??= { w: 0, m: 0, gd: 0 }); r.m++; const gf = ti === 0 ? m.a : m.b, ga = ti === 0 ? m.b : m.a; if (gf > ga) r.w++; r.gd += gf - ga; }));
  const rows = Object.entries(t).map(([p, r]) => ({ p, ...r }));
  // exact integer cross-multiplication: wins, w/m, gd/m
  const cmp = (x: any, y: any) => (y.w - x.w) || Math.sign(y.w * x.m - x.w * y.m) || Math.sign(y.gd * x.m - x.gd * y.m);
  return Object.fromEntries(rows.map((r) => [r.p, { points: r.w, played: r.m, rank: 1 + rows.filter((o) => cmp(r, o) > 0).length }]));
}

// ================================================================ A. adversarial single-session sequences
{
  const h = Harness.live({ players: ids(8), courts: [[win(0, 240)], [win(0, 100)]] });
  const dates = { s1: '2026-11-09' };
  const P = () => pts(appPoints([{ sessionId: 's1', scheduledStart: T0, events: h.events }], h.ctx, dates).ms);
  const total = () => Object.values(P()).reduce((a, b) => a + b, 0);
  // A1 completed 6-3
  const m1 = h.startRec(1, 0); const t1 = h.eng.state.matches[m1].teams!;
  h.done(m1, 40, { gamesA: 6, gamesB: 3 });
  let p = P();
  check('A1 completed ranked 6-3: each winner exactly 1, losers 0', t1[0].every((x) => p[x] === 1) && t1[1].every((x) => (p[x] ?? 0) === 0) && total() === 2, JSON.stringify(p));
  // A2 interrupted set gives nothing, even if a result is then forced
  const m2 = h.startRec(1, 41);
  h.cmd({ type: 'interrupt', matchId: m2, reason: 'injury' }, 60);
  const r2 = tryCmd(() => h.cmd({ type: 'recordResult', matchId: m2, score: { gamesA: 6, gamesB: 0 } }, 61));
  const r2b = tryCmd(() => h.cmd({ type: 'correctResult', matchId: m2, score: { gamesA: 6, gamesB: 0 }, reason: 'x' }, 61));
  check('A2 interrupted/abandoned set: no points; result/correction refused', total() === 2 && r2.startsWith('ERR') && r2b.startsWith('ERR'), `${r2} ${r2b}`);
  // A3 completed without score -> 0 until recorded; second record refused
  const m3 = h.startRec(1, 62);
  h.done(m3, 100, null);
  const before = total();
  h.cmd({ type: 'recordResult', matchId: m3, score: { gamesA: 4, gamesB: 6 } }, 101);
  const r3 = tryCmd(() => h.cmd({ type: 'recordResult', matchId: m3, score: { gamesA: 4, gamesB: 6 } }, 102));
  check('A3 pending result gives 0; recorded gives 2 total; duplicate record refused', before === 2 && total() === 4 && r3.startsWith('ERR'), `${before} ${total()} ${r3}`);
  // A4 illegal scores
  const m4 = h.startRec(1, 103);
  const bad = [[6, 5], [7, 4], [6, 6], [8, 6], [5, 3], [-1, 6], [6.5, 3]].map(([a, b]) => tryCmd(() => h.cmd({ type: 'complete', matchId: m4, score: { gamesA: a, gamesB: b } }, 140)));
  check('A4 illegal scores 6-5,7-4,6-6,8-6,5-3,-1-6,6.5-3 all refused', bad.every((x) => x.startsWith('ERR')), bad.join(' '));
  h.done(m4, 140, { gamesA: 7, gamesB: 6 });
  const r4 = tryCmd(() => h.done(m4, 141, { gamesA: 7, gamesB: 6 }));
  check('A4b completing the same match twice refused', r4.startsWith('ERR') && total() === 6, r4);
  // A5 winner flip
  const t4 = h.eng.state.matches[m4].teams!;
  h.cmd({ type: 'correctResult', matchId: m4, score: { gamesA: 5, gamesB: 7 }, reason: 'entered backwards' }, 142);
  p = P();
  check('A5 winner flip moves the point, total unchanged', total() === 6 && t4[1].every((x) => p[x] >= 1) && h.eng.state.matches[m4].results.length === 2, JSON.stringify(p));
  h.cmd({ type: 'correctResult', matchId: m4, score: { gamesA: 5, gamesB: 7 }, reason: 'same again' }, 143);
  h.cmd({ type: 'correctResult', matchId: m4, score: { gamesA: 6, gamesB: 7 }, reason: 'score only' }, 143);
  check('A5b repeated identical / score-only corrections do not add points', total() === 6);
  // A6 void then un-void by correction
  h.cmd({ type: 'voidResult', matchId: m4, reason: 'wrong players' }, 144);
  const tv = total();
  h.cmd({ type: 'voidResult', matchId: m4, reason: 'again' }, 144);
  const tv2 = total();
  h.cmd({ type: 'correctResult', matchId: m4, score: { gamesA: 7, gamesB: 6 }, reason: 'restored' }, 145);
  check('A6 void removes 2 points; double void no further change; correction after void restores exactly 2', tv === 4 && tv2 === 4 && total() === 6, `${tv} ${tv2} ${total()}`);
  // A7 overrun: court 2 window ends at 100; start at 61? buffer 65 blocks under default rules -> use override at minute 20
  const free = Object.values(h.eng.state.players).filter((x) => x.status === 'ready').map((x) => x.id).slice(0, 4);
  const r7 = tryCmd(() => { const d = h.cmd({ type: 'reserve', kind: 'ranked', court: 2, players: free, basisVersion: h.eng.state.lastSeq, override: { reason: 'test' } }, 146); return d; });
  out.push(`      (A7 setup reserve on court ending at min 100 at min 146: ${r7})`);
  // A8 close / reopen cycles
  const tot0 = total();
  h.cmd({ type: 'close' }, 200);
  const rc = tryCmd(() => h.cmd({ type: 'correctResult', matchId: m1, score: { gamesA: 3, gamesB: 6 }, reason: 'closed' }, 201));
  for (let i = 0; i < 3; i++) { h.cmd({ type: 'reopen', reason: 'fix' }, 202 + 3 * i); h.cmd({ type: 'correctResult', matchId: m1, score: i % 2 ? { gamesA: 6, gamesB: 3 } : { gamesA: 3, gamesB: 6 }, reason: 'flip' }, 203 + 3 * i); h.cmd({ type: 'close' }, 204 + 3 * i); }
  p = P();
  check('A8 corrections refused while closed; 3 reopen/flip/close cycles keep total constant', rc.startsWith('ERR') && total() === tot0 && t1[1].every((x) => p[x] >= 1), `${rc} total ${total()} vs ${tot0}`);
  // A9 replay determinism + duplicated events in the log
  const log = { sessionId: 's1', scheduledStart: T0, events: h.events };
  const a = JSON.stringify(pts(appPoints([log], h.ctx, dates).ms)); const b = JSON.stringify(pts(appPoints([{ ...log, events: [...h.events].reverse() }], h.ctx, dates).ms));
  check('A9 replay of shuffled (reversed) log gives identical points', a === b);
  const dupCompleted = h.events.find((e) => e.type === 'match.completed')!;
  const rd = tryCmd(() => appPoints([{ ...log, events: [...h.events, { ...dupCompleted, id: 'dup', seq: 9999 }] }], h.ctx, dates));
  const dupRes = h.events.filter((e) => e.type === 'result.recorded')[0];
  const rd2 = tryCmd(() => appPoints([{ ...log, events: [...h.events, { ...dupRes, id: 'dup2', seq: 9998 }] }], h.ctx, dates));
  check('A9b a duplicated match.completed / result.recorded event in the log is rejected, not double counted', rd.startsWith('ERR') && rd2.startsWith('ERR'), `${rd} ${rd2}`);
  // duplicate event (same id AND seq) delivered twice
  const rd3 = tryCmd(() => appPoints([{ ...log, events: [...h.events, { ...dupCompleted }] }], h.ctx, dates));
  check('A9c the very same event delivered twice (same id/seq) is rejected', rd3.startsWith('ERR'), rd3);
  const rc2 = h.events.find((e) => e.type === 'result.corrected')!;
  const pd = pts(appPoints([{ ...log, events: [...h.events, { ...rc2, id: 'dupc', seq: h.events.length + 500, occurredAt: at(300), recordedAt: at(300) }] }], h.ctx, dates).ms);
  out.push(`      (A9d a duplicated result.corrected event is accepted as one more revision; total points ${Object.values(pd).reduce((x, y) => x + y, 0)})`);
}
// A10 overrun: completion after window end with no extension -> no points; with extension -> counts
{
  const ctx = defaultContext(Object.fromEntries(ids(30).map((id) => [id, id])));
  ctx.ruleVersions = [{ effectiveAt: 0, rules: { ...DEFAULT_OPERATIONAL_RULES, startBufferMinutes: 30 } }];
  const h = Harness.live({ players: ids(8), courts: [[win(0, 60)], [win(0, 60)]], ctx });
  const dates = { s1: '2026-11-09' };
  const mA = h.startRec(1, 0); const mB = h.startRec(2, 0);
  h.cmd({ type: 'extend', matchId: mB, until: at(75), reason: 'venue ok', venueConfirmation: 'desk' }, 55);
  h.done(mA, 60, { gamesA: 6, gamesB: 3 }); // exactly at boundary
  const h2 = Harness.live({ players: ids(8), courts: [[win(0, 60)], [win(0, 60)]], ctx });
  const mC = h2.startRec(1, 0);
  h2.done(mC, 60.001, { gamesA: 6, gamesB: 3 });
  h.done(mB, 75, { gamesA: 6, gamesB: 3 });
  const pa = pts(appPoints([{ sessionId: 's1', scheduledStart: T0, events: h.events }], ctx, dates).ms);
  const pc = pts(appPoints([{ sessionId: 's1', scheduledStart: T0, events: h2.events }], ctx, dates).ms);
  const tot = (x: Record<string, number>) => Object.values(x).reduce((a, b) => a + b, 0);
  check('A10 completion exactly at boundary counts (2), in approved extension counts (2), 0.06 s past boundary = overrun, no points', tot(pa) === 4 && tot(pc) === 0, `${tot(pa)} ${tot(pc)} completion=${h2.eng.state.matches[mC].completion}`);
  const rr = tryCmd(() => h2.cmd({ type: 'correctResult', matchId: mC, score: { gamesA: 6, gamesB: 3 }, reason: 'try' }, 62));
  const pc2 = pts(appPoints([{ sessionId: 's1', scheduledStart: T0, events: h2.events }], ctx, dates).ms);
  check('A10b an overrun set stays without points even after a correction is recorded', tot(pc2) === 0, rr);
  // recount agreement on these
  const rec = recount(h.events); const rec2 = recount(h2.events);
  check('A10c independent recount agrees on boundary cases', rec.length === 2 && rec2.length === 0, `${rec.length} ${rec2.length}`);
}
// A11 coach (unranked) set gives no points
{
  const h = Harness.live({ players: ids(3), courts: [[win(0, 240)]] });
  h.raw({ type: 'session.coaching_set', enabled: true }, 0);
  h.raw({ type: 'coach.availability_set', available: true, from: null, until: null }, 0);
  for (const p of ids(3)) h.raw({ type: 'coach.consent_set', playerId: p, consent: true, source: 'verbal' }, 0);
  const r = h.recs(1);
  const cp = r.proposals.find((x) => x.kind === 'coach');
  if (cp) {
    const id = h.cmd({ type: 'reserve', kind: 'coach', court: cp.court, players: cp.players, basisVersion: r.basisVersion }, 1).matchId!;
    h.cmd({ type: 'start', matchId: id }, 1);
    h.cmd({ type: 'complete', matchId: id, score: { gamesA: 6, gamesB: 0 } }, 30);
    const rr = tryCmd(() => h.cmd({ type: 'recordResult', matchId: id, score: { gamesA: 6, gamesB: 0 } }, 31));
    const ms = appPoints([{ sessionId: 's1', scheduledStart: T0, events: h.events }], h.ctx, { s1: '2026-11-09' }).ms;
    check('A11 coach/unranked set: no competition match, result refused', ms.length === 0 && rr.startsWith('ERR'), rr);
  } else check('A11 coach proposal available for test', false, JSON.stringify(r.idle));
}
// A12 participation correction moves the point to who actually played
{
  const h = Harness.live({ players: ids(5), courts: [[win(0, 240)]] });
  const m = h.startRec(1, 0); const t = h.eng.state.matches[m].teams!; const outP = t[0][0]; const inP = ids(5).find((x) => !t.flat().includes(x))!;
  h.done(m, 40, { gamesA: 6, gamesB: 2 });
  const r = tryCmd(() => h.cmd({ type: 'correctParticipation', matchId: m, outPlayer: outP, inPlayer: inP, reason: 'wrong name' }, 41));
  const p = pts(appPoints([{ sessionId: 's1', scheduledStart: T0, events: h.events }], h.ctx, { s1: '2026-11-09' }).ms);
  check('A12 participation correction: point moves from the wrongly named player to the real one, total 2', r === 'ok' && (p[outP] ?? 0) === 0 && p[inP] === 1 && Object.values(p).reduce((a, b) => a + b, 0) === 2, `${r} ${JSON.stringify(p)}`);
  const rec = myBoard(recount(h.events));
  check('A12b recount agrees', rec[inP]?.points === 1 && !rec[outP], JSON.stringify(rec));
}

// ================================================================ B. three generated seasons, recounted from raw events
function genSeason(label: string, opts: { n: number; courts: number; sessions: number; v2: boolean; seed: number; rest: number; late: number; leave: number; loss: boolean }) {
  const names = Object.fromEntries(ids(30).map((id) => [id, id]));
  const ctx = defaultContext(names);
  if (opts.v2) ctx.ruleVersions = [{ effectiveAt: 0, rules: { ...DEFAULT_OPERATIONAL_RULES, ...V2_ROTATION_RULES } }];
  const logs: SessionLog[] = []; const dates: Record<string, string> = {};
  const r = rng(opts.seed);
  for (let s = 0; s < opts.sessions; s++) {
    const sid = `${label}-s${s + 1}`; const base = T0 + s * 7 * 24 * 60 * MINUTE; const a = (min: number) => base + min * MINUTE;
    const d = new Date(base + 8 * 3600_000); dates[sid] = d.toISOString().slice(0, 10);
    const eng = SessionEngine.create(sid, ctx);
    const events: DomainEvent[] = []; let seq = 0;
    const ap = (b: EventBody, t: number) => { const e = { ...b, id: `${sid}-x${seq}`, seq: ++seq, sessionId: sid, occurredAt: t, recordedAt: t, actor: 'gen' } as DomainEvent; eng.apply(e); events.push(e); };
    ap({ type: 'session.configured', scheduledStart: a(0), scheduledEnd: a(240), boundaryPolicy: 'interrupt', boundaryPolicyConfirmed: true, demoAssumptions: false }, a(-60));
    for (let c = 1; c <= opts.courts; c++) ap({ type: 'court.windows_set', court: c, windows: [{ start: a(0), end: a(c === opts.courts ? 180 : 240), status: 'confirmed', purpose: 'league' }] }, a(-60));
    ap({ type: 'session.activated' }, a(0));
    const plan = ids(opts.n).map((id) => ({ id, arrival: r() < opts.late ? a(Math.floor(r() * 90)) : a(0), departure: r() < opts.leave ? a(120 + Math.floor(r() * 100)) : null }));
    runTrajectory(eng, plan, { rng: r, endAt: a(240), restProbability: opts.rest, restMinMinutes: 5, restMaxMinutes: 25, transitionMinutes: 1, durationMedian: 34, durationLogSd: 0.3, outcome: (_t, rr) => scoreFromWinner(rr() < 0.5 ? 0 : 1, rr), idPrefix: sid, actor: 'gen', onEvent: (e) => events.push(e), assertInvariants: true, surpriseLoss: opts.loss && s === 1 ? { at: a(95), courts: [1] } : null });
    // post-hoc corrections on the closed session, through the real decider
    let n = 0; let e2 = eng;
    const cmd = (c: Command, t: number) => { const dd = decide(c, { engine: e2, now: t, actor: 'fixer', newId: () => `${sid}-fx${++n}` }); for (const ne of dd.events) { const e = { ...ne, id: `${sid}-f${++n}`, seq: ++seq, sessionId: sid, recordedAt: t, actor: 'fixer' } as DomainEvent; e2.apply(e); events.push(e); } };
    const done = eng.state.matchOrder.map((id) => eng.state.matches[id]).filter((m) => m.kind === 'ranked' && m.status === 'completed' && m.results.length);
    if (done.length >= 4) {
      cmd({ type: 'reopen', reason: 'audit' }, a(300));
      const flip = (m: any) => ({ gamesA: currentResult(m)!.score!.gamesB, gamesB: currentResult(m)!.score!.gamesA });
      cmd({ type: 'correctResult', matchId: done[0].id, score: flip(done[0]), reason: 'flip' }, a(301));
      cmd({ type: 'voidResult', matchId: done[1].id, reason: 'void' }, a(302));
      cmd({ type: 'voidResult', matchId: done[2].id, reason: 'void' }, a(303));
      cmd({ type: 'correctResult', matchId: done[2].id, score: flip({ results: [done[2].results[0]] }), reason: 'unvoid flipped' }, a(304));
      cmd({ type: 'correctResult', matchId: done[3].id, score: flip(done[3]), reason: 'flip' }, a(305));
      cmd({ type: 'correctResult', matchId: done[3].id, score: flip(done[3]), reason: 'flip back' }, a(306));
      cmd({ type: 'close' }, a(307));
      cmd({ type: 'reopen', reason: 'again' }, a(308));
      cmd({ type: 'close' }, a(309));
    }
    logs.push({ sessionId: sid, scheduledStart: base, events });
  }
  const { ms, replay } = appPoints(logs, ctx, dates);
  let ok = true; const notes: string[] = [];
  const allRec: any[] = [];
  for (const l of logs) {
    const rec = recount(l.events); allRec.push(...rec);
    const mine = myBoard(rec);
    const app = pointsBoard(ms.filter((m) => m.sessionId === l.sessionId)).rows;
    const st = replay.engines[l.sessionId].state; const all = st.matchOrder.map((id) => st.matches[id]);
    notes.push(`${l.sessionId}: events ${l.events.length}, ranked started ${all.filter((m) => m.kind === 'ranked' && m.startedAt !== null).length}, interrupted ${all.filter((m) => m.status === 'interrupted').length}, counted sets app ${ms.filter((m) => m.sessionId === l.sessionId).length} / recount ${rec.length}, points app ${app.reduce((s, r) => s + r.points, 0)} recount ${Object.values(mine).reduce((s, r) => s + r.points, 0)}, v2Error=${replay.engines[l.sessionId].v2Error}`);
    if (app.length !== Object.keys(mine).length) ok = false;
    for (const r of app) if (!mine[r.player] || mine[r.player].points !== r.points || mine[r.player].played !== r.played || mine[r.player].rank !== r.rank) { ok = false; notes.push(`   MISMATCH ${r.player} app ${r.points}/${r.played}/#${r.rank} recount ${JSON.stringify(mine[r.player])}`); }
    if (app.reduce((s, r) => s + r.points, 0) !== 2 * rec.length) ok = false;
  }
  const season = pointsBoard(ms).rows; const mineS = myBoard(allRec);
  for (const r of season) if (!mineS[r.player] || mineS[r.player].points !== r.points || mineS[r.player].rank !== r.rank) { ok = false; notes.push(`   SEASON MISMATCH ${r.player}`); }
  // season total = sum of session totals for every player
  for (const r of season) { const sum = logs.reduce((s, l) => s + (pointsBoard(ms.filter((m) => m.sessionId === l.sessionId)).rows.find((x) => x.player === r.player)?.points ?? 0), 0); if (sum !== r.points) { ok = false; notes.push(`   SUM MISMATCH ${r.player}`); } }
  // deleting session 1: replay without it leaves no residue of its matches or ledger
  const without = appPoints(logs.slice(1), ctx, dates);
  const resid = without.ms.filter((m) => m.sessionId === logs[0].sessionId).length;
  const sum2 = pointsBoard(without.ms).rows.reduce((s, r) => s + r.points, 0); const exp2 = 2 * logs.slice(1).reduce((s, l) => s + recount(l.events).length, 0);
  const freshLater = appPoints([logs[logs.length - 1]], ctx, dates);
  const lastId = logs[logs.length - 1].sessionId;
  const sameLast = JSON.stringify(pointsBoard(freshLater.ms).rows) === JSON.stringify(pointsBoard(ms.filter((m) => m.sessionId === lastId)).rows);
  check(`B ${label}: app standings == independent recount (points, played, rank; per session and season; season = sum of sessions)`, ok, `season points ${season.reduce((s, r) => s + r.points, 0)}, champions ${champions(season).join(',')}, ties at rank1=${champions(season).length}`);
  check(`B ${label}: removing session 1 leaves no residue (0 of its sets, total ${sum2} == ${exp2}); a session's board is independent of other sessions`, resid === 0 && sum2 === exp2 && sameLast);
  out.push(...notes.map((n) => '      ' + n));
  return { ms, logs };
}
genSeason('S1-legacy-12x3', { n: 12, courts: 3, sessions: 3, v2: false, seed: 11, rest: 0.05, late: 0, leave: 0, loss: false });
genSeason('S2-v2-17x3', { n: 17, courts: 3, sessions: 4, v2: true, seed: 22, rest: 0.15, late: 0.3, leave: 0.25, loss: false });
genSeason('S3-v2-9x2-loss', { n: 9, courts: 2, sessions: 3, v2: true, seed: 33, rest: 0.1, late: 0.2, leave: 0.1, loss: true });

// ================================================================ C. tie-breaks (docs/05 / 11.9)
{
  const mk = (id: string, s: string, a: string[], b: string[], ga: number, gb: number, pre: any = null): CompMatch => ({ id, sessionId: s, date: '2026-11-09', teams: [a, b], gamesA: ga, gamesB: gb, preSkill: pre });
  // W8: A 5 of 7, B 4 of 5
  const ms: CompMatch[] = [];
  let k = 0;
  for (let i = 0; i < 7; i++) ms.push(mk(`a${k++}`, 's', ['A', `x${i}`], [`y${i}`, `z${i}`], i < 5 ? 6 : 2, i < 5 ? 2 : 6));
  for (let i = 0; i < 5; i++) ms.push(mk(`b${k++}`, 's', ['B', `u${i}`], [`v${i}`, `w${i}`], i < 4 ? 6 : 2, i < 4 ? 2 : 6));
  const rows = pointsBoard(ms).rows;
  check('C1 W8: A (5 of 7) is champion over B (4 of 5, 80%)', champions(rows).join() === 'A' && rows.find((r) => r.player === 'B')!.rank === 2);
  // wins equal -> win rate; rate equal -> avg differential; all equal -> shared 1,1,3
  const t: CompMatch[] = [mk('1', 's', ['P', 'q1'], ['q2', 'q3'], 6, 0), mk('2', 's', ['R', 'q4'], ['q5', 'q6'], 6, 4), mk('3', 's', ['R', 'q7'], ['q8', 'q9'], 0, 6), mk('4', 's', ['T', 'r1'], ['r2', 'r3'], 6, 0), mk('5', 's', ['U', 'r4'], ['r5', 'r6'], 7, 6)];
  const rr = Object.fromEntries(pointsBoard(t).rows.map((r) => [r.player, r.rank]));
  // 1-win players: P(1/1,+6), q1 same, R (1/2), q4(1/1,+2), q8,q9 (1/1,+6), T,r1 (+6), U,r4 (+1)
  check('C2 order wins > exact win rate > exact avg differential; shared places (1,1,..)', rr.P === 1 && rr.T === 1 && rr.q8 === 1 && rr.q4 === 7 && rr.U === 8 && rr.R === 10, JSON.stringify(rr));
  // opposition tie-break skipped for whole group if one lacks it
  const o: CompMatch[] = [mk('1', 's', ['A', 'B'], ['C', 'D'], 6, 3, { A: 0, B: 0, C: 0.5, D: 0.5 }), mk('2', 's', ['E', 'F'], ['G', 'H'], 6, 3, { E: 0, F: 0, G: -0.5, H: -0.5 }), mk('3', 's', ['I', 'J'], ['K', 'L'], 6, 3, null)];
  const or = pointsBoard(o).rows; const rk = Object.fromEntries(or.map((r) => [r.player, r.rank]));
  check('C3 opposition tie-break skipped for the entire tied group when any member lacks it', rk.A === 1 && rk.E === 1 && rk.I === 1 && or.find((r) => r.player === 'A')!.tieBreakSkipped, JSON.stringify(rk));
  const or2 = pointsBoard(o.slice(0, 2)).rows; const rk2 = Object.fromEntries(or2.map((r) => [r.player, r.rank]));
  check('C3b opposition tie-break applies when all tied have it (A beat stronger opposition)', rk2.A === 1 && rk2.E === 3, JSON.stringify(rk2));
  // non-transitive tolerance probe: opposition a, a+0.9e-9, a+1.8e-9
  const eps = 0.9e-9;
  const o3: CompMatch[] = [0, 1, 2].map((i) => mk(`m${i}`, 's', [`W${i}`, `X${i}`], [`Y${i}`, `Z${i}`], 6, 3, { [`W${i}`]: 0, [`X${i}`]: 0, [`Y${i}`]: i * eps, [`Z${i}`]: i * eps }));
  const r3 = Object.fromEntries(pointsBoard(o3).rows.filter((r) => r.player.startsWith('W')).map((r) => [r.player, r.rank]));
  out.push(`      (C4 opposition tolerance 1e-9 is pairwise, hence non-transitive: W0,W1,W2 with opposition 0, 0.9e-9, 1.8e-9 get ranks ${JSON.stringify(r3)})`);
  // performance board thresholds
  const pm: CompMatch[] = [];
  for (let i = 0; i < 12; i++) pm.push(mk(`p${i}`, `s${i % 3}`, ['A', `a${i}`], [`b${i}`, `c${i}`], 6, 1));
  for (let i = 0; i < 11; i++) pm.push(mk(`q${i}`, `s${i % 3}`, ['B', `d${i}`], [`e${i}`, `f${i}`], 6, 0));
  for (let i = 0; i < 12; i++) pm.push(mk(`r${i}`, `s${i % 2}`, ['C', `g${i}`], [`h${i}`, `i${i}`], 6, 0));
  const pb = performanceBoard(pm);
  check('C5 performance board: 12 sets over 3 sessions qualifies; 11 sets or 2 sessions do not', pb.length === 1 && pb[0].player === 'A', pb.map((r) => r.player).join());
  check('C5b nobody qualifies -> empty board (no champion), requirement not lowered', performanceBoard(pm.slice(12)).length === 0);
  // duplicate id
  check('C6 the same match id twice is rejected by the board', tryCmd(() => pointsBoard([o[0], o[0]])).startsWith('ERR'));
  const zero = pointsBoard([o[0]], ['Z']);
  check('C7 zero-match player is listed as unranked, not ranked by rate', zero.unranked.join() === 'Z' && !zero.rows.some((r) => r.player === 'Z'));
}
console.log(out.join('\n'));
console.log(`\n${fails} failed checks`);
