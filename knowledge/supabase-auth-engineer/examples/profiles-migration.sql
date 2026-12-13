-- Snack Deal Finder: profiles and app roles (ADR 0003, owner decision D7).
-- Run once in the Supabase SQL editor (or as a migration). Tested in
-- profiles-rls.test.mjs against PGlite with a mocked auth schema.
--
-- Rules this file enforces:
--   * every new auth user gets one profile row with role 'user'
--   * a signed-in user can read only their own row
--   * nobody can insert, delete or change a role through the API
--   * only the owner, in the SQL editor (role postgres), can make a super_admin

-- Not an exposed schema: functions here can't be called over the Data API.
create schema if not exists private;
revoke all on schema private from anon, authenticated;

create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  role         text not null default 'user'
               constraint profiles_role_check check (role in ('user', 'super_admin')),
  display_name text constraint profiles_display_name_len check (char_length(display_name) <= 80),
  created_at   timestamptz not null default now()
);

-- Grants first (policies never take grants back), then RLS and policies.
alter table public.profiles enable row level security;
revoke all on table public.profiles from anon, authenticated;
grant select on table public.profiles to authenticated;
grant update (display_name) on table public.profiles to authenticated;

create policy "profiles: read own row"
  on public.profiles for select
  to authenticated
  using ( (select auth.uid()) = id );

create policy "profiles: update own display name"
  on public.profiles for update
  to authenticated
  using ( (select auth.uid()) = id )
  with check ( (select auth.uid()) = id );

-- New auth user -> profile row. Security definer so it can insert past RLS.
-- It never reads raw_user_meta_data: users control that field.
create function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id);
  return new;
end;
$$;
revoke all on function private.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Second wall: even if someone later grants update on role by mistake, the
-- role can't be set or changed except by postgres (the SQL editor) or
-- supabase_admin. Security invoker on purpose: current_user is the caller.
create function private.protect_role()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('postgres', 'supabase_admin') then
    return new;
  end if;
  if tg_op = 'INSERT' and new.role <> 'user' then
    raise exception 'new profiles always start as user' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.role is distinct from old.role then
    raise exception 'role can only be changed by the owner in SQL' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.protect_role() from public, anon, authenticated;

create trigger protect_profile_role
  before insert or update on public.profiles
  for each row execute function private.protect_role();

-- Owner only, in the SQL editor, after signing up AND confirming the email in the app.
-- Only a confirmed account can be promoted: someone else could have started a
-- sign-up with the owner's address but can't confirm it. Check that 1 row changed
-- and that the id matches the one the app shows on the account screen.
--   update public.profiles set role = 'super_admin'
--   where id = (select id from auth.users where email = '<owner email>' and email_confirmed_at is not null);
