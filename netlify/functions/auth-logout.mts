// POST /api/auth/logout[?everywhere=1] (ADR 0003 §4). Clears both cookies and
// revokes the refresh token: scope 'local' (this device) by default, 'global'
// with ?everywhere=1. Works with an expired access token too (it refreshes
// once to revoke), so it is a public route with its own Origin check.
import type { Config } from '@netlify/functions';
import { publicRoute } from './_lib/auth.ts';
import { COOKIES, CookieJar, checkOrigin, clearSessionCookies, json, readCookie } from './_lib/http.ts';
import { asSession, authRequest, supabaseTarget } from './_lib/supabase.ts';

export default publicRoute(async (req, context) => {
  const bad = checkOrigin(req);
  if (bad) return bad;
  const scope = new URL(req.url).searchParams.get('everywhere') === '1' ? 'global' : 'local';
  const target = supabaseTarget(context);
  let access = readCookie(req, COOKIES.access.name);
  const refresh = readCookie(req, COOKIES.refresh.name);

  let revoked = false;
  if (access) {
    const r = await authRequest(target, `/logout?scope=${scope}`, { method: 'POST', token: access });
    revoked = r.status === 204 || r.status === 200;
    if (r.status === 401 || r.status === 403) access = null;
  }
  if (!revoked && refresh) {
    const r = await authRequest(target, '/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: refresh } });
    const s = r.status === 200 ? asSession(r.data) : null;
    if (s) {
      const out = await authRequest(target, `/logout?scope=${scope}`, { method: 'POST', token: s.access_token });
      revoked = out.status === 204 || out.status === 200;
    }
  }
  const jar = new CookieJar(req);
  clearSessionCookies(jar);
  return json({ ok: true, revoked }, { cookies: jar.setCookies });
});

export const config: Config = {
  path: '/api/auth/logout',
  method: ['POST'],
  rateLimit: { windowSize: 60, windowLimit: 10, aggregateBy: ['ip', 'domain'], action: 'rate_limit' },
};
