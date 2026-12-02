-- MMC League: account backup tables. Run once in Supabase → SQL Editor → New query → Run.
-- Safe to run again. Touches only objects whose names start with "mmc_".
-- Already applied to the mmc-league project (migrations mmc_account_backups, mmc_backups_touch_not_callable).
--
-- What it creates
--   mmc_backups          one row per account: the latest copy of that person's league
--   mmc_backup_versions  earlier copies (at most one per hour, the newest 15 are kept)
-- Row-level security: an account can read and write only its own rows. Signed-out visitors get nothing.

create table if not exists public.mmc_backups (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  data       jsonb not null,
  summary    text,
  device     text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.mmc_backup_versions (
  id       bigint generated always as identity primary key,
  user_id  uuid not null references auth.users (id) on delete cascade,
  saved_at timestamptz not null default now(),
  summary  text,
  data     jsonb not null
);
create index if not exists mmc_backup_versions_user_saved on public.mmc_backup_versions (user_id, saved_at desc);

alter table public.mmc_backups enable row level security;
alter table public.mmc_backup_versions enable row level security;

drop policy if exists mmc_backups_select on public.mmc_backups;
drop policy if exists mmc_backups_insert on public.mmc_backups;
drop policy if exists mmc_backups_update on public.mmc_backups;
drop policy if exists mmc_backups_delete on public.mmc_backups;
create policy mmc_backups_select on public.mmc_backups for select to authenticated using (auth.uid() = user_id);
create policy mmc_backups_insert on public.mmc_backups for insert to authenticated with check (auth.uid() = user_id);
create policy mmc_backups_update on public.mmc_backups for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy mmc_backups_delete on public.mmc_backups for delete to authenticated using (auth.uid() = user_id);

drop policy if exists mmc_backup_versions_select on public.mmc_backup_versions;
drop policy if exists mmc_backup_versions_delete on public.mmc_backup_versions;
create policy mmc_backup_versions_select on public.mmc_backup_versions for select to authenticated using (auth.uid() = user_id);
create policy mmc_backup_versions_delete on public.mmc_backup_versions for delete to authenticated using (auth.uid() = user_id);

revoke all on public.mmc_backups, public.mmc_backup_versions from anon;
grant select, insert, update, delete on public.mmc_backups to authenticated;
grant select, delete on public.mmc_backup_versions to authenticated;

-- Keep updated_at truthful and record an earlier copy at most once an hour (newest 15 kept).
create or replace function public.mmc_backups_touch() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if not exists (
    select 1 from public.mmc_backup_versions v
    where v.user_id = new.user_id and v.saved_at > now() - interval '1 hour'
  ) then
    insert into public.mmc_backup_versions (user_id, summary, data) values (new.user_id, new.summary, new.data);
    delete from public.mmc_backup_versions v
    where v.user_id = new.user_id
      and v.id not in (select id from public.mmc_backup_versions where user_id = new.user_id order by saved_at desc limit 15);
  end if;
  return new;
end $$;

drop trigger if exists mmc_backups_touch on public.mmc_backups;
create trigger mmc_backups_touch before insert or update on public.mmc_backups
for each row execute function public.mmc_backups_touch();

-- The trigger function is internal: nobody calls it through the API. Triggers still fire without EXECUTE.
revoke execute on function public.mmc_backups_touch() from public, anon, authenticated;
