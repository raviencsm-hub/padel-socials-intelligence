// Shorter comparison run with the default ("legacy") rotation: 14 players, 3 courts, 10:00-12:00.
import fs from 'node:fs';
import path from 'node:path';
import { serve, launch, MANILA, advanceTo, pnow, shot, toast, liveTab, appTab, bodyText, hm, OUT } from './lib.mjs';
import { Run } from './session.mjs';
const { srv, url } = serve(8936);
const H = await launch({ url, startAt: MANILA('09:40'), prefix: 'legacy-' });
const p = H.page;
const R = new Run(H, 'legacy');
const T = (n) => `Tester ${String(n).padStart(2, '0')}`;
const tests = {};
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
  await p.locator('#session-label').fill('Legacy Monday');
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
  for (let i = 1; i <= 12; i++) await R.checkIn(T(i));
  await advanceTo(H, MANILA('10:00') + 10000);
  await liveTab(H, 'Now').click();
  await p.locator('.card.lead').waitFor();
  await shot(H, 'now-first-suggestion', true);
  await p.locator('.card.lead').getByText('Why these players').click();
  await shot(H, 'now-first-suggestion-why', true);
  tests.firstCard = await p.locator('.card.lead').innerText();
  await p.locator('.card.lead').getByText('Why these players').click();
  {
    const a = (await R.readNow()).lead;
    await p.reload();
    await p.getByRole('heading', { name: 'Next up', level: 1 }).waitFor({ timeout: 15000 });
    await p.locator('.card.lead').waitFor();
    const b = (await R.readNow()).lead;
    tests.suggestionAfterReload = { before: a.teams, after: b.teams, same: JSON.stringify(a.teams) === JSON.stringify(b.teams) };
  }
  await R.fill();
  await shot(H, 'players-waiting-queue', true);
  R.at(MANILA('10:15'), 'late arrivals', async () => { await R.checkIn(T(13)); await R.checkIn(T(14)); });
  R.at(MANILA('10:56'), 'under 65 minutes left: what does the suggestion say', async () => {
    const now = await R.readNow();
    tests.lateStart = { at: hm(await pnow(H)), lead: now.lead, none: now.none, actionbar: now.actionbar };
    await shot(H, 'now-late-start-warning', true);
  });
  // legacy "Reserve Court N anyway" keeps suggesting until the end; stop starting new sets after 11:35
  R.at(MANILA('11:35'), 'stop starting sets', async () => { const now = await R.readNow(); tests.at1135 = { lead: now.lead, none: now.none, actionbar: now.actionbar }; await shot(H, 'now-1135-reserve-anyway', true); R.noFill = true; });
  await R.loop(MANILA('11:59'));
  await advanceTo(H, MANILA('12:01'));
  for (const set of Object.values(R.running)) {
    await liveTab(H, 'Now').click();
    const li = p.locator('ul.list > li.card', { hasText: `Court ${set.court} ·` });
    await li.getByRole('button').first().click();
    await p.locator('.sheet').getByRole('button', { name: /They stopped/ }).click();
    await p.locator('.sheet').getByRole('button', { name: 'Record interruption' }).click();
    const t = await toast(H);
    if (t && /Recorded as interrupted/.test(t.text)) R.closeSet(set, 'interrupted', MANILA('12:00'), null);
  }
  await liveTab(H, 'More').click();
  await p.getByRole('button', { name: 'Close session' }).click();
  await p.getByRole('button', { name: 'Tap again to close the session' }).click();
  tests.close = await toast(H, 4000);
  const at = await pnow(H);
  for (const pl of Object.values(R.players)) if (pl.cur) R.setStatus(pl.name, 'left', at);
  await p.getByRole('link', { name: /Back to home/ }).click();
  await appTab(H, 'Standings').click();
  await p.waitForTimeout(400);
  await shot(H, 'standings-final', true);
  const board = await p.evaluate(() => [...document.querySelectorAll('ol.list > li.card')].map((li) => ({ rank: li.querySelector('.big').innerText.trim(), name: li.querySelector('strong').innerText.trim(), detail: li.querySelector('small').innerText.trim(), points: li.querySelectorAll('.big')[1].innerText.trim() })));
  // recount
  const P = {};
  for (const s of R.sets.filter((x) => x.status === 'completed' && x.score)) for (const n of [...s.teamA, ...s.teamB]) { const q = (P[n] ??= { w: 0, n: 0 }); q.n++; if (s.teamA.includes(n) === s.score[0] > s.score[1]) q.w++; }
  const mism = [];
  for (const r of board) { const q = P[r.name] ?? { w: 0, n: 0 }; if (String(q.w) !== r.points || !r.detail.startsWith(`${q.n} set`)) mism.push({ name: r.name, mine: q, app: r }); }
  if (board.length !== Object.keys(P).length) mism.push({ rows: board.length, mine: Object.keys(P).length });
  tests.recount = { countedSets: R.sets.filter((x) => x.status === 'completed' && x.score).length, started: R.sets.filter((x) => x.startedAt).length, boardRows: board.length, mismatches: mism, text: (await bodyText(H)).match(/[^\n]*sets? counted[^\n]*/)?.[0] };
  tests.board = board;
} catch (e) {
  console.log('ABORT', e);
  await shot(H, 'ABORT', true).catch(() => {});
}
R.save();
fs.writeFileSync(path.join(OUT, 'tests-legacy.json'), JSON.stringify({ tests, errors: H.errors, consoleErrors: H.consoleErrors, external: H.external }, null, 1));
console.log(JSON.stringify(tests.recount), JSON.stringify(tests.suggestionAfterReload), JSON.stringify(tests.lateStart)?.slice(0, 700), 'errors', H.errors);
await H.browser.close();
srv.close();
