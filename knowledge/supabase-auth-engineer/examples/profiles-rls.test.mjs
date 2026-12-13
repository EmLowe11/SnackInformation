// Proves profiles-migration.sql in PGlite (real Postgres in-process, no network).
// Supabase's auth schema, auth.uid() and the anon/authenticated roles are mocked
// the way Supabase sets them up: the JWT claims arrive in request.jwt.claims.
// Run: NODE_PATH=<dir with @electric-sql/pglite> node --test profiles-rls.test.mjs
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { need } from './_deps.mjs';

const { PGlite } = need('@electric-sql/pglite');
const db = new PGlite();
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

const MOCK_SUPABASE = `
  create role anon nologin;
  create role authenticated nologin;
  create role supabase_auth_admin nologin;
  create schema auth;
  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text,
    email_confirmed_at timestamptz,
    raw_user_meta_data jsonb not null default '{}',
    raw_app_meta_data jsonb not null default '{}'
  );
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '')::uuid
  $$;
  grant usage on schema auth to anon, authenticated, supabase_auth_admin;
  grant execute on function auth.uid() to anon, authenticated;
  grant select, insert, delete on auth.users to supabase_auth_admin;
  grant usage on schema public to anon, authenticated;
`;

/** Run SQL as an API request: role + JWT claims, like PostgREST does. */
async function as(role, claims, sql, params = []) {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims ?? {})]);
    await tx.exec(`set local role ${role}`);
    return tx.query(sql, params);
  });
}
const asUser = (sub, sql, params) => as('authenticated', { sub, role: 'authenticated' }, sql, params);
const signUp = (id, email, meta = {}, confirmed = true) => as('supabase_auth_admin', {},
  `insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values ($1, $2, $3, $4)`,
  [id, email, JSON.stringify(meta), confirmed ? new Date().toISOString() : null]);

async function rejects(promise, code, message) {
  await assert.rejects(promise, (e) => {
    assert.equal(e.code, code, e.message);
    if (message) assert.match(e.message, message);
    return true;
  });
}

before(async () => {
  await db.exec(MOCK_SUPABASE);
  await db.exec(await readFile(new URL('./profiles-migration.sql', import.meta.url), 'utf8'));
  await signUp(A, 'a@example.com');
  // B tries to sign up as super_admin through user metadata: must be ignored.
  await signUp(B, 'b@example.com', { role: 'super_admin' });
});

test('sign-up makes one profile with the default role user, ignoring metadata', async () => {
  const r = await db.query(`select id, role from public.profiles order by id`);
  assert.deepEqual(r.rows, [{ id: A, role: 'user' }, { id: B, role: 'user' }]);
});

test('a user reads only their own row', async () => {
  const r = await asUser(A, `select id, role from public.profiles`);
  assert.deepEqual(r.rows, [{ id: A, role: 'user' }]);
  const other = await asUser(A, `select id from public.profiles where id = $1`, [B]);
  assert.equal(other.rows.length, 0);
});

test('a token with no sub reads nothing; anon has no grant at all', async () => {
  const r = await as('authenticated', { role: 'authenticated' }, `select id from public.profiles`);
  assert.equal(r.rows.length, 0);
  await rejects(as('anon', { role: 'anon' }, `select id from public.profiles`), '42501');
});

test('a user cannot change their own role (column privilege)', async () => {
  await rejects(asUser(A, `update public.profiles set role = 'super_admin' where id = $1`, [A]), '42501', /permission denied/);
});

test('a user can change their own display name, not someone else\'s', async () => {
  const mine = await asUser(A, `update public.profiles set display_name = 'Owner A' where id = $1`, [A]);
  assert.equal(mine.affectedRows, 1);
  const theirs = await asUser(A, `update public.profiles set display_name = 'hacked' where id = $1`, [B]);
  assert.equal(theirs.affectedRows, 0);
});

test('a user cannot insert a profile, for anyone, or delete one', async () => {
  await rejects(asUser(A, `insert into public.profiles (id, role) values ($1, 'super_admin')`, [B]), '42501');
  await rejects(asUser(A, `insert into public.profiles (id) values ($1)`, [A]), '42501');
  await rejects(asUser(A, `delete from public.profiles where id = $1`, [A]), '42501');
});

test('second wall: even a mistaken grant on role cannot change it', async () => {
  await db.exec(`grant update (role) on public.profiles to authenticated`);
  try {
    await rejects(asUser(A, `update public.profiles set role = 'super_admin' where id = $1`, [A]), '42501', /only be changed by the owner/);
  } finally {
    await db.exec(`revoke update (role) on public.profiles from authenticated`);
  }
});

test('only known roles are allowed', async () => {
  await rejects(db.query(`update public.profiles set role = 'admin' where id = $1`, [A]), '23514');
  await rejects(db.query(`update public.profiles set role = 'SUPER_ADMIN' where id = $1`, [A]), '23514');
});

const PROMOTE = `update public.profiles set role = 'super_admin'
  where id = (select id from auth.users where email = $1 and email_confirmed_at is not null)`;

test('an unconfirmed account is never promoted by the owner\'s grant', async () => {
  const C = '33333333-3333-4333-8333-333333333333';
  await signUp(C, 'owner-lookalike@example.com', {}, false);
  const r = await db.query(PROMOTE, ['owner-lookalike@example.com']);
  assert.equal(r.affectedRows, 0);
  const c = await db.query(`select role from public.profiles where id = $1`, [C]);
  assert.equal(c.rows[0].role, 'user');
});

test('the owner makes a super_admin in SQL (role postgres), and the user sees it', async () => {
  const p = await db.query(PROMOTE, ['a@example.com']);
  assert.equal(p.affectedRows, 1);
  const r = await asUser(A, `select role from public.profiles where id = $1`, [A]);
  assert.equal(r.rows[0].role, 'super_admin');
  const b = await asUser(B, `select role from public.profiles`);
  assert.deepEqual(b.rows, [{ role: 'user' }]);
});

test('no security definer function sits in the exposed public schema', async () => {
  const r = await db.query(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                            where p.prosecdef and n.nspname = 'public'`);
  assert.deepEqual(r.rows, []);
});

test('deleting the auth user deletes the profile', async () => {
  await as('supabase_auth_admin', {}, `delete from auth.users where id = $1`, [B]);
  const r = await db.query(`select id from public.profiles where id = $1`, [B]);
  assert.equal(r.rows.length, 0);
});
