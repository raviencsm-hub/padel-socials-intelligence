// Probes that would disturb the main four-hour ledger, run on a small separate league (12 players, 3 courts, V2 on):
//  (1) V2 hold: is an approved match held for 2 minutes, and what does a page reload do to the rules?
//  (2) two tabs: the same result submitted from both; a resting player picked in an override sheet that went stale;
//      Reserve tapped in both tabs at the same instant.
import path from 'node:path';
import { serve, launch, MANILA, advance, advanceTo, toast, liveTab, appTab, stored, hm, OUT } from './lib.mjs';
const { srv, url } = serve(8935);
const H = await launch({ url, startAt: MANILA('09:30'), prefix: 'probe-' });
const p = H.page;
const T = (n) => `Tester ${String(n).padStart(2, '0')}`;
const out = {};
const rules = async () => (await stored(H)).seasons[0].ruleVersions.map((r) => `v${r.version} ${hm(r.effectiveAt)} "${r.reason}" engine=${r.settings.rotationEngine ?? 'legacy'} buffer=${r.settings.bufferMode}/${r.settings.startBufferMinutes} holdMin=${r.settings.reservationTtlMinutes}`);
const lead = async (pg = p) => (await pg.locator('.card.lead').innerText()).replace(/\n+/g, ' | ').slice(0, 230);
const bToast = async (B) => { await B.locator('.toast').first().waitFor({ timeout: 3000 }).catch(() => {}); const t = await B.locator('.toast').first().innerText().catch(() => null); await B.locator('.toast').first().click().catch(() => {}); return t; };
const tail = async (n = 6) => Object.values((await stored(H)).events)[0].slice(-n).map((e) => `${e.seq}:${e.type}${e.court ? ' c' + e.court : ''}`).join('  ');
await p.goto(url);
await p.getByRole('button', { name: 'Start my league' }).click();
await p.getByText('No active session').waitFor({ timeout: 20000 });
await appTab(H, 'Players').click();
await p.getByText('Add several at once').click();
await p.locator('#bulk-names').fill(Array.from({ length: 12 }, (_, i) => T(i + 1)).join('\n'));
await p.getByRole('button', { name: /^Add \d+ players?$/ }).click();
await p.getByText(T(12), { exact: true }).waitFor();
await appTab(H, 'More').click();
await p.getByRole('link', { name: /Rules/ }).click();
await p.getByRole('button', { name: 'Switch to V2 fair rotation (preview)' }).click();
await p.getByRole('button', { name: 'Tap to switch on V2 from now on' }).click();
await toast(H);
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
for (let i = 0; i < 12; i++) { await p.getByRole('button', { name: 'Check in', exact: true }).first().click(); await toast(H); }
await liveTab(H, 'Now').click();

// (1) hold without any reload
out.rulesBefore = await rules();
await p.locator('.actionbar').getByRole('button', { name: /^Reserve Court/ }).click();
await toast(H);
out.holdNoReload = await lead();
await p.screenshot({ path: path.join(OUT, 'screenshots', 'probe-v2-hold-timed-before-reload.png'), fullPage: true });
await advance(H, 150000);
out.holdNoReloadAfter150s = await lead();
out.eventsAfterExpiry = await tail(4);
await p.screenshot({ path: path.join(OUT, 'screenshots', 'probe-v2-hold-expired-after-2min.png'), fullPage: true });
// now reload the page once and look at the rules
await p.reload();
await p.getByRole('heading', { name: 'Next up', level: 1 }).waitFor({ timeout: 15000 });
out.rulesAfterOneReload = await rules();
const rb = p.locator('.actionbar').getByRole('button', { name: /^Reserve Court/ });
await rb.waitFor({ timeout: 8000 });
await rb.click();
await toast(H);
out.holdAfterReload = await lead();
await advance(H, 180000);
out.holdAfterReloadAfter180s = await lead();
await p.screenshot({ path: path.join(OUT, 'screenshots', 'probe-v2-hold-not-timed-after-reload.png'), fullPage: true });
await p.reload();
await p.getByRole('heading', { name: 'Next up', level: 1 }).waitFor({ timeout: 15000 });
out.rulesAfterSecondReload = await rules();
// what the Rules screen says now
await liveTab(H, 'More').click();
await p.getByRole('link', { name: /Back to home/ }).click();
await appTab(H, 'More').click();
await p.getByRole('link', { name: /Rules/ }).click();
await p.getByRole('heading', { name: 'League rules' }).waitFor();
await p.getByText(/Version history/).click().catch(() => {});
await p.waitForTimeout(200);
out.rulesScreen = (await p.locator('body').innerText()).split('\n').filter((l) => /hold|held|38|warn|Version|Simple|V2|Reservation|buffer/i.test(l)).slice(0, 25);
await p.screenshot({ path: path.join(OUT, 'screenshots', 'probe-v2-rules-screen-after-reload.png'), fullPage: true });
await appTab(H, 'Home').click();
await p.getByRole('link', { name: 'Open session' }).click();
await p.getByRole('heading', { name: 'Next up', level: 1 }).waitFor();
await p.locator('.actionbar').getByRole('button', { name: /^Start Court/ }).click();
await toast(H);

// (2a) same result from two tabs
const B = await H.ctx.newPage();
await B.goto(url);
await B.getByRole('heading', { name: 'Next up', level: 1 }).waitFor({ timeout: 15000 });
await advance(H, 20 * 60000);
const openResult = async (pg) => { await pg.locator('ul.list > li.card').first().getByRole('button', { name: 'Set finished' }).click(); await pg.locator('.sheet').waitFor(); };
await openResult(p);
await openResult(B);
await p.locator('.sheet .score-grid').first().getByRole('button', { name: '6–3' }).click();
await B.locator('.sheet .score-grid').nth(1).getByRole('button', { name: '6–4' }).click(); // the other tab says the OTHER team won
await p.locator('.sheet').getByRole('button', { name: 'Confirm result' }).click();
const ta = await toast(H, 3000);
await B.locator('.sheet').getByRole('button', { name: 'Confirm result' }).click();
const tb = await bToast(B);
await B.screenshot({ path: path.join(OUT, 'screenshots', 'probe-double-result-second-tab.png'), fullPage: true });
const evs = Object.values((await stored(H)).events)[0];
out.doubleResult = { tabA: ta?.text, tabB: tb, completedEvents: evs.filter((e) => e.type === 'match.completed').length, resultEvents: evs.filter((e) => /result/.test(e.type)).map((e) => e.type) };
await B.locator('.sheet').getByRole('button', { name: 'Close' }).click().catch(() => {});

// (2b) override sheet goes stale: the player picked there is marked resting in the other tab
await advance(H, 4500);
await liveTab(H, 'Now').click();
const card = B.locator('.card.lead');
await card.getByRole('button', { name: 'Choose other players' }).waitFor({ timeout: 8000 });
const sug = (await card.locator('.teams .team').allInnerTexts()).join(' & ').split(' & ').map((x) => x.trim());
await card.getByRole('button', { name: 'Choose other players' }).click();
await B.locator('.sheet').waitFor();
const victim = sug[0];
await liveTab(H, 'Players').click();
await p.locator('.tiles').getByRole('tab', { name: /^Waiting/ }).click();
await p.locator('ul.list.queue li', { hasText: victim }).getByRole('button', { name: 'Rest', exact: true }).click();
const tr = await toast(H);
await advance(H, 4500); // B polls: its sheet now has a stale selection
const listB = await B.locator('.sheet li').allInnerTexts();
const btnB = B.locator('.sheet').getByRole('button', { name: /Reserve with override/ });
const btnText = await btnB.innerText();
await B.locator('.sheet').getByPlaceholder(/Players asked/).fill('audit: stale sheet');
await B.screenshot({ path: path.join(OUT, 'screenshots', 'probe-stale-override-sheet-resting-player.png'), fullPage: true });
await btnB.click();
const to = await bToast(B);
out.staleOverride = { victim, restToast: tr?.text, victimStillListed: listB.some((l) => l.includes(victim)), button: btnText, toast: to, tail: await tail(3) };
await B.locator('.sheet').getByRole('button', { name: 'Close' }).click().catch(() => {});
// departed player via the swap sheet of a reserved court: is a player who left offered?
// (2c) Reserve tapped in both tabs at the same instant
await advance(H, 4500);
await liveTab(H, 'Now').click();
const aBtn = p.locator('.actionbar').getByRole('button', { name: /^Reserve Court/ });
const bBtn = B.locator('.actionbar').getByRole('button', { name: /^Reserve Court/ });
if ((await aBtn.count()) && (await bBtn.count())) {
  const la = await lead(), lb = await lead(B);
  const clicks = await Promise.all([aBtn.click({ timeout: 4000 }).then(() => 'tapped', () => 'button gone before the tap landed'), bBtn.click({ timeout: 4000 }).then(() => 'tapped', () => 'button gone before the tap landed')]);
  const t1 = await toast(H, 3000);
  const t2 = await bToast(B);
  await advance(H, 4500);
  const evs2 = Object.values((await stored(H)).events)[0];
  out.simultaneousReserve = { clicks, leadA: la, leadB: lb, sameSuggestion: la === lb, toastA: t1?.text, toastB: t2, reservationsStored: evs2.filter((e) => e.type === 'match.reserved').length - evs.filter((e) => e.type === 'match.reserved').length, afterA: await lead(), afterB: await lead(B) };
} else out.simultaneousReserve = { skipped: [await aBtn.count(), await bBtn.count()], a: await lead(), b: await lead(B) };
out.errors = [H.errors, H.consoleErrors.slice(0, 3), H.external];
console.log(JSON.stringify(out, null, 1));
(await import('node:fs')).writeFileSync(path.join(OUT, 'probe-rules-and-invalid.json'), JSON.stringify(out, null, 1));
await H.browser.close();
srv.close();
