// Independent recount: my ledger (what I tapped and saw) against every number the app showed or exported.
//   node recount.mjs v2
import fs from 'node:fs';
import path from 'node:path';
const name = process.argv[2] ?? 'v2';
const OUT = '/home/user/audit/2026-12-05-independent/app';
const L = JSON.parse(fs.readFileSync(path.join(OUT, `ledger-${name}.json`)));
const S = JSON.parse(fs.readFileSync(path.join(OUT, `scraped-${name}.json`)));
const csv = (f) => {
  const text = fs.readFileSync(path.join(OUT, `exports-${name}`, f), 'utf8').trim();
  const rows = [];
  for (const line of text.split('\n')) {
    const out = []; let cur = ''; let q = false;
    for (let i = 0; i < line.length; i++) { const c = line[i]; if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; } else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c; }
    out.push(cur); rows.push(out);
  }
  const [h, ...r] = rows;
  return r.map((x) => Object.fromEntries(h.map((k, i) => [k, x[i]])));
};
const mismatches = [];
const checks = [];
const eq = (what, mine, app) => { checks.push(what); if (String(mine) !== String(app)) mismatches.push({ what, mine, app }); };
const near = (what, mine, app, tol) => { checks.push(what); if (!(Math.abs(mine - app) <= tol)) mismatches.push({ what, mine, app, tolerance: tol }); };

// ---- my numbers
const P = {};
const pl = (n) => (P[n] ??= { name: n, wins: 0, losses: 0, counted: 0, started: 0, gf: 0, ga: 0, playedMin: 0, partialMin: 0 });
for (const n of Object.keys(L.players)) pl(n);
const counted = L.sets.filter((s) => s.status === 'completed' && s.score);
for (const s of L.sets) {
  if (!s.startedAt) continue;
  for (const n of [...s.teamA, ...s.teamB]) {
    const p = pl(n);
    p.started++;
    const min = (s.endedAt - s.startedAt) / 60000;
    if (s.status === 'interrupted') p.partialMin += min; else p.playedMin += min;
    if (s.status === 'completed' && s.score) {
      const a = s.teamA.includes(n);
      const [f, g] = a ? s.score : [s.score[1], s.score[0]];
      p.counted++; p.gf += f; p.ga += g;
      if (f > g) p.wins++; else p.losses++;
    }
  }
}
for (const [n, x] of Object.entries(L.players)) {
  const p = pl(n);
  p.readyMin = x.intervals.filter((i) => i.kind === 'ready').reduce((t, i) => t + (i.to - i.from) / 60000, 0);
  p.restMin = x.intervals.filter((i) => i.kind === 'resting').reduce((t, i) => t + (i.to - i.from) / 60000, 0);
}
const order = Object.values(P).filter((p) => p.counted > 0).sort((a, b) => b.wins - a.wins || b.wins / b.counted - a.wins / a.counted || (b.gf - b.ga) / b.counted - (a.gf - a.ga) / a.counted || a.name.localeCompare(b.name));
const tie = (a, b) => a.wins === b.wins && Math.abs(a.wins / a.counted - b.wins / b.counted) < 1e-9 && Math.abs((a.gf - a.ga) / a.counted - (b.gf - b.ga) / b.counted) < 1e-9;
order.forEach((p, i) => (p.rank = i > 0 && tie(p, order[i - 1]) ? order[i - 1].rank : i + 1));

// ---- totals
const check = S.standings.check ?? '';
eq('standings check line: wins', counted.length * 2, +(check.match(/(\d+) wins/) || [])[1]);
eq('standings check line: counted sets', counted.length, +(check.match(/from (\d+) counted/) || [])[1]);
eq('session header: sets counted', counted.length, +(S.standings.lead.match(/(\d+) sets? counted/) || [])[1]);
eq('session champion', order.filter((p) => p.rank === 1).map((p) => p.name).join(' and '), S.standings.lead.split('\n')[1]);

// ---- boards
for (const board of ['session', 'season', 'month']) {
  const rows = S.standings[board];
  eq(`${board} board: number of rows`, order.length, rows.length);
  eq(`${board} board: order`, order.map((p) => p.name).join(' > '), rows.map((r) => r.name).join(' > '));
  for (const r of rows) {
    const p = P[r.name];
    if (!p) { mismatches.push({ what: `${board} board lists unknown ${r.name}` }); continue; }
    eq(`${board} board ${r.name}: victories`, p.wins, r.points);
    eq(`${board} board ${r.name}: rank`, p.rank, r.rank);
    eq(`${board} board ${r.name}: sets`, p.counted, (r.detail.match(/^(\d+) set/) || [])[1]);
    eq(`${board} board ${r.name}: win %`, ((100 * p.wins) / p.counted).toFixed(1) + '%', (r.detail.match(/([\d.]+%) won/) || [])[1]);
    const d = (p.gf - p.ga) / p.counted;
    eq(`${board} board ${r.name}: games a set`, `${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d).toFixed(1)}`, (r.detail.match(/· ([+−]?[\d.]+) games a set/) || [])[1]);
  }
}
// ---- full table: Rank, Player, Wins, Losses, Sets, Win rate, Adjusted, Sessions, Sets played, Minutes
for (const t of S.standings.table) {
  const p = P[t[1]];
  if (!p) { mismatches.push({ what: `full table lists unknown ${t[1]}` }); continue; }
  eq(`full table ${t[1]}: wins`, p.wins, t[2]);
  eq(`full table ${t[1]}: losses`, p.losses, t[3]);
  eq(`full table ${t[1]}: sets`, p.counted, t[4]);
  eq(`full table ${t[1]}: sessions`, 1, t[7]);
  near(`full table ${t[1]}: minutes on court (finished sets)`, p.playedMin, +t[9], 1.5);
  p.tableSetsPlayed = +t[8];
  p.tableRank = t[0];
}
eq('full table: rows', Object.keys(P).length, S.standings.table.length);
// ---- player pages
for (const [n, pg] of Object.entries(S.players)) {
  const p = P[n];
  const res = pg.results.filter((r) => /^(Won|Lost)/.test(r));
  eq(`player page ${n}: Won rows`, p.wins, res.filter((r) => r.startsWith('Won')).length);
  eq(`player page ${n}: Lost rows`, p.losses, res.filter((r) => r.startsWith('Lost')).length);
  eq(`player page ${n}: rows for started sets`, p.started, pg.results.filter((r) => /Court \d · \d\d:\d\d/.test(r)).length);
  near(`player page ${n}: ranked play minutes`, p.playedMin, parseFloat(pg.kpis['Ranked play (completed)']), 1.5);
  near(`player page ${n}: partial minutes`, p.partialMin, parseFloat(pg.kpis['Partial (interrupted)']), 1.5);
  near(`player page ${n}: ready waiting minutes`, p.readyMin, parseFloat(pg.kpis['Ready waiting']) + parseFloat(pg.kpis['Reserved waiting']), 2);
  near(`player page ${n}: rest minutes`, p.restMin, parseFloat(pg.kpis['Voluntary rest']), 1.5);
  p.pageDelivered = +pg.kpis['Ranked sets delivered (top)'];
  // score orientation shown to the player
  p.confusingRows = res.filter((r) => { const m = r.match(/^(Won|Lost) (\d)–(\d)/); return m && ((m[1] === 'Won') !== (+m[2] > +m[3])); });
}
// ---- exports
const pc = csv('mmc-players.csv');
for (const r of pc) {
  const p = P[r.name];
  if (!p) { mismatches.push({ what: `players CSV lists unknown ${r.name}` }); continue; }
  eq(`players CSV ${r.name}: wins`, p.wins, r.wins);
  eq(`players CSV ${r.name}: losses`, p.losses, r.losses);
  eq(`players CSV ${r.name}: validated_sets`, p.counted, r.validated_sets);
  eq(`players CSV ${r.name}: rank`, p.counted ? p.tableRank : 'No ranked results', r.rank);
  near(`players CSV ${r.name}: ready_wait_min`, p.readyMin, +r.ready_wait_min, 2.5);
  near(`players CSV ${r.name}: rest_min`, p.restMin, +r.rest_min, 1);
  near(`players CSV ${r.name}: ranked_min`, p.playedMin, +r.ranked_min, 1);
  near(`players CSV ${r.name}: partial_min`, p.partialMin, +r.partial_min, 1);
  p.csvDelivered = +r.delivered_opportunities;
}
eq('players CSV: rows', Object.keys(P).length, pc.length);
const mc = csv('mmc-matches.csv');
const started = L.sets.filter((s) => s.startedAt);
eq('matches CSV: rows with a start time', started.length, mc.filter((m) => m.started_at).length);
const extra = mc.filter((m) => !m.started_at);
for (const s of started) {
  const m = mc.find((x) => +x.court === s.court && Math.abs(new Date(x.started_at) - s.startedAt) < 5000);
  if (!m) { mismatches.push({ what: `matches CSV: set ${s.id} (court ${s.court}) not found` }); continue; }
  const a = m.team_a.split(' & ').sort().join('&'), b = m.team_b.split(' & ').sort().join('&');
  const la = [...s.teamA].sort().join('&'), lb = [...s.teamB].sort().join('&');
  eq(`matches CSV set ${s.id}: teams`, `${la} v ${lb}`, `${a} v ${b}`);
  eq(`matches CSV set ${s.id}: score`, s.score ? s.score.join('-') : '', m.score && s.status !== 'voided' ? m.score : s.status === 'voided' ? '' : m.score);
  if (s.status === 'voided') s.csvVoid = { status: m.status, score: m.score, completion: m.completion, revisions: m.result_revisions };
  eq(`matches CSV set ${s.id}: status`, s.status === 'voided' ? 'completed' : s.status, m.status);
  near(`matches CSV set ${s.id}: end time (s)`, s.endedAt / 1000, new Date(m.ended_at) / 1000, 61);
}
// ---- "sets played" definitions
const delivered = Object.values(P).map((p) => ({ name: p.name, myStarted: p.started, myCounted: p.counted, tableSetsPlayed: p.tableSetsPlayed, pageDelivered: p.pageDelivered, csvDelivered: p.csvDelivered }));
const out = {
  ledger: { setsStarted: started.length, counted: counted.length, interrupted: L.sets.filter((s) => s.status === 'interrupted').length, voided: L.sets.filter((s) => s.status === 'voided').length, players: Object.keys(P).length },
  checks: checks.length, mismatches,
  standings: order.map((p) => ({ rank: p.rank, name: p.name, victories: p.wins, counted: p.counted, started: p.started, winRate: +(p.wins / p.counted).toFixed(3), gameDiffPerSet: +((p.gf - p.ga) / p.counted).toFixed(2), readyWaitMin: Math.round(p.readyMin), restMin: Math.round(p.restMin), courtMin: Math.round(p.playedMin + p.partialMin) })),
  setsPlayedDefinitions: delivered, voidedInCsv: L.sets.filter((s) => s.csvVoid).map((s) => ({ set: s.id, ...s.csvVoid })),
  confusingScoreRows: Object.values(P).flatMap((p) => (p.confusingRows ?? []).map((r) => `${p.name}: ${r}`)), cancelledRowsInMatchesCsv: extra.length,
};
fs.writeFileSync(path.join(OUT, `recount-${name}.json`), JSON.stringify(out, null, 1));
console.log(JSON.stringify({ ledger: out.ledger, checks: out.checks, mismatches: out.mismatches.length }, null, 1));
for (const m of mismatches) console.log('MISMATCH', JSON.stringify(m));
console.table(out.standings);
console.log(delivered.filter((d) => d.myStarted !== d.tableSetsPlayed || d.pageDelivered !== d.csvDelivered).slice(0, 20));
console.log('confusing rows', out.confusingScoreRows.length, out.confusingScoreRows.slice(0, 3), 'voided', JSON.stringify(out.voidedInCsv));
