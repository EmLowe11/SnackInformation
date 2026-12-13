-- Snack Deal Finder: profiles and app roles (ADR 0003, owner decision D7).
-- Run once in the Supabase SQL editor (or as a migration). Tested in
-- profiles-rls.test.mjs against PGlite with a mocked auth schema.
--
-- Rules this file enforces:
--   * every new auth user gets one profile row with role 'user'
--   * a signed-in user can read only their own row
--   * nobody can insert, delete or change a role through the API
--   * only the owner, in the SQL editor (role postgres), can make a super_admin,
--     and a postgres-owned security definer function called over the API can't

-- Not an exposed schema: functions here can't be called over the Data API.
create schema if not exists private;
revoke all on schema private from anon, authenticated;

create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  role         text not null default 'user'
               constraint profiles_role_check check (role in ('user', 'super_admin')),
  display_name text
               constraint profiles_display_name_len check (char_length(display_name) <= 80)
               -- No control characters (C0, DEL, C1) and no bidi or direction
               -- marks, so a name can't reorder or hide text where it is shown.
               constraint profiles_display_name_chars check (display_name !~
                 '[\u0001-\u001F\u007F-\u009F\u061C\u200E\u200F\u2028\u2029\u202A-\u202E\u2066-\u2069]'),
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
-- role can't be set or changed except from a postgres or supabase_admin
-- CONNECTION (the SQL editor). Security invoker on purpose. Both checks matter:
--   current_user  = the role running the statement right now. Inside a
--                   security definer function owned by postgres this is
--                   postgres, even when the caller came in over the Data API.
--   session_user  = the login role of the connection. Over the Data API this is
--                   authenticator (PostgREST) or supabase_auth_admin (Auth),
--                   never postgres, so a definer function can't pass.
create function private.protect_role()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if session_user in ('postgres', 'supabase_admin')
     and current_user in ('postgres', 'supabase_admin') then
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

-- ===================================================================
-- OWNER: make yourself super_admin. Once, in the Supabase SQL editor.
-- Do it BEFORE the app's sign-up page is public.
--  1. Authentication > Users. If a user with your email is already there and
--     you didn't make it, delete it (someone may have registered it first).
--  2. Authentication > Users > Add user > Create new user: your email, a long
--     unique password, "Auto Confirm User" ticked.
--  3. Copy that user's UID from the Users list.
--  4. Put the UID in PROMOTE below, run it here, and check it says 1 row.
--     0 rows means a wrong UID: stop and check. Never promote by email.
--  5. Run CHECK: it must list exactly one row, with your UID. Run ONE ACCOUNT
--     with your email: it must say 1 (no second account with your address).
--  6. Sign in to the app and set up the authenticator app (TOTP) at once.
--     Then in Authentication > Multi-Factor, turn TOTP enrollment off and
--     keep verification on, so nobody else can add a factor.
-- Signed up through the app instead of step 2? Don't promote that account
-- (someone may have pre-registered your email and added their own
-- authenticator). Delete it in Authentication > Users and do step 2.
-- Tested in profiles-rls.test.mjs, which runs these exact lines.
--
-- PROMOTE (owner's UID from Authentication > Users):
--   update public.profiles set role = 'super_admin' where id = '<owner-user-id>';
-- CHECK (exactly one row, your UID):
--   select id, role from public.profiles where role = 'super_admin';
-- ONE ACCOUNT (must return 1):
--   select count(*) as accounts from auth.users where lower(email) = lower('<owner email>');
-- DEMOTE (same way, check 1 row):
--   update public.profiles set role = 'user' where id = '<user-id>';
