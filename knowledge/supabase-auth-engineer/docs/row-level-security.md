# Row level security (RLS) and the profiles table

Sources (fetched 2026-12-13):
- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://supabase.com/docs/guides/auth/managing-user-data

## Rules that matter
- A table in an exposed schema without RLS is readable and writable by any role
  with a grant. **Enable RLS on every table.** With RLS on and no policies,
  `anon` and `authenticated` see nothing.
- **Grants first, then policies.** On many projects a new `public` table starts
  with every privilege granted to `anon`, `authenticated` and `service_role`.
  Policies don't take grants back: `revoke all ... from anon, authenticated`,
  then grant only what is needed. A missing grant gives error `42501`; a policy
  that matches nothing gives an empty result.
- `auth.uid()` is null when the JWT has no `sub` (all `anon` requests). Never
  write `auth.uid() is null or ...`. Always add `to authenticated`.
- Write `(select auth.uid())` so Postgres evaluates it once per statement.
- **Never authorize on `user_metadata` / `raw_user_meta_data`**: users can change
  it with `updateUser()`. `raw_app_meta_data` can't be changed by the user.
- **Views bypass RLS** by default; on Postgres 15+ use `with (security_invoker = true)`.
- A `security definer` function runs as its owner (on Supabase, `postgres`,
  which bypasses RLS). **Never put one in an exposed schema**: it becomes
  callable over the Data API. Always `set search_path = ''` and schema-qualify names.

## Profiles pattern (managing-user-data)
- `public.profiles (id uuid primary key references auth.users on delete cascade, ...)`.
  Only reference `auth.users` by its primary key.
- Create the row with an `after insert on auth.users` trigger calling a
  `security definer set search_path = ''` function. A failing trigger blocks
  **all sign-ups** ("Database error saving new user"), so test it.
- Don't insert profiles from the client; with no insert policy it fails RLS.
- Select-own and update-own policies use `(select auth.uid()) = id`, and the
  update policy needs `with check` too.

## Our version
`examples/profiles-migration.sql`: role column with a check constraint,
default `user`, trigger in a non-exposed `private` schema, select-own policy,
**no** insert or delete for clients, update only of `display_name` (column
privilege), plus a guard trigger that refuses role changes from `anon` or
`authenticated`. Proven in `examples/profiles-rls.test.mjs`.
