// POST /api/auth/login { email, password } (ADR 0003 §4). Public.
// Sets the HttpOnly session cookies. One generic error for every failure,
// including an unconfirmed email. Tokens never appear in the body.
import type { Config } from '@netlify/functions';
import { publicRoute } from './_lib/auth.ts';
import { CookieJar, checkOrigin, json, problem, readJson, setSessionCookies } from './_lib/http.ts';
import { createAuthClient, errorStatus, supabaseTarget, verifiedTotp } from './_lib/supabase.ts';

export default publicRoute(async (req, context) => {
  const bad = checkOrigin(req);
  if (bad) return bad;
  const body = await readJson(req, 4 * 1024);
  if (body instanceof Response) return body;
  const { email, password } = body.data;
  if (typeof email !== 'string' || typeof password !== 'string' || !email || !password || email.length > 254 || password.length > 256) {
    return problem(400, 'login_failed');
  }

  const jar = new CookieJar(req);
  const supabase = createAuthClient(supabaseTarget(context), jar);
  const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error || !data.session) {
    const status = errorStatus(error);
    if (status === 429) return problem(429, 'rate_limited');
    if (status === 0 || status >= 500) return problem(503, 'auth_unavailable');
    return problem(400, 'login_failed');
  }
  setSessionCookies(jar, data.session);
  // A verified authenticator means the next step is the code prompt (aal2).
  const mfa = verifiedTotp(data.session.user).length > 0 ? 'required' : 'none';
  return json({ ok: true, mfa }, { cookies: jar.setCookies });
});

export const config: Config = {
  path: '/api/auth/login',
  method: ['POST'],
  rateLimit: { windowSize: 60, windowLimit: 5, aggregateBy: ['ip', 'domain'], action: 'rate_limit' },
};
