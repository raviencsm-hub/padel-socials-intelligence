import pg from 'pg';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from './schema';

export type DB = NodePgDatabase<typeof schema>;

/**
 * TLS for hosted Postgres (e.g. Supabase):
 * - DATABASE_CA_CERT: PEM of the provider's CA certificate → encrypted AND verified (recommended).
 * - DATABASE_SSL=no-verify: encrypted but the server certificate is not verified (fallback only).
 * - otherwise: plain connection, or whatever `sslmode` in the URL requests (local development).
 */
export function sslOptions(env = process.env): pg.PoolConfig['ssl'] {
  const ca = env.DATABASE_CA_CERT?.replace(/\\n/g, '\n').trim();
  if (ca) return { ca, rejectUnauthorized: true };
  if (env.DATABASE_SSL === 'no-verify') return { rejectUnauthorized: false };
  return undefined;
}

export function createDb(url = process.env.DATABASE_URL): { db: DB; pool: pg.Pool } {
  if (!url) throw new Error('DATABASE_URL is not set. Copy .env.example to .env.');
  const ssl = sslOptions();
  // With explicit TLS options, drop sslmode from the URL so it cannot override them.
  const connectionString = ssl ? url.replace(/([?&])sslmode=[^&]*&?/, '$1').replace(/[?&]$/, '') : url;
  const pool = new pg.Pool({ connectionString, max: Number(process.env.DATABASE_POOL_MAX ?? 10), ssl });
  return { db: drizzle(pool, { schema }), pool };
}
