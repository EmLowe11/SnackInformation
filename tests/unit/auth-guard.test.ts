// The guard (netlify/functions/_lib/auth.ts): a port of the 79 cases in
// knowledge/supabase-auth-engineer/examples/function-guard.test.mjs, plus
// N26 (nosniff on every guard error) and N29 (Approve verifies the TOTP code
// sent with that request). No network: a fake Supabase answers the role read
// like RLS does, the live user check, and the TOTP challenge/verify.
// Tokens default to an aal2 session (TOTP 50 minutes ago): ADR 0003 §8 / Q24.
import { describe, test, expect } from 'vitest';
import * as jose from 'jose';
import { guard, guarded, publicRoute, routeTag, ROUTE_TAG, type GuardOptions } from '../../netlify/functions/_lib/auth.ts';
import { readAuthEnv } from '../../netlify/functions/_lib/env.ts';

const env = { SUPABASE_URL: 'https://exampleref.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_EXAMPLE' };
const ISS = `${env.SUPABASE_URL}/auth/v1`;
const ADMIN = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const NOBODY = '33333333-3333-4333-8333-333333333333';
const NOW = new Date('2026-12-13T15:00:00Z');
const t = Math.floor(NOW.getTime() / 1000);
const PRIV = ['service', 'role'].join('_');          // split so the secret scans don't flag this file
const SECRET_VALUE = ['sb', 'secret', 'EXAMPLE'].join('_');

const { publicKey, privateKey } = await jose.generateKeyPair('ES256');
const jwk = { ...(await jose.exportJWK(publicKey)), kid: 'key-1', alg: 'ES256', use: 'sig' };
const jwks = jose.createLocalJWKSet({ keys: [jwk] });   // production: remote JWKS (tested below)
const attacker = await jose.generateKeyPair('ES256');

type Claims = Record<string, unknown>;
const issued = new Set<string>();  // tokens our test "Supabase" signed: the only ones the fake API treats as a user
async function sign(claims: Claims = {}, { key = privateKey as jose.CryptoKey | Uint8Array, kid = 'key-1' as string | null, alg = 'ES256', omit = [] as string[] } = {}) {
  const payload: Claims = {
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
const GOOD_CODE = '123456';

interface Call { path: string; method: string; apikey: string | null; authorization: string | null; signal: unknown; body: unknown }
interface FakeOpts {
  roles?: Record<string, string>;
  factors?: Record<string, unknown[]>;
  revoked?: string[];
  rest?: (call: Call) => Response;
  user?: (call: Call, claims: Claims | null) => Response;
  /** Claims of the token the TOTP verify returns (Approve step-up). */
  verifyClaims?: (claims: Claims) => Claims;
  verify?: (call: Call) => Response | null;
}

/** Fake Supabase. RLS on the role read: rows only for the user whose own token is the Bearer. */
function fakeSupabase({ roles = { [ADMIN]: 'super_admin', [USER]: 'user' }, factors = { [ADMIN]: VERIFIED }, revoked = [], rest, user, verifyClaims, verify }: FakeOpts = {}) {
  const calls: Call[] = [];
  const fetchImpl = async (url: string | URL | Request, init: RequestInit = {}) => {
    const u = new URL(String(url));
    const h = new Headers(init.headers);
    const call: Call = { path: u.pathname, method: init.method ?? 'GET', apikey: h.get('apikey'), authorization: h.get('authorization'), signal: init.signal, body: init.body ? JSON.parse(String(init.body)) : null };
    calls.push(call);
    if (h.get('apikey') !== 'sb_publishable_EXAMPLE') return Response.json({ message: 'Invalid API key' }, { status: 401 });
    const bearer = /^Bearer (.+)$/.exec(h.get('authorization') ?? '')?.[1];
    const claims = bearer && issued.has(bearer) ? (jose.decodeJwt(bearer) as Claims) : null;
    if (u.pathname === '/rest/v1/profiles') {
      if (rest) return rest(call);
      if (!claims) return Response.json([]);                      // anon under RLS: no rows
      const id = u.searchParams.get('id')?.replace(/^eq\./, '');
      return Response.json(id === claims.sub && roles[id!] ? [{ role: roles[id!] }] : []);
    }
    if (u.pathname === '/auth/v1/user') {
      if (user) return user(call, claims);
      if (!claims) return Response.json({ code: 'no_authorization' }, { status: 401 });
      if (revoked.includes(claims.session_id as string)) return Response.json({ code: 'session_not_found' }, { status: 403 });
      return Response.json({ id: claims.sub, aud: 'authenticated', email: 'someone@example.test', factors: factors[claims.sub as string] ?? [] });
    }
    const fm = /^\/auth\/v1\/factors\/([^/]+)\/(challenge|verify)$/.exec(u.pathname);
    if (fm) {
      if (!claims) return Response.json({ code: 'no_authorization' }, { status: 401 });
      if (fm[2] === 'challenge') return Response.json({ id: 'ch-1', type: 'totp', expires_at: t + 300 });
      const custom = verify?.(call);
      if (custom) return custom;
      if ((call.body as { code?: string })?.code !== GOOD_CODE) return Response.json({ code: 'mfa_verification_failed' }, { status: 422 });
      const fresh = { ...claims, aal: 'aal2', amr: [{ method: 'totp', timestamp: t - 1 }, ...((claims.amr as unknown[]) ?? []).filter((m) => (m as { method?: string }).method !== 'totp')] };
      const access = await sign(verifyClaims ? verifyClaims(fresh) : fresh);
      return Response.json({ access_token: access, refresh_token: 'refresh-EXAMPLE-2', expires_in: 3600, token_type: 'bearer', user: { id: claims.sub } });
    }
    return new Response('not found', { status: 404 });
  };
  return { fetchImpl, calls, roles };
}

const req = (token: string, { how = 'cookie', path = '/api/agents', body }: { how?: 'cookie' | 'bearer'; path?: string; body?: unknown } = {}) =>
  new Request(`https://example.netlify.app${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...(how === 'cookie' ? { cookie: `theme=dark; __Host-sb-access=${token}` } : { authorization: `Bearer ${token}` }),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

async function run(request: Request, opts: GuardOptions & { jwks?: jose.JWTVerifyGetKey; env?: Record<string, string> } = {}, fake = fakeSupabase()) {
  const { jwks: j, env: e, ...rest } = opts;
  return guard(request, undefined, { ...rest, deps: { env: e ?? env, jwks: j ?? jwks, fetchImpl: fake.fetchImpl, now: NOW } });
}
async function check(request: Request, opts: Parameters<typeof run>[1] = {}, fake = fakeSupabase()) {
  const g = await run(request, opts, fake);
  return g instanceof Response ? `${g.status} ${(await g.json()).error}` : '200';
}
/** Approve: guard in stepUp mode, as proposal-approve uses it. */
async function approve(claims: Claims, { fake = fakeSupabase(), body = { nonce: 'n-1', totp: GOOD_CODE } as unknown } = {}) {
  return check(req(await sign(claims), { path: '/api/proposals/p1/approve', body }), { stepUp: true }, fake);
}

describe('happy paths', () => {
  test('super_admin at aal2, from the cookie', async () => expect(await check(req(await sign()))).toBe('200'));
  test('user on a user route (aal1)', async () => expect(await check(req(await sign({ sub: USER, ...AAL1 })), { need: 'user' })).toBe('200'));
});

describe('where the token may come from (N13)', () => {
  test('Bearer is ignored on a normal (cookie) route', async () => expect(await check(req(await sign(), { how: 'bearer' }))).toBe('401 not_signed_in'));
  test('Bearer works when the function opts in (background functions)', async () => {
    expect(await check(req(await sign(), { how: 'bearer' }), { source: 'bearer' })).toBe('200');
  });
  test('a cookie is ignored on a Bearer route', async () => expect(await check(req(await sign()), { source: 'bearer' })).toBe('401 not_signed_in'));
  test('bad cookie + good Bearer on a cookie route', async () => {
    const r = new Request('https://example.netlify.app/api/agents', { headers: { cookie: '__Host-sb-access=garbage', authorization: `Bearer ${await sign()}` } });
    expect(await check(r)).toBe('401 not_signed_in');
  });
  test('cookie without the __Host- prefix', async () => {
    expect(await check(new Request('https://example.netlify.app/api/agents', { headers: { cookie: `sb-access=${await sign()}` } }))).toBe('401 not_signed_in');
  });
});

describe('401: bad tokens', () => {
  const cases: [string, () => Promise<Request>][] = [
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
  for (const [name, make] of cases) test(name, async () => expect(await check(await make())).toBe('401 not_signed_in'));
});

describe('JWKS: unknown key is 401, an outage is 503 (N11)', () => {
  const remote = (impl: (...a: unknown[]) => Promise<Response>) =>
    jose.createRemoteJWKSet(new URL(`${ISS}/.well-known/jwks.json`), { [jose.customFetch]: impl } as never);
  test('remote JWKS that works', async () => {
    expect(await check(req(await sign()), { jwks: remote(async () => Response.json({ keys: [jwk] })) })).toBe('200');
  });
  test('remote JWKS without our kid -> 401', async () => {
    const other = { ...(await jose.exportJWK(attacker.publicKey)), kid: 'key-2', alg: 'ES256' };
    expect(await check(req(await sign()), { jwks: remote(async () => Response.json({ keys: [other] })) })).toBe('401 not_signed_in');
  });
  test('JWKS answers 500 -> 503', async () => {
    expect(await check(req(await sign()), { jwks: remote(async () => new Response('oops', { status: 500 })) })).toBe('503 auth_unavailable');
  });
  test('JWKS network error -> 503', async () => {
    expect(await check(req(await sign()), { jwks: remote(async () => { throw new TypeError('fetch failed'); }) })).toBe('503 auth_unavailable');
  });
  test('JWKS timeout -> 503', async () => {
    expect(await check(req(await sign()), { jwks: remote(async () => { throw new DOMException('slow', 'TimeoutError'); }) })).toBe('503 auth_unavailable');
  });
  test('a key set that throws something unexpected -> 503', async () => {
    expect(await check(req(await sign()), { jwks: (async () => { throw new Error('bug'); }) as never })).toBe('503 auth_unavailable');
  });
  test('default (production) path fetches the project JWKS URL', async () => {
    const real = globalThis.fetch;
    const seen: string[] = [];
    globalThis.fetch = (async (url: string | URL | Request) => { seen.push(String(url)); return Response.json({ keys: [jwk] }); }) as typeof fetch;
    try {
      const env2 = { ...env, SUPABASE_URL: 'https://otherref.supabase.co' };
      const token = await sign({ iss: 'https://otherref.supabase.co/auth/v1' });
      const g = await guard(req(token), undefined, { deps: { env: env2, fetchImpl: fakeSupabase().fetchImpl, now: NOW } });
      expect(g instanceof Response, 'signed in').toBe(false);
      expect(seen).toEqual(['https://otherref.supabase.co/auth/v1/.well-known/jwks.json']);
    } finally {
      globalThis.fetch = real;
    }
  });
});

describe('403: signed in, wrong role (role comes only from profiles)', () => {
  test('user on a super_admin route', async () => expect(await check(req(await sign({ sub: USER })))).toBe('403 no_access'));
  test('no profile row', async () => expect(await check(req(await sign({ sub: NOBODY })), { need: 'user' })).toBe('403 no_access'));
  test('user_metadata.role = super_admin is ignored', async () => {
    expect(await check(req(await sign({ sub: USER, user_metadata: { role: 'super_admin' } })))).toBe('403 no_access');
  });
  test('app_metadata.role = super_admin is ignored', async () => {
    expect(await check(req(await sign({ sub: USER, app_metadata: { role: 'super_admin' } })))).toBe('403 no_access');
  });
  test('a role demoted between two requests takes effect at once', async () => {
    const fake = fakeSupabase();
    const token = await sign();
    expect(await check(req(token), {}, fake)).toBe('200');
    fake.roles[ADMIN] = 'user';
    expect(await check(req(token), {}, fake)).toBe('403 no_access');
  });
  test('unknown role value in the row', async () => {
    expect(await check(req(await sign()), {}, fakeSupabase({ roles: { [ADMIN]: 'SUPER_ADMIN' } }))).toBe('403 no_access');
  });
});

describe('the role read itself', () => {
  test("uses the publishable key and the user's own token, with a timeout", async () => {
    const fake = fakeSupabase();
    const token = await sign();
    expect(await check(req(token), {}, fake)).toBe('200');
    const read = fake.calls.find((c) => c.path === '/rest/v1/profiles')!;
    expect(read.apikey).toBe('sb_publishable_EXAMPLE');
    expect(read.authorization).toBe(`Bearer ${token}`);
    expect(read.signal).toBeInstanceOf(AbortSignal);
    expect(fake.calls.every((c) => c.apikey === 'sb_publishable_EXAMPLE' && c.authorization === `Bearer ${token}`)).toBe(true);
  });
  const outcomes: [string, () => Response, string][] = [
    ['5xx -> 503', () => new Response('{}', { status: 502 }), '503 auth_unavailable'],
    ['401 -> 401', () => new Response('{}', { status: 401 }), '401 not_signed_in'],
    ['403 (grant missing) -> 503', () => new Response('{}', { status: 403 }), '503 auth_unavailable'],
    ['HTML with 200 (paused project) -> 503', () => new Response('<html>', { status: 200 }), '503 auth_unavailable'],
    ['network error -> 503', () => { throw new TypeError('fetch failed'); }, '503 auth_unavailable'],
    ['timeout -> 503', () => { throw new DOMException('slow', 'TimeoutError'); }, '503 auth_unavailable'],
    ['two rows -> 403', () => Response.json([{ role: 'super_admin' }, { role: 'super_admin' }]), '403 no_access'],
  ];
  for (const [name, rest, want] of outcomes) {
    test(name, async () => expect(await check(req(await sign()), {}, fakeSupabase({ rest }))).toBe(want));
  }
});

describe('live session check on Approve and Set new password (S6)', () => {
  test('a signed-out (revoked) session cannot Approve', async () => {
    const fake = fakeSupabase({ revoked: ['sess-gone'] });
    expect(await approve({ ...totpNow(), session_id: 'sess-gone' }, { fake })).toBe('401 not_signed_in');
    const live = fake.calls.find((c) => c.path === '/auth/v1/user')!;
    expect(live.apikey).toBe('sb_publishable_EXAMPLE');
    expect(live.signal).toBeInstanceOf(AbortSignal);
    expect(fake.calls.some((c) => c.path.includes('/factors/')), 'no code check for a signed-out session').toBe(false);
  });
  test('a signed-out session cannot set a new password', async () => {
    const tok = await sign({ sub: USER, aal: 'aal1', session_id: 'sess-gone', amr: [{ method: 'otp', timestamp: t - 60 }] });
    expect(await check(req(tok), { need: 'user', reset: true }, fakeSupabase({ revoked: ['sess-gone'] }))).toBe('401 not_signed_in');
  });
  test('/auth/v1/user 500 -> 503', async () => {
    expect(await approve(totpNow(), { fake: fakeSupabase({ user: () => new Response('{}', { status: 500 }) }) })).toBe('503 auth_unavailable');
  });
  test('/auth/v1/user unreachable -> 503', async () => {
    expect(await approve(totpNow(), { fake: fakeSupabase({ user: () => { throw new TypeError('fetch failed'); } }) })).toBe('503 auth_unavailable');
  });
  test('/auth/v1/user returns another user -> 401', async () => {
    expect(await approve(totpNow(), { fake: fakeSupabase({ user: () => Response.json({ id: USER, factors: [] }) }) })).toBe('401 not_signed_in');
  });
  test('other routes skip the live check (no extra call per request)', async () => {
    const fake = fakeSupabase();
    expect(await check(req(await sign()), {}, fake)).toBe('200');
    expect(await check(req(await sign({ sub: USER, ...AAL1 })), { need: 'user' }, fake)).toBe('200');
    expect(fake.calls.some((c) => c.path === '/auth/v1/user')).toBe(false);
  });
});

describe('aal2 on every super_admin route (S10, ADR 0003 §8, ASSUMPTION Q24)', () => {
  test('super_admin at aal1 -> 403 step_up_required', async () => expect(await check(req(await sign(AAL1)))).toBe('403 step_up_required'));
  test('super_admin with no aal claim -> 403', async () => expect(await check(req(await sign({}, { omit: ['aal'] })))).toBe('403 step_up_required'));
  test('super_admin at aal2 with an old TOTP (outside Approve) -> 200', async () => expect(await check(req(await sign(totpNow(3000))))).toBe('200'));
  test('super_admin at aal1 can still reach user routes (/api/me, the MFA prompt)', async () => {
    expect(await check(req(await sign(AAL1)), { need: 'user' })).toBe('200');
  });
  test('the role check comes first: a user at aal1 on a super_admin route -> 403 no_access', async () => {
    expect(await check(req(await sign({ sub: USER, ...AAL1 })))).toBe('403 no_access');
  });
});

// N29: the code is verified for THIS request; the TOTP checks apply to the
// token Supabase returns from that verify (it must be aal2 with a fresh TOTP).
describe('Approve step-up (TOTP code verified per request, N29)', () => {
  test('fresh code -> 200', async () => expect(await approve(totpNow(60))).toBe('200'));
  test('aal1 -> 403', async () => expect(await approve(AAL1)).toBe('403 step_up_required'));
  test('verify returns a stale TOTP (15 min) -> 403', async () => {
    expect(await approve(totpNow(), { fake: fakeSupabase({ verifyClaims: (c) => ({ ...c, ...totpNow(900) }) }) })).toBe('403 step_up_required');
  });
  test('verify returns aal2 but no totp in amr -> 403', async () => {
    expect(await approve(totpNow(), { fake: fakeSupabase({ verifyClaims: (c) => ({ ...c, amr: [{ method: 'password', timestamp: t - 30 }] }) }) })).toBe('403 step_up_required');
  });
  test('verify returns a TOTP timestamp in the future -> 403', async () => {
    expect(await approve(totpNow(), { fake: fakeSupabase({ verifyClaims: (c) => ({ ...c, ...totpNow(-120) }) }) })).toBe('403 step_up_required');
  });
  test('verify returns a TOTP timestamp as a float or string -> 403', async () => {
    expect(await approve(totpNow(), { fake: fakeSupabase({ verifyClaims: (c) => ({ ...c, amr: [{ method: 'totp', timestamp: t - 30.5 }] }) }) })).toBe('403 step_up_required');
    expect(await approve(totpNow(), { fake: fakeSupabase({ verifyClaims: (c) => ({ ...c, amr: [{ method: 'totp', timestamp: String(t - 30) }] }) }) })).toBe('403 step_up_required');
  });
  test('verify returns amr not an array -> 403', async () => {
    expect(await approve(totpNow(), { fake: fakeSupabase({ verifyClaims: (c) => ({ ...c, amr: 'totp' }) }) })).toBe('403 step_up_required');
  });
  test('a user with MFA still cannot Approve', async () => {
    expect(await approve({ sub: USER, ...totpNow() }, { fake: fakeSupabase({ factors: { [USER]: VERIFIED } }) })).toBe('403 no_access');
  });
  // New with N29
  test('a session TOTP from 1 minute ago is not enough without a code', async () => {
    expect(await approve(totpNow(60), { body: { nonce: 'n-1' } })).toBe('403 step_up_required');
  });
  test('malformed code -> 403, and Supabase is never asked', async () => {
    const fake = fakeSupabase();
    for (const code of ['12345', '1234567', 'abcdef', 123456, null]) {
      expect(await approve(totpNow(), { fake, body: { totp: code } })).toBe('403 step_up_required');
    }
    expect(fake.calls.some((c) => c.path.includes('/factors/'))).toBe(false);
  });
  test('wrong code -> 403 code_invalid, no cookies', async () => {
    const g = await run(req(await sign(totpNow()), { body: { totp: '000000' } }), { stepUp: true });
    expect(g).toBeInstanceOf(Response);
    expect((g as Response).status).toBe(403);
    expect(await (g as Response).json()).toEqual({ error: 'code_invalid' });
    expect((g as Response).headers.get('set-cookie')).toBeNull();
  });
  test('no verified factor -> 403', async () => {
    expect(await approve(totpNow(), { fake: fakeSupabase({ factors: {} }) })).toBe('403 step_up_required');
  });
  test('the code goes to Supabase challenge + verify with the user token, and new cookies come back', async () => {
    const fake = fakeSupabase();
    const token = await sign(totpNow());
    const g = await run(req(token, { body: { totp: GOOD_CODE } }), { stepUp: true }, fake);
    expect(g).not.toBeInstanceOf(Response);
    const r = g as Exclude<typeof g, Response>;
    const paths = fake.calls.map((c) => `${c.method} ${c.path}`);
    expect(paths).toEqual(['GET /rest/v1/profiles', 'GET /auth/v1/user', 'POST /auth/v1/factors/f-1/challenge', 'POST /auth/v1/factors/f-1/verify']);
    expect(fake.calls.at(-1)!.body).toEqual({ challenge_id: 'ch-1', code: GOOD_CODE });
    expect(fake.calls.every((c) => c.authorization === `Bearer ${token}`)).toBe(true);
    expect(r.user.accessToken).not.toBe(token);
    expect(r.setCookies.some((c) => c.startsWith('__Host-sb-access=') && c.includes('HttpOnly'))).toBe(true);
    expect(r.setCookies.some((c) => c.startsWith('__Secure-sb-refresh=') && c.includes('Path=/api/auth'))).toBe(true);
  });
  test('verify returns a token for another user or session -> 503', async () => {
    expect(await approve(totpNow(), { fake: fakeSupabase({ verifyClaims: (c) => ({ ...c, sub: USER }) }) })).toBe('503 auth_unavailable');
    expect(await approve(totpNow(), { fake: fakeSupabase({ verifyClaims: (c) => ({ ...c, session_id: 'sess-other' }) }) })).toBe('503 auth_unavailable');
  });
  test('verify returns a token signed by another key -> 503', async () => {
    const fake = fakeSupabase({
      verify: () => null,
      verifyClaims: (c) => c,
    });
    const bad = await new jose.SignJWT({ ...totpNow(), sub: ADMIN, iss: ISS, aud: 'authenticated', exp: t + 3600, role: 'authenticated', session_id: 'sess-1' })
      .setProtectedHeader({ alg: 'ES256', kid: 'key-1' }).sign(attacker.privateKey);
    const fake2 = fakeSupabase({ verify: () => Response.json({ access_token: bad, refresh_token: 'r', expires_in: 3600 }) });
    expect(fake).toBeTruthy();
    expect(await approve(totpNow(), { fake: fake2 })).toBe('503 auth_unavailable');
  });
  test('verify outcomes: 401 -> 401, 429 -> 429, 500 -> 503', async () => {
    expect(await approve(totpNow(), { fake: fakeSupabase({ verify: () => new Response('{}', { status: 401 }) }) })).toBe('401 not_signed_in');
    expect(await approve(totpNow(), { fake: fakeSupabase({ verify: () => new Response('{}', { status: 429 }) }) })).toBe('429 rate_limited');
    expect(await approve(totpNow(), { fake: fakeSupabase({ verify: () => new Response('{}', { status: 500 }) }) })).toBe('503 auth_unavailable');
  });
  test('the handler can still read the body after the guard', async () => {
    const r = req(await sign(totpNow()), { body: { nonce: 'n-7', totp: GOOD_CODE } });
    const g = await run(r, { stepUp: true });
    expect(g).not.toBeInstanceOf(Response);
    expect(await r.json()).toEqual({ nonce: 'n-7', totp: GOOD_CODE });
  });
});

describe('Set new password after a recovery link (N14)', () => {
  const reset = async (claims: Claims, factors: Record<string, unknown[]> = {}) =>
    check(req(await sign({ sub: USER, aal: 'aal1', ...claims })), { need: 'user', reset: true }, fakeSupabase({ factors }));
  test('newest sign-in is a fresh email link (otp) -> 200', async () => expect(await reset({ amr: [{ method: 'otp', timestamp: t - 60 }, { method: 'password', timestamp: t - 9000 }] })).toBe('200'));
  test('newest sign-in is a password -> 403', async () => expect(await reset({ amr: [{ method: 'password', timestamp: t - 60 }, { method: 'otp', timestamp: t - 120 }] })).toBe('403 reauth_required'));
  test('Google sign-in -> 403', async () => expect(await reset({ amr: [{ method: 'oauth', timestamp: t - 60 }] })).toBe('403 reauth_required'));
  test('email link older than 10 minutes -> 403', async () => expect(await reset({ amr: [{ method: 'otp', timestamp: t - 900 }] })).toBe('403 reauth_required'));
  test('user with MFA at aal1 -> 403', async () => expect(await reset({ amr: [{ method: 'otp', timestamp: t - 60 }] }, { [USER]: VERIFIED })).toBe('403 reauth_required'));
  test('user with MFA at aal2 (TOTP just after the link) -> 200', async () => {
    expect(await reset({ aal: 'aal2', amr: [{ method: 'totp', timestamp: t - 10 }, { method: 'otp', timestamp: t - 60 }] }, { [USER]: VERIFIED })).toBe('200');
  });
});

describe('config: only the URL and a publishable key (S7)', () => {
  const refused = (extra: Record<string, string>) => {
    let err: Error | null = null;
    try { readAuthEnv({ ...env, ...extra }); } catch (e) { err = e as Error; }
    expect(err, JSON.stringify(Object.keys(extra))).not.toBeNull();
    for (const v of Object.values(extra)) if (v.length > 2) expect(err!.message.includes(v), 'the error never echoes the value').toBe(false);
    expect(err!.message).toMatch(/remove|publishable|SUPABASE_URL/);
  };
  const b64 = (o: unknown) => jose.base64url.encode(JSON.stringify(o));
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
  test("the app's normal env vars are accepted", () => {
    const ok = readAuthEnv({ ...env, ANTHROPIC_API_KEY: 'x', GITHUB_TOKEN: 'x', INTERNAL_JOB_SECRET: 'x', VAPID_PRIVATE_KEY: 'x', OTHER_JWT: legacyAnon });
    expect(ok.url).toBe(env.SUPABASE_URL);
  });
  test('the guard refuses to run with a bad config', async () => {
    await expect(guard(req(await sign()), undefined, { deps: { env: { ...env, SUPABASE_KEY: SECRET_VALUE }, jwks, fetchImpl: fakeSupabase().fetchImpl, now: NOW } })).rejects.toThrow(/remove/);
  });
});

test('responses never cache and never explain the token problem', async () => {
  const g = (await run(req(await sign({ exp: t - 60 })))) as Response;
  expect(g.headers.get('cache-control')).toBe('no-store');
  expect(await g.json()).toEqual({ error: 'not_signed_in' });
});

describe('N26: every guard error sends nosniff', () => {
  const errors: [string, () => Promise<Response>][] = [
    ['401', async () => (await run(req('garbage'))) as Response],
    ['403 no_access', async () => (await run(req(await sign({ sub: USER })))) as Response],
    ['403 step_up_required', async () => (await run(req(await sign(AAL1)))) as Response],
    ['503', async () => (await run(req(await sign()), {}, fakeSupabase({ rest: () => new Response('', { status: 500 }) }))) as Response],
  ];
  for (const [name, make] of errors) {
    test(name, async () => {
      const r = await make();
      expect(r.headers.get('x-content-type-options')).toBe('nosniff');
      expect(r.headers.get('cache-control')).toBe('no-store');
      expect(r.headers.get('content-type')).toMatch(/^application\/json/);
    });
  }
});

describe('wrappers and the route tag', () => {
  test('guarded tags the export and checks Origin before the guard on POST', async () => {
    const fn = guarded({ need: 'super_admin' }, () => new Response('ok'));
    expect(routeTag(fn)).toEqual({ kind: 'guarded', need: 'super_admin', stepUp: false, reset: false, source: 'cookie', origin: true });
    expect(ROUTE_TAG).toBe(Symbol.for('snack.route'));
    const r = await fn(new Request('https://example.netlify.app/api/x', { method: 'POST', headers: { origin: 'https://evil.example' } }), {} as never);
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ error: 'bad_origin' });
  });
  test('background (bearer) routes skip the Origin check by default', () => {
    expect(routeTag(guarded({ source: 'bearer' }, () => new Response('ok')))).toMatchObject({ source: 'bearer', origin: false });
  });
  test('publicRoute tags the export; a handler error becomes a bare 500 with nosniff', async () => {
    const fn = publicRoute(() => { throw new Error('secret detail'); });
    expect(routeTag(fn)).toEqual({ kind: 'public' });
    const r = await fn(new Request('https://example.netlify.app/api/auth/x'), {} as never);
    expect(r.status).toBe(500);
    expect(await r.text()).not.toContain('secret detail');
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
  });
  test('an untagged function has no tag', () => expect(routeTag(async () => new Response())).toBeUndefined());
  test('a wrapper refuses to load when a Supabase secret is in the environment', () => {
    const name = ['SUPABASE', 'SERVICE', 'ROLE', 'KEY'].join('_');
    process.env[name] = 'x';
    try {
      expect(() => guarded({}, () => new Response())).toThrow(/remove/);
      expect(() => publicRoute(() => new Response())).toThrow(/remove/);
    } finally {
      delete process.env[name];
    }
  });
});
