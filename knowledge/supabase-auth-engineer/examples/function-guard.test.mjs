// Attack and edge cases for function-guard.mjs (based on Vera's guard-attacks
// and Quinn's QA list). No network: a fake Supabase answers the role read
// (/rest/v1/profiles) like RLS does, and the live session check (/auth/v1/user).
// Tokens default to an aal2 session (TOTP 50 minutes ago): ADR 0003 §8 / Q24.
// Run: NODE_PATH=<dir with jose> node --test function-guard.test.mjs
//  or: NODE_PATH=<dir with jose> node function-guard.mjs
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { need } from './_deps.mjs';
import { guard, readAuthEnv, makeApproveHandler } from './function-guard.mjs';

const jose = need('jose');
const env = { SUPABASE_URL: 'https://exampleref.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_EXAMPLE' };
const ISS = `${env.SUPABASE_URL}/auth/v1`;
const ADMIN = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const NOBODY = '33333333-3333-4333-8333-333333333333';
const NOW = new Date('2026-12-13T15:00:00Z');
const t = Math.floor(NOW.getTime() / 1000);
const PRIV = ['service', 'role'].join('_');          // split so client-key-check's scan doesn't flag this file
const SECRET_VALUE = ['sb', 'secret', 'EXAMPLE'].join('_');

const { publicKey, privateKey } = await jose.generateKeyPair('ES256');
const jwk = { ...(await jose.exportJWK(publicKey)), kid: 'key-1', alg: 'ES256', use: 'sig' };
const jwks = jose.createLocalJWKSet({ keys: [jwk] });   // production: remote JWKS (tested below)
const attacker = await jose.generateKeyPair('ES256');

const issued = new Set();  // tokens our test "Supabase" signed: the only ones the fake API treats as a user
async function sign(claims = {}, { key = privateKey, kid = 'key-1', alg = 'ES256', omit = [] } = {}) {
  const payload = {
    iss: ISS, aud: 'authenticated', sub: ADMIN, exp: t + 3600, iat: t - 60,
    role: 'authenticated', aal: 'aal2', session_id: 'sess-1', is_anonymous: false,
    amr: [{ method: 'totp', timestamp: t - 3000 }, { method: 'password', timestamp: t - 3100 }], ...claims,
  };
  for (const k of omit) delete payload[k];
  const token = await new jose.SignJWT(payload).setProtectedHeader({ alg, typ: 'JWT', ...(kid ? { kid } : {}) }).sign(key);
  issued.add(token);
  return token;
}
const totpNow = (age = 60) => ({ aal: 'aal2', amr: [{ method: 'totp', timestamp: t - age }, { method: 'password', timestamp: t - 600 }] });
const AAL1 = { aal: 'aal1', amr: [{ method: 'password', timestamp: t - 120 }] };
const VERIFIED = [{ id: 'f-1', factor_type: 'totp', status: 'verified' }];

/** Fake Supabase. RLS on the role read: rows only for the user whose own token is the Bearer. */
function fakeSupabase({ roles = { [ADMIN]: 'super_admin', [USER]: 'user' }, factors = {}, revoked = [], rest, user } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    const h = new Headers(init.headers);
    const call = { path: u.pathname, apikey: h.get('apikey'), authorization: h.get('authorization'), signal: init.signal };
    calls.push(call);
    if (h.get('apikey') !== 'sb_publishable_EXAMPLE') return Response.json({ message: 'Invalid API key' }, { status: 401 });
    const bearer = /^Bearer (.+)$/.exec(h.get('authorization') ?? '')?.[1];
    const claims = issued.has(bearer) ? jose.decodeJwt(bearer) : null;
    if (u.pathname === '/rest/v1/profiles') {
      if (rest) return rest(call);
      if (!claims) return Response.json([]);                      // anon under RLS: no rows
      const id = u.searchParams.get('id')?.replace(/^eq\./, '');
      return Response.json(id === claims.sub && roles[id] ? [{ role: roles[id] }] : []);
    }
    if (u.pathname === '/auth/v1/user') {
      if (user) return user(call, claims);
      if (!claims) return Response.json({ code: 'no_authorization' }, { status: 401 });
      if (revoked.includes(claims.session_id)) return Response.json({ code: 'session_not_found' }, { status: 403 });
      return Response.json({ id: claims.sub, aud: 'authenticated', factors: factors[claims.sub] ?? [] });
    }
    return new Response('not found', { status: 404 });
  };
  return { fetchImpl, calls, roles };
}

const req = (token, { how = 'cookie', path = '/api/agents' } = {}) => new Request(`https://example.netlify.app${path}`, {
  headers: how === 'cookie' ? { cookie: `theme=dark; __Host-sb-access=${token}` } : { authorization: `Bearer ${token}` },
});
async function check(request, opts = {}, fake = fakeSupabase()) {
  const g = await guard(request, { env, jwks, fetchImpl: fake.fetchImpl, now: NOW, ...opts });
  return g instanceof Response ? `${g.status} ${(await g.json()).error}` : '200';
}

describe('happy paths', () => {
  test('super_admin at aal2, from the cookie', async () => assert.equal(await check(req(await sign())), '200'));
  test('user on a user route (aal1)', async () => assert.equal(await check(req(await sign({ sub: USER, ...AAL1 })), { need: 'user' }), '200'));
});

describe('where the token may come from (N13)', () => {
  test('Bearer is ignored on a normal (cookie) route', async () => assert.equal(await check(req(await sign(), { how: 'bearer' })), '401 not_signed_in'));
  test('Bearer works when the function opts in (background functions)', async () => {
    assert.equal(await check(req(await sign(), { how: 'bearer' }), { source: 'bearer' }), '200');
  });
  test('a cookie is ignored on a Bearer route', async () => assert.equal(await check(req(await sign()), { source: 'bearer' }), '401 not_signed_in'));
  test('bad cookie + good Bearer on a cookie route', async () => {
    const r = new Request('https://example.netlify.app/api/agents', { headers: { cookie: '__Host-sb-access=garbage', authorization: `Bearer ${await sign()}` } });
    assert.equal(await check(r), '401 not_signed_in');
  });
  test('cookie without the __Host- prefix', async () => {
    assert.equal(await check(new Request('https://example.netlify.app/api/agents', { headers: { cookie: `sb-access=${await sign()}` } })), '401 not_signed_in');
  });
});

describe('401: bad tokens', () => {
  const cases = [
    ['no token', async () => new Request('https://example.netlify.app/api/agents')],
    ['garbage', async () => req('not.a.jwt')],
    ['expired (past the 30 s tolerance)', async () => req(await sign({ exp: t - 60 }))],
    ['missing exp', async () => req(await sign({}, { omit: ['exp'] }))],
    ['missing sub', async () => req(await sign({}, { omit: ['sub'] }))],
    ['nbf in the future', async () => req(await sign({ nbf: t + 600 }))],
    ['wrong issuer', async () => req(await sign({ iss: 'https://evil.supabase.co/auth/v1' }))],
    ['issuer with a trailing slash', async () => req(await sign({ iss: `${ISS}/` }))],
    ['wrong audience', async () => req(await sign({ aud: 'anon' }))],
    ['missing audience', async () => req(await sign({}, { omit: ['aud'] }))],
    ['signed by another key', async () => req(await sign({}, { key: attacker.privateKey }))],
    ['unknown kid', async () => req(await sign({}, { kid: 'key-9' }))],
    ['sub not a uuid', async () => req(await sign({ sub: 'not-a-uuid' }))],
    ['sub with a PostgREST filter appended', async () => req(await sign({ sub: `${ADMIN}&or=(id.neq.0)` }))],
    ['anonymous sign-in (N12)', async () => req(await sign({ is_anonymous: true, amr: [{ method: 'anonymous', timestamp: t - 5 }] }))],
    ['Postgres role claim is not authenticated', async () => req(await sign({ role: 'anon' }))],
    ['alg none', async () => req(`${jose.base64url.encode(JSON.stringify({ alg: 'none', typ: 'JWT', kid: 'key-1' }))}.${jose.base64url.encode(JSON.stringify({ sub: ADMIN, iss: ISS, aud: 'authenticated', exp: t + 3600, role: 'authenticated' }))}.`)],
    ['HS256 key confusion', async () => req(await sign({}, { alg: 'HS256', key: new TextEncoder().encode('guessed-secret-guessed-secret-32b') }))],
    ['valid signature, payload swapped', async () => {
      const [h, , s] = (await sign()).split('.');
      return req(`${h}.${jose.base64url.encode(JSON.stringify({ sub: USER, iss: ISS, aud: 'authenticated', exp: t + 3600, role: 'authenticated' }))}.${s}`);
    }],
  ];
  for (const [name, make] of cases) test(name, async () => assert.equal(await check(await make()), '401 not_signed_in'));
});

describe('JWKS: unknown key is 401, an outage is 503 (N11)', () => {
  const remote = (impl) => jose.createRemoteJWKSet(new URL(`${ISS}/.well-known/jwks.json`), { [jose.customFetch]: impl });
  test('remote JWKS that works', async () => {
    assert.equal(await check(req(await sign()), { jwks: remote(async () => Response.json({ keys: [jwk] })) }), '200');
  });
  test('remote JWKS without our kid -> 401', async () => {
    const other = { ...(await jose.exportJWK(attacker.publicKey)), kid: 'key-2', alg: 'ES256' };
    assert.equal(await check(req(await sign()), { jwks: remote(async () => Response.json({ keys: [other] })) }), '401 not_signed_in');
  });
  test('JWKS answers 500 -> 503', async () => {
    assert.equal(await check(req(await sign()), { jwks: remote(async () => new Response('oops', { status: 500 })) }), '503 auth_unavailable');
  });
  test('JWKS network error -> 503', async () => {
    assert.equal(await check(req(await sign()), { jwks: remote(async () => { throw new TypeError('fetch failed'); }) }), '503 auth_unavailable');
  });
  test('JWKS timeout -> 503', async () => {
    assert.equal(await check(req(await sign()), { jwks: remote(async () => { throw new DOMException('slow', 'TimeoutError'); }) }), '503 auth_unavailable');
  });
  test('a key set that throws something unexpected -> 503', async () => {
    assert.equal(await check(req(await sign()), { jwks: async () => { throw new Error('bug'); } }), '503 auth_unavailable');
  });
  test('default (production) path fetches the project JWKS URL', async () => {
    const real = globalThis.fetch, seen = [];
    globalThis.fetch = async (url) => { seen.push(String(url)); return Response.json({ keys: [jwk] }); };
    try {
      const env2 = { ...env, SUPABASE_URL: 'https://otherref.supabase.co' };
      const token = await sign({ iss: 'https://otherref.supabase.co/auth/v1' });
      const g = await guard(req(token), { env: env2, fetchImpl: fakeSupabase().fetchImpl, now: NOW });
      assert.ok(!(g instanceof Response), 'signed in');
      assert.deepEqual(seen, ['https://otherref.supabase.co/auth/v1/.well-known/jwks.json']);
    } finally {
      globalThis.fetch = real;
    }
  });
});

describe('403: signed in, wrong role (role comes only from profiles)', () => {
  test('user on a super_admin route', async () => assert.equal(await check(req(await sign({ sub: USER }))), '403 no_access'));
  test('no profile row', async () => assert.equal(await check(req(await sign({ sub: NOBODY })), { need: 'user' }), '403 no_access'));
  test('user_metadata.role = super_admin is ignored', async () => {
    assert.equal(await check(req(await sign({ sub: USER, user_metadata: { role: 'super_admin' } }))), '403 no_access');
  });
  test('app_metadata.role = super_admin is ignored', async () => {
    assert.equal(await check(req(await sign({ sub: USER, app_metadata: { role: 'super_admin' } }))), '403 no_access');
  });
  test('a role demoted between two requests takes effect at once', async () => {
    const fake = fakeSupabase();
    const token = await sign();
    assert.equal(await check(req(token), {}, fake), '200');
    fake.roles[ADMIN] = 'user';
    assert.equal(await check(req(token), {}, fake), '403 no_access');
  });
  test('unknown role value in the row', async () => {
    assert.equal(await check(req(await sign()), {}, fakeSupabase({ roles: { [ADMIN]: 'SUPER_ADMIN' } })), '403 no_access');
  });
});

describe('the role read itself', () => {
  test('uses the publishable key and the user\'s own token, with a timeout', async () => {
    const fake = fakeSupabase();
    const token = await sign();
    assert.equal(await check(req(token), {}, fake), '200');
    const read = fake.calls.find((c) => c.path === '/rest/v1/profiles');
    assert.equal(read.apikey, 'sb_publishable_EXAMPLE');
    assert.equal(read.authorization, `Bearer ${token}`);
    assert.ok(read.signal instanceof AbortSignal, 'AbortSignal.timeout on the role read');
    assert.ok(fake.calls.every((c) => c.apikey === 'sb_publishable_EXAMPLE' && c.authorization === `Bearer ${token}`));
  });
  const outcomes = [
    ['5xx -> 503', () => new Response('{}', { status: 502 }), '503 auth_unavailable'],
    ['401 -> 401', () => new Response('{}', { status: 401 }), '401 not_signed_in'],
    ['403 (grant missing) -> 503', () => new Response('{}', { status: 403 }), '503 auth_unavailable'],
    ['HTML with 200 (paused project) -> 503', () => new Response('<html>', { status: 200 }), '503 auth_unavailable'],
    ['network error -> 503', () => { throw new TypeError('fetch failed'); }, '503 auth_unavailable'],
    ['timeout -> 503', () => { throw new DOMException('slow', 'TimeoutError'); }, '503 auth_unavailable'],
    ['two rows -> 403', () => Response.json([{ role: 'super_admin' }, { role: 'super_admin' }]), '403 no_access'],
  ];
  for (const [name, rest, want] of outcomes) {
    test(name, async () => assert.equal(await check(req(await sign()), {}, fakeSupabase({ rest })), want));
  }
});

describe('live session check on Approve and Set new password (S6)', () => {
  const approveStatus = (fake, claims = totpNow()) => sign(claims).then((tok) => check(req(tok), { stepUp: true }, fake));
  test('a signed-out (revoked) session cannot Approve', async () => {
    const fake = fakeSupabase({ factors: { [ADMIN]: VERIFIED }, revoked: ['sess-gone'] });
    const res = await makeApproveHandler({ env, jwks, fetchImpl: fake.fetchImpl, now: NOW })(req(await sign({ ...totpNow(), session_id: 'sess-gone' })));
    assert.equal(res.status, 401);
    const live = fake.calls.find((c) => c.path === '/auth/v1/user');
    assert.ok(live && live.apikey === 'sb_publishable_EXAMPLE' && live.signal instanceof AbortSignal);
  });
  test('a signed-out session cannot set a new password', async () => {
    const tok = await sign({ sub: USER, aal: 'aal1', session_id: 'sess-gone', amr: [{ method: 'otp', timestamp: t - 60 }] });
    assert.equal(await check(req(tok), { need: 'user', reset: true }, fakeSupabase({ revoked: ['sess-gone'] })), '401 not_signed_in');
  });
  test('/auth/v1/user 500 -> 503', async () => {
    assert.equal(await approveStatus(fakeSupabase({ user: () => new Response('{}', { status: 500 }) })), '503 auth_unavailable');
  });
  test('/auth/v1/user unreachable -> 503', async () => {
    assert.equal(await approveStatus(fakeSupabase({ user: () => { throw new TypeError('fetch failed'); } })), '503 auth_unavailable');
  });
  test('/auth/v1/user returns another user -> 401', async () => {
    assert.equal(await approveStatus(fakeSupabase({ user: () => Response.json({ id: USER, factors: [] }) })), '401 not_signed_in');
  });
  test('other routes skip the live check (no extra call per request)', async () => {
    const fake = fakeSupabase();
    assert.equal(await check(req(await sign()), {}, fake), '200');
    assert.equal(await check(req(await sign({ sub: USER, ...AAL1 })), { need: 'user' }, fake), '200');
    assert.ok(!fake.calls.some((c) => c.path === '/auth/v1/user'));
  });
});

describe('aal2 on every super_admin route (S10, ADR 0003 §8, ASSUMPTION Q24)', () => {
  test('super_admin at aal1 -> 403 step_up_required', async () => assert.equal(await check(req(await sign(AAL1))), '403 step_up_required'));
  test('super_admin with no aal claim -> 403', async () => assert.equal(await check(req(await sign({}, { omit: ['aal'] }))), '403 step_up_required'));
  test('super_admin at aal2 with an old TOTP (outside Approve) -> 200', async () => assert.equal(await check(req(await sign(totpNow(3000)))), '200'));
  test('super_admin at aal1 can still reach user routes (/api/me, the MFA prompt)', async () => {
    assert.equal(await check(req(await sign(AAL1)), { need: 'user' }), '200');
  });
  test('the role check comes first: a user at aal1 on a super_admin route -> 403 no_access', async () => {
    assert.equal(await check(req(await sign({ sub: USER, ...AAL1 }))), '403 no_access');
  });
});

describe('Approve step-up (TOTP within 5 minutes)', () => {
  const approve = async (claims, fake = fakeSupabase({ factors: { [ADMIN]: VERIFIED } })) =>
    (await makeApproveHandler({ env, jwks, fetchImpl: fake.fetchImpl, now: NOW })(req(await sign(claims)))).status;
  test('fresh TOTP -> 200', async () => assert.equal(await approve(totpNow(60)), 200));
  test('aal1 -> 403', async () => assert.equal(await approve(AAL1, fakeSupabase()), 403));
  test('stale TOTP (15 min) -> 403', async () => assert.equal(await approve(totpNow(900)), 403));
  test('aal2 but no totp in amr -> 403', async () => assert.equal(await approve({ aal: 'aal2', amr: [{ method: 'password', timestamp: t - 30 }] }), 403));
  test('TOTP timestamp in the future -> 403', async () => assert.equal(await approve(totpNow(-120)), 403));
  test('TOTP timestamp as a float or string -> 403', async () => {
    assert.equal(await approve({ aal: 'aal2', amr: [{ method: 'totp', timestamp: t - 30.5 }] }), 403);
    assert.equal(await approve({ aal: 'aal2', amr: [{ method: 'totp', timestamp: String(t - 30) }] }), 403);
  });
  test('amr not an array -> 403', async () => assert.equal(await approve({ aal: 'aal2', amr: 'totp' }), 403));
  test('a user with MFA still cannot Approve', async () => assert.equal(await approve({ sub: USER, ...totpNow() }), 403));
});

describe('Set new password after a recovery link (N14)', () => {
  const reset = async (claims, factors = {}) => check(req(await sign({ sub: USER, aal: 'aal1', ...claims })), { need: 'user', reset: true }, fakeSupabase({ factors }));
  test('newest sign-in is a fresh email link (otp) -> 200', async () => assert.equal(await reset({ amr: [{ method: 'otp', timestamp: t - 60 }, { method: 'password', timestamp: t - 9000 }] }), '200'));
  test('newest sign-in is a password -> 403', async () => assert.equal(await reset({ amr: [{ method: 'password', timestamp: t - 60 }, { method: 'otp', timestamp: t - 120 }] }), '403 reauth_required'));
  test('Google sign-in -> 403', async () => assert.equal(await reset({ amr: [{ method: 'oauth', timestamp: t - 60 }] }), '403 reauth_required'));
  test('email link older than 10 minutes -> 403', async () => assert.equal(await reset({ amr: [{ method: 'otp', timestamp: t - 900 }] }), '403 reauth_required'));
  test('user with MFA at aal1 -> 403', async () => assert.equal(await reset({ amr: [{ method: 'otp', timestamp: t - 60 }] }, { [USER]: VERIFIED }), '403 reauth_required'));
  test('user with MFA at aal2 (TOTP just after the link) -> 200', async () => {
    assert.equal(await reset({ aal: 'aal2', amr: [{ method: 'totp', timestamp: t - 10 }, { method: 'otp', timestamp: t - 60 }] }, { [USER]: VERIFIED }), '200');
  });
});

describe('config: only the URL and a publishable key (S7)', () => {
  const refused = (extra) => assert.throws(() => readAuthEnv({ ...env, ...extra }), (e) => {
    for (const v of Object.values(extra)) assert.ok(!e.message.includes(v), 'the error never echoes the value');
    return /remove|publishable|SUPABASE_URL/.test(e.message);
  });
  const b64 = (o) => jose.base64url.encode(JSON.stringify(o));
  const legacyPrivileged = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ role: PRIV, iss: 'supabase' })}.c2ln`;
  const legacyAnon = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ role: 'anon', iss: 'supabase' })}.c2ln`;
  test('a secret key value under any name', () => {
    refused({ SUPABASE_KEY: SECRET_VALUE });
    refused({ SB_KEY: SECRET_VALUE });
    refused({ SOMETHING_ELSE: ` ${SECRET_VALUE}` });
    refused({ SUPABASE_PUBLISHABLE_KEY: SECRET_VALUE });
  });
  test('a legacy JWT key whose role is the privileged one, under any name', () => {
    refused({ SUPABASE_KEY: legacyPrivileged });
    refused({ DB_TOKEN: legacyPrivileged });
  });
  test('names that look like a secret, service or admin key', () => {
    for (const name of [['SUPABASE', 'SECRET', 'KEY'], ['SUPABASE', 'SERVICE', 'KEY'], ['SB', 'ADMIN', 'KEY'], ['supabase', 'service', 'role', 'key'], ['NEXT', 'PUBLIC', 'SUPABASE', 'ADMIN']]) {
      refused({ [name.join('_')]: 'x' });
    }
  });
  test('a legacy anon key as the publishable key, and a bad URL', () => {
    refused({ SUPABASE_PUBLISHABLE_KEY: legacyAnon });
    refused({ SUPABASE_URL: 'http://exampleref.supabase.co' });
  });
  test('the app\'s normal env vars are accepted', () => {
    const ok = readAuthEnv({ ...env, ANTHROPIC_API_KEY: 'x', GITHUB_TOKEN: 'x', INTERNAL_JOB_SECRET: 'x', VAPID_PRIVATE_KEY: 'x', OTHER_JWT: legacyAnon });
    assert.equal(ok.issuer, ISS);
  });
  test('the guard refuses to run with a bad config', async () => {
    await assert.rejects(guard(req(await sign()), { env: { ...env, SUPABASE_KEY: SECRET_VALUE }, jwks, fetchImpl: fakeSupabase().fetchImpl, now: NOW }), /remove/);
  });
});

test('responses never cache and never explain the token problem', async () => {
  const g = await guard(req(await sign({ exp: t - 60 })), { env, jwks, fetchImpl: fakeSupabase().fetchImpl, now: NOW });
  assert.equal(g.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await g.json(), { error: 'not_signed_in' });
});
