import { expect, test, type Page } from '@playwright/test';

const SHOTS = 'test-results/screens';

async function login(page: Page, email = 'organizer@example.com', password = 'courtside-demo-2026') {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Next session|Playing now|Season/);
}

async function noHorizontalScroll(page: Page) {
  const [sw, cw] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  const wide = sw > cw ? await page.evaluate((w) => [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > w + 0.5).slice(0, 6).map((e) => `${e.tagName}.${e.className} → ${Math.round(e.getBoundingClientRect().right)}px "${(e.textContent ?? '').slice(0, 40)}"`), cw) : [];
  expect(sw, `page must not scroll horizontally at 390px: ${wide.join(' | ')}`).toBeLessThanOrEqual(cw);
}

const advance = async (page: Page, minutes: 5 | 15 | 45) => {
  await page.getByRole('button', { name: `Move the demo clock forward ${minutes} minutes` }).click();
  await page.waitForTimeout(600);
};
const liveTab = (page: Page, name: string) => page.getByRole('tab', { name: new RegExp(`^${name}`) });
const appTab = (page: Page, name: string) => page.locator('nav.tabbar').getByRole('link', { name, exact: true });

test.describe.serial('organizer on a 390px phone', () => {
  test('setup → live → check-in → suggestion → reserve/start → rest/return → result → court loss', async ({ page }) => {
    await login(page);
    await noHorizontalScroll(page);
    await page.screenshot({ path: `${SHOTS}/01-home.png`, fullPage: true });

    await page.getByRole('link', { name: 'Review and go live' }).click();
    await expect(page.getByText(/most likely about/)).toBeVisible({ timeout: 30_000 });
    await noHorizontalScroll(page);
    await page.screenshot({ path: `${SHOTS}/02-go-live.png`, fullPage: true });
    await page.getByRole('button', { name: 'Go live' }).click();
    await expect(page.getByRole('heading', { name: 'Next up', level: 1 })).toBeVisible();

    // Demo clock to about 10:25 so expected arrivals are due; check everyone in with the one primary action.
    await advance(page, 45);
    await liveTab(page, 'Players').click();
    await page.getByRole('tab', { name: /Not here/ }).click();
    await page.getByRole('button', { name: /Check in all \d+/ }).click();
    await expect(page.getByText(/players checked in/)).toBeVisible({ timeout: 20_000 });
    await liveTab(page, 'Now').click();
    const reserve = page.getByRole('button', { name: /^Reserve Court \d$/ });
    await expect(reserve).toBeVisible();
    await expect(page.locator('.btn.primary:visible')).toHaveCount(1); // one primary action per screen
    await noHorizontalScroll(page);
    await page.screenshot({ path: `${SHOTS}/03-live-next-up.png`, fullPage: true });
    await expect(page.getByText(/has had the least play for the time spent here/).first()).toBeVisible();

    // Reserve and start (a double tap is harmless: same idempotency key).
    await reserve.dblclick();
    const start = page.getByRole('button', { name: /^Start Court \d$/ });
    await expect(start).toBeVisible();
    await start.click();
    await expect(page.getByRole('button', { name: 'Set finished' }).first()).toBeVisible();

    // Rest and return a waiting player.
    await liveTab(page, 'Players').click();
    await page.getByRole('tab', { name: /^Waiting/ }).click();
    await page.getByRole('button', { name: 'Rest' }).first().click();
    await expect(page.getByText(/is resting/)).toBeVisible();
    await page.getByRole('tab', { name: /^Resting/ }).click();
    await page.getByRole('button', { name: 'Return' }).first().click();
    await expect(page.getByText(/is ready\./)).toBeVisible();

    // Finish the set with a valid score.
    await advance(page, 45);
    await liveTab(page, 'Now').click();
    await page.getByRole('button', { name: 'Set finished' }).first().click();
    await page.locator('.score-grid').first().getByRole('button', { name: '6–3' }).click();
    await expect(page.getByText(/win 6–3/)).toBeVisible();
    await noHorizontalScroll(page);
    await page.screenshot({ path: `${SHOTS}/04-result-entry.png`, fullPage: true });
    await page.getByRole('button', { name: 'Confirm result' }).click();
    await expect(page.getByText('Set recorded.')).toBeVisible();

    // Court loss mid-set: start the next suggested set, then the venue takes that court back.
    await page.reload();
    const next = page.getByRole('button', { name: /^Reserve Court \d$/ });
    const court = (await next.innerText()).match(/\d/)![0];
    await next.click();
    await page.getByRole('button', { name: `Start Court ${court}` }).click();
    await expect(page.getByRole('button', { name: 'Set finished' }).first()).toBeVisible();
    await liveTab(page, 'Courts').click();
    const card = page.locator('.card', { has: page.getByText(`Court ${court}`, { exact: true }) }).first();
    await card.getByRole('button', { name: 'The venue took this court back' }).click();
    await page.getByLabel('Reason').fill('Private booking arrived early');
    await page.getByRole('button', { name: `Withdraw Court ${court}` }).click();
    await advance(page, 5);
    await liveTab(page, 'Now').click();
    await expect(page.getByText(/the booking time has passed/).first()).toBeVisible();
    await noHorizontalScroll(page);
    await page.screenshot({ path: `${SHOTS}/05-court-loss.png`, fullPage: true });
    // Resolve truthfully: one question, then stop the set (no ranked result).
    await page.getByRole('button', { name: 'Record what happened' }).last().click();
    await page.getByRole('button', { name: /They stopped/ }).click();
    await page.getByRole('button', { name: 'Record interruption' }).click();
    await expect(page.getByText(/interrupted \(no ranked result\)/)).toBeVisible();
  });

  test('a second organizer device with a stale suggestion gets a refresh conflict, not a duplicate', async ({ browser }) => {
    const a = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const b = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await login(a);
    await login(b);
    for (const p of [a, b]) {
      await p.getByRole('link', { name: 'Open session' }).click();
      await expect(p.getByRole('heading', { name: 'Next up', level: 1 })).toBeVisible();
    }
    const btnA = a.getByRole('button', { name: /^Reserve Court \d$/ });
    const label = (await btnA.innerText()).trim();
    const btnB = b.getByRole('button', { name: label });
    await expect(btnB).toBeVisible();
    await btnA.click();
    await expect(a.getByText(/reserved\. Start when players/)).toBeVisible();
    await btnB.click();
    await expect(b.getByText(/This changed while you were looking/)).toBeVisible();
    await b.reload();
    await expect(b.getByRole('button', { name: /^Start Court \d$/ })).toBeVisible(); // the second device shows the saved reservation
  });

  test('corrections: preview impact then commit a winner correction', async ({ page }) => {
    await login(page);
    await appTab(page, 'More').click();
    await page.getByRole('link', { name: /History and corrections/ }).click();
    await page.getByRole('combobox', { name: 'Session', exact: true }).selectOption({ label: 'Monday 4 (live)' });
    await page.getByLabel('Match').selectOption({ index: 1 });
    await page.getByLabel('Games, first team').fill('3');
    await page.getByLabel('Games, second team').fill('6');
    await page.getByLabel('Reason (required)').fill('Score entered for the wrong team');
    await page.getByRole('button', { name: 'Preview impact' }).click();
    await expect(page.getByText(/Standings that change/)).toBeVisible();
    await expect(page.getByText(/Opportunity balances that change \(0\)/)).toBeVisible();
    await noHorizontalScroll(page);
    await page.screenshot({ path: `${SHOTS}/06-correction-preview.png`, fullPage: true });
    await page.getByRole('button', { name: 'Commit correction' }).click();
    await expect(page.getByText(/Correction saved/)).toBeVisible();
    await expect(page.getByText(/Result corrected to 3–6/).first()).toBeVisible();
  });

  test('standings and public read-only link', async ({ page, request }) => {
    await login(page);
    await appTab(page, 'Standings').click();
    await expect(page.getByRole('heading', { name: 'Standings', level: 1 })).toBeVisible();
    await page.getByText('How the standings work').click();
    await expect(page.getByText(/\d+ wins from \d+ counted sets/)).toBeVisible();
    await noHorizontalScroll(page);
    await page.screenshot({ path: `${SHOTS}/07-standings.png`, fullPage: true });
    const me = await (await page.request.get('/api/me')).json();
    const league = await (await page.request.get(`/api/leagues/${me.leagues[0].leagueId}`)).json();
    const pub = await page.context().newPage();
    await pub.goto(`/public/${league.league.publicToken}`);
    await expect(pub.getByText('View only')).toBeVisible();
    await expect(pub.getByRole('tab', { name: 'Rankings' })).toBeVisible();
    await pub.getByRole('tab', { name: 'Rankings' }).click();
    await expect(pub.getByText(/One point for every set you win/)).toBeVisible();
    await expect(pub.getByText(/Skill ratings are not published yet/)).toBeVisible();
    await expect(pub.getByRole('button', { name: /Reserve|Check in|Start/ })).toHaveCount(0);
    // Direct unauthenticated mutation attempts fail on the server.
    const r = await request.post(`/api/sessions/x/commands`, { data: { idempotencyKey: 'abcdefghij', command: { type: 'activate' } } });
    expect(r.status()).toBe(401);
  });

  test('read-only viewer sees no organizer controls and cannot mutate by direct request', async ({ page }) => {
    await login(page, 'viewer@example.com', 'viewer-demo-2026');
    await page.getByRole('link', { name: 'Open session' }).click();
    await expect(page.getByRole('heading', { name: 'Next up', level: 1 })).toBeVisible();
    await expect(page.getByText(/Only the organizer can make changes/)).toBeVisible();
    await expect(page.getByRole('button', { name: /Reserve Court|Start Court|Check in|^Rest$|Set finished/ })).toHaveCount(0);
    const sessionId = page.url().split('/session/')[1].split('/')[0];
    const r = await page.request.post(`/api/sessions/${sessionId}/commands`, { data: { idempotencyKey: 'viewer-attempt-1', command: { type: 'close' } } });
    expect(r.status()).toBe(403);
  });
});
