// Static, installable build of personal mode for GitHub Pages (or any static host):
//   site/index.html (self-contained app), manifest, icons, offline service worker.
// Data stays in the phone's browser storage; nothing is sent anywhere.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const version = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
const run = (env) => execSync('node scripts/build-personal.mjs', { stdio: 'inherit', env: { ...process.env, VITE_PRACTICE: '', VITE_HAS_PRACTICE: '', ...env } });

/** Write one installable app (page, manifest, icons, offline worker) into a folder. */
function writeApp(out, body, { name, cachePrefix }) {
  fs.mkdirSync(out, { recursive: true });
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#ffffff">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="${name}">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" type="image/png" href="icon-192.png">
<link rel="apple-touch-icon" href="icon-180.png">
</head>
<body>
<noscript><p style="font:16px system-ui;padding:24px">${name} needs JavaScript to run. Turn it on in your browser settings, then reload this page.</p></noscript>
${body}
<script>
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
</script>
</body>
</html>
`;
  fs.writeFileSync(path.join(out, 'index.html'), html);
  for (const f of ['icon-180.png', 'icon-192.png', 'icon-512.png']) fs.copyFileSync(path.join('src/web/public', f), path.join(out, f));
  fs.writeFileSync(
    path.join(out, 'manifest.webmanifest'),
    JSON.stringify(
      {
        name,
        short_name: name,
        description: 'Monday Morning Crew padel socials: check-ins, fair next-match suggestions, results and standings.',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#F4F5F0',
        theme_color: '#101512',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
      null,
      2,
    ),
  );
  // Network-first so an update is picked up when online; cached copy when offline.
  // Each app only ever deletes its own caches (the live and practice apps share one origin).
  fs.writeFileSync(
    path.join(out, 'sw.js'),
    `const PREFIX = '${cachePrefix}-';
const VERSION = PREFIX + '${version}';
const mine = (k) => k.startsWith(PREFIX) && !(PREFIX === 'mmc-' && k.startsWith('mmc-practice-'));
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon-180.png', './icon-192.png', './icon-512.png'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => mine(k) && k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (${cachePrefix === 'mmc' ? "url.pathname.includes('/practice/')" : 'false'}) return; // the practice app has its own worker
  e.respondWith(
    fetch(new Request(e.request, { cache: 'no-cache' }))
      .then((r) => { if (r.ok) { const copy = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); } return r; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || caches.match('./index.html'))),
  );
});
`,
  );
  return html.length;
}

const out = 'site';
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out);

// 1. Practice app: the only build that contains the demo generator. Own folder, own storage key, no account.
run({ VITE_PRACTICE: '1' });
const practice = writeApp(path.join(out, 'practice'), fs.readFileSync('dist/personal/mmc-league.html', 'utf8'), { name: 'MMC Practice', cachePrefix: 'mmc-practice' });

// 2. Live app, with a link to the practice app next to it.
run({ VITE_HAS_PRACTICE: '1' });
const live = writeApp(out, fs.readFileSync('dist/personal/mmc-league.html', 'utf8'), { name: 'MMC League', cachePrefix: 'mmc' });
fs.writeFileSync(path.join(out, '.nojekyll'), '');

// 3. Standalone single-file copy of the live app (no practice link), left in dist/personal for other hosts.
run({});

console.log(`Wrote ${out}/ (live ${(live / 1024).toFixed(0)} KB) and ${out}/practice/ (practice ${(practice / 1024).toFixed(0)} KB)`);
