// Static, installable build of personal mode for GitHub Pages (or any static host):
//   site/index.html (self-contained app), manifest, icons, offline service worker.
// Data stays in the phone's browser storage; nothing is sent anywhere.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

execSync('node scripts/build-personal.mjs', { stdio: 'inherit' });
const out = 'site';
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out);
const body = fs.readFileSync('dist/personal/mmc-league.html', 'utf8');
const version = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#ffffff">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="MMC League">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" type="image/png" href="icon-192.png">
<link rel="apple-touch-icon" href="icon-180.png">
</head>
<body>
<noscript><p style="font:16px system-ui;padding:24px">MMC League needs JavaScript to run. Turn it on in your browser settings, then reload this page.</p></noscript>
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
      name: 'MMC League',
      short_name: 'MMC League',
      description: 'Monday Morning Crew padel league: check-ins, fair next-match suggestions, results and standings.',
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
fs.writeFileSync(
  path.join(out, 'sw.js'),
  `const VERSION = 'mmc-${version}';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon-180.png', './icon-192.png', './icon-512.png'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(new Request(e.request, { cache: 'no-cache' }))
      .then((r) => { if (r.ok) { const copy = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); } return r; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || caches.match('./index.html'))),
  );
});
`,
);
fs.writeFileSync(path.join(out, '.nojekyll'), '');
console.log(`Wrote ${out}/ (index.html ${(html.length / 1024).toFixed(0)} KB, manifest, icons, sw.js)`);
