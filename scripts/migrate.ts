import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDb } from '../src/server/db/client';

const url = process.argv[2] ?? process.env.DATABASE_URL;
const { db, pool } = createDb(url);
await migrate(db, { migrationsFolder: './drizzle' });
console.log('Migrations applied to', url?.replace(/:[^:@/]+@/, ':***@'));
await pool.end();
