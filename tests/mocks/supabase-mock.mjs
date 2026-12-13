// Local Supabase mock for tests and `npm run dev` (docs/10-build-plan.md §1).
// Never deployed, never a live call. Speaks the slice of Supabase Auth and
// PostgREST the app uses:
//   GET  /auth/v1/.well-known/jwks.json           ES256 public key
//   POST /auth/v1/signup                          Confirm email on: no session; existing
//                                                 confirmed email -> obfuscated fake user (no email sent)
//   POST /auth/v1/token?grant_type=password|refresh_token|pkce
//   POST /auth/v1/verify                          token_hash + type (email | recovery)
//   POST /auth/v1/recover                         always 200, emails only real accounts
//   GET  /auth/v1/authorize?provider=google       simulated Google consent page (Continue / Cancel)
//   GET  /auth/v1/user, PUT /auth/v1/user         live user (with factors), password change
//   POST /auth/v1/logout?scope=local|global|others
//   POST /auth/v1/factors, /factors/:id/challenge, /factors/:id/verify   TOTP (RFC 6238, replay guard)
//   GET  /rest/v1/profiles?select=role&id=eq.<uuid>   RLS: only the caller's own row
// Test hooks (mock only): GET /__mock/outbox?to=, POST /__mock/reset,
//   POST /__mock/role {email, role}, POST /__mock/outage {on}, GET /__mock/calls.
// Every /auth and /rest call must carry the publishable key (sb_publishable_EXAMPLE).
//
// Usage: const { url, close, state } = await start({ port: 54321 });
//        node tests/mocks/supabase-mock.mjs [port]
import { createServer } from 'node:http';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import * as jose from 'jose';
import { newSecret, otpauthUri, verifyTotp } from '../helpers/totp.mjs';

export const PUBLISHABLE_KEY = 'sb_publishable_EXAMPLE';
export const OWNER_ID = '11111111-1111-4111-8111-111111111111';
export const USER_ID = '22222222-2222-4222-8222-222222222222';
/** Seeded accounts (test placeholders, not secrets). Shape read by tests/e2e/helpers/users.ts. */
export const SEED_USERS = Object.freeze({
  owner: Object.freeze({ email: 'owner@example.test', password: 'test-password-owner-12345', totpSecret: 'JBSWY3DPEHPK3PXP', id: OWNER_ID }),
  user: Object.freeze({ email: 'user@example.test', password: 'test-password-user-12345', id: USER_ID }),
});
export const GOOGLE_EMAIL = 'google-user@example.test';

const ACCESS_TTL_S = 3600;
const EMAIL_LINK_TTL_S = 3600;
const PKCE_CODE_TTL_S = 300;
const CHALLENGE_TTL_S = 300;
const REUSE_WINDOW_S = 10;

const nowS = () => Math.floor(Date.now() / 1000);
const iso = (s = nowS()) => new Date(s * 1000).toISOString();
const token = (bytes = 24) => randomBytes(bytes).toString('base64url');
const sha256b64url = (s) => createHash('sha256').update(s).digest('base64url');

function seed(state) {
  state.users.clear(); state.sessions.clear(); state.refresh.clear(); state.emailTokens.clear();
  state.codes.clear(); state.flows.clear(); state.challenges.clear(); state.outbox.length = 0; state.calls.length = 0;
  state.outage = false;
  const t = nowS();
  state.users.set(OWNER_ID, {
    id: OWNER_ID, email: SEED_USERS.owner.email, password: SEED_USERS.owner.password, confirmedAt: t - 86400,
    role: 'super_admin', provider: 'email', meta: {}, createdAt: t - 86400,
    factors: [{ id: 'f0000000-0000-4000-8000-000000000001', type: 'totp', status: 'verified', secret: SEED_USERS.owner.totpSecret, lastCounter: -1, createdAt: t - 86400 }],
  });
  state.users.set(USER_ID, {
    id: USER_ID, email: SEED_USERS.user.email, password: SEED_USERS.user.password, confirmedAt: t - 86400,
    role: 'user', provider: 'email', meta: {}, createdAt: t - 86400, factors: [],
  });
}

export function createState() {
  const state = {
    users: new Map(), sessions: new Map(), refresh: new Map(), emailTokens: new Map(), codes: new Map(),
    flows: new Map(), challenges: new Map(), outbox: [], calls: [], outage: false,
  };
  seed(state);
  return state;
}

/**
 * Start the mock. port 0 picks a free port. Returns { url, close, state, signToken }.
 * `signToken(claims, opts)` signs with the mock's key (tests only).
 */
export async function start({ port = 54321, host = '127.0.0.1', publishableKey = PUBLISHABLE_KEY } = {}) {
  const { privateKey, publicKey } = await jose.generateKeyPair('ES256', { extractable: true });
  const kid = `mock-${token(6)}`;
  const jwk = { ...(await jose.exportJWK(publicKey)), kid, alg: 'ES256', use: 'sig' };
  const localJwks = jose.createLocalJWKSet({ keys: [jwk] });
  const state = createState();

  const findByEmail = (email) => [...state.users.values()].find((u) => u.email.toLowerCase() === String(email ?? '').toLowerCase());

  function userJson(u) {
    return {
      id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email,
      email_confirmed_at: u.confirmedAt ? iso(u.confirmedAt) : null,
      app_metadata: { provider: u.provider, providers: [u.provider] },
      user_metadata: u.meta,
      identities: [{ id: u.id, provider: u.provider, identity_data: { email: u.email, sub: u.id } }],
      factors: u.factors.map((f) => ({ id: f.id, friendly_name: f.friendlyName ?? 'Authenticator app', factor_type: 'totp', status: f.status, created_at: iso(f.createdAt), updated_at: iso(f.createdAt) })),
      created_at: iso(u.createdAt), updated_at: iso(),
    };
  }

  async function sign(claims, iss) {
    return new jose.SignJWT(claims).setProtectedHeader({ alg: 'ES256', typ: 'JWT', kid }).sign(privateKey);
  }

  async function accessTokenFor(session, iss) {
    const u = state.users.get(session.userId);
    const t = nowS();
    return sign({
      iss, aud: 'authenticated', sub: u.id, exp: t + ACCESS_TTL_S, iat: t, email: u.email, phone: '',
      app_metadata: { provider: u.provider, providers: [u.provider] }, user_metadata: u.meta,
      role: 'authenticated', aal: session.aal, amr: session.amr, session_id: session.id, is_anonymous: false,
    }, iss);
  }

  function newRefresh(session, parent = null) {
    const rt = token(18);
    state.refresh.set(rt, { sessionId: session.id, usedAt: null, parent });
    session.current = rt;
    return rt;
  }

  async function sessionResponse(session, iss) {
    const rt = newRefresh(session);
    const at = await accessTokenFor(session, iss);
    return {
      access_token: at, token_type: 'bearer', expires_in: ACCESS_TTL_S, expires_at: nowS() + ACCESS_TTL_S,
      refresh_token: rt, user: userJson(state.users.get(session.userId)),
    };
  }

  function newSession(userId, method) {
    const s = { id: randomUUID(), userId, aal: 'aal1', amr: [{ method, timestamp: nowS() }], revoked: false, current: null };
    state.sessions.set(s.id, s);
    return s;
  }

  /** Bearer token -> { claims, session, user } or an error status. */
  async function authed(req, iss) {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization ?? '');
    if (!m) return { status: 401, code: 'no_authorization' };
    let claims;
    try {
      ({ payload: claims } = await jose.jwtVerify(m[1], localJwks, { issuer: iss, audience: 'authenticated', algorithms: ['ES256'] }));
    } catch {
      return { status: 401, code: 'bad_jwt' };
    }
    const session = state.sessions.get(claims.session_id);
    const user = state.users.get(claims.sub);
    if (!user) return { status: 403, code: 'user_not_found' };
    if (!session || session.revoked) return { status: 403, code: 'session_not_found' };
    return { claims, session, user, token: m[1] };
  }

  const handlers = {
    'GET /auth/v1/.well-known/jwks.json': async () => [200, { keys: [jwk] }],

    'POST /auth/v1/signup': async ({ body, query }) => {
      const email = String(body.email ?? '').trim();
      const password = String(body.password ?? '');
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return [400, { code: 'validation_failed', msg: 'Unable to validate email address' }];
      if (password.length < 6) return [422, { code: 'weak_password', msg: 'Password should be at least 6 characters.' }];
      const existing = findByEmail(email);
      if (existing?.confirmedAt) {
        // Confirm email + Confirm phone on: an obfuscated fake user, no email sent.
        return [200, { id: randomUUID(), aud: 'authenticated', role: '', email, identities: [], user_metadata: {}, app_metadata: {}, created_at: iso(), updated_at: iso() }];
      }
      const user = existing ?? {
        id: randomUUID(), email, password, confirmedAt: null, role: 'user', provider: 'email',
        meta: body.data && typeof body.data === 'object' ? body.data : {}, createdAt: nowS(), factors: [],
      };
      state.users.set(user.id, user);
      mail(user, 'email', query.get('redirect_to'));
      return [200, { ...userJson(user), confirmation_sent_at: iso() }];
    },

    'POST /auth/v1/recover': async ({ body, query }) => {
      const user = findByEmail(body.email);
      if (user) mail(user, 'recovery', query.get('redirect_to'));
      return [200, {}];
    },

    'POST /auth/v1/verify': async ({ body, iss }) => {
      const rec = state.emailTokens.get(String(body.token_hash ?? ''));
      const typeOk = rec && (rec.type === body.type || (rec.type === 'email' && body.type === 'signup'));
      if (!rec || !typeOk || rec.usedAt || rec.expiresAt < nowS()) {
        return [403, { code: 'otp_expired', msg: 'Email link is invalid or has expired' }];
      }
      rec.usedAt = nowS();
      const user = state.users.get(rec.userId);
      if (!user) return [403, { code: 'otp_expired', msg: 'Email link is invalid or has expired' }];
      user.confirmedAt ??= nowS();
      return [200, await sessionResponse(newSession(user.id, 'otp'), iss)];
    },

    'POST /auth/v1/token': async ({ body, query, iss }) => {
      const grant = query.get('grant_type');
      if (grant === 'password') {
        const user = findByEmail(body.email);
        if (!user || user.password !== body.password || user.provider !== 'email') return [400, { code: 'invalid_credentials', msg: 'Invalid login credentials' }];
        if (!user.confirmedAt) return [400, { code: 'email_not_confirmed', msg: 'Email not confirmed' }];
        return [200, await sessionResponse(newSession(user.id, 'password'), iss)];
      }
      if (grant === 'refresh_token') {
        const rec = state.refresh.get(String(body.refresh_token ?? ''));
        if (!rec) return [400, { code: 'refresh_token_not_found', msg: 'Invalid Refresh Token: Refresh Token Not Found' }];
        const session = state.sessions.get(rec.sessionId);
        if (!session || session.revoked) return [400, { code: 'session_not_found', msg: 'Invalid Refresh Token: Session Expired' }];
        if (rec.usedAt) {
          if (nowS() - rec.usedAt > REUSE_WINDOW_S) {
            session.revoked = true; // reuse detection: the whole session ends
            return [400, { code: 'refresh_token_already_used', msg: 'Invalid Refresh Token: Already Used' }];
          }
        }
        rec.usedAt ??= nowS();
        return [200, await sessionResponse(session, iss)];
      }
      if (grant === 'pkce') {
        const rec = state.codes.get(String(body.auth_code ?? ''));
        state.codes.delete(String(body.auth_code ?? ''));
        if (!rec || rec.expiresAt < nowS()) return [404, { code: 'flow_state_not_found', msg: 'invalid flow state, no valid flow state found' }];
        const verifier = String(body.code_verifier ?? '');
        const ok = rec.method === 's256' ? sha256b64url(verifier) === rec.challenge : verifier === rec.challenge;
        if (!verifier || !ok) return [403, { code: 'bad_code_verifier', msg: 'code challenge does not match previously saved code verifier' }];
        return [200, await sessionResponse(newSession(rec.userId, 'oauth'), iss)];
      }
      return [400, { code: 'unsupported_grant_type' }];
    },

    'GET /auth/v1/authorize': async ({ query, base }) => {
      if (query.get('provider') !== 'google') return [400, { code: 'validation_failed', msg: 'Unsupported provider' }];
      const redirectTo = query.get('redirect_to') ?? '';
      if (!/^https?:\/\//.test(redirectTo)) return [400, { code: 'validation_failed', msg: 'redirect_to required' }];
      const flow = token(12);
      state.flows.set(flow, { redirectTo, challenge: query.get('code_challenge'), method: query.get('code_challenge_method') ?? 'plain' });
      const link = (ok) => `${base}/auth/v1/__mock/google/consent?flow=${flow}&ok=${ok}`;
      const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Sign in with Google (mock)</title></head>
<body><main><h1>Sign in with Google (mock)</h1><p>Continue as ${GOOGLE_EMAIL}?</p>
<p><a id="google-continue" href="${link(1)}">Continue</a></p><p><a id="google-cancel" href="${link(0)}">Cancel</a></p></main></body></html>`;
      return [200, page, 'text/html; charset=utf-8'];
    },

    'GET /auth/v1/__mock/google/consent': async ({ query }) => {
      const flow = state.flows.get(query.get('flow') ?? '');
      state.flows.delete(query.get('flow') ?? '');
      if (!flow) return [400, { code: 'flow_state_not_found' }];
      const target = new URL(flow.redirectTo);
      if (query.get('ok') !== '1') {
        target.searchParams.set('error', 'access_denied');
        target.searchParams.set('error_description', 'The user denied access');
        return [302, null, null, target.href];
      }
      let user = findByEmail(GOOGLE_EMAIL);
      if (!user) {
        user = { id: randomUUID(), email: GOOGLE_EMAIL, password: null, confirmedAt: nowS(), role: 'user', provider: 'google', meta: { full_name: 'Google User' }, createdAt: nowS(), factors: [] };
        state.users.set(user.id, user);
      }
      const code = randomUUID();
      state.codes.set(code, { userId: user.id, challenge: flow.challenge, method: flow.method, expiresAt: nowS() + PKCE_CODE_TTL_S });
      target.searchParams.set('code', code);
      return [302, null, null, target.href];
    },

    'GET /auth/v1/user': async ({ req, iss }) => {
      const a = await authed(req, iss);
      if (a.status) return [a.status, { code: a.code }];
      return [200, userJson(a.user)];
    },

    'PUT /auth/v1/user': async ({ req, body, iss }) => {
      const a = await authed(req, iss);
      if (a.status) return [a.status, { code: a.code }];
      if (a.user.factors.some((f) => f.status === 'verified') && a.session.aal !== 'aal2') return [401, { code: 'insufficient_aal' }];
      if (typeof body.password === 'string') {
        if (body.password.length < 6) return [422, { code: 'weak_password' }];
        if (body.password === a.user.password) return [422, { code: 'same_password', msg: 'New password should be different from the old password.' }];
        a.user.password = body.password;
      }
      return [200, userJson(a.user)];
    },

    'POST /auth/v1/logout': async ({ req, query, iss }) => {
      const a = await authed(req, iss);
      if (a.status) return [a.status, { code: a.code }];
      const scope = query.get('scope') ?? 'global';
      for (const s of state.sessions.values()) {
        if (s.userId !== a.user.id) continue;
        if (scope === 'global' || (scope === 'local' && s.id === a.session.id) || (scope === 'others' && s.id !== a.session.id)) s.revoked = true;
      }
      return [204, null];
    },

    'POST /auth/v1/factors': async ({ req, body, iss }) => {
      const a = await authed(req, iss);
      if (a.status) return [a.status, { code: a.code }];
      if (body.factor_type !== 'totp') return [422, { code: 'validation_failed' }];
      if (a.user.factors.some((f) => f.status === 'verified') && a.session.aal !== 'aal2') return [422, { code: 'insufficient_aal', msg: 'AAL2 required to enroll a new factor' }];
      a.user.factors = a.user.factors.filter((f) => f.status === 'verified'); // drop stale unverified factors
      const f = { id: randomUUID(), type: 'totp', status: 'unverified', secret: newSecret(), lastCounter: -1, createdAt: nowS(), friendlyName: body.friendly_name };
      a.user.factors.push(f);
      const uri = otpauthUri(f.secret, { issuer: body.issuer || 'Snack Deal Finder', account: a.user.email });
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" fill="#fff"/><text x="10" y="64" font-size="12">mock QR</text></svg>`;
      return [200, { id: f.id, type: 'totp', friendly_name: f.friendlyName, totp: { qr_code: `data:image/svg+xml;utf-8,${encodeURIComponent(svg)}`, secret: f.secret, uri } }];
    },
  };

  async function factorRoute(method, rest, ctx) {
    const [factorId, action] = rest;
    const a = await authed(ctx.req, ctx.iss);
    if (a.status) return [a.status, { code: a.code }];
    const f = a.user.factors.find((x) => x.id === factorId);
    if (!f) return [404, { code: 'mfa_factor_not_found' }];
    if (method === 'POST' && action === 'challenge') {
      const id = randomUUID();
      state.challenges.set(id, { factorId: f.id, expiresAt: nowS() + CHALLENGE_TTL_S, used: false });
      return [200, { id, type: 'totp', expires_at: nowS() + CHALLENGE_TTL_S }];
    }
    if (method === 'POST' && action === 'verify') {
      const ch = state.challenges.get(String(ctx.body.challenge_id ?? ''));
      if (!ch || ch.factorId !== f.id || ch.used || ch.expiresAt < nowS()) return [422, { code: 'mfa_challenge_expired' }];
      ch.used = true;
      const code = String(ctx.body.code ?? '');
      // Replay guard: a code step already used for this factor is refused.
      let counter = -1;
      const t = Date.now();
      for (const w of [-1, 0, 1]) {
        if (verifyTotp(f.secret, code, { timeMs: t + w * 30000, window: 0 })) { counter = Math.floor((t + w * 30000) / 30000); break; }
      }
      if (counter < 0 || counter <= f.lastCounter) return [422, { code: 'mfa_verification_failed', msg: 'Invalid TOTP code entered' }];
      f.lastCounter = counter;
      f.status = 'verified';
      a.session.aal = 'aal2';
      a.session.amr = [{ method: 'totp', timestamp: nowS() }, ...a.session.amr.filter((m) => m.method !== 'totp')];
      // Old refresh tokens of this session stop working after the upgrade.
      for (const [rt, rec] of state.refresh) if (rec.sessionId === a.session.id) state.refresh.delete(rt);
      return [200, await sessionResponse(a.session, ctx.iss)];
    }
    return [404, { code: 'not_found' }];
  }

  async function profiles(ctx) {
    // PostgREST checks only the JWT, not the session row: a signed-out token
    // still reads its own row until exp (that's why Approve does a live check).
    const m = /^Bearer (.+)$/.exec(ctx.req.headers.authorization ?? '');
    if (!m) return [401, { code: '42501', message: 'permission denied for table profiles' }];
    let claims;
    try {
      ({ payload: claims } = await jose.jwtVerify(m[1], localJwks, { issuer: ctx.iss, audience: 'authenticated', algorithms: ['ES256'] }));
    } catch {
      return [401, { code: 'PGRST301', message: 'JWT invalid' }];
    }
    const id = (ctx.query.get('id') ?? '').replace(/^eq\./, '');
    const user = state.users.get(claims.sub);
    return [200, user && id === user.id ? [{ role: user.role }] : []];
  }

  function mail(user, type, redirectTo) {
    const hash = `pkce_${token(20)}`;
    state.emailTokens.set(hash, { userId: user.id, type, usedAt: null, expiresAt: nowS() + EMAIL_LINK_TTL_S });
    const base = redirectTo && /^https?:\/\//.test(redirectTo) ? redirectTo : 'http://localhost:8888/api/auth/confirm';
    const link = new URL(base);
    link.searchParams.set('token_hash', hash);
    link.searchParams.set('type', type);
    state.outbox.push({ to: user.email, type, tokenHash: hash, link: link.href, at: iso() });
  }

  const server = createServer(async (req, res) => {
    const send = (status, payload, contentType = 'application/json', location = null) => {
      const headers = { 'cache-control': 'no-store' };
      if (location) headers.location = location;
      if (payload !== null && payload !== undefined) headers['content-type'] = contentType ?? 'application/json';
      res.writeHead(status, headers);
      res.end(payload === null || payload === undefined ? undefined : typeof payload === 'string' ? payload : JSON.stringify(payload));
    };
    try {
      const u = new URL(req.url, `http://${req.headers.host}`);
      const base = `http://${req.headers.host}`;
      const iss = `${base}/auth/v1`;
      let raw = '';
      for await (const chunk of req) raw += chunk;
      let body = {};
      try { body = raw ? JSON.parse(raw) : {}; } catch { return send(400, { code: 'bad_json' }); }
      const ctx = { req, body, query: u.searchParams, iss, base };

      if (u.pathname.startsWith('/__mock/')) return send(...(await testHook(req.method, u, body)));

      const apikey = req.headers.apikey;
      state.calls.push({ method: req.method, path: u.pathname, apikey, bearer: !!req.headers.authorization });
      const isGoogleUi = u.pathname === '/auth/v1/authorize' || u.pathname === '/auth/v1/__mock/google/consent';
      if (!isGoogleUi && u.pathname !== '/auth/v1/.well-known/jwks.json' && apikey !== publishableKey) {
        return send(401, { message: 'Invalid API key' });
      }
      if (state.outage) return send(503, { message: 'mock outage' });

      const key = `${req.method} ${u.pathname}`;
      if (handlers[key]) return send(...(await handlers[key](ctx)));
      const fm = /^\/auth\/v1\/factors\/([^/]+)\/(challenge|verify)$/.exec(u.pathname);
      if (fm) return send(...(await factorRoute(req.method, [decodeURIComponent(fm[1]), fm[2]], ctx)));
      if (req.method === 'GET' && u.pathname === '/rest/v1/profiles') return send(...(await profiles(ctx)));
      return send(404, { code: 'not_found' });
    } catch {
      return send(500, { code: 'mock_error' });
    }
  });

  async function testHook(method, u, body) {
    if (method === 'GET' && u.pathname === '/__mock/outbox') {
      const to = u.searchParams.get('to');
      return [200, state.outbox.filter((m) => !to || m.to.toLowerCase() === to.toLowerCase())];
    }
    if (method === 'GET' && u.pathname === '/__mock/calls') return [200, state.calls];
    if (method === 'POST' && u.pathname === '/__mock/reset') { seed(state); return [200, { ok: true }]; }
    if (method === 'POST' && u.pathname === '/__mock/outage') { state.outage = !!body.on; return [200, { outage: state.outage }]; }
    if (method === 'POST' && u.pathname === '/__mock/role') {
      const user = findByEmail(body.email);
      if (!user || !['user', 'super_admin'].includes(body.role)) return [400, { ok: false }];
      user.role = body.role;
      return [200, { ok: true }];
    }
    return [404, { code: 'not_found' }];
  }

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
  const addr = server.address();
  const url = `http://${host === '::1' ? '[::1]' : host}:${addr.port}`;
  return {
    url,
    state,
    jwk,
    /** Sign arbitrary claims with the mock's key (tests only). */
    signToken: (claims) => sign(claims),
    close: () => new Promise((resolve) => { server.closeAllConnections?.(); server.close(() => resolve()); }),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.argv[2] ?? process.env.SUPABASE_MOCK_PORT ?? 54321);
  const m = await start({ port });
  console.log(`supabase-mock listening on ${m.url} (seeded: ${SEED_USERS.owner.email} super_admin with TOTP, ${SEED_USERS.user.email} user)`);
  const stop = () => m.close().then(() => process.exit(0));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
