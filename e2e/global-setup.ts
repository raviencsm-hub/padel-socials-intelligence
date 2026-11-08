import { execSync } from 'node:child_process';

export default function globalSetup() {
  const url = process.env.E2E_DATABASE_URL ?? 'postgresql://mmc:mmc_local_dev@localhost:5432/mmc_e2e';
  const env = { ...process.env, DATABASE_URL: url, BETTER_AUTH_SECRET: 'e2e-only-secret-e2e-only-secret-e2e-1234' };
  execSync('npx tsx scripts/reset-db.ts', { env, stdio: 'inherit' });
  execSync('npx tsx scripts/migrate.ts', { env, stdio: 'inherit' });
  execSync('npx tsx scripts/seed.ts', { env, stdio: 'inherit' });
}
