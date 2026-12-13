// Checks supabase-client.mjs: it uses only the URL + publishable key, never a
// secret key, runs the PKCE flow, and keeps tokens in HttpOnly cookies.
// Also scans the examples (and any app folders once they exist) for secret keys.
// Run: NODE_PATH=<dir with @supabase/supabase-js> node client-key-check.mjs   (fetch is mocked)
import assert from 'node:assert/strict';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { createAuthClient, issueSessionCookies, clearSessionCookies, publicConfig, parseConfirmLink, answerNoSoonerThan, COOKIES } from './supabase-client.mjs';

const env = { SUPABASE_URL: 'https://exampleref.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_EXAMPLE' };

// 1. Static scan. Patterns are split so this file doesn't match itself.
const BAD = [['sb_', 'secret_'], ['service', '_role'], ['SUPABASE_', 'SECRET'], ['SERVICE', '_ROLE']].map((p) => p.join(''));
const root = new URL('../../../', import.meta.url).pathname;
async function* files(dir) {
  let entries; try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* files(p); else if (/\.(m?[jt]s|mts|html|json|toml|sql)$/.test(e.name)) yield p;
  }
}
const scanned = [];
for (const dir of ['knowledge/supabase-auth-engineer/examples', 'src', 'public', 'netlify', 'scripts', 'supabase']) {
  for await (const f of files(join(root, dir))) {
    const text = await readFile(f, 'utf8');
    for (const bad of BAD) assert.ok(!text.includes(bad), `${f} mentions ${bad}`);
    scanned.push(f);
  }
}
assert.ok(scanned.some((f) => f.endsWith('supabase-client.mjs')));
assert.ok(scanned.some((f) => f.endsWith('profiles-migration.sql')));

// Root deploy config, once it exists: no secret key, and the CSP keeps
// connect-src 'self' (the browser never calls Supabase directly).
const rootConfig = [];
for (const name of ['netlify.toml', '_headers', '_redirects']) {
  const f = join(root, name);
  if (!(await stat(f).catch(() => null))) continue;
  const text = await readFile(f, 'utf8');
  for (const bad of BAD) assert.ok(!text.includes(bad), `${name} mentions ${bad}`);
  for (const csp of text.matchAll(/Content-Security-Policy\s*[:=]\s*"?([^"\n]+)/gi)) {
    const connect = /connect-src([^;]*)/.exec(csp[1])?.[1].trim();
    assert.ok(!connect || connect === "'self'", `${name}: connect-src must be 'self', found ${connect}`);
    assert.ok(!/supabase\.co/.test(csp[1]), `${name}: the CSP must not open Supabase to the browser`);
  }
  rootConfig.push(name);
}

// 2. Config refuses anything but a publishable key.
assert.throws(() => publicConfig({ ...env, SUPABASE_PUBLISHABLE_KEY: ['sb_', 'secret_EXAMPLE'].join('') }), /publishable/);
assert.throws(() => publicConfig({ ...env, SUPABASE_PUBLISHABLE_KEY: 'eyJhbGciOi.legacy.jwt' }), /publishable/);

// 3. Runtime: every request to Supabase carries only the publishable key.
const jar = () => {
  const m = new Map();
  return { m, get: (n) => m.get(n)?.value, set: (c) => m.set(c.name, c), delete: ({ name }) => m.delete(name) };
};
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const fakeJwt = `${b64({ alg: 'ES256', typ: 'JWT' })}.${b64({ sub: '11111111-1111-4111-8111-111111111111', exp: 4102444800, aud: 'authenticated' })}.sig`;
const session = { access_token: fakeJwt, refresh_token: 'refresh-EXAMPLE', expires_in: 3600, expires_at: 4102444800, token_type: 'bearer',
  user: { id: '11111111-1111-4111-8111-111111111111', aud: 'authenticated', email: 'owner@example.com' } };
const seen = [];
const fetchImpl = async (url, init = {}) => {
  const h = new Headers(init.headers);
  seen.push({ url: String(url), apikey: h.get('apikey'), body: init.body ? JSON.parse(init.body) : null });
  return Response.json(session);
};

const c1 = jar();
const s1 = createAuthClient(env, c1, fetchImpl);
const { data: pw, error: pwErr } = await s1.auth.signInWithPassword({ email: 'owner@example.com', password: 'example-password' });
assert.equal(pwErr, null);
assert.match(seen.at(-1).url, /\/auth\/v1\/token\?grant_type=password$/);
issueSessionCookies(pw.session, c1);
const access = c1.m.get(COOKIES.access);
assert.equal(access.httpOnly, true); assert.equal(access.secure, true); assert.equal(access.path, '/'); assert.equal(access.maxAge, 3600);
assert.equal(access.sameSite, 'Lax', 'access cookie is Lax so the first page after the Google redirect is signed in');
assert.equal(access.domain, undefined, '__Host- cookies carry no Domain');
const refresh = c1.m.get(COOKIES.refresh.name);
assert.equal(refresh.httpOnly, true); assert.equal(refresh.secure, true);
assert.equal(refresh.sameSite, 'Strict', 'refresh cookie never rides on a cross-site request');
assert.equal(refresh.path, '/api/auth');
assert.ok(COOKIES.access.startsWith('__Host-') && COOKIES.refresh.name.startsWith('__Secure-'));
for (const c of c1.m.values()) assert.ok(!JSON.stringify(c).includes('owner@example.com'), 'no personal data in cookies');
clearSessionCookies(c1);
assert.ok(!c1.m.has(COOKIES.access) && !c1.m.has(COOKIES.refresh.name), 'log out clears both cookies');

// 4. Continue with Google, PKCE: start in one request, finish in the callback request.
const c2 = jar();
const s2 = createAuthClient(env, c2, fetchImpl);
const { data: oauth } = await s2.auth.signInWithOAuth({
  provider: 'google', options: { redirectTo: 'https://example.netlify.app/api/auth/callback', skipBrowserRedirect: true },
});
const u = new URL(oauth.url);
assert.equal(u.origin + u.pathname, 'https://exampleref.supabase.co/auth/v1/authorize');
assert.equal(u.searchParams.get('provider'), 'google');
assert.equal(u.searchParams.get('redirect_to'), 'https://example.netlify.app/api/auth/callback');
assert.ok(u.searchParams.get('code_challenge'), 'PKCE challenge sent');
const verifier = c2.m.get(COOKIES.pkce.name);
assert.ok(verifier?.httpOnly && verifier.maxAge === 600, 'verifier kept in a short-lived HttpOnly cookie');

const s3 = createAuthClient(env, c2, fetchImpl);           // the callback request, same browser cookies
const { error: exErr } = await s3.auth.exchangeCodeForSession('code-EXAMPLE');
assert.equal(exErr, null);
const ex = seen.at(-1);
assert.match(ex.url, /\/auth\/v1\/token\?grant_type=pkce$/);
assert.equal(ex.body.auth_code, 'code-EXAMPLE');
assert.equal(ex.body.code_verifier, JSON.parse(verifier.value).split('/')[0], 'the stored verifier is sent back');
assert.ok(!c2.m.has(COOKIES.pkce.name), 'verifier cookie removed after use');

assert.equal(verifier.sameSite, 'Lax'); assert.equal(verifier.secure, true); assert.equal(verifier.path, '/api/auth');
assert.ok(seen.length >= 2 && seen.every((r) => r.apikey === 'sb_publishable_EXAMPLE'), 'only the publishable key is sent');

// 5. /api/auth/confirm accepts only our two link types and lands on a fixed page.
const site = 'https://example.netlify.app/api/auth/confirm';
assert.deepEqual(parseConfirmLink(`${site}?token_hash=pkce_abc123def456&type=email&next=//evil.example`), { type: 'email', token_hash: 'pkce_abc123def456', next: '/' });
assert.deepEqual(parseConfirmLink(`${site}?token_hash=abc123def456&type=recovery&next=https://evil.example`), { type: 'recovery', token_hash: 'abc123def456', next: '/reset-password' });
for (const type of ['signup', 'magiclink', 'invite', 'email_change', 'sms', '', 'constructor', '__proto__']) {
  assert.equal(parseConfirmLink(`${site}?token_hash=abc123def456&type=${type}`), null, `type ${type} refused`);
}
assert.equal(parseConfirmLink(`${site}?type=email`), null, 'no token hash');
assert.equal(parseConfirmLink(`${site}?type=email&token_hash=${encodeURIComponent('abc<script>')}`), null, 'odd token hash');

// 6. Sign-up and forgot password answer no sooner than the floor, success or not.
for (const work of [async () => 'fast', async () => { throw new Error('User already registered'); }]) {
  const started = performance.now();
  const r = await answerNoSoonerThan(60, work);
  assert.ok(performance.now() - started >= 55, 'padded to the floor');
  assert.equal(typeof r.ok, 'boolean');
}

console.log(`PASS client-key-check: ${scanned.length} files scanned, root config ${rootConfig.length ? rootConfig.join(', ') : 'not present yet'}, ${seen.length} Supabase calls with the publishable key, cookie flags, confirm allow-list, timing floor`);
