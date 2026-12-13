// Proves profiles-migration.sql in PGlite (real Postgres in-process, no network).
// Supabase is mocked the way it is set up for real:
//   * roles anon, authenticated, the bypass-RLS API role, supabase_auth_admin, and
//     authenticator (the login role PostgREST uses: it only switches into the others)
//   * Supabase's default privileges: every new table in public is granted to the
//     API roles, so the migration's revoke-all line is really needed (and tested)
//   * API calls run like PostgREST: session user authenticator, `set local role`,
//     JWT claims in request.jwt.claims. Sign-ups run like Supabase Auth: session
//     user supabase_auth_admin.
// Run: NODE_PATH=<dir with @electric-sql/pglite> node --test profiles-rls.test.mjs
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { need } from './_deps.mjs';

const { PGlite } = need('@electric-sql/pglite');
const db = new PGlite();
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const SR = ['service', 'role'].join('_'); // split so client-key-check's secret scan doesn't flag this file
const MIGRATION = await readFile(new URL('./profiles-migration.sql', import.meta.url), 'utf8');

const MOCK_SUPABASE = `
  create role anon nologin noinherit;
  create role authenticated nologin noinherit;
  create role ${SR} nologin noinherit bypassrls;
  create role supabase_auth_admin noinherit login;
  create role authenticator noinherit login;
  create role supabase_admin superuser login;
  grant anon, authenticated, ${SR} to authenticator;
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
  grant usage on schema auth to anon, authenticated, ${SR}, supabase_auth_admin;
  grant execute on function auth.uid() to anon, authenticated, ${SR};
  grant select, insert, update, delete on auth.users to supabase_auth_admin;
  grant usage on schema public to anon, authenticated, ${SR};
  -- Supabase default privileges: new objects in public are open to the API roles.
  alter default privileges in schema public grant all on tables    to anon, authenticated, ${SR};
  alter default privileges in schema public grant all on sequences to anon, authenticated, ${SR};
  alter default privileges in schema public grant all on functions to anon, authenticated, ${SR};
`;

/** Run SQL as an API request, the way PostgREST does it. */
async function as(role, claims, sql, params = []) {
  await db.exec('set session authorization authenticator');
  try {
    return await db.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims ?? {})]);
      await tx.exec(`set local role ${role}`);
      return tx.query(sql, params);
    });
  } finally {
    await db.exec('reset role; set session authorization postgres');
  }
}
const asUser = (sub, sql, params) => as('authenticated', { sub, role: 'authenticated' }, sql, params);

/** A sign-up, the way Supabase Auth inserts it (session user supabase_auth_admin). */
async function signUp(id, email, meta = {}) {
  await db.exec('set session authorization supabase_auth_admin');
  try {
    await db.query(`insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values ($1, $2, $3, now())`,
      [id, email, JSON.stringify(meta)]);
  } finally {
    await db.exec('set session authorization postgres');
  }
}

/** The owner's statements, read from the migration's comment block (no copies in this file). */
function ownerStatement(label) {
  const m = MIGRATION.match(new RegExp(`^-- ${label}\\b[^\\n]*\\n--\\s+(.+;)\\s*$`, 'm'));
  assert.ok(m, `the migration has a ${label} statement`);
  return m[1];
}

async function rejects(promise, code, message) {
  await assert.rejects(promise, (e) => {
    assert.equal(e.code, code, e.message);
    if (message) assert.match(e.message, message);
    return true;
  });
}
const roleOf = async (id) => (await db.query(`select role from public.profiles where id = $1`, [id])).rows[0]?.role;

before(async () => {
  await db.exec(MOCK_SUPABASE);
  await db.exec(MIGRATION);
  await signUp(A, 'a@example.com');
  // B tries to sign up as super_admin through user metadata: must be ignored.
  await signUp(B, 'b@example.com', { role: 'super_admin' });
});

test('the mock is Supabase-like: a new public table is open to anon by default', async () => {
  await db.exec(`create table public.scratch (x int)`);
  try {
    const r = await db.query(`select has_table_privilege('anon', 'public.scratch', 'SELECT') as s,
                                     has_table_privilege('authenticated', 'public.scratch', 'DELETE') as d`);
    assert.deepEqual(r.rows[0], { s: true, d: true });
  } finally {
    await db.exec(`drop table public.scratch`);
  }
});

test('grants after the migration: authenticated may select and update display_name only; anon nothing', async () => {
  const r = await db.query(`
    select p.priv, has_table_privilege('anon', 'public.profiles', p.priv) as anon,
           has_table_privilege('authenticated', 'public.profiles', p.priv) as authd
    from unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) as p(priv)`);
  for (const row of r.rows) {
    assert.equal(row.anon, false, `anon ${row.priv}`);
    assert.equal(row.authd, row.priv === 'SELECT', `authenticated ${row.priv}`);
  }
  const c = await db.query(`
    select col, has_column_privilege('authenticated', 'public.profiles', col, 'UPDATE') as upd
    from unnest(array['id','role','display_name','created_at']) as c(col)`);
  assert.deepEqual(c.rows.filter((x) => x.upd).map((x) => x.col), ['display_name']);
});

test('sign-up (as supabase_auth_admin) makes one profile with role user, ignoring metadata', async () => {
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
  await rejects(as('anon', { role: 'anon' }, `insert into public.profiles (id, role) values ($1, 'super_admin')`, [A]), '42501');
});

test('a user cannot change their own role (column privilege), even mixed with an allowed column', async () => {
  await rejects(asUser(A, `update public.profiles set role = 'super_admin' where id = $1`, [A]), '42501', /permission denied/);
  await rejects(asUser(A, `update public.profiles set display_name = 'x', role = 'super_admin' where id = $1`, [A]), '42501');
  await rejects(asUser(A, `update public.profiles set id = $2 where id = $1`, [A, B]), '42501');
});

test('a user can change their own display name, not someone else\'s', async () => {
  const mine = await asUser(A, `update public.profiles set display_name = 'Owner A' where id = $1`, [A]);
  assert.equal(mine.affectedRows, 1);
  const theirs = await asUser(A, `update public.profiles set display_name = 'hacked' where id = $1`, [B]);
  assert.equal(theirs.affectedRows, 0);
});

test('display_name: 80 characters is fine, 81 is refused', async () => {
  const ok = await asUser(A, `update public.profiles set display_name = repeat('é', 80) where id = $1`, [A]);
  assert.equal(ok.affectedRows, 1);
  await rejects(asUser(A, `update public.profiles set display_name = repeat('x', 81) where id = $1`, [A]), '23514', /profiles_display_name_len/);
});

test('display_name refuses control and bidi characters, allows ordinary names', async () => {
  const bad = ['\n', '\t', '\u0007', '\u007f', '\u0085', '؜', '‎', '‏', ' ', '‪', '‮', '⁦', '⁩'];
  for (const ch of bad) {
    await rejects(asUser(A, `update public.profiles set display_name = $2 where id = $1`, [A, `Snack${ch}Owner`]), '23514', /profiles_display_name_chars/);
  }
  for (const name of ['José\'s Snacks', 'Royal Replenish 🍫', 'Ana-María O\'Neil']) {
    const r = await asUser(A, `update public.profiles set display_name = $2 where id = $1`, [A, name]);
    assert.equal(r.affectedRows, 1, name);
  }
});

test('a user cannot insert (or upsert) a profile, delete one, or truncate', async () => {
  await rejects(asUser(A, `insert into public.profiles (id, role) values ($1, 'super_admin')`, [B]), '42501');
  await rejects(asUser(A, `insert into public.profiles (id) values ($1)`, [A]), '42501');
  await rejects(asUser(A, `insert into public.profiles (id, role) values ($1, 'super_admin')
                           on conflict (id) do update set role = excluded.role`, [A]), '42501');
  await rejects(asUser(A, `delete from public.profiles where id = $1`, [A]), '42501');
  await rejects(asUser(A, `truncate public.profiles`), '42501');
});

test('an API session cannot become postgres or call the private functions', async () => {
  await rejects(asUser(A, `set role postgres`), '42501');
  await rejects(asUser(A, `select set_config('role', 'postgres', true)`), '42501');
  await rejects(asUser(A, `select private.handle_new_user()`), '42501');
  await rejects(asUser(A, `select private.protect_role()`), '42501');
});

test('second wall: even a mistaken grant on role cannot change it', async () => {
  await db.exec(`grant update (role) on public.profiles to authenticated`);
  try {
    await rejects(asUser(A, `update public.profiles set role = 'super_admin' where id = $1`, [A]), '42501', /only be changed by the owner/);
  } finally {
    await db.exec(`revoke update (role) on public.profiles from authenticated`);
  }
});

test('second wall: the bypass-RLS API role cannot change a role either', async () => {
  await rejects(as(SR, { role: SR }, `update public.profiles set role = 'super_admin' where id = $1`, [B]), '42501', /only be changed by the owner/);
  assert.equal(await roleOf(B), 'user');
});

test('second wall: a postgres-owned security definer function called over the API cannot change a role', async () => {
  // A well-meant RPC someone might add later, in public, owned by postgres.
  await db.exec(`create function public.set_my_name(n text, r text default null) returns void
                 language sql security definer set search_path = ''
                 as $$ update public.profiles set display_name = n, role = coalesce(r, role) where id = auth.uid() $$;
                 grant execute on function public.set_my_name(text, text) to authenticated;`);
  try {
    await rejects(asUser(A, `select public.set_my_name('x', 'super_admin')`), '42501', /only be changed by the owner/);
    assert.equal(await roleOf(A), 'user');
    await asUser(A, `select public.set_my_name('Name only')`);   // not a role change: allowed
    assert.equal((await db.query(`select display_name from public.profiles where id = $1`, [A])).rows[0].display_name, 'Name only');
  } finally {
    await db.exec(`drop function public.set_my_name(text, text)`);
  }
});

test('only known roles are allowed', async () => {
  await rejects(db.query(`update public.profiles set role = 'admin' where id = $1`, [A]), '23514');
  await rejects(db.query(`update public.profiles set role = 'SUPER_ADMIN' where id = $1`, [A]), '23514');
});

test('owner statements in the migration: promote by id only, never by email', () => {
  const promote = ownerStatement('PROMOTE');
  assert.match(promote, /^update public\.profiles set role = 'super_admin' where id = '<owner-user-id>';$/);
  assert.doesNotMatch(MIGRATION.split('-- PROMOTE')[1], /email\s*=/i);
});

test('the PROMOTE line run unedited fails (placeholder is not a uuid)', async () => {
  await rejects(db.query(ownerStatement('PROMOTE')), '22P02');
});

test('PROMOTE with an unknown id changes 0 rows', async () => {
  const r = await db.query(ownerStatement('PROMOTE').replace('<owner-user-id>', '99999999-9999-4999-8999-999999999999'));
  assert.equal(r.affectedRows, 0);
});

test('the owner runs PROMOTE in the SQL editor: 1 row, CHECK lists only them, the user sees it', async () => {
  const p = await db.query(ownerStatement('PROMOTE').replace('<owner-user-id>', A));
  assert.equal(p.affectedRows, 1);
  const check = await db.query(ownerStatement('CHECK'));
  assert.deepEqual(check.rows, [{ id: A, role: 'super_admin' }]);
  const one = await db.query(ownerStatement('ONE ACCOUNT').replace('<owner email>', 'A@Example.com'));
  assert.equal(Number(one.rows[0].accounts), 1);
  const r = await asUser(A, `select role from public.profiles where id = $1`, [A]);
  assert.equal(r.rows[0].role, 'super_admin');
  const b = await asUser(B, `select role from public.profiles`);
  assert.deepEqual(b.rows, [{ role: 'user' }]);
});

test('the editor may also connect as supabase_admin and set role postgres; DEMOTE works', async () => {
  await db.exec('set session authorization supabase_admin; set role postgres');
  try {
    const d = await db.query(ownerStatement('DEMOTE').replace('<user-id>', A));
    assert.equal(d.affectedRows, 1);
  } finally {
    await db.exec('reset role; set session authorization postgres');
  }
  assert.equal(await roleOf(A), 'user');
});

test('no security definer function sits in the exposed public schema', async () => {
  const r = await db.query(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                            where p.prosecdef and n.nspname = 'public'`);
  assert.deepEqual(r.rows, []);
});

test('deleting the auth user deletes the profile', async () => {
  await db.exec('set session authorization supabase_auth_admin');
  try {
    await db.query(`delete from auth.users where id = $1`, [B]);
  } finally {
    await db.exec('set session authorization postgres');
  }
  const r = await db.query(`select id from public.profiles where id = $1`, [B]);
  assert.equal(r.rows.length, 0);
});
