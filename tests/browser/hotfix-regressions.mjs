// Browser regression tests for the six live-app defects found by the independent audit of 5 Dec 2026
// (audit findings A01 to A06), on the built on-device app with the default (legacy) rotation.
// Run after `npm run build:pages`:   npm run audit:regressions
//
//   A01  offline: check-in state changes and scores are recorded on the device, nothing is refused
//   A02  a double tap on Reserve reserves the court and does not start the set
//   A03  two corrections of the same set in one visit both succeed
//   A04  a long unbroken correction reason does not widen the player page; the tab bar stays on screen
//   A05  a refusal is visually distinct from a confirmation and announced as an alert
//   A06  a player's page shows that player's own games first
import path from 'node:path';
import { serve, launch, MANILA, advanceTo, advance, pnow, liveTab, appTab, stored, SHOTS } from './lib.mjs';
import { Run } from './session.mjs';

const { srv, url } = serve(8942);
const H = await launch({ url, startAt: MANILA('09:40'), prefix: 'hotfix-' });
const p = H.page;
const R = new Run(H, 'hotfix-regressions');
const T = (n) => `Tester ${String(n).padStart(2, '0')}`;
const results = [];
const check = (id, name, ok, detail = '') => {
  results.push({ id, name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${name}${detail ? ` — ${detail}` : ''}`);
};
const snap = (name) => p.screenshot({ path: path.join(SHOTS, `hotfix-${name}.png`) }).catch(() => {});
/** Read the toast (text, look, role) and dismiss it. */
const readToast = async (wait = 3000) => {
  const t = p.locator('.toast').first();
  try {
    await t.waitFor({ timeout: wait });
  } catch {
    return null;
  }
  const info = await t.evaluate((e) => ({ text: e.innerText.trim(), kind: e.getAttribute('data-kind'), bg: getComputedStyle(e).backgroundColor, color: getComputedStyle(e).color, role: e.getAttribute('role') }));
  await p.evaluate(() => document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
  await p.waitForTimeout(80);
  return info;
};
const evCount = () => stored(H).then((s) => Object.values(s.events).reduce((n, e) => n + e.length, 0));
const LONG_REASON = `audit:${'wrongteamrecordedaswinnertheorganizermisreadthecardcourtside'.repeat(3)}`;

try {
  await p.goto(url);
  await p.getByRole('button', { name: 'Start my league' }).click();
  await p.getByText('No active session').waitFor({ timeout: 20000 });
  await appTab(H, 'Players').click();
  await p.getByText('Add several at once').click();
  await p.locator('#bulk-names').fill(Array.from({ length: 14 }, (_, i) => T(i + 1)).join('\n'));
  await p.getByRole('button', { name: /^Add \d+ players?$/ }).click();
  await p.getByText(T(14), { exact: true }).waitFor();
  await appTab(H, 'Home').click();
  await p.getByRole('button', { name: 'Add a session date' }).click();
  await p.locator('#session-label').fill('Hotfix Regressions');
  await p.locator('#session-date').fill('2026-12-07');
  await p.locator('#session-end').fill('12:00');
  await p.getByRole('button', { name: 'Add session' }).click();
  await readToast(1500);
  await p.getByRole('link', { name: /Set up session|Review and go live/ }).click();
  await p.getByRole('button', { name: 'Continue' }).click();
  await advanceTo(H, MANILA('09:55'));
  await p.getByRole('button', { name: 'Go live' }).click();
  await p.getByRole('heading', { name: 'Next up', level: 1 }).waitFor();
  await readToast(1500);
  for (let i = 1; i <= 14; i++) await R.checkIn(T(i));
  await advanceTo(H, MANILA('10:00') + 10000);
  await liveTab(H, 'Now').click();
  await p.locator('.card.lead').waitFor();

  // ---- A02: double tap on Reserve
  {
    const now = await R.readNow();
    const at = await pnow(H);
    await p.locator('.actionbar').getByRole('button', { name: /^Reserve Court \d/ }).dblclick();
    const t = await readToast();
    const after = await R.readNow();
    const started = after.playing.some((m) => m.court === now.lead.court);
    // The second tap may dismiss the confirmation message; what matters is the state of the court.
    check('A02', 'double tap on Reserve reserves, does not start', !started && !!after.reserved && !/started/i.test(t?.text ?? ''), `court ${now.lead.court} ${started ? 'started' : after.reserved ? 'reserved' : 'neither'}`);
    await snap('a02-after-double-tap');
    // The Start button becomes usable shortly after, with a single deliberate tap.
    await advance(H, 1500);
    const startBtn = p.locator('.actionbar').getByRole('button', { name: /^Start Court \d/ });
    check('A02', 'Start is enabled again within 1.5 s', await startBtn.isEnabled());
    const teams = after.reserved.teams;
    const set = { id: R.sets.length + 1, court: after.reserved.court, teamA: teams[0], teamB: teams[1], reservedAt: at, suggested: now.lead.teams, mode: 'approved', status: 'reserved', history: [] };
    R.sets.push(set);
    await R.start(set);
  }
  await R.fill();
  await advanceTo(H, MANILA('10:10'));
  const waiting = R.myReady(await pnow(H)).map((x) => x.name);
  const restBtn = async (name) => {
    await liveTab(H, 'Players').click();
    await p.locator('.tiles').getByRole('tab', { name: /^Waiting/ }).click();
    await p.locator('ul.list.queue li', { hasText: name }).getByRole('button', { name: 'Rest', exact: true }).click();
  };
  await restBtn(waiting[0]);
  const okToast = await readToast();
  R.setStatus(waiting[0], 'resting', await pnow(H));

  // ---- A01: offline, the on-device app still records
  const sets = Object.values(R.running);
  {
    const n0 = await evCount();
    await H.ctx.setOffline(true);
    await advance(H, 9000);
    const offline = (await p.evaluate(() => navigator.onLine)) === false;
    await restBtn(waiting[1]);
    const restToast = await readToast();
    await liveTab(H, 'Now').click();
    await R.openResult(sets[0]);
    await R.pickScore(6, 3);
    await p.locator('.sheet').getByRole('button', { name: 'Confirm result' }).click();
    const resultToast = await readToast();
    const written = (await evCount()) - n0;
    await snap('a01-offline-score-recorded');
    check('A01', 'browser reports offline during the test', offline);
    check('A01', 'rest recorded while offline', restToast?.kind === 'ok' && /resting/i.test(restToast.text), `toast "${restToast?.text ?? ''}"`);
    check('A01', 'score recorded while offline', resultToast?.kind === 'ok' && !/offline/i.test(resultToast.text), `toast "${resultToast?.text ?? ''}"`);
    check('A01', 'events written to the device while offline', written >= 2, `${written} events`);
    // Survives a reload while still offline, and nothing is lost or duplicated on reconnect.
    await p.reload();
    await p.getByRole('heading', { level: 1 }).first().waitFor({ timeout: 15000 });
    const afterReload = (await evCount()) - n0;
    await H.ctx.setOffline(false);
    await advance(H, 9000);
    const afterOnline = (await evCount()) - n0;
    check('A01', 'offline changes survive a reload and reconnecting', afterReload === written && afterOnline === written, `${written} / ${afterReload} / ${afterOnline}`);
    sets[0].status = 'finished';
    sets[0].score = [6, 3];
  }

  // ---- finish the other two sets (team B wins the third 7–5)
  await advanceTo(H, MANILA('10:32'));
  await liveTab(H, 'Now').click();
  const scores = { 1: [4, 6], 2: [5, 7] };
  for (const i of [1, 2]) await R.finish(sets[i], { score: scores[i] });

  // ---- A03 + A05: corrections
  await advanceTo(H, MANILA('10:36'));
  await liveTab(H, 'More').click();
  await p.getByRole('link', { name: /Back to home/ }).click();
  await appTab(H, 'More').click();
  await p.getByRole('link', { name: /History and corrections/ }).click();
  await p.getByRole('heading', { name: 'History and corrections' }).waitFor();
  const pickMatch = async (set) => {
    const sel = p.getByLabel('Match');
    const opts = await sel.locator('option').allInnerTexts();
    await sel.selectOption({ label: opts.find((o) => o.includes(`${set.teamA.join(' & ')} vs ${set.teamB.join(' & ')}`)) });
  };
  const fillCorrection = async ([a, b], reason) => {
    await p.getByLabel('Games, first team').fill(String(a));
    await p.getByLabel('Games, second team').fill(String(b));
    await p.getByLabel('Reason (required)').fill(reason);
    await p.getByRole('button', { name: 'Preview impact' }).click();
  };
  const s2 = sets[1];
  await pickMatch(s2);
  // A05: an impossible score is refused; the refusal must not look like the confirmation seen earlier.
  await fillCorrection([9, 9], 'audit: impossible score');
  const refusal = await readToast(3000);
  await snap('a05-refusal');
  check('A05', 'a refusal is shown for an impossible score', !!refusal && refusal.kind === 'refused', `toast "${refusal?.text ?? ''}" kind ${refusal?.kind}`);
  check('A05', 'refusal differs from confirmation in colour and role', !!refusal && !!okToast && refusal.bg !== okToast.bg && refusal.color !== okToast.color && refusal.role === 'alert' && okToast.role === 'status', `ok ${okToast?.bg} / refused ${refusal?.bg}`);
  check('A05', 'refusal carries a "Not done" label', /not done/i.test(refusal?.text ?? ''));
  // A03: correct the same set twice without re-selecting it.
  const commit = async (score, reason) => {
    await fillCorrection(score, reason);
    await p.getByText(/Standings that change/).waitFor({ timeout: 5000 }).catch(() => {});
    await p.getByRole('button', { name: 'Commit correction' }).click();
    return readToast(4000);
  };
  const c1 = await commit([6, 4], LONG_REASON);
  const c2 = await commit([7, 5], 'audit: second correction of the same set');
  await snap('a03-second-correction');
  check('A03', 'first correction saved', /Correction saved/.test(c1?.text ?? ''), `toast "${(c1?.text ?? '').slice(0, 80)}"`);
  check('A03', 'second correction of the same set saved without re-selecting', /Correction saved/.test(c2?.text ?? '') && c2?.kind === 'ok', `toast "${(c2?.text ?? '').slice(0, 80)}"`);

  // ---- A04 + A06: player pages
  const openPlayer = async (name) => {
    await appTab(H, 'Standings').dispatchEvent('click');
    await p.getByRole('heading', { name: 'Standings', level: 1 }).waitFor();
    const link = p.locator('ol.list a', { hasText: name }).first();
    if (await link.count()) await link.click();
    else {
      await p.getByText('Full table').click();
      await p.locator('table tbody tr a', { hasText: name }).first().click({ force: true });
    }
    await p.getByRole('heading', { name, level: 1 }).waitFor();
    await p.waitForTimeout(300);
    return p.evaluate(() => [...document.querySelectorAll('.card ul.list li')].map((li) => li.innerText.trim().replace(/\n+/g, ' | ')));
  };
  // Set 2 was corrected to 7–5 for team A; set 3 finished 5–7, so team B won it.
  const rowsLoser = await openPlayer(s2.teamB[0]);
  const m = await p.evaluate(() => {
    const r = document.querySelector('nav.tabbar')?.getBoundingClientRect();
    return { scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth, tabbarBottom: r?.bottom ?? null, visibleH: window.innerHeight };
  });
  await snap('a04-player-page');
  check('A04', 'player page with a long correction reason fits the screen width', m.scrollW <= m.clientW, `${m.scrollW} px on ${m.clientW} px`);
  check('A04', 'tab bar stays on screen', m.tabbarBottom !== null && m.tabbarBottom <= m.visibleH + 1, `bottom ${Math.round(m.tabbarBottom ?? -1)} of ${m.visibleH}`);
  check('A04', 'the long reason is shown in full', rowsLoser.some((r) => r.includes(LONG_REASON)));
  check('A06', 'team B loser reads "Lost 5–7"', rowsLoser.some((r) => /^Lost 5–7\b/.test(r)), rowsLoser.find((r) => /^(Won|Lost)/.test(r)) ?? 'no result row');
  const rowsWinnerB = await openPlayer(sets[2].teamB[0]);
  check('A06', 'team B winner reads "Won 7–5"', rowsWinnerB.some((r) => /^Won 7–5\b/.test(r)), rowsWinnerB.find((r) => /^(Won|Lost)/.test(r)) ?? 'no result row');
  const rowsWinnerA = await openPlayer(sets[0].teamA[0]);
  check('A06', 'team A winner still reads "Won 6–3"', rowsWinnerA.some((r) => /^Won 6–3\b/.test(r)), rowsWinnerA.find((r) => /^(Won|Lost)/.test(r)) ?? 'no result row');
  const rowsLoserA = await openPlayer(sets[2].teamA[0]);
  check('A06', 'team A loser reads "Lost 5–7"', rowsLoserA.some((r) => /^Lost 5–7\b/.test(r)), rowsLoserA.find((r) => /^(Won|Lost)/.test(r)) ?? 'no result row');
} catch (e) {
  check('RUN', 'scenario completed', false, String(e).replace(/\u001b\[\d+m/g, '').slice(0, 1200));
  await snap('ABORT');
}
check('RUN', 'no page errors', H.errors.length === 0, H.errors.join(' | ').slice(0, 300));
check('RUN', 'no requests to other hosts', H.external.length === 0, H.external.slice(0, 3).join(' '));
await H.browser.close();
srv.close();
const failed = results.filter((r) => !r.ok);
console.log(`${results.length - failed.length}/${results.length} checks passed. Screenshots: ${SHOTS}`);
process.exit(failed.length ? 1 : 0);
