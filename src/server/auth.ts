import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import type { DB } from './db/client';
import { authAccount, authSession, authUser, authVerification } from './db/schema';

export function createAuth(db: DB, opts: { secret?: string; baseURL?: string; trustedOrigins?: string[] } = {}) {
  const secret = opts.secret ?? process.env.BETTER_AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error('BETTER_AUTH_SECRET must be set to at least 32 characters.');
  // On Render, RENDER_EXTERNAL_URL is the service's public https URL.
  const baseURL = opts.baseURL ?? process.env.BETTER_AUTH_URL ?? process.env.RENDER_EXTERNAL_URL ?? 'http://localhost:5173';
  return betterAuth({
    secret,
    baseURL,
    basePath: '/api/auth',
    trustedOrigins: opts.trustedOrigins ?? [baseURL, 'http://localhost:8787', 'http://localhost:5173'],
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: { user: authUser, session: authSession, account: authAccount, verification: authVerification },
    }),
    // Organizer accounts are provisioned by an administrator (seed / user:create); no public sign-up.
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 10 },
    session: { expiresIn: 60 * 60 * 24 * 14 },
  });
}

export type Auth = ReturnType<typeof createAuth>;

/** Provision a user with an email/password credential (admin tooling only). */
export async function provisionUser(auth: Auth, email: string, password: string, name: string): Promise<string> {
  const ctx = await auth.$context;
  const existing = await ctx.internalAdapter.findUserByEmail(email);
  if (existing) return existing.user.id;
  const hash = await ctx.password.hash(password);
  const user = await ctx.internalAdapter.createUser({ email, name, emailVerified: true }, { method: 'admin' });
  await ctx.internalAdapter.linkAccount({ userId: user.id, providerId: 'credential', accountId: user.id, password: hash });
  return user.id;
}
