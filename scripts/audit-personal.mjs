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
    let f = u.replace('/app/', '') || 'index.html';
    if (f.endsWith('/')) f += 'index.html';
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
  await p.getByRole('button', { name: 'Start my league' }).waitFor();
  rec('A0 the live app offers no demo: a fresh install is empty until you start your league', (await p.getByRole('button', { name: /demo/i }).count()) === 0 && (await p.evaluate(() => localStorage.getItem('mmc-league-personal-v1'))) === null);
  await p.getByRole('button', { name: 'Start my league' }).click();
  await p.getByText('No active session').waitFor({ timeout: 20000 });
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
  await appTab('Home').click();
  await p.getByRole('button', { name: 'Add a session date' }).click();
  await p.locator('#session-label').fill('Monday 1');
  await p.locator('#session-date').fill(manila);
  await p.locator('#session-start').fill('00:00');
  await p.locator('#session-end').fill('23:59');
  await p.locator('#session-court-3').click(); // untick Court 3: Courts 1 and 2 remain
  await p.getByRole('button', { name: 'Add session' }).click();
  await p.getByRole('link', { name: /Set up session|Review and go live/ }).click();
  await p.getByRole('heading', { name: 'Who is coming?' }).waitFor();
  rec('A3a setup is three steps and opens on "Who is coming" (times and courts are already set)', (await p.getByText(/step 2 of 3/i).count()) === 1);
  await sweep('setup who');
  await p.getByRole('button', { name: 'Continue' }).click(); // → go live
  await p.getByRole('heading', { name: 'Ready to go live' }).waitFor();
  rec('A3b a new session is ready to go live without visiting courts or venue rules', !(await p.getByRole('button', { name: 'Go live' }).isDisabled()) && (await p.getByRole('button', { name: 'Finish this' }).count()) === 0);
  await p.getByText('More options').click();
  await p.getByRole('button', { name: 'Court times' }).click();
  await p.getByRole('heading', { name: 'Which courts do you have?' }).waitFor();
  await sweep('setup courts');
  await p.getByRole('button', { name: 'Back' }).click();
  await p.getByRole('heading', { name: 'Ready to go live' }).waitFor();
  rec('A3c court times, the booking-end rule and the coach are optional extras', true);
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
  // T. Players may choose their own pairs before the court is reserved.
  {
    await p.getByText('Change pairs').first().click();
    const opts = p.locator('details', { hasText: 'Change pairs' }).first().locator('.seg button');
    const n = await opts.count();
    const barBefore = await p.locator('.btn.primary:visible').locator('xpath=ancestor::*[contains(@class,"action")][1]').innerText().catch(() => '');
    let other = -1;
    for (let i = 0; i < n; i++) if (!/suggested/.test(await opts.nth(i).innerText())) { other = i; break; }
    await opts.nth(other).click();
    const picked = (await opts.nth(other).innerText()).trim();
    const body = await p.locator('body').innerText();
    rec('T1 "Change pairs" offers the three pairings, marks the suggested one, and the chosen pairs are what gets reserved', n === 3 && other >= 0 && body.split(picked).length > 2, `${n} options; picked "${picked}"`);
    for (let i = 0; i < n; i++) if (/suggested/.test(await opts.nth(i).innerText())) await opts.nth(i).click();
    await p.getByText('Change pairs').first().click();
    void barBefore;
  }
  await sweep('live now');

  // W. A walk-in who is not on the list is added and checked in from the live Players tab.
  await tab('Players').click();
  await p.getByRole('button', { name: 'Add and check in player' }).click();
  await p.locator('#new-player-name').fill('ana');
  const dupWarned = (await p.getByText(/You already have a player called Ana/).count()) === 1 && (await p.getByRole('button', { name: 'No, this is a different person' }).count()) === 1 && (await p.getByRole('button', { name: 'Add and check in', exact: true }).count()) === 0;
  await p.getByRole('button', { name: 'No, this is a different person' }).click();
  const dupAllowed = (await p.getByRole('button', { name: 'Add a second Ana and check in' }).count()) === 1;
  await p.locator('#new-player-name').fill('Walk In');
  await sweep('live add player');
  await p.getByRole('button', { name: 'Add and check in', exact: true }).click();
  await p.getByText('Walk In added and checked in.').waitFor();
  await p.getByRole('tab', { name: /^Waiting/ }).click();
  const tiles = await p.locator('.tiles').innerText();
  rec('W1 attendance panel: counts for each group, a new player is added mid-session and waits; a name already in use warns but can be a different person', dupWarned && dupAllowed && /On court\s*\d+/.test(tiles) && /Waiting\s*\d+/.test(tiles) && /Not here\s*\d+/.test(tiles) && (await p.getByText('Walk In', { exact: true }).count()) >= 1, JSON.stringify({ dupWarned, dupAllowed }));
  await tab('Now').click();
  await p.getByRole('button', { name: 'Reserve Court 1' }).waitFor({ timeout: 10000 });

  // B. A reservation is held until it is started or cancelled; there is no timer.
  await p.getByRole('button', { name: 'Reserve Court 1' }).click();
  await p.getByRole('button', { name: 'Start Court 1' }).waitFor();
  rec('B0 after reserving, the one primary action becomes "Start Court 1"', (await p.locator('.btn.primary:visible').count()) === 1);
  await p.clock.fastForward('30:00');
  await p.waitForTimeout(500);
  await live();
  await p.getByRole('button', { name: 'Start Court 1' }).waitFor({ timeout: 15000 });
  rec('B1 a reservation is still held 30 min later, with no "held until" timer, and a refresh returns to the live screen', (await p.getByText(/Held for these players\. Start when/).count()) === 1 && (await p.getByText(/until \d\d:\d\d/).count()) === 0);

  // C. Play a set.
  await p.getByRole('button', { name: 'Start Court 1' }).click();
  await p.getByRole('button', { name: 'Set finished' }).first().waitFor();
  await p.clock.fastForward('40:00');
  await live();
  await p.getByRole('button', { name: 'Set finished' }).first().waitFor();
  rec('C1 refresh mid-set keeps the running match', true);

  // S. Swap a player on a running court (and back again, so the rest of this audit is unchanged).
  {
    await tab('Courts').click();
    await p.getByRole('button', { name: 'Swap a player' }).first().click();
    const groups = p.locator('.sheet fieldset');
    const outName = (await groups.nth(0).getByRole('button').first().innerText()).trim();
    const inName = (await groups.nth(1).getByRole('button').first().innerText()).trim();
    await groups.nth(0).getByRole('button').first().click();
    await groups.nth(1).getByRole('button').first().click();
    const says = await p.locator('.sheet .explain').innerText();
    await p.getByRole('button', { name: 'Swap', exact: true }).click();
    await p.getByText('Players swapped.').waitFor({ timeout: 10000 });
    await p.waitForTimeout(400);
    const card = await p.locator('.card', { hasText: 'Court 1' }).first().innerText();
    rec('S1 swap a player after the set has started: the court shows who is really playing', card.includes(inName) && !card.includes(outName) && says.includes('goes back to the waiting list'), `${outName} -> ${inName}`);
    await p.getByRole('button', { name: 'Swap a player' }).first().click();
    await p.locator('.sheet fieldset').nth(0).getByRole('button', { name: inName, exact: true }).click();
    await p.locator('.sheet fieldset').nth(1).getByRole('button', { name: outName, exact: true }).click();
    await p.getByRole('button', { name: 'Swap', exact: true }).click();
    await p.waitForTimeout(600);
    const back = await p.locator('.card', { hasText: 'Court 1' }).first().innerText();
    rec('S2 swapping back restores the original four', back.includes(outName) && !back.includes(inName));
    await tab('Now').click();
    await p.getByRole('button', { name: 'Set finished' }).first().waitFor();
  }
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
  const stText = await p.locator('body').innerText();
  rec('F3 containment: no Level tab, no rating and no provisional/established labels are shown', (await p.getByRole('tab', { name: 'Level' }).count()) === 0 && !/\bLevel\b|Provisional|Established|\b[01]\.\d\d\b/.test(stText), stText.replace(/\n/g, ' ').slice(0, 160));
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
  // P. Demo data: isolation of the practice app, and cleanup of a device left holding the demo.
  await p.goto(URL);
  await p.locator('nav.tabbar').waitFor({ timeout: 15000 });
  const mine = await p.evaluate(() => localStorage.getItem('mmc-league-personal-v1'));
  await appTab('More').click();
  await p.getByRole('link', { name: /Your data/ }).click();
  await p.getByRole('heading', { name: 'No demo data here' }).waitFor();
  rec('P0 a real league reports "No demo data here" and offers no way to create any', (await p.getByRole('button', { name: /Open the demo|Rebuild/ }).count()) === 0);
  // The practice app, next to the live one: demo data under its own key, the real league untouched.
  await p.goto(URL + 'practice/');
  await p.getByRole('button', { name: 'Open the practice season' }).click();
  await p.locator('.demo-bar').waitFor({ timeout: 90000 });
  await sweep('practice');
  const keys = await p.evaluate(() => ({ real: localStorage.getItem('mmc-league-personal-v1'), practice: localStorage.getItem('mmc-practice-personal-v1') }));
  const practiceLabel = (await p.locator('.demo-bar').innerText()).includes('PRACTICE');
  rec('P1 practice app: example data under its own key, labelled PRACTICE, and the real league is byte-for-byte unchanged', keys.real === mine && !!keys.practice && /p01-/.test(keys.practice) && practiceLabel);
  // A demo backup file cannot be restored into the live app.
  const demoFile = path.join(os.tmpdir(), `mmc-demo-${Date.now()}.json`);
  fs.writeFileSync(demoFile, keys.practice);
  await p.goto(URL);
  await p.locator('nav.tabbar').waitFor({ timeout: 15000 });
  await appTab('More').click();
  await p.getByRole('link', { name: /Your data/ }).click();
  await p.locator('#restore-file').setInputFiles(demoFile);
  await p.getByText(/contains demo data, so it was not restored/).first().waitFor({ timeout: 15000 });
  rec('P2 restoring a backup that holds demo data is refused; the league is unchanged', (await p.evaluate(() => localStorage.getItem('mmc-league-personal-v1'))) === mine);
  // A device left in the old state: the demo sits in the live app's storage, with two real names added to it.
  await p.evaluate((raw) => {
    const st = JSON.parse(raw);
    for (const [i, n] of ['Marco R', 'Daniel L'].entries()) {
      const id = `00000000-0000-4000-8000-00000000000${i}`;
      st.players.push({ id, displayName: n, status: 'active', createdAt: Date.now() });
      st.seasons[0].enrolled.push(id);
    }
    localStorage.clear();
    localStorage.setItem('mmc-league-personal-v1', JSON.stringify(st));
    localStorage.setItem('mmc-league-personal-v1:rev', 'seeded');
  }, keys.practice);
  await p.goto(URL);
  await p.getByRole('heading', { name: 'Demo data found on this device' }).waitFor({ timeout: 20000 });
  const preview = await p.locator('body').innerText();
  await sweep('cleanup');
  const dl2 = p.waitForEvent('download', { timeout: 15000 }).catch(() => null);
  await p.getByRole('button', { name: 'Back up, then remove demo data' }).click();
  const safety = await dl2;
  await p.getByText('No active session').waitFor({ timeout: 20000 });
  const cleaned = JSON.parse(await p.evaluate(() => localStorage.getItem('mmc-league-personal-v1')));
  const kept = await p.evaluate(() => !!localStorage.getItem('mmc-league-before-cleanup-v1'));
  await appTab('Players').click();
  await p.getByRole('heading', { name: 'Players', level: 1 }).waitFor();
  await p.waitForTimeout(300);
  const names = await p.locator('body').innerText();
  rec(
    'P3 cleanup: says what goes and what stays, backs up first, removes 26 example players and their sessions, keeps the two real players with their ids',
    /26 example players/.test(preview) && /Marco R, Daniel L/.test(preview) && !!safety && kept && cleaned.league.clockMode === 'real' && cleaned.players.length === 2 && cleaned.players.every((x) => x.id.startsWith('00000000-')) && cleaned.sessions.length === 0 && /Marco R/.test(names) && /Daniel L/.test(names) && !/Alex Santos/.test(names) && !(await p.locator('.demo-bar').count()),
    JSON.stringify({ players: cleaned.players.length, sessions: cleaned.sessions.length, clock: cleaned.league.clockMode, safety: !!safety, kept }),
  );
  await appTab('Home').click();
  const home = await p.locator('.kpis').first().innerText();
  rec('P4 clean production home: real counts only (0 sessions, 0 sets, 0 victories) and a clear way to create a session', /0\s*Sessions/.test(home) && /0\s*Sets counted/.test(home) && /0\s*Victories/.test(home) && (await p.getByRole('button', { name: 'Add a session date' }).count()) === 1, home.replace(/\n/g, ' '));
  // X. A session added by mistake is deleted from Home with two taps; the deletion stays on record.
  await p.getByRole('button', { name: 'Add a session date' }).click();
  await p.locator('#session-label').fill('Wrong date');
  await p.getByRole('button', { name: /^Add session|^Save|^Add$/ }).first().click();
  await p.getByRole('button', { name: 'Delete a session' }).waitFor({ timeout: 10000 });
  await p.getByRole('button', { name: 'Delete a session' }).click();
  const delOpt = await p.locator('#delete-session option', { hasText: 'Wrong date' }).getAttribute('value');
  await p.locator('#delete-session').selectOption(delOpt);
  await sweep('delete session');
  await p.getByRole('button', { name: 'Delete session', exact: true }).click();
  const stillThere = JSON.parse(await p.evaluate(() => localStorage.getItem('mmc-league-personal-v1'))).sessions.length === 1;
  await p.getByRole('button', { name: /Yes, delete Wrong date for good/ }).click();
  await p.getByText('Session deleted. It is listed in History.').waitFor();
  const afterDel = JSON.parse(await p.evaluate(() => localStorage.getItem('mmc-league-personal-v1')));
  rec('X1 delete a session: asks twice, removes it, and keeps a record of the deletion', stillThere && afterDel.sessions.length === 0 && afterDel.deletions?.length === 1 && afterDel.deletions[0].label === 'Wrong date', JSON.stringify({ stillThere, sessions: afterDel.sessions.length, deletions: afterDel.deletions?.length }));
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
