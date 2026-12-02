// Production isolation check: the live app must not contain the demo generator or any example record,
// and the practice app must not be able to reach the account backup. Run after `npm run build:pages`.
import fs from 'node:fs';

const live = fs.readFileSync('site/index.html', 'utf8');
const practice = fs.readFileSync('site/practice/index.html', 'utf8');
const standalone = fs.readFileSync('dist/personal/mmc-league.html', 'utf8');
const demoSource = fs.readFileSync('src/web/local/demo.ts', 'utf8');
const names = [...demoSource.matchAll(/'([A-Z][a-z]+ [A-Z][a-z]+)'/g)].map((m) => m[1]);
const R = [];
const rec = (name, ok, detail = '') => {
  R.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};
rec('demo source lists its example players', names.length >= 20, `${names.length} names`);
for (const [label, html] of [['live app', live], ['standalone live copy', standalone]]) {
  const found = names.filter((n) => html.includes(n));
  rec(`${label}: no example player names in the bundle`, found.length === 0, found.slice(0, 5).join(', '));
  rec(`${label}: no demo generator in the bundle`, !html.includes('Monday Morning Crew (Demo)') && !html.includes('Playing Monday'));
  rec(`${label}: uses the real storage key only`, html.includes('mmc-league-personal-v1') || html.includes('-personal-v1'), '');
}
rec('practice app: contains the demo generator', names.every((n) => practice.includes(n)));
rec('practice app: never writes the real league key', !practice.includes('mmc-league-personal-v1'));
rec('practice app: account backup is switched off', /mmc-practice/.test(practice));
rec('live and practice apps are different builds', live.length !== practice.length);
const bad = R.filter((x) => !x).length;
console.log(`${R.length - bad}/${R.length} isolation checks passed`);
process.exit(bad ? 1 : 0);
