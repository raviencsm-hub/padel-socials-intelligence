// Probe: (1) does the suggestion stay the same while nothing changes? (2) a reservation made in a second
// tab, started from the first tab. (3) a truly stale Reserve tap.
import path from 'node:path';
import { serve, launch, MANILA, advance, advanceTo, pnow, toast, liveTab, appTab, stored, hm, OUT } from './lib.mjs';
const { srv, url } = serve(8933);
const H = await launch({ url, startAt: MANILA('09:30'), prefix: 'probe-' });
const p = H.page;
const T = (n) => `Tester ${String(n).padStart(2, '0')}`;
const V2 = process.env.ENGINE !== 'legacy';
await p.goto(url);
await p.getByRole('button', { name: 'Start my league' }).click();
await p.getByText('No active session').waitFor({ timeout: 20000 });
await appTab(H, 'Players').click();
await p.getByText('Add several at once').click();
await p.locator('#bulk-names').fill(Array.from({ length: 12 }, (_, i) => T(i + 1)).join('\n'));
await p.getByRole('button', { name: /^Add \d+ players?$/ }).click();
await p.getByText(T(12), { exact: true }).waitFor();
if (V2) {
  await appTab(H, 'More').click();
  await p.getByRole('link', { name: /Rules/ }).click();
  await p.getByRole('button', { name: 'Switch to V2 fair rotation (preview)' }).click();
  await p.getByRole('button', { name: 'Tap to switch on V2 from now on' }).click();
  await toast(H);
}
await appTab(H, 'Home').click();
await p.getByRole('button', { name: 'Add a session date' }).click();
await p.locator('#session-date').fill('2026-12-07');
await p.getByRole('button', { name: 'Add session' }).click();
await toast(H);
await p.getByRole('link', { name: /Set up session|Review and go live/ }).click();
await p.getByRole('button', { name: 'Continue' }).click();
await advanceTo(H, MANILA('10:00'));
await p.getByRole('button', { name: 'Go live' }).click();
await p.getByRole('heading', { name: 'Next up', level: 1 }).waitFor();
await toast(H);
await liveTab(H, 'Players').click();
await p.locator('.tiles').getByRole('tab', { name: /^Not here/ }).click();
for (let i = 0; i < 12; i++) {
  await p.getByRole('button', { name: 'Check in', exact: true }).first().click();
  await toast(H);
}
await liveTab(H, 'Now').click();
const lead = async (pg = p) => (await pg.locator('.card.lead').innerText()).split('\n').slice(0, 4).join(' ');
// (1) stability over polls
const seen = [];
for (let i = 0; i < 8; i++) {
  seen.push(await lead());
  await advance(H, 4500);
}
console.log('SUGGESTION OVER 8 POLLS (36 s):');
seen.forEach((s) => console.log('  ', s));
console.log('distinct:', new Set(seen).size);
await p.screenshot({ path: path.join(OUT, 'screenshots', `probe-${V2 ? 'v2' : 'legacy'}-suggestion-poll-a.png`) });
// (2) second tab reserves; first tab starts
const B = await H.ctx.newPage();
await B.goto(url);
await B.locator('.actionbar').getByRole('button', { name: /^Reserve Court/ }).waitFor({ timeout: 15000 });
console.log('A lead:', await lead(), '\nB lead:', await lead(B));
await B.locator('.actionbar').getByRole('button', { name: /^Reserve Court/ }).click();
await B.locator('.toast').first().waitFor();
console.log('B toast:', await B.locator('.toast').first().innerText());
console.log('B reserved card:', (await B.locator('.card.lead').innerText()).replace(/\n+/g, ' | '));
await advance(H, 4500);
console.log('A now shows:', (await p.locator('.card.lead').innerText()).replace(/\n+/g, ' | '));
const evBefore = Object.values((await stored(H)).events)[0].map((e) => e.type);
await p.locator('.actionbar').getByRole('button', { name: /^Start Court/ }).click();
console.log('A start toast:', await toast(H, 3000));
await p.screenshot({ path: path.join(OUT, 'screenshots', `probe-${V2 ? 'v2' : 'legacy'}-start-from-other-tab.png`), fullPage: true });
await advance(H, 4500);
console.log('A after:', (await p.locator('.card.lead').innerText()).replace(/\n+/g, ' | '));
console.log('B after:', (await B.locator('.card.lead').innerText()).replace(/\n+/g, ' | '));
const st = await stored(H);
const ev = Object.values(st.events)[0];
console.log('events tail:', ev.slice(-6).map((e) => `${e.seq}:${e.type}${e.matchId ? ':' + e.matchId.slice(0, 6) : ''}${e.expiresAt ? ' exp ' + hm(e.expiresAt) : ''}`).join('  '));
console.log('events before start tap:', evBefore.slice(-4).join(','));
// try start from B
const bStart = B.locator('.actionbar').getByRole('button', { name: /^Start Court/ });
if (await bStart.count()) {
  await bStart.click();
  await B.locator('.toast').first().waitFor({ timeout: 3000 }).catch(() => {});
  console.log('B start toast:', await B.locator('.toast').first().innerText().catch(() => null));
}
await advance(H, 4500);
console.log('A final:', (await p.locator('.card.lead').innerText()).replace(/\n+/g, ' | ').slice(0, 300));
// (3) human-paced: A reserves and starts a court; B (which showed the same suggestion) taps Reserve DELAY ms later.
const DELAY = +(process.env.DELAY ?? 300);
const tail = async (pg, n = 5) => {
  const ev = Object.values(JSON.parse(await pg.evaluate(() => localStorage.getItem('mmc-league-personal-v1'))).events)[0];
  return ev.slice(-n).map((e) => `${e.seq}:${e.type.replace('match.', 'm.')}${e.court ? ' c' + e.court : ''}${e.matchId ? ':' + e.matchId.slice(0, 4) : ''}`).join('  ');
};
const aBtn = p.locator('.actionbar').getByRole('button', { name: /^Reserve Court/ });
const bBtn = B.locator('.actionbar').getByRole('button', { name: /^Reserve Court/ });
console.log('A lead:', await lead(), '\nB lead:', await lead(B));
await aBtn.click();
console.log('A reserve toast:', await toast(H, 3000));
await p.locator('.actionbar').getByRole('button', { name: /^Start Court/ }).click();
console.log('A start toast:', await toast(H, 3000));
console.log('stored after A start:', await tail(p));
await p.waitForTimeout(DELAY);
console.log('B button now:', await bBtn.innerText().catch(() => 'none'), '| B lead:', await lead(B));
await bBtn.click().catch(() => {});
await B.locator('.toast').first().waitFor({ timeout: 3000 }).catch(() => {});
console.log('B toast:', await B.locator('.toast').first().innerText().catch(() => null));
console.log('stored after B tap:', await tail(p));
await p.waitForTimeout(300);
console.log('A shows:', (await p.locator('.card.lead').innerText()).replace(/\n+/g, ' | ').slice(0, 200), '| bar:', (await p.locator('.actionbar').innerText().catch(() => '')).replace(/\n+/g, ' | '));
const st2 = p.locator('.actionbar').getByRole('button', { name: /^Start Court/ });
if (await st2.count()) {
  await st2.click();
  console.log('A start toast:', await toast(H, 3000));
  await p.screenshot({ path: path.join(OUT, 'screenshots', `probe-${V2 ? 'v2' : 'legacy'}-two-tabs-start-refused.png`), fullPage: true });
}
console.log('stored end:', await tail(p, 7));
for (let k = 0; k < 3; k++) {
  await advance(H, 4500);
  const again = p.locator('.actionbar').getByRole('button', { name: /^Start Court/ });
  if (!(await again.count())) break;
  await again.click();
  console.log(`A start retry ${k + 1} after a poll:`, await toast(H, 3000));
}
console.log('stored end2:', await tail(p, 7));
await p.reload();
await p.getByRole('heading', { name: 'Next up', level: 1 }).waitFor({ timeout: 15000 });
const again2 = p.locator('.actionbar').getByRole('button', { name: /^Start Court/ });
if (await again2.count()) { await again2.click(); console.log('A start after page reload:', await toast(H, 3000)); }
await advance(H, 4500);
console.log('A:', (await p.locator('.card.lead').innerText()).replace(/\n+/g, ' | ').slice(0, 200));
console.log('B:', (await B.locator('.card.lead').innerText()).replace(/\n+/g, ' | ').slice(0, 200));
await liveTab(H, 'Courts').click();
console.log('A courts:', (await p.locator('.grid').innerText()).replace(/\n+/g, ' | ').slice(0, 700));
console.log('errors', H.errors, H.consoleErrors.slice(0, 3));
await H.browser.close();
srv.close();
