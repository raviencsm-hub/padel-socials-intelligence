// Supabase project used for optional account backups (the same project and sign-in as Padel OS).
// The URL and the publishable key are public by design: they ship inside the app, and row-level
// security (supabase/mmc-setup.sql) keeps each account's copy private. Never put a service_role key here.
// Leave both empty to hide account backups. A build can override them with VITE_SUPABASE_URL / VITE_SUPABASE_KEY.
const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
export const SUPABASE_URL = env.VITE_SUPABASE_URL ?? 'https://shxlfpjnhllkarbeniuu.supabase.co';
export const SUPABASE_KEY = env.VITE_SUPABASE_KEY ?? 'sb_publishable_v9_oMz2gDQ1ScpcnHtIOPw_QneFkbCP';
