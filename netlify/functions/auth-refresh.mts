// POST /api/auth/refresh (ADR 0003 §4). New cookies from the refresh cookie.
// Expired, revoked or reused refresh token -> 401 and both cookies cleared.
// Supabase down -> 503 and the cookies stay.
import type { Config } from '@netlify/functions';
import { publicRoute } from './_lib/auth.ts';
import { COOKIES, CookieJar, checkOrigin, clearSessionCookies, json, problem, readCookie, setSessionCookies } from './_lib/http.ts';
import { asSession, authRequest, supabaseTarget } from './_lib/supabase.ts';

export default publicRoute(async (req, context) => {
  const bad = checkOrigin(req);
  if (bad) return bad;
  const jar = new CookieJar(req);
  const refresh = readCookie(req, COOKIES.refresh.name);
  if (!refresh) {
    clearSessionCookies(jar);
    return problem(401, 'not_signed_in', { cookies: jar.setCookies });
  }
  const r = await authRequest(supabaseTarget(context), '/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: refresh } });
  const session = r.status === 200 ? asSession(r.data) : null;
  if (session) {
    setSessionCookies(jar, session);
    return json({ ok: true }, { cookies: jar.setCookies });
  }
  if (r.status === 429) return problem(429, 'rate_limited');
  if (r.status === 0 || r.status >= 500 || r.status === 200) return problem(503, 'auth_unavailable');
  clearSessionCookies(jar);
  return problem(401, 'not_signed_in', { cookies: jar.setCookies });
});

export const config: Config = {
  path: '/api/auth/refresh',
  method: ['POST'],
  rateLimit: { windowSize: 60, windowLimit: 30, aggregateBy: ['ip', 'domain'], action: 'rate_limit' },
};
