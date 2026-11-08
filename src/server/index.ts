import fs from 'node:fs';
import { sql } from 'drizzle-orm';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { createDb } from './db/client';
import { createAuth } from './auth';
import { Service } from './service';
import { createApp } from './app';
import { bootstrap } from './bootstrap';

const { db } = createDb();
const auth = createAuth(db);
const svc = new Service(db);
const app = createApp(svc, auth);
app.get('/healthz', async (c) => {
  await db.execute(sql`select 1`);
  return c.json({ ok: true });
});
await bootstrap(db, auth);

// In production mode the API also serves the built web app (SPA fallback).
const webDir = path.resolve(process.env.WEB_DIR ?? 'dist/web');
if (fs.existsSync(path.join(webDir, 'index.html'))) {
  app.use('/*', serveStatic({ root: path.relative(process.cwd(), webDir) }));
  app.get('*', (c) => c.html(fs.readFileSync(path.join(webDir, 'index.html'), 'utf8')));
}

const port = Number(process.env.PORT ?? 8787);
serve({ fetch: app.fetch, port, hostname: '0.0.0.0' }, () => console.log(`MMC listening on port ${port}`));

// Persisted reservation expiry is enforced on every command; this sweep also
// reconciles expiries after a restart without relying on any browser timer.
const system = { userId: 'system', name: 'System' };
const sweep = () => svc.sweepAll(system).catch((e) => console.error('sweep failed', e));
void sweep();
setInterval(sweep, 15_000).unref();
