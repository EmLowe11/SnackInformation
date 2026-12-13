// GET /api/auth/callback?code=... (ADR 0003 §4). The only GET that signs in:
// the PKCE verifier cookie set by /api/auth/google is the proof, so a code
// mailed or linked by someone else can't be exchanged in this browser.
// Success -> 302 /, anything else (cancel, no verifier, bad code) -> 302 to
// the log-in page. The verifier cookie is cleared either way.
import type { Config } from '@netlify/functions';
import { publicRoute } from './_lib/auth.ts';
import { COOKIES, CookieJar, redirect, setSessionCookies } from './_lib/http.ts';
import { createAuthClient, supabaseTarget } from './_lib/supabase.ts';

const GOOGLE_FAILED = '/login.html#google-failed';
const CODE = /^[A-Za-z0-9_-]{8,256}$/;

export default publicRoute(async (req, context) => {
  const jar = new CookieJar(req);
  const code = new URL(req.url).searchParams.get('code');
  const fail = () => {
    jar.delete(COOKIES.pkce.name, COOKIES.pkce.path, COOKIES.pkce.sameSite);
    return redirect(GOOGLE_FAILED, 302, { cookies: jar.setCookies });
  };
  if (!code || !CODE.test(code) || !jar.get(COOKIES.pkce.name)) return fail();

  const supabase = createAuthClient(supabaseTarget(context), jar, { pkce: true });
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.session) return fail();
  setSessionCookies(jar, data.session);
  jar.delete(COOKIES.pkce.name, COOKIES.pkce.path, COOKIES.pkce.sameSite);
  return redirect('/', 302, { cookies: jar.setCookies });
});

export const config: Config = {
  path: '/api/auth/callback',
  method: ['GET'],
  rateLimit: { windowSize: 60, windowLimit: 10, aggregateBy: ['ip', 'domain'], action: 'rate_limit' },
};
