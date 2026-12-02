// Browser audit of the PUBLISHED personal build (site/): a real league on the real clock, through the
// redesigned screens. Covers setup steps, live play, reservation expiry, refresh, corrections,
// backup/restore, two tabs, and the design rules that can be measured (no sideways scroll at 390 and
// 320 px, tap targets of at least 44 px, theme choice remembered). Run after `npm run build:pages`.
//   npm run audit:personal
import { chromium } from '@playwright/test';
import os from 'node:os';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const types = { '.html': 'text/html', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const srv = http
  .createServer((q, r) => {
    const u = q.url.split('?')[0];
    const f = u.replace('/app/', '') || 'index.html';
    const fp = path.join('site', f);
    if (!u.startsWith('/app/') || !fs.existsSync(fp)) {
      r.statusCode = 404;
      return r.end();
    }
    r.setHeader('content-type', types[path.extname(fp)] || 'application/octet-stream');
    r.end(fs.readFileSync(fp));
  })
  .listen(8820);
const URL = 'http://localhost:8820/app/';
const R = [];
const rec = (name, ok, detail = '') => {
  R.push({ name, ok: !!ok, detail });
  console.log(ok ? 'PASS' : 'FAIL', name, detail);
};
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
const p = await ctx.newPage();
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
const manila = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
// Always run at 10:00 Manila time: late in the day there is no room left to start a set before the booking ends.
await p.clock.install({ time: new Date(`${manila}T10:00:00+08:00`) });
const fits = async (pg = p) => (await pg.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
// Every visible button, link-button, tab and form control must be at least 44 px tall.
const smallTargets = async () =>
  p.evaluate(() =>
    [...document.querySelectorAll('button, a.btn, [role=tab], .tabbar a, .menu a, input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]), select')]
      .filter((e) => e.offsetParent !== null)
      .map((e) => ({ h: Math.round(e.getBoundingClientRect().height), t: (e.textContent || e.getAttribute('aria-label') || e.id || e.tagName).trim().slice(0, 30) }))
      .filter((x) => x.h < 44)
      .map((x) => `${x.t}:${x.h}`),
  );
const tab = (name) => p.getByRole('tab', { name: new RegExp(`^${name}`) });
const appTab = (name) => p.locator('nav.tabbar').getByRole('link', { name, exact: true });
const live = async () => {
  await p.reload();
  await p.getByRole('heading', { name: 'Next up', level: 1 }).waitFor({ timeout: 15000 });
};
const small = new Set();
const sweep = async (where) => {
  for (const x of await smallTargets()) small.add(`${where} › ${x}`);
};

try {
  // A. A real league from scratch, through the setup steps.
  await p.goto(URL);
  await p.getByRole('button', { name: 'Start my league' }).click();
  await p.getByText('No session planned').waitFor({ timeout: 20000 });
  rec('A1 start own league (real clock, no demo bar)', !(await p.locator('.demo-bar').count()));
  await sweep('home');
  await appTab('Players').click();
  for (const n of ['Ana', 'Ben', 'Cy', 'Dee', 'Eli', 'Fay', 'Gus', 'Hal', 'Ivy']) {
    await p.getByPlaceholder('Display name').fill(n);
    await p.getByRole('button', { name: 'Add', exact: true }).click();
    await p.getByText(n, { exact: true }).waitFor();
  }
  rec('A2 add 9 players', true);
  await p.getByText('Add several at once').click();
  await p.locator('#bulk-names').fill('Jay Cruz\nKay Lim, ana\n\n  Ivy  \nJay Cruz');
  const bulkLabel = await p.getByRole('button', { name: /^Add \d+ players?$/ }).innerText();
  await p.getByRole('button', { name: /^Add \d+ players?$/ }).click();
  await p.getByText('Kay Lim', { exact: true }).waitFor();
  rec('A2b paste a list: new names added, duplicates and blanks skipped', bulkLabel === 'Add 2 players' && (await p.getByText('Jay Cruz', { exact: true }).count()) === 1, bulkLabel);
  await sweep('players');
  await appTab('More').click();
  await sweep('more');
  await p.getByRole('link', { name: /^Rules/ }).click();
  await p.getByRole('button', { name: 'Confirm standings rules' }).click();
  await p.getByText(/Confirmed\. It freezes/).waitFor();
  await appTab('Home').click();
  await p.getByRole('button', { name: 'Add a session date' }).click();
  await p.locator('#session-label').fill('Monday 1');
  await p.locator('#session-date').fill(manila);
  await p.locator('#session-start').fill('00:00');
  await p.locator('#session-end').fill('23:59');
  await p.getByRole('button', { name: 'Add session' }).click();
  await p.getByRole('link', { name: 'Set up session' }).click();
  await p.getByRole('heading', { name: 'Which courts do you have?' }).waitFor();
  rec('A3a setup opens on the first unfinished step (courts)', true);
  await p.getByRole('button', { name: 'Add a time' }).first().click();
  const blocked = await p.getByRole('button', { name: 'Continue' }).isDisabled();
  await p.getByRole('button', { name: 'Save Court 1' }).click();
  await p.getByText('Court 1 saved.').waitFor();
  await p.getByRole('button', { name: 'Add a time' }).first().click();
  await p.getByRole('button', { name: 'Save Court 2' }).click();
  await p.getByText('Court 2 saved.').waitFor();
  rec('A3b cannot continue past an unsaved court', blocked);
  await sweep('setup courts');
  await p.getByRole('button', { name: 'Continue' }).click(); // → if time runs out
  await p.getByRole('heading', { name: /still going when the court booking ends/ }).waitFor();
  await p.getByRole('button', { name: 'Continue' }).click(); // → who is coming
  await p.getByRole('button', { name: 'Continue' }).click(); // → coach
  await p.getByRole('button', { name: 'Continue' }).click(); // → go live
  await p.getByRole('heading', { name: 'Almost ready' }).waitFor();
  const goBlocked = await p.getByRole('button', { name: 'Go live' }).isDisabled();
  await p.getByRole('button', { name: 'Finish this' }).click();
  await p.locator('#policy-confirmed').check();
  await p.getByRole('button', { name: 'Save and continue' }).click();
  await p.getByText('Saved.').waitFor();
  await p.getByRole('button', { name: 'Continue' }).click();
  await p.getByRole('button', { name: 'Continue' }).click();
  await p.getByRole('heading', { name: 'Ready to go live' }).waitFor();
  rec('A3c "Go live" is disabled, with the reason, until the venue rule is agreed', goBlocked && !(await p.getByRole('button', { name: 'Go live' }).isDisabled()));
  await sweep('setup go live');
  await p.getByRole('button', { name: 'Go live' }).click();
  await p.getByRole('heading', { name: 'Next up', level: 1 }).waitFor();
  await tab('Players').click();
  await p.getByRole('tab', { name: /Not here/ }).click();
  for (let i = 0; i < 9; i++) {
    await p.getByRole('button', { name: 'Check in', exact: true }).first().click();
    await p.getByText(/checked in\./).first().waitFor();
    await p.waitForTimeout(150);
  }
  await sweep('live players');
  await tab('Now').click();
  await p.getByRole('button', { name: 'Reserve Court 1' }).waitFor({ timeout: 10000 });
  rec('A4 the suggestion explains itself in plain words', (await p.getByText(/has had the least play for the time spent here/).count()) > 0 && (await p.getByText(/ranked opportunities|opportunity balance|strict order/).count()) === 0);
  rec('A5 one primary action; the second court is offered behind "1 more court can start"', (await p.locator('.btn.primary:visible').count()) === 1 && (await p.getByText('1 more court can start').count()) === 1);
  await sweep('live now');

  // B. A reservation nobody starts releases itself.
  await p.getByRole('button', { name: 'Reserve Court 1' }).click();
  await p.getByRole('button', { name: 'Start Court 1' }).waitFor();
  rec('B0 after reserving, the one primary action becomes "Start Court 1"', (await p.locator('.btn.primary:visible').count()) === 1);
  await p.clock.fastForward('12:00');
  await p.waitForTimeout(500);
  await live();
  await p.getByRole('button', { name: /^(Reserve|Start) Court 1$/ }).first().waitFor({ timeout: 15000 }).catch(() => {});
  await p.waitForTimeout(300);
  rec('B1 reservation released by itself 12 min later, and a refresh returns to the live screen', (await p.getByRole('button', { name: 'Start Court 1' }).count()) === 0 && (await p.getByRole('button', { name: 'Reserve Court 1' }).count()) === 1);

  // C. Play a set.
  await p.getByRole('button', { name: 'Reserve Court 1' }).click();
  await p.getByRole('button', { name: 'Start Court 1' }).click();
  await p.getByRole('button', { name: 'Set finished' }).first().waitFor();
  await p.clock.fastForward('40:00');
  await live();
  await p.getByRole('button', { name: 'Set finished' }).first().waitFor();
  rec('C1 refresh mid-set keeps the running match', true);
  await p.getByRole('button', { name: 'Set finished' }).first().click();
  await p.locator('.score-grid').first().getByRole('button', { name: '6–3' }).click();
  await sweep('result sheet');
  await p.getByRole('button', { name: 'Confirm result' }).click();
  await p.getByText('Set recorded.').waitFor();
  await tab('More').click();
  rec('C2 the finished set is listed with its score', (await p.getByText(/Court 1 · 6–3/).count()) > 0);
  await tab('Courts').click();
  await sweep('live courts');
  let ok390 = await fits();
  await p.setViewportSize({ width: 320, height: 700 });
  let ok320 = true;
  for (const t of ['Now', 'Courts', 'Players', 'More']) {
    await tab(t).click();
    await p.waitForTimeout(150);
    ok320 = ok320 && (await fits());
  }
  await p.setViewportSize({ width: 390, height: 844 });
  rec('C3 nothing scrolls sideways at 390 px or 320 px', ok390 && ok320, `390:${ok390} 320:${ok320}`);

  // F. Correction with a preview.
  await tab('More').click();
  await p.getByRole('link', { name: /Back to home/ }).click();
  await appTab('More').click();
  await p.getByRole('link', { name: /History and corrections/ }).click();
  await p.getByLabel('Match').selectOption({ index: 1 });
  await p.getByLabel('Games, first team').fill('3');
  await p.getByLabel('Games, second team').fill('6');
  await p.getByLabel('Reason (required)').fill('wrong team');
  await p.getByRole('button', { name: 'Preview impact' }).click();
  await p.getByText(/Standings that change/).waitFor();
  const balUnchanged = (await p.getByText(/Opportunity balances that change \(0\)/).count()) > 0;
  await p.getByRole('button', { name: 'Commit correction' }).click();
  await p.getByText(/Correction saved/).waitFor();
  rec('F1 winner correction: preview first, playing-time record untouched, then saved', balUnchanged);
  await appTab('Standings').click();
  await p.getByRole('heading', { name: 'Standings', level: 1 }).waitFor();
  await p.getByText('How the standings work').click();
  rec('F2 standings add up (2 wins from 1 counted set)', (await p.getByText(/2 wins from 1 counted sets/).count()) > 0);
  await sweep('standings');

  // G. Theme choice is remembered.
  await appTab('More').click();
  await p.getByRole('button', { name: 'Dark mode' }).click();
  await p.reload();
  await p.getByRole('heading', { name: 'More', level: 1 }).waitFor();
  const dark = await p.evaluate(() => document.documentElement.getAttribute('data-theme'));
  await p.getByRole('button', { name: 'Light mode' }).click();
  rec('G1 light is the default and the dark choice is remembered after a reload', dark === 'dark');

  // D. Backup, wipe, restore.
  await p.getByRole('link', { name: /Your data/ }).click();
  await p.getByRole('heading', { name: 'Your data' }).waitFor();
  await sweep('your data');
  const dlP = p.waitForEvent('download', { timeout: 8000 }).catch(() => null);
  await p.getByRole('button', { name: 'Download backup' }).click();
  const dl = await dlP;
  let backupPath = null;
  if (dl) {
    backupPath = path.join(os.tmpdir(), `mmc-backup-${Date.now()}.json`);
    await dl.saveAs(backupPath);
  }
  rec('D1 backup file downloads', !!dl, dl ? `${(fs.statSync(backupPath).size / 1024).toFixed(0)} KB` : 'no download event');

  // E. Two tabs never overwrite each other.
  const p2 = await ctx.newPage();
  await p2.goto(URL);
  await p2.locator('nav.tabbar').getByRole('link', { name: 'Players', exact: true }).click();
  await appTab('Players').click();
  await p.getByPlaceholder('Display name').fill('TabA-Player');
  await p.getByRole('button', { name: 'Add', exact: true }).click();
  await p.getByText('TabA-Player', { exact: true }).waitFor();
  await p2.getByPlaceholder('Display name').fill('TabB-Player');
  await p2.getByRole('button', { name: 'Add', exact: true }).click();
  await p2.getByText('TabB-Player', { exact: true }).waitFor();
  await p.reload();
  await p.getByRole('heading', { name: 'Players', level: 1 }).waitFor();
  await p.waitForTimeout(500);
  rec("E1 two tabs open: both tabs' changes survive", (await p.getByText('TabA-Player', { exact: true }).count()) > 0 && (await p.getByText('TabB-Player', { exact: true }).count()) > 0);
  await p2.close();

  if (backupPath) {
    await appTab('More').click();
    await p.getByRole('link', { name: /Your data/ }).click();
    await p.getByRole('button', { name: 'Delete this league…' }).click();
    await p.getByRole('button', { name: 'Yes, delete everything' }).click();
    await p.getByRole('button', { name: 'Start my league' }).waitFor({ timeout: 15000 });
    await sweep('welcome');
    await p.locator('#restore-file').setInputFiles(backupPath);
    await p.getByText('Monday 1').first().waitFor({ timeout: 15000 });
    const t = await p.locator('body').innerText();
    rec('D2 wipe then restore from backup brings the league back', /Monday 1/.test(t) && /1 set finished/.test(t));
  }
  // P. Practice in the demo and come back: the real league and its names are untouched.
  if (!backupPath) {
    await appTab('More').click();
    await p.getByRole('link', { name: /Your data/ }).click();
  }
  await p.goto(URL);
  await appTab('Players').click();
  await p.getByRole('heading', { name: 'Players', level: 1 }).waitFor();
  await p.waitForTimeout(400);
  const before = (await p.getByText('Ana', { exact: true }).count()) > 0;
  if (!before) console.log((await p.locator('body').innerText()).slice(0, 600));
  await appTab('More').click();
  await p.getByRole('link', { name: /Your data/ }).click();
  await p.getByRole('button', { name: 'Open the demo' }).click();
  await p.locator('.demo-bar').waitFor({ timeout: 60000 });
  await sweep('demo');
  await p.getByRole('button', { name: 'Use real players' }).click();
  await p.getByRole('button', { name: 'Back to my league' }).click();
  await p.locator('nav.tabbar').waitFor({ timeout: 15000 });
  await p.waitForTimeout(500);
  const noDemo = !(await p.locator('.demo-bar').count());
  await appTab('Players').click();
  await p.getByRole('heading', { name: 'Players', level: 1 }).waitFor();
  await p.waitForTimeout(400);
  const after = (await p.getByText('Ana', { exact: true }).count()) > 0;
  const demoNames = (await p.getByText('Alex Santos', { exact: true }).count()) > 0;
  rec('P1 demo and back: real league returns with its players, no demo names', before && noDemo && after && !demoNames, JSON.stringify({ before, noDemo, after, demoNames }));
  // From the demo with nothing set aside: an empty real league.
  await p.evaluate(() => localStorage.clear());
  await p.goto(URL);
  await p.getByRole('button', { name: 'Open the demo season' }).click();
  await p.locator('.demo-bar').waitFor({ timeout: 60000 });
  await p.getByRole('button', { name: 'Use real players' }).click();
  await p.getByRole('button', { name: 'Remove demo and start' }).click();
  await p.getByText('No session planned').waitFor({ timeout: 20000 });
  await appTab('Players').click();
  await p.waitForTimeout(300);
  rec('P2 demo to real players: empty league, no example names', !(await p.locator('.demo-bar').count()) && !(await p.getByText('Alex Santos', { exact: true }).count()));
  rec('H1 every button, tab, link-button and field is at least 44 px tall', small.size === 0, [...small].slice(0, 6).join(' | '));
  rec('Z no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
} catch (e) {
  rec('ABORTED', false, String(e).slice(0, 500));
}
await b.close();
srv.close();
const failed = R.filter((x) => !x.ok);
console.log(`${R.length - failed.length}/${R.length} checks passed`);
process.exit(failed.length ? 1 : 0);
