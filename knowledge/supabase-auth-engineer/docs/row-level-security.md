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
`examples/profiles-migration.sql`, proven in `examples/profiles-rls.test.mjs`
(22 tests). The test mock copies Supabase's set-up: default privileges that
grant every new `public` table to the API roles (so the revoke-all line is
load-bearing and tested), and API calls made the way PostgREST makes them
(session user `authenticator`, then `set local role authenticated`).
- Role column with a check constraint, default `user`; sign-up trigger in the
  non-exposed `private` schema; select-own policy; **no** insert or delete for
  clients; update only of `display_name` (column privilege).
- `display_name`: at most 80 characters, and no control characters (C0, DEL,
  C1) or bidi and direction marks (U+061C, U+200E/F, U+2028/9, U+202A to
  U+202E, U+2066 to U+2069), so a name can't reorder or hide text where it shows.
- **Role guard trigger** (second wall): a role may be set or changed only when
  `session_user` **and** `current_user` are both `postgres` or `supabase_admin`.
  Why both: inside a `security definer` function owned by `postgres`,
  `current_user` is `postgres` even when the call came over the Data API, so a
  `current_user` check alone lets any future definer RPC change roles (Vera,
  S5). Over the API the connection's `session_user` is `authenticator`
  (PostgREST) or `supabase_auth_admin` (Auth), never `postgres`.
  ASSUMPTION: the SQL editor connects as `postgres`, or as `supabase_admin` and
  then sets role `postgres`; both are tested. Confirm once on the real project
  by running the PROMOTE line (it fails with "role can only be changed by the
  owner in SQL" if not).

## Granting super_admin (owner, once, before sign-ups are public)
Steps are also in the migration's comment block, and the test runs those exact lines.
1. **Authentication → Users.** If a user with the owner's email is already
   there and the owner didn't make it, delete it. (Someone could have
   registered the address first. ASSUMPTION, not in the saved pages: Supabase
   may link a later Google sign-in with the same email to that account, and the
   stranger's password would still work. Check the identity-linking page before launch.)
2. **Add user → Create new user**: owner's email, a long unique password,
   **Auto Confirm User** ticked.
3. Copy the user's **UID** from the Users list.
4. SQL editor: `update public.profiles set role = 'super_admin' where id = '<owner-user-id>';`
   and check it says **1 row**. Promote **by ID, never by email**. The line
   run unedited fails (the placeholder isn't a UUID).
5. Check: `select id, role from public.profiles where role = 'super_admin';` lists exactly one row.
6. Sign in to the app and **enroll TOTP at once**, then turn TOTP **enrollment
   off** in Authentication → Multi-Factor (keep verification on), so nobody
   holding the password can add their own factor (see `mfa.md`).
- If the owner signed up through the app instead of step 2: don't promote that
  account (it may hold an attacker's TOTP factor, Vera S24); delete it and do step 2.
- Demote the same way with `role = 'user'`; it takes effect on the next request.
