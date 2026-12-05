// Legacy (default) rotation confirmation of D-01 control and D-03..D-08. Local only.
import fs from 'node:fs';
import path from 'node:path';
import { serve, launch, MANILA, advanceTo, advance, pnow, toast, liveTab, appTab, stored, hm, OUT, SHOTS } from './lib.mjs';
import { Run } from './session.mjs';
const { srv, url } = serve(8941);
const H = await launch({ url, startAt: MANILA('09:40'), prefix: 'legacy-confirm-' });
const p = H.page;
const R = new Run(H, 'legacy-confirm');
const T = (n) => `Tester ${String(n).padStart(2, '0')}`;
const tests = {};
const snap = (name) => p.screenshot({ path: path.join(SHOTS, `legacy-confirm-${name}.png`) });
const rt = async (name, wait = 3000) => {
  const t = p.locator('.toast').first();
  try { await t.waitFor({ timeout: wait }); } catch { return null; }
  const info = await t.evaluate((e) => ({ text: e.innerText.trim(), cls: e.className, bg: getComputedStyle(e).backgroundColor, color: getComputedStyle(e).color, role: e.getAttribute('role') }));
  if (name) await snap(name);
  await t.click().catch(() => {});
  await p.waitForTimeout(80);
  return info;
};
const rules = async () => { const s0 = await stored(H); const s = s0.seasons[0]; return { count: s.ruleVersions.length, engine: s.ruleVersions.map((r) => r.settings.rotationEngine ?? 'legacy'), reasons: s.ruleVersions.map((r) => r.reason), bufferMode: s.ruleVersions.at(-1).settings.bufferMode }; };
const evCount = () => stored(H).then((s) => Object.values(s.events).reduce((n, e) => n + e.length, 0));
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
  await p.locator('#session-label').fill('Legacy Confirm');
  await p.locator('#session-date').fill('2026-12-07');
  await p.locator('#session-end').fill('12:00');
  await p.getByRole('button', { name: 'Add session' }).click();
  await toast(H);
  await p.getByRole('link', { name: /Set up session|Review and go live/ }).click();
  await p.getByRole('button', { name: 'Continue' }).click();
  await advanceTo(H, MANILA('09:55'));
  await p.getByRole('button', { name: 'Go live' }).click();
  await p.getByRole('heading', { name: 'Next up', level: 1 }).waitFor();
  await toast(H);
  for (let i = 1; i <= 14; i++) await R.checkIn(T(i));
  // D-01 control
  const r0 = await rules();
  await p.reload();
  await p.getByRole('heading', { name: 'Next up', level: 1 }).waitFor({ timeout: 15000 });
  const r1 = await rules();
  tests.d01 = { before: r0, afterReload: r1 };
  await advanceTo(H, MANILA('10:00') + 10000);
  await liveTab(H, 'Now').click();
  await p.locator('.card.lead').waitFor();
  // D-05 double tap on Reserve
  {
    const now = await R.readNow();
    const at = await pnow(H);
    await snap('d05-before-double-tap');
    await p.locator('.actionbar').getByRole('button', { name: /^Reserve Court \d/ }).dblclick();
    const t = await rt('d05-after-double-tap');
    const after = await R.readNow();
    const started = !!t && /started\. Record the score/.test(t.text);
    tests.d05 = { toast: t, startedBySecondTap: started, playingCourts: after.playing.map((m) => m.court), leadCourt: now.lead.court };
    if (started) {
      const li = after.playing.find((m) => m.court === now.lead.court);
      const teams = li.teams.split(' vs ').map((x) => x.split(' & ').map((y) => y.trim()));
      const set = { id: R.sets.length + 1, court: now.lead.court, teamA: teams[0], teamB: teams[1], reservedAt: at, startedAt: at, suggested: now.lead.teams, mode: 'approved', status: 'in_progress', history: ['double tap'] };
      R.sets.push(set); R.running[set.court] = set;
      for (const n of teams.flat()) { R.setStatus(n, 'playing', at); R.pl(n).sets++; }
    } else if (after.reserved) {
      const teams = after.reserved.teams;
      const set = { id: R.sets.length + 1, court: after.reserved.court, teamA: teams[0], teamB: teams[1], reservedAt: at, suggested: now.lead.teams, mode: 'approved', status: 'reserved', history: [] };
      R.sets.push(set); await R.start(set);
    }
  }
  await R.fill();
  tests.running = Object.values(R.running).map((s) => ({ court: s.court, a: s.teamA, b: s.teamB }));
  // D-07 success sample (online) then D-06 offline
  await advanceTo(H, MANILA('10:10'));
  const waiting = R.myReady(await pnow(H)).map((x) => x.name);
  tests.waiting = waiting;
  const restBtn = async (name) => {
    await liveTab(H, 'Players').click();
    await p.locator('.tiles').getByRole('tab', { name: /^Waiting/ }).click();
    await p.locator('ul.list.queue li', { hasText: name }).getByRole('button', { name: 'Rest', exact: true }).click();
  };
  await restBtn(waiting[0]);
  const okToast = await rt('d07-success-toast-online');
  if (okToast && !/offline/i.test(okToast.text)) R.setStatus(waiting[0], 'resting', await pnow(H));
  const n0 = await evCount();
  await H.ctx.setOffline(true);
  await advance(H, 9000);
  await liveTab(H, 'Now').click();
  const body = await p.locator('body').innerText();
  tests.d06 = { onLine: await p.evaluate(() => navigator.onLine), banner: body.match(/[^\n]*(No connection|offline)[^\n]*/i)?.[0] ?? null };
  await snap('d06-offline-now-tab-no-banner');
  await restBtn(waiting[1]);
  tests.d06.restToast = await rt('d06-offline-rest-refused');
  const set0 = Object.values(R.running)[0];
  await R.openResult(set0);
  await R.pickScore(6, 3);
  await p.locator('.sheet').getByRole('button', { name: 'Confirm result' }).click();
  tests.d06.resultToast = await rt('d06-offline-score-refused');
  await R.recover();
  tests.d06.eventsWrittenOffline = (await evCount()) - n0;
  await H.ctx.setOffline(false);
  await advance(H, 9000);
  tests.d06.eventsAfterOnline = (await evCount()) - n0;
  tests.d07 = { success: okToast, refusal: tests.d06.restToast, sameClass: okToast?.cls === tests.d06.restToast?.cls, sameBackground: okToast?.bg === tests.d06.restToast?.bg, sameColor: okToast?.color === tests.d06.restToast?.color };
  // finish the sets
  await advanceTo(H, MANILA('10:32'));
  const sets = Object.values(R.running);
  const scores = [[6, 3], [4, 6], [5, 7]];
  for (let i = 0; i < sets.length; i++) tests[`finish${i}`] = (await R.finish(sets[i], { score: scores[i] })).toast?.text;
  // D-04 corrections
  await advanceTo(H, MANILA('10:36'));
  await liveTab(H, 'More').click();
  await p.getByRole('link', { name: /Back to home/ }).click();
  await appTab(H, 'More').click();
  await p.getByRole('link', { name: /History and corrections/ }).click();
  await p.getByRole('heading', { name: 'History and corrections' }).waitFor();
  const pickMatch = async (set) => {
    const sel = p.getByLabel('Match');
    const opts = await sel.locator('option').allInnerTexts();
    const hit = opts.find((o) => o.includes(`${set.teamA.join(' & ')} vs ${set.teamB.join(' & ')}`));
    await sel.selectOption({ label: hit });
    return hit;
  };
  const correct = async (set, [a, b], reason, name) => {
    await pickMatch(set);
    await p.getByLabel('Games, first team').fill(String(a));
    await p.getByLabel('Games, second team').fill(String(b));
    await p.getByLabel('Reason (required)').fill(reason);
    await p.getByRole('button', { name: 'Preview impact' }).click();
    const pt = await rt(null, 700);
    await p.waitForTimeout(150);
    if (!(await p.getByText(/Standings that change/).count())) return { previewToast: pt };
    await p.getByRole('button', { name: 'Commit correction' }).click();
    return { previewToast: pt, committed: await rt(name, 3000) };
  };
  const s2 = sets[1];
  const c1 = await correct(s2, [6, 4], 'audit: wrong team recorded as winner, the organizer misread the card courtside', 'd04-first-correction-saved');
  const c2 = await correct(s2, [7, 5], 'audit: second correction of the same set', 'd04-second-correction-same-set');
  let c3 = null;
  if (!/Correction saved/.test(c2.committed?.text ?? '')) {
    await pickMatch(sets[0]);
    c3 = await correct(s2, [7, 5], 'audit: second correction of the same set (after re-selecting)', 'd04-second-correction-after-reselect');
  }
  tests.d04 = { first: c1, secondSameVisit: c2, afterReselect: c3 };
  // D-03 / D-08 player page
  const name = s2.teamB[0];
  await appTab(H, 'Standings').dispatchEvent('click');
  await p.getByRole('heading', { name: 'Standings', level: 1 }).waitFor();
  const link = p.locator('ol.list a', { hasText: name }).first();
  if (await link.count()) await link.click();
  else { await p.getByText('Full table').click(); await p.locator('table tbody tr a', { hasText: name }).first().click({ force: true }); }
  await p.getByRole('heading', { name, level: 1 }).waitFor();
  await p.waitForTimeout(300);
  tests.d03 = await p.evaluate(() => {
    const r = document.querySelector('nav.tabbar')?.getBoundingClientRect();
    const wide = [...document.querySelectorAll('.wrap *')].filter((e) => e.getBoundingClientRect().right > document.documentElement.clientWidth + 1).map((e) => `${e.tagName} right=${Math.round(e.getBoundingClientRect().right)} "${(e.innerText || '').slice(0, 60).replace(/\n/g, ' ')}"`).slice(0, 6);
    return { scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth, innerW: innerWidth, tabbarTop: r?.top, tabbarBottom: r?.bottom, visibleH: visualViewport.height, wide };
  });
  tests.d03.player = name;
  await snap('d03-player-page-viewport');
  await p.screenshot({ path: path.join(SHOTS, 'legacy-confirm-d03-d08-player-page-full.png'), fullPage: true });
  const rows = await p.evaluate(() => [...document.querySelectorAll('.card ul.list li')].map((li) => li.innerText.trim().replace(/\n+/g, ' | ')));
  // other team-B players of the other sets
  tests.d08 = { [name]: rows, ledger: sets.map((s) => ({ a: s.teamA, b: s.teamB })) , finalScores: { set1: '6-3', set2: 'corrected', set3: '5-7 (team B won)' } };
  for (const other of [sets[0].teamB[0], sets[2].teamB[0]]) {
    await appTab(H, 'Standings').dispatchEvent('click');
    await p.getByRole('heading', { name: 'Standings', level: 1 }).waitFor();
    const l = p.locator('ol.list a', { hasText: other }).first();
    if (await l.count()) await l.click(); else { await p.getByText('Full table').click(); await p.locator('table tbody tr a', { hasText: other }).first().click({ force: true }); }
    await p.getByRole('heading', { name: other, level: 1 }).waitFor();
    await p.waitForTimeout(200);
    tests.d08[other] = await p.evaluate(() => [...document.querySelectorAll('.card ul.list li')].map((li) => li.innerText.trim().replace(/\n+/g, ' | ')));
    if (other === sets[0].teamB[0]) await p.screenshot({ path: path.join(SHOTS, 'legacy-confirm-d08-team-b-player-page-full.png'), fullPage: true });
  }
  tests.d01.end = await rules();
} catch (e) {
  console.log('ABORT', e);
  tests.abort = String(e).slice(0, 500);
  await snap('ABORT').catch(() => {});
}
fs.writeFileSync(path.join(OUT, 'tests-legacy-confirm.json'), JSON.stringify({ tests, errors: H.errors, consoleErrors: H.consoleErrors, external: H.external }, null, 1));
console.log(JSON.stringify(tests, null, 1), 'errors', H.errors, 'external', H.external);
await H.browser.close();
srv.close();
