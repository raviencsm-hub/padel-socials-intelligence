// Drops and recreates the public schema of the configured database. Local development only.
import pg from 'pg';

const url = process.argv[2] ?? process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL not set');
if (!/localhost|127\.0\.0\.1/.test(url)) throw new Error('Refusing to reset a non-local database.');
const client = new pg.Client({ connectionString: url });
await client.connect();
await client.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
await client.end();
console.log('Database reset:', url.replace(/:[^:@/]+@/, ':***@'));
