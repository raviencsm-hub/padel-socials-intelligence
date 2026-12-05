// Probe: player history page layout on a phone (tab bar reachable? sideways scroll?), from a saved state.
import fs from 'node:fs';
import path from 'node:path';
import { serve, launch, MANILA, appTab, OUT } from './lib.mjs';
const { srv, url } = serve(8934);
const H = await launch({ url, startAt: MANILA('14:30'), prefix: 'probe-' });
const p = H.page;
const state = fs.readFileSync(path.join(OUT, process.argv[2] ?? 'exports-v2/stored-state-before-delete.json'), 'utf8');
await p.goto(url);
await p.evaluate((s) => { localStorage.setItem('mmc-league-personal-v1', s); localStorage.setItem('mmc-league-personal-v1:rev', 'probe'); }, state);
await p.goto(url);
await p.locator('nav.tabbar').waitFor({ timeout: 15000 });
await appTab(H, 'Standings').click();
await p.locator('ol.list a').first().click();
await p.waitForTimeout(500);
const m = await p.evaluate(() => {
  const tb = document.querySelector('nav.tabbar');
  const r = tb?.getBoundingClientRect();
  const wide = [...document.querySelectorAll('.wrap *')].filter((e) => e.getBoundingClientRect().right > document.documentElement.clientWidth + 1).map((e) => `${e.tagName}.${e.className} right=${Math.round(e.getBoundingClientRect().right)} "${(e.innerText || '').slice(0, 40).replace(/\n/g, ' ')}"`).slice(0, 8);
  return { scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth, innerW: innerWidth, innerH: innerHeight, vv: { w: visualViewport.width, h: visualViewport.height, scale: visualViewport.scale }, tabbar: r && { top: r.top, bottom: r.bottom, left: r.left, right: r.right }, wide };
});
console.log(JSON.stringify(m, null, 1));
await p.screenshot({ path: path.join(OUT, 'screenshots', 'probe-player-history-viewport.png') });
for (const dev of ['Pixel 7', 'iPhone SE']) {
  // same check on other phones
}
await H.browser.close();
srv.close();
