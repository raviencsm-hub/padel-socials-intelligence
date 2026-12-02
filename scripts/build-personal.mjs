// Build the personal-mode app as ONE self-contained HTML file (no server needed):
//   dist/personal/mmc-league.html
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

execSync('npx vite build --mode personal', { stdio: 'inherit' });
const dir = 'dist/personal';
const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
const css = [...html.matchAll(/<link rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g)].map((m) => fs.readFileSync(path.join(dir, m[1]), 'utf8')).join('\n');
const js = [...html.matchAll(/<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/g)].map((m) => fs.readFileSync(path.join(dir, m[1]), 'utf8')).join('\n');
const safeJs = js.replace(/<\/script/gi, '<\\/script');
const page = `<title>MMC League</title>
<meta name="claude:viewport-fit-sides" content="cover">
<meta name="theme-color" content="#ffffff">
<style>${css}</style>
<div id="root"></div>
<script type="module">${safeJs}</script>
`;
fs.writeFileSync(path.join(dir, 'mmc-league.html'), page);
console.log(`Wrote ${dir}/mmc-league.html (${(page.length / 1024).toFixed(0)} KB)`);
