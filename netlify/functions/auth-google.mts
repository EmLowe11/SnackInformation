// GET /api/auth/google (ADR 0003 §4). "Continue with Google" is a link here.
// Starts PKCE: the code verifier goes into the __Secure-sb-pkce cookie
// (HttpOnly, 10 minutes, Path=/api/auth), then 302 to Supabase's authorize URL.
// redirectTo is our callback on the origin the request came to; the Supabase
// redirect allow list (exact URLs in production) is the second wall.
import type { Config } from '@netlify/functions';
import { publicRoute } from './_lib/auth.ts';
import { CookieJar, redirect, redirectExternal } from './_lib/http.ts';
import { createAuthClient, requestOrigin, supabaseTarget } from './_lib/supabase.ts';

const GOOGLE_FAILED = '/login.html#google-failed';

export default publicRoute(async (req, context) => {
  const target = supabaseTarget(context);
  const jar = new CookieJar(req);
  const supabase = createAuthClient(target, jar, { pkce: true });
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: `${requestOrigin(req)}/api/auth/callback`, skipBrowserRedirect: true },
  });
  if (error || !data.url) return redirect(GOOGLE_FAILED);
  const url = new URL(data.url);
  if (url.origin !== new URL(target.base).origin) return redirect(GOOGLE_FAILED);
  return redirectExternal(url.href, { cookies: jar.setCookies });
});

export const config: Config = {
  path: '/api/auth/google',
  method: ['GET'],
  rateLimit: { windowSize: 60, windowLimit: 10, aggregateBy: ['ip', 'domain'], action: 'rate_limit' },
};
