import { fit, publish, canonicalize, DEFAULT_ACR_CONFIG, sessionChallengeIndex, type AcrMatch } from '../../../src/domain/v2/acr';
import { shadowEvaluation } from '../../../src/domain/v2/shadow';
import { performanceIndex } from '../../../src/domain/v2/performance';
import { setWinProbability, matchLoglik, LEGAL_SCORES } from '../../../src/domain/v2/likelihood';
import type { CompMatch } from '../../../src/domain/competition';
const log = console.log;
const tryF = (f: () => any) => { try { return f(); } catch (e: any) { return `THROWS ${e.constructor.name}: ${e.message}`; } };
const m = (id: string, week: number, a: string, b: string, ga: number, gb: number): AcrMatch => ({ id, week, teamA: [a[0], a[1]], teamB: [b[0], b[1]], gamesA: ga, gamesB: gb });
const base = [m('s1', 0, 'AB', 'CD', 6, 2), m('s2', 0, 'AC', 'BD', 6, 1), m('s3', 0, 'AD', 'BC', 6, 3), m('s4', 1, 'AB', 'CD', 6, 4), m('s5', 2, 'EF', 'AB', 7, 5)];
// 1 order independence and repeatability
const r1 = fit(base, 2); const r2 = fit([...base].reverse(), 2); const r3 = fit(base, 2);
log(`X1 shuffled input: checksum equal=${r1.inputChecksum === r2.inputChecksum}; max |dx|=${Math.max(...Object.keys(r1.players).map((p) => Math.abs(r1.players[p].x - r2.players[p].x)))}; repeat bit-identical=${JSON.stringify(r1.players) === JSON.stringify(r3.players)}`);
// 2 no future leakage in a fit
const r4 = fit(base, 1); const r5 = fit(base.filter((x) => x.week <= 1), 1);
log(`X2 fit as of week 1 ignores week-2 evidence: identical=${JSON.stringify(r4.players) === JSON.stringify(r5.players)}; E,F absent=${!('E' in r4.players)}; prediction for an unseen pair EF v AB = ${r4.predictSetWin(['E', 'F'], ['A', 'B']).toFixed(4)}`);
// 3 duplicates
log(`X3 same match id twice: ${tryF(() => fit([...base, base[0]], 2))}`);
log(`X3 same id, different revision numbers (old + corrected both passed): ${tryF(() => fit([...base, { ...base[0], gamesA: 2, gamesB: 6, revision: 2 }], 2))}`);
const dup = fit([...base, { ...base[0], id: 's1-copy' }], 2);
log(`X3 same set under a second id is counted twice (engine cannot know): A ${r1.players.A.rating.toFixed(3)} -> ${dup.players.A.rating.toFixed(3)}`);
log(`X3 illegal score 6-5: ${tryF(() => fit([m('z', 0, 'AB', 'CD', 6, 5)], 0))};  player on both teams: ${tryF(() => fit([m('z', 0, 'AB', 'AC', 6, 3)], 0))}`);
// 4 non-converged fit: what does predictSetWin return, and can it be published
const bad = fit(base, 2, { ...DEFAULT_ACR_CONFIG, maxIterations: 1 });
log(`X4 forced non-convergence (1 iteration): converged=${bad.converged} covarianceValid=${bad.covarianceValid} sigma(A)=${bad.players.A.sigma} interval=${bad.players.A.interval}; predictSetWin still returns ${bad.predictSetWin(['A', 'B'], ['C', 'D']).toFixed(4)} (variance treated as 0, no flag on the number); good fit gives ${r1.predictSetWin(['A', 'B'], ['C', 'D']).toFixed(4)}`);
log(`X4 publish(non-converged): ${tryF(() => publish([], bad, 1, 1))}`);
log(`X4 publish(stale watermark): ${tryF(() => publish([], r1, 1, 2))};  publish(ok) -> version ${(publish([], r1, 2, 2) as any)[0].version}`);
// 5 starting point, no ceiling, below 1
const one = fit([], 0, DEFAULT_ACR_CONFIG, { A: 0, B: 0 });
log(`X5 unplayed entrants: x=${one.players.A.x} rating=${one.players.A.rating} sigma=${one.players.A.sigma} status=${one.players.A.status}`);
const many: AcrMatch[] = []; for (let i = 0; i < 60; i++) many.push(m(`w${i}`, Math.floor(i / 6), i % 3 === 0 ? 'AB' : i % 3 === 1 ? 'AC' : 'AD', i % 3 === 0 ? 'CD' : i % 3 === 1 ? 'BD' : 'BC', 6, 0));
const big = fit(many, 9);
log(`X5 60 straight 6-0 wins for A: rating A=${big.players.A.rating.toFixed(2)}, others ${['B', 'C', 'D'].map((p) => big.players[p].rating.toFixed(3))}; sigma A=${big.players.A.sigma!.toFixed(3)} status=${big.players.A.status} (${big.players.A.statusReasons.join('; ')})`);
// 6 uncertainty shrinks with evidence
const sig: string[] = []; const ev: AcrMatch[] = []; const ps = 'ABCDEFGH';
let seed = 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
for (let i = 0; i < 64; i++) { const sh = ps.split('').sort(() => rnd() - 0.5); ev.push(m(`u${String(i).padStart(2, '0')}`, Math.floor(i / 8), sh[0] + sh[1], sh[2] + sh[3], 6, [2, 3, 4][i % 3])); if ([0, 3, 7, 15, 31, 63].includes(i)) { const f = fit(ev, Math.floor(i / 8)); const s = Object.values(f.players).map((p) => p.sigma!); sig.push(`${i + 1} sets: mean sigma ${(s.reduce((a, b) => a + b, 0) / s.length).toFixed(3)}`); } }
log(`X6 ${sig.join(' | ')}`);
const fin = fit(ev, 7); log(`X6 statuses after 64 sets among 8 players (32 each): ${Object.values(fin.players).map((p) => `${p.player}:${p.sets}/${p.status}/${p.sigma!.toFixed(2)}`).join(' ')}`);
// 7 SCI
log(`X7 SCI: open ln1.2, live +0.4 -> ${Math.exp(sessionChallengeIndex(Math.log(1.2), Math.log(1.2) + 0.4, true)).toFixed(5)} (doc W7: 1.46568); delta 2.0 -> +${(sessionChallengeIndex(0, 2, true)).toFixed(2)}; did not play -> ${sessionChallengeIndex(0.3, 0.9, false)}`);
// 8 shadow evaluation: weeks, and whether "frozen" predictions change after a later correction of an earlier session
const cm = (id: string, sid: string, date: string, a: string, b: string, ga: number, gb: number): CompMatch => ({ id, sessionId: sid, date, teams: [[a[0], a[1]], [b[0], b[1]]], gamesA: ga, gamesB: gb });
const s1 = [cm('a1', 'S1', '2026-11-09', 'AB', 'CD', 6, 2), cm('a2', 'S1', '2026-11-09', 'AC', 'BD', 6, 1), cm('a3', 'S1', '2026-11-09', 'AD', 'BC', 6, 3)];
const s2 = [cm('b1', 'S2', '2026-11-16', 'AB', 'CD', 6, 4), cm('b2', 'S2', '2026-11-16', 'AC', 'BD', 3, 6)];
const rep1 = shadowEvaluation([...s1, ...s2], ['S1', 'S2']);
const s1c = [{ ...s1[0], gamesA: 2, gamesB: 6 }, s1[1], s1[2]]; // session-1 result corrected AFTER session 2 was played
const rep2 = shadowEvaluation([...s1c, ...s2], ['S1', 'S2']);
log(`X8 shadow report session-2 mean log loss: before the late correction ${rep1.sessions[1].meanLogLoss!.toFixed(5)}, after it ${rep2.sessions[1].meanLogLoss!.toFixed(5)}  -> the 'frozen' session-2 predictions are recomputed from current (corrected) history, not stored`);
log(`X8 report keys: ${Object.keys(rep1).join(', ')}; contains any player id: ${/"[A-D]"/.test(JSON.stringify(rep1))}`);
const thu = shadowEvaluation([...s1.map((x) => ({ ...x, date: '2026-11-12' })), ...s2], ['S1', 'S2']);
log(`X8 sessions on Thu 12 Nov and Mon 16 Nov (different Monday weeks): evidenceSetsBefore=${thu.sessions.map((s) => s.evidenceSetsBefore)}; week index used = floor(days since first session / 7) = ${Math.floor(4 / 7)} for both (docs/11.3: week = Monday in community timezone)`);
// 9 Performance Index
const pm = (id: string, a: string, b: string, ga: number, gb: number, q: number | null) => ({ id, teams: [[a[0], a[1]], [b[0], b[1]]] as [string[], string[]], gamesA: ga, gamesB: gb, qA: q });
const pi1 = performanceIndex([pm('1', 'AB', 'CD', 6, 3, 0.5)]);
log(`X9 one set, q=0.5: ${pi1.map((r) => `${r.player}: PI=${r.pi} se=${r.se} n=${r.n}`).join(' | ')}`);
const pi2 = performanceIndex([pm('1', 'AB', 'CD', 6, 3, 1), pm('2', 'AB', 'CD', 3, 6, 1), pm('3', 'AB', 'CD', 6, 3, null)], ['Z']);
log(`X9 q=1 twice (one upset), one missing: ${pi2.map((r) => `${r.player}: PI=${r.pi} se=${r.se} n=${r.n} missing=${r.missing} available=${r.available}`).join(' | ')}`);
log(`X9 doc formula check, wins 3 of 4 at q=.6,.6,.4,.5: PI=${performanceIndex([pm('1', 'AB', 'CD', 6, 3, 0.6), pm('2', 'AB', 'CD', 6, 3, 0.6), pm('3', 'AB', 'CD', 6, 3, 0.4), pm('4', 'AB', 'CD', 3, 6, 0.5)])[0].pi} (hand: (0.4+0.4+0.6-0.5)/4=0.225), se=${performanceIndex([pm('1', 'AB', 'CD', 6, 3, 0.6), pm('2', 'AB', 'CD', 6, 3, 0.6), pm('3', 'AB', 'CD', 6, 3, 0.4), pm('4', 'AB', 'CD', 3, 6, 0.5)])[0].se} (hand: sqrt(.24+.24+.24+.25)/4=${Math.sqrt(0.97) / 4})`);
log(`X9 invalid inputs: q=1.2 ${tryF(() => performanceIndex([pm('1', 'AB', 'CD', 6, 3, 1.2)]))}; duplicate id ${tryF(() => performanceIndex([pm('1', 'AB', 'CD', 6, 3, 0.5), pm('1', 'AB', 'CD', 6, 3, 0.5)]))}; illegal score 9-1 accepted=${typeof tryF(() => performanceIndex([pm('1', 'AB', 'CD', 9, 1, 0.5)])) !== 'string'}; player on both teams accepted=${typeof tryF(() => performanceIndex([pm('1', 'AB', 'AC', 6, 1, 0.5)])) !== 'string'}`);
// 10 likelihood identities
let tot = 0; for (const [a, b] of LEGAL_SCORES) tot += Math.exp(matchLoglik(0.37, a, b, 0.25).logL);
let info = (sm: number, d = 0) => LEGAL_SCORES.reduce((s, [a, b]) => { const r = matchLoglik(d, a, b, sm); return s + Math.exp(r.logL) * r.d1 * r.d1; }, 0);
log(`X10 14 marginal score probabilities at d=0.37 sum to ${tot.toFixed(12)}; P(6-0|d=0,sm=0)=${Math.exp(matchLoglik(0, 6, 0, 0).logL)} P(7-6)=${Math.exp(matchLoglik(0, 7, 6, 0).logL)}; Q(d=0)=${setWinProbability(0, 0, 0.25)}`);
log(`X10 Fisher information about d from ONE set at d=0: sigma_match 0 -> ${info(0).toFixed(3)}; 0.25 -> ${info(0.25).toFixed(3)}; 0.5 -> ${info(0.5).toFixed(3)}; 1.0 -> ${info(1).toFixed(3)}   (prior precision of d = 1/(4*sigma0^2) = ${1 / (4 * 0.25)})`);
