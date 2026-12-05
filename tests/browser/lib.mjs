// Shared helpers for browser regression tests of the built on-device app (site/).
// Origin: written by the independent audit of 5 Dec 2026 (audit/2026-12-05-independent/app/lib.mjs), moved here
// unchanged except for paths. Everything is local: site/ is served from localhost and any request to
// another host is blocked and logged.
import { chromium, devices } from '@playwright/test';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'mmc-browser-'));
export const SHOTS = path.join(OUT, 'screenshots');
fs.mkdirSync(SHOTS, { recursive: true });

export function serve(port) {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
  const srv = http
    .createServer((q, r) => {
      const u = q.url.split('?')[0];
      let f = u.replace('/app/', '') || 'index.html';
      if (f.endsWith('/')) f += 'index.html';
      const fp = path.join(ROOT, 'site', f);
      if (!u.startsWith('/app/') || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) {
        r.statusCode = 404;
        return r.end();
      }
      r.setHeader('content-type', types[path.extname(fp)] || 'application/octet-stream');
      r.end(fs.readFileSync(fp));
    })
    .listen(port);
  return { srv, url: `http://localhost:${port}/app/` };
}

export const MANILA = (hhmm, date = '2026-12-07') => new Date(`${date}T${hhmm}:00+08:00`).getTime();
export const hm = (ms) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ms));

export async function launch({ url, startAt, prefix = '', dark = false, device = 'iPhone 13' }) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices[device], acceptDownloads: true, colorScheme: dark ? 'dark' : 'light', serviceWorkers: 'allow' });
  const external = [];
  await ctx.route('**/*', (route) => {
    const u = route.request().url();
    if (u.startsWith('http://localhost:') || u.startsWith('data:') || u.startsWith('blob:')) return route.continue();
    external.push(u);
    return route.abort();
  });
  const page = await ctx.newPage();
  const errors = [];
  const consoleErrors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text().slice(0, 300)));
  await page.clock.install({ time: new Date(startAt) });
  const H = { browser, ctx, page, errors, consoleErrors, external, url, taps: {}, bucket: null, notes: [], shotN: 0, prefix };
  return H;
}

/** Simulated app time as the page sees it. */
export const pnow = (H) => H.page.evaluate(() => Date.now());

/** Move the app clock forward by ms and let one poll happen so the screen refreshes. */
export async function advance(H, ms) {
  if (ms > 5000) await H.page.clock.fastForward(ms - 4500);
  await H.page.clock.runFor(Math.min(ms, 4500));
  await H.page.waitForTimeout(250);
}
export async function advanceTo(H, t) {
  const n = await pnow(H);
  if (t > n) await advance(H, t - n);
}

/** Count a tap in the current bucket (for the taps-per-action figures). */
export async function tap(H, locator, opts = {}) {
  if (H.bucket) H.taps[H.bucket] = (H.taps[H.bucket] ?? 0) + 1;
  await locator.click({ timeout: 8000, ...opts });
}
export function startCount(H, bucket) {
  H.bucket = bucket;
  H.taps[bucket] = 0;
}
export function endCount(H) {
  const b = H.bucket;
  H.bucket = null;
  return H.taps[b];
}

export async function shot(H, name, full = false) {
  const f = path.join(SHOTS, `${H.prefix}${String(++H.shotN).padStart(2, '0')}-${name}.png`);
  await H.page.screenshot({ path: f, fullPage: full });
  return path.basename(f);
}

/** Read and dismiss the toast, if one is shown. */
export async function toast(H, wait = 1500) {
  const t = H.page.locator('.toast').first();
  try {
    await t.waitFor({ timeout: wait });
  } catch {
    return null;
  }
  const text = (await t.innerText()).trim();
  const error = await t.evaluate((e) => e.classList.contains('error'));
  await H.page.evaluate(() => document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
  await H.page.waitForTimeout(60);
  return { text, error };
}

export const liveTab = (H, name) => H.page.locator('nav.tabbar').getByRole('tab', { name: new RegExp(`^${name}`) });
export const appTab = (H, name) => H.page.locator('nav.tabbar').getByRole('link', { name, exact: true });

/** The app's stored state, read only for cross-checking what the screens show. */
export async function stored(H, key = 'mmc-league-personal-v1') {
  const raw = await H.page.evaluate((k) => localStorage.getItem(k), key);
  return raw ? JSON.parse(raw) : null;
}

export async function bodyText(H) {
  return H.page.locator('body').innerText();
}

/** Visible controls shorter or narrower than 44 px. */
export async function smallTargets(H) {
  return H.page.evaluate(() =>
    [...document.querySelectorAll('button, a.btn, [role=tab], .tabbar a, .menu a, input, select, summary, label.check, a')]
      .filter((e) => e.offsetParent !== null)
      .map((e) => {
        const r = e.getBoundingClientRect();
        return { h: Math.round(r.height), w: Math.round(r.width), t: (e.textContent || e.getAttribute('aria-label') || e.id || e.tagName).trim().slice(0, 40), tag: e.tagName.toLowerCase() + (e.type ? `[${e.type}]` : '') };
      })
      .filter((x) => x.h < 44 || x.w < 44),
  );
}
export async function fitsWidth(H) {
  return H.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
}
export async function pageHeight(H) {
  return H.page.evaluate(() => ({ scroll: document.documentElement.scrollHeight, view: window.innerHeight }));
}
