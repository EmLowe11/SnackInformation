---
name: supabase-rls-roles
description: "Row level security and app roles in Supabase for Snack Deal Finder: the profiles table linked to auth.users, role check constraint, sign-up trigger, select-own-row policy, column privileges and a guard trigger so nobody can change their role, and how the owner grants super_admin in SQL. Use when writing, testing or reviewing SQL, policies, grants or role checks."
user-invocable: false
---

# Supabase RLS and roles

- **Table:** `public.profiles (id uuid primary key references auth.users on delete cascade, role text not null default 'user' check (role in ('user','super_admin')), display_name (≤ 80 characters, no control or bidi characters), created_at)`.
- **Grants before policies:** `enable row level security`, `revoke all ... from anon, authenticated` (Supabase grants every new `public` table to the API roles by default), then `grant select` and `grant update (display_name)` to `authenticated` only. Policies never take grants back.
- **Policies:** `to authenticated using ((select auth.uid()) = id)` for select, and for update with the same `with check`. No insert or delete for clients. Never `auth.uid() is null or ...`.
- **Sign-up trigger:** `after insert on auth.users` → `private.handle_new_user()`, `security definer set search_path = ''`, inserts only `id` (role defaults to `user`). A broken trigger blocks every sign-up: test it.
- **Role guard trigger:** refuses any role set or change unless **`session_user` and `current_user` are both `postgres` or `supabase_admin`** (the SQL editor). `current_user` alone isn't enough: inside a postgres-owned `security definer` function it is `postgres` even for an API caller, whose `session_user` is `authenticator`. It's the second wall if a grant is ever widened or a definer RPC is added by mistake.
- **Never** authorize on `raw_user_meta_data` / `user_metadata` (users can edit it). Never put a `security definer` function in `public` or another exposed schema. Views need `security_invoker = true`.
- **Granting super_admin (owner only, once, before sign-ups are public):** delete any existing user with the owner's email they didn't make → Authentication → Users → Add user (Auto Confirm) → copy the UID → in the SQL editor run the migration's PROMOTE line, `update public.profiles set role = 'super_admin' where id = '<owner-user-id>';`, and check **1 row** → CHECK lists exactly one super_admin and ONE ACCOUNT returns 1 for the owner's email → enroll TOTP at once, then turn TOTP enrollment off in the dashboard. **By ID, never by email.** If the owner signed up through the app instead: delete that account and create it in the dashboard; never promote it (it may hold an attacker's TOTP factor). No app screen can do this.
- **Tests:** `knowledge/supabase-auth-engineer/examples/profiles-rls.test.mjs` (PGlite, 22 tests). The mock has Supabase's default privileges and runs API calls as `authenticator` → `set local role authenticated`, sign-ups as `supabase_auth_admin`. It proves own-row reads, the exact grants, no role change (column privilege, mistaken grant, the bypass-RLS role, a postgres-owned definer RPC), no insert, upsert, delete or truncate, display-name rules, and runs the owner's PROMOTE / CHECK / ONE ACCOUNT / DEMOTE lines **from the migration file**. Every new table gets the same kind of test, and a mutation that removes a protection must fail one.

Details: `knowledge/supabase-auth-engineer/docs/row-level-security.md`, `docs/adr/0003-supabase-auth.md`.
