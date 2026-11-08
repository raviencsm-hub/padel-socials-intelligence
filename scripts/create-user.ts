// Usage: npm run user:create -- <email> <password> "<display name>" <leagueId|first> <organizer|viewer>
import { eq } from 'drizzle-orm';
import { createDb } from '../src/server/db/client';
import { createAuth, provisionUser } from '../src/server/auth';
import * as t from '../src/server/db/schema';

const [email, password, name, leagueArg = 'first', role = 'organizer'] = process.argv.slice(2);
if (!email || !password || !name) {
  console.error('Usage: npm run user:create -- <email> <password> "<display name>" [leagueId|first] [organizer|viewer]');
  process.exit(1);
}
const { db, pool } = createDb();
const auth = createAuth(db);
const userId = await provisionUser(auth, email, password, name);
const [league] = leagueArg === 'first' ? await db.select().from(t.leagues).limit(1) : await db.select().from(t.leagues).where(eq(t.leagues.id, leagueArg));
if (!league) throw new Error('League not found; run the seed first.');
await db.insert(t.leagueMembers).values({ leagueId: league.id, userId, role }).onConflictDoUpdate({ target: [t.leagueMembers.leagueId, t.leagueMembers.userId], set: { role } });
console.log(`User ${email} is ${role} of ${league.name}`);
await pool.end();
