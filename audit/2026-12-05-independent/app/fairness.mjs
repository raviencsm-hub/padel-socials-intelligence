// Summary of the fairness observations recorded at every assignment.  node fairness.mjs v2
import fs from 'node:fs';
const name = process.argv[2] ?? 'v2';
const L = JSON.parse(fs.readFileSync(`/home/user/audit/2026-12-05-independent/app/ledger-${name}.json`));
let withIssue = 0, kept = 0, sameMatch = 0;
for (const a of L.assignments) {
  const issues = a.my?.issues ?? [];
  const k = a.partner?.keptTogether ?? [];
  const w = a.partner?.winnersInSameMatch ?? [];
  if (issues.length) withIssue++;
  if (k.length) kept++;
  if (w.length) sameMatch++;
  const leftOut = (a.my?.leftOut ?? []).map((x) => `${x.name.replace('Tester ', 'T')}(${x.sets}s,${Math.round(x.waitMin)}m)`).join(' ');
  const sel = (a.my?.selected ?? []).map((x) => `${x.name.replace('Tester ', 'T')}(${x.sets}s,${Math.round(x.waitMin)}m)`).join(' ');
  console.log(`#${a.n} ${a.time} C${a.court} ${a.mode} set ${a.setId ?? '-'} | plays: ${sel} | left out: ${leftOut || '-'}${issues.length ? ' | ISSUES: ' + issues.slice(0, 3).join('; ') : ''}${k.length ? ' | WINNERS KEPT TOGETHER: ' + k.join(', ') : ''}${w.length && !k.length ? ' | winners in same match, opposed: ' + w.join(', ') : ''}`);
  if (process.argv[3] === 'q') console.log('    app queue:', (a.appQueue ?? []).map((r) => `${r.name.replace('Tester ', 'T')} [${r.info}]`).join(', '), '\n    summary:', a.summary);
}
console.log({ assignments: L.assignments.length, withIssue, winnersKeptTogether: kept, winnersSameMatchOpposed: sameMatch - kept });
console.log('IDLE / NO SUGGESTION moments with 4+ ready by my count:');
for (const i of L.idle.filter((x) => x.readyCount >= 4)) console.log(` ${i.time} ready=${i.readyCount} [${i.ready.map((r) => r.name.replace('Tester ', 'T')).join(' ')}] reasons=${JSON.stringify(i.reasons)}`);
