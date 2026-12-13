// Guard for every Netlify Function (ADR 0003): verify the Supabase access token,
// read the app role from profiles AS THAT USER (publishable key + user JWT, so
// RLS applies), and answer 401 / 403 / 503 before any work is done.
// Run: NODE_PATH=<dir with jose> node function-guard.mjs   (no network: JWKS and fetch are mocked)
import { need } from './_deps.mjs';

const jose = need('jose');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACCESS_COOKIE = '__Host-sb-access'; // HttpOnly; Secure; SameSite=Lax; Path=/

/** Fail fast on a bad config: only the project URL and a publishable key are allowed. */
export function readAuthEnv(env) {
  const url = env.SUPABASE_URL, key = env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !/^https:\/\/[a-z0-9.-]+$/.test(url)) throw new Error('SUPABASE_URL must be an https origin (https://<ref>.supabase.co or a custom domain)');
  if (!key || !key.startsWith('sb_publishable_')) throw new Error('SUPABASE_PUBLISHABLE_KEY must be a publishable key (sb_publishable_...)');
  for (const name of Object.keys(env)) {
    if (/SECRET|SERVICE.?ROLE/i.test(name) && /SUPABASE/i.test(name)) throw new Error(`remove ${name}: no Supabase secret key is allowed`);
  }
  return { url, key, issuer: `${url}/auth/v1`, jwksUrl: new URL(`${url}/auth/v1/.well-known/jwks.json`) };
}

const json = (status, error) => new Response(JSON.stringify({ error }), {
  status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
});

function tokenFrom(req) {
  const cookie = req.headers.get('cookie') ?? '';
  for (const part of cookie.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === ACCESS_COOKIE) return v.join('=');
  }
  const auth = req.headers.get('authorization') ?? '';
  return auth.startsWith('Bearer ') ? auth.slice(7) : null;
}

/**
 * Returns { user } on success or a Response (401/403/503) to send back as is.
 * opts: { env, jwks, fetchImpl = fetch, need: 'user' | 'super_admin', stepUp = false, now = Date }
 */
export async function guard(req, { env, jwks, fetchImpl = fetch, need = 'super_admin', stepUp = false, now = new Date() }) {
  const cfg = readAuthEnv(env);
  const token = tokenFrom(req);
  if (!token) return json(401, 'not_signed_in');

  let claims;
  try {
    ({ payload: claims } = await jose.jwtVerify(token, jwks, {
      algorithms: ['ES256'],          // no 'none', no HS256 key-confusion
      issuer: cfg.issuer,
      audience: 'authenticated',      // ASSUMPTION: see docs/jwts-signing-keys-getclaims.md
      requiredClaims: ['sub', 'exp'],
      currentDate: now,
      clockTolerance: 30,
    }));
  } catch {
    return json(401, 'not_signed_in');  // never echo why: no token details in responses or logs
  }
  if (!UUID.test(claims.sub)) return json(401, 'not_signed_in');

  // Role from profiles, read with the user's own token: RLS returns only their row.
  let rows;
  try {
    const res = await fetchImpl(`${cfg.url}/rest/v1/profiles?select=role&id=eq.${claims.sub}`, {
      headers: { apikey: cfg.key, authorization: `Bearer ${token}`, accept: 'application/json' },
    });
    if (!res.ok) return json(res.status === 401 ? 401 : 503, res.status === 401 ? 'not_signed_in' : 'auth_unavailable');
    rows = await res.json();
  } catch {
    return json(503, 'auth_unavailable');   // fail closed
  }
  const role = Array.isArray(rows) && rows.length === 1 ? rows[0].role : null;
  if (role !== 'user' && role !== 'super_admin') return json(403, 'no_access');
  if (need === 'super_admin' && role !== 'super_admin') return json(403, 'no_access');

  if (stepUp) {
    const totp = Array.isArray(claims.amr) ? claims.amr.find((m) => m?.method === 'totp') : null;
    const fresh = totp && Number.isInteger(totp.timestamp) && now.getTime() / 1000 - totp.timestamp <= 300;
    if (claims.aal !== 'aal2' || !fresh) return json(403, 'step_up_required');
  }
  return { user: { id: claims.sub, role, sessionId: claims.session_id, aal: claims.aal ?? 'aal1' } };
}

// What a function looks like with the guard (Netlify v2 handler shape).
export function makeApproveHandler(deps) {
  return async (req) => {
    const g = await guard(req, { ...deps, need: 'super_admin', stepUp: true });
    if (g instanceof Response) return g;
    return Response.json({ ok: true, approvedBy: g.user.id });
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const assert = (await import('node:assert/strict')).default;
  const env = { SUPABASE_URL: 'https://exampleref.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_EXAMPLE' };
  const ISS = `${env.SUPABASE_URL}/auth/v1`;
  const ADMIN = '11111111-1111-4111-8111-111111111111', USER = '22222222-2222-4222-8222-222222222222';
  const NOW = new Date('2026-12-13T15:00:00Z'), t = Math.floor(NOW / 1000);

  const { publicKey, privateKey } = await jose.generateKeyPair('ES256');
  const jwk = { ...(await jose.exportJWK(publicKey)), kid: 'key-1', alg: 'ES256', use: 'sig' };
  const jwks = jose.createLocalJWKSet({ keys: [jwk] });   // production: createRemoteJWKSet(cfg.jwksUrl)
  const attacker = await jose.generateKeyPair('ES256');

  const sign = (claims = {}, { key = privateKey, kid = 'key-1', alg = 'ES256' } = {}) =>
    new jose.SignJWT({ role: 'authenticated', aal: 'aal1', session_id: 'sess-1', ...claims })
      .setProtectedHeader({ alg, kid, typ: 'JWT' })
      .setIssuer(claims.iss ?? ISS).setAudience(claims.aud ?? 'authenticated')
      .setSubject(claims.sub ?? ADMIN).setIssuedAt(t - 60).setExpirationTime(claims.exp ?? t + 3600)
      .sign(key);

  const calls = [];
  const roles = { [ADMIN]: 'super_admin', [USER]: 'user' };
  const fetchImpl = async (url, init) => {
    calls.push({ url, apikey: init.headers.apikey });
    const id = new URL(url).searchParams.get('id').replace('eq.', '');
    return Response.json(roles[id] ? [{ role: roles[id] }] : []);
  };
  const deps = { env, jwks, fetchImpl, now: NOW };
  const req = (token, how = 'cookie') => new Request('https://example.netlify.app/api/agents', {
    headers: how === 'cookie' ? { cookie: `theme=dark; __Host-sb-access=${token}` } : { authorization: `Bearer ${token}` },
  });
  const status = async (r, opts = {}) => { const g = await guard(r, { ...deps, ...opts }); return g instanceof Response ? g.status : 200; };

  // happy paths
  assert.equal(await status(req(await sign())), 200, 'super_admin from cookie');
  assert.equal(await status(req(await sign(), 'bearer')), 200, 'super_admin from bearer header');
  assert.equal(await status(req(await sign({ sub: USER })), { need: 'user' }), 200, 'user on a user route');
  // 401: missing or bad tokens
  assert.equal(await status(new Request('https://example.netlify.app/api/agents')), 401, 'no token');
  assert.equal(await status(req('not.a.jwt')), 401, 'garbage');
  assert.equal(await status(req(await sign({ exp: t - 60 }))), 401, 'expired (past the 30 s clock tolerance)');
  assert.equal(await status(req(await sign({ iss: 'https://evil.supabase.co/auth/v1' }))), 401, 'wrong issuer');
  assert.equal(await status(req(await sign({ aud: 'anon' }))), 401, 'wrong audience');
  assert.equal(await status(req(await sign({}, { key: attacker.privateKey }))), 401, 'signed by another key');
  const none = `${jose.base64url.encode(JSON.stringify({ alg: 'none', typ: 'JWT', kid: 'key-1' }))}.${jose.base64url.encode(JSON.stringify({ sub: ADMIN, iss: ISS, aud: 'authenticated', exp: t + 3600 }))}.`;
  assert.equal(await status(req(none)), 401, 'alg none');
  const hs = await new jose.SignJWT({ sub: ADMIN }).setProtectedHeader({ alg: 'HS256', kid: 'key-1' })
    .setIssuer(ISS).setAudience('authenticated').setExpirationTime(t + 3600).sign(new TextEncoder().encode('guessed-secret-guessed-secret-32b'));
  assert.equal(await status(req(hs)), 401, 'HS256 key confusion');
  assert.equal(await status(req(await sign({ sub: 'not-a-uuid' }))), 401, 'sub must be a uuid');
  // 403: signed in, wrong role
  assert.equal(await status(req(await sign({ sub: USER }))), 403, 'user on a super_admin route');
  assert.equal(await status(req(await sign({ sub: '33333333-3333-4333-8333-333333333333' })), { need: 'user' }), 403, 'no profile row');
  // 503: Supabase down -> fail closed
  assert.equal(await status(req(await sign()), { fetchImpl: async () => { throw new Error('down'); } }), 503, 'fail closed');
  // step-up for Approve
  const approve = makeApproveHandler(deps);
  assert.equal((await approve(req(await sign()))).status, 403, 'aal1 cannot approve');
  assert.equal((await approve(req(await sign({ aal: 'aal2', amr: [{ method: 'totp', timestamp: t - 900 }] })))).status, 403, 'stale MFA');
  assert.equal((await approve(req(await sign({ aal: 'aal2', amr: [{ method: 'totp', timestamp: t - 60 }, { method: 'password', timestamp: t - 120 }] })))).status, 200, 'fresh MFA');
  assert.equal((await approve(req(await sign({ sub: USER, aal: 'aal2', amr: [{ method: 'totp', timestamp: t - 60 }] })))).status, 403, 'user with MFA still cannot approve');
  // config: only URL + publishable key
  assert.ok(calls.every((c) => c.apikey === 'sb_publishable_EXAMPLE'), 'role lookup uses the publishable key only');
  assert.throws(() => readAuthEnv({ ...env, SUPABASE_PUBLISHABLE_KEY: ['sb', 'secret', 'EXAMPLE'].join('_') }), /publishable/);
  assert.throws(() => readAuthEnv({ ...env, [['SUPABASE', 'SECRET', 'KEY'].join('_')]: 'x' }), /no Supabase secret key/);
  assert.throws(() => readAuthEnv({ ...env, SUPABASE_URL: 'http://exampleref.supabase.co' }), /SUPABASE_URL/);
  console.log('PASS function-guard: 401/403/503 and step-up cases,', calls.length, 'role lookups with the publishable key');
}
