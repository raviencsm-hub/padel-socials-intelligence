import { expect, test, type Page } from '@playwright/test';

const SHOTS = 'test-results/screens';

async function login(page: Page, email = 'organizer@example.com', password = 'courtside-demo-2026') {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Mondays' })).toBeVisible();
}

async function noHorizontalScroll(page: Page) {
  const [sw, cw] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  const wide = sw > cw ? await page.evaluate((w) => [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > w + 0.5).slice(0, 6).map((e) => `${e.tagName}.${e.className} → ${Math.round(e.getBoundingClientRect().right)}px "${(e.textContent ?? '').slice(0, 40)}"`), cw) : [];
  expect(sw, `page must not scroll horizontally at 390px: ${wide.join(' | ')}`).toBeLessThanOrEqual(cw);
}

async function advance(page: Page, minutes: 1 | 5 | 15 | 45) {
  await page.getByRole('button', { name: `+${minutes} min` }).click();
  await page.waitForTimeout(600);
}

test.describe.serial('organizer on a 390px phone', () => {
  test('setup → live → check-in → suggestion → reserve/start → rest/return → result → court loss', async ({ page }) => {
    await login(page);
    await noHorizontalScroll(page);
    await page.screenshot({ path: `${SHOTS}/01-season.png`, fullPage: true });

    await page.getByRole('link', { name: 'Setup & forecast' }).click();
    await expect(page.getByText('Naive court-only')).toBeVisible({ timeout: 30_000 });
    await noHorizontalScroll(page);
    await page.screenshot({ path: `${SHOTS}/02-setup-forecast.png`, fullPage: true });
    await page.getByRole('button', { name: 'Activate live session' }).click();
    await page.getByRole('link', { name: 'Go to live dashboard' }).click();
    await expect(page.getByRole('heading', { name: 'Next up' })).toBeVisible();

    // Demo clock to 10:25 so RSVP'd arrivals are due; bulk check-in.
    await advance(page, 45);
    await page.getByRole('tab', { name: /Not here/ }).click();
    await page.getByRole('button', { name: /Check in all \d+ expected/ }).click();
    await expect(page.getByText(/players checked in/)).toBeVisible({ timeout: 20_000 });
    await page.reload();
    await expect(page.getByRole('button', { name: 'Reserve Court 1' })).toBeVisible();
    await noHorizontalScroll(page);
    await page.screenshot({ path: `${SHOTS}/03-live-suggestions.png`, fullPage: true });

    // The explanation names the most-owed player.
    await expect(page.getByText(/is most behind in ranked opportunities/).first()).toBeVisible();

    // Reserve and start Court 1 (double tap is harmless: same idempotency key).
    const reserve = page.getByRole('button', { name: 'Reserve Court 1' });
    await reserve.dblclick();
    await expect(page.getByRole('button', { name: '▶ Start' })).toBeVisible();
    await page.getByRole('button', { name: '▶ Start' }).click();
    await expect(page.getByRole('button', { name: 'Set finished' })).toBeVisible();

    // Rest and return a ready player.
    await page.getByRole('tab', { name: /^Ready/ }).click();
    const firstRest = page.getByRole('button', { name: 'Rest' }).first();
    await firstRest.click();
    await expect(page.getByText(/is resting \(no penalty\)/)).toBeVisible();
    await page.getByRole('tab', { name: /^Resting/ }).click();
    await page.getByRole('button', { name: 'Return' }).first().click();
    await expect(page.getByText(/is ready\./)).toBeVisible();

    // Finish the set with a valid score.
    await advance(page, 45);
    await page.getByRole('button', { name: 'Set finished' }).first().click();
    await page.locator('.score-grid').first().getByRole('button', { name: '6–3' }).click();
    await expect(page.getByText(/win 6–3/)).toBeVisible();
    await noHorizontalScroll(page);
    await page.screenshot({ path: `${SHOTS}/04-result-entry.png`, fullPage: true });
    await page.getByRole('button', { name: 'Confirm result' }).click();
    await expect(page.getByRole('heading', { name: 'Finished today' })).toBeVisible();

    // Court loss mid-set: start Court 2, then the venue withdraws it.
    await page.reload();
    await page.getByRole('button', { name: 'Reserve Court 2' }).click();
    await page.getByRole('button', { name: '▶ Start' }).first().click();
    await expect(page.getByRole('button', { name: 'Set finished' }).first()).toBeVisible();
    const court2 = page.locator('.card', { has: page.getByText('Court 2', { exact: true }) }).first();
    await court2.getByRole('button', { name: /Court withdrawn by venue/ }).click();
    await page.getByLabel('Reason').fill('Private booking arrived early');
    await page.getByRole('button', { name: 'Withdraw Court 2' }).click();
    await advance(page, 1);
    await expect(page.getByText(/Boundary attention: confirm physical state/).first()).toBeVisible();
    await noHorizontalScroll(page);
    await page.screenshot({ path: `${SHOTS}/05-court-loss.png`, fullPage: true });
    // Resolve truthfully: stop the set (no ranked result).
    const attention = page.locator('.card.urgent').first();
    await attention.getByRole('button', { name: 'Stop' }).click();
    await page.getByRole('button', { name: 'Record interruption' }).click();
    await expect(page.getByText(/interrupted \(no ranked result\)/)).toBeVisible();
  });

  test('a second organizer device with a stale suggestion gets a refresh conflict, not a duplicate', async ({ browser }) => {
    const a = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const b = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await login(a);
    await login(b);
    for (const p of [a, b]) {
      await p.getByRole('link', { name: /Open live dashboard/ }).click();
      await expect(p.getByRole('heading', { name: 'Next up' })).toBeVisible();
    }
    const btnA = a.getByRole('button', { name: /^Reserve Court \d$/ }).first();
    const label = await btnA.textContent();
    const btnB = b.getByRole('button', { name: label!.trim() });
    await expect(btnB).toBeVisible();
    await btnA.click();
    await expect(a.getByText(/reserved\. Start when players/)).toBeVisible();
    await btnB.click();
    await expect(b.getByText(/Availability changed/)).toBeVisible();
    await b.reload();
    await expect(b.getByRole('button', { name: '▶ Start' }).first()).toBeVisible(); // second device shows the persisted reservation
  });

  test('corrections: preview impact then commit a winner correction', async ({ page }) => {
    await login(page);
    await page.getByRole('link', { name: 'Audit & corrections' }).click();
    await page.getByLabel('Session').selectOption({ label: 'Monday 4 (live)' });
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
    await page.getByRole('link', { name: 'Standings', exact: true }).first().click();
    await expect(page.getByText(/wins = 2 ×/)).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/07-standings.png`, fullPage: true });
    const me = await (await page.request.get('/api/me')).json();
    const league = await (await page.request.get(`/api/leagues/${me.leagues[0].leagueId}`)).json();
    const pub = await page.context().newPage();
    await pub.goto(`/public/${league.league.publicToken}`);
    await expect(pub.getByText('Read-only')).toBeVisible();
    await expect(pub.getByRole('button', { name: /Reserve|Check in|Start/ })).toHaveCount(0);
    // Direct unauthenticated mutation attempts fail on the server.
    const r = await request.post(`/api/sessions/x/commands`, { data: { idempotencyKey: 'abcdefghij', command: { type: 'activate' } } });
    expect(r.status()).toBe(401);
  });

  test('read-only viewer sees no organizer controls and cannot mutate by direct request', async ({ page }) => {
    await login(page, 'viewer@example.com', 'viewer-demo-2026');
    await page.getByRole('link', { name: /Open live dashboard/ }).click();
    await expect(page.getByRole('heading', { name: 'Courts' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Reserve Court|Check in|Rest/ })).toHaveCount(0);
    const sessionId = page.url().split('/session/')[1].split('/')[0];
    const r = await page.request.post(`/api/sessions/${sessionId}/commands`, { data: { idempotencyKey: 'viewer-attempt-1', command: { type: 'close' } } });
    expect(r.status()).toBe(403);
  });
});
