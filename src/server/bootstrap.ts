// First-run setup for hosted deployments without a server shell. If the database has
// no league yet and BOOTSTRAP_ORGANIZER_EMAIL/PASSWORD are set, create the league
// (five courts, one coach, real clock) and the first organizer. Remove the password
// variable afterwards; it is never used again once a league exists.
import { randomBytes, randomUUID } from 'node:crypto';
import type { DB } from './db/client';
import { createAuth, provisionUser } from './auth';
import * as t from './db/schema';

export async function bootstrap(db: DB, auth: ReturnType<typeof createAuth>, env = process.env): Promise<string | null> {
  const existing = await db.select({ id: t.leagues.id }).from(t.leagues).limit(1);
  if (existing.length) return null;
  const email = env.BOOTSTRAP_ORGANIZER_EMAIL?.trim();
  const password = env.BOOTSTRAP_ORGANIZER_PASSWORD;
  if (!email || !password) {
    console.log('No league yet. Set BOOTSTRAP_ORGANIZER_EMAIL and BOOTSTRAP_ORGANIZER_PASSWORD to create the first organizer.');
    return null;
  }
  if (password.length < 12) throw new Error('BOOTSTRAP_ORGANIZER_PASSWORD must be at least 12 characters.');
  const userId = await provisionUser(auth, email, password, env.BOOTSTRAP_ORGANIZER_NAME?.trim() || 'Organizer');
  const leagueId = randomUUID();
  await db.transaction(async (tx) => {
    await tx.insert(t.leagues).values({ id: leagueId, name: env.LEAGUE_NAME?.trim() || 'ProSmash Monday Morning Crew', timezone: env.LEAGUE_TIMEZONE?.trim() || 'Asia/Manila', clockMode: 'real', publicToken: randomBytes(18).toString('base64url') });
    await tx.insert(t.leagueMembers).values({ leagueId, userId, role: 'organizer' });
    await tx.insert(t.courts).values([1, 2, 3, 4, 5].map((n) => ({ leagueId, number: n, label: `Court ${n}` })));
    await tx.insert(t.coaches).values({ leagueId, displayName: 'Coach' });
  });
  console.log(`Created league and organizer ${email}. You can now remove BOOTSTRAP_ORGANIZER_PASSWORD.`);
  return leagueId;
}
