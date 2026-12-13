---
name: supabase-rls-roles
description: "Row level security and app roles in Supabase for Snack Deal Finder: the profiles table linked to auth.users, role check constraint, sign-up trigger, select-own-row policy, column privileges and a guard trigger so nobody can change their role, and how the owner grants super_admin in SQL. Use when writing, testing or reviewing SQL, policies, grants or role checks."
user-invocable: false
---

# Supabase RLS and roles

- **Table:** `public.profiles (id uuid primary key references auth.users on delete cascade, role text not null default 'user' check (role in ('user','super_admin')), display_name, created_at)`.
- **Grants before policies:** `enable row level security`, `revoke all ... from anon, authenticated`, then `grant select` and `grant update (display_name)` to `authenticated` only. Policies never take grants back.
- **Policies:** `to authenticated using ((select auth.uid()) = id)` for select, and for update with the same `with check`. No insert or delete for clients. Never `auth.uid() is null or ...`.
- **Sign-up trigger:** `after insert on auth.users` → `private.handle_new_user()`, `security definer set search_path = ''`, inserts only `id` (role defaults to `user`). A broken trigger blocks every sign-up: test it.
- **Role guard trigger:** refuses any role set or change unless `current_user` is `postgres` (the SQL editor). It's the second wall if a grant is ever widened by mistake.
- **Never** authorize on `raw_user_meta_data` / `user_metadata` (users can edit it). Never put a `security definer` function in `public` or another exposed schema. Views need `security_invoker = true`.
- **Granting super_admin:** the owner runs `update public.profiles set role = 'super_admin' where id = (select id from auth.users where email = '<owner email>' and email_confirmed_at is not null) (confirmed accounts only; check 1 row changed)` in the SQL editor. No app screen can do this.
- **Tests:** `knowledge/supabase-auth-engineer/examples/profiles-rls.test.mjs` (PGlite) proves own-row reads, no role change, no insert or delete, the default role and the check constraint. Every new table gets the same kind of test.

Details: `knowledge/supabase-auth-engineer/docs/row-level-security.md`, `docs/adr/0003-supabase-auth.md`.
