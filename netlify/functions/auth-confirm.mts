// /api/auth/confirm (ADR 0003 §4, Vera N14). The email link lands here.
// GET: checks the link's shape and shows a small no-script page with a
// Continue button that POSTs the same values. It never uses the token, so a
// mail scanner can't burn it and a mailed link can't sign anyone in.
// POST (Origin checked): verifyOtp({ token_hash, type }), sets cookies, 303 to
// a fixed page per type. The request's `next` is never used.
import type { Config } from '@netlify/functions';
import { publicRoute } from './_lib/auth.ts';
import { CookieJar, checkOrigin, escapeHtml, html, redirect, setSessionCookies } from './_lib/http.ts';
import { createAuthClient, supabaseTarget } from './_lib/supabase.ts';

/** Fixed landing page per link type (no open redirect). */
const CONFIRM_LANDING = { email: '/', recovery: '/login.html#reset' } as const;
type LinkType = keyof typeof CONFIRM_LANDING;
const TOKEN_HASH = /^[A-Za-z0-9_-]{8,256}$/;

function parseConfirm(params: URLSearchParams): { type: LinkType; tokenHash: string } | null {
  const type = params.get('type');
  const tokenHash = params.get('token_hash');
  if (type !== 'email' && type !== 'recovery') return null;
  if (!tokenHash || !TOKEN_HASH.test(tokenHash)) return null;
  return { type, tokenHash };
}

const page = (title: string, inner: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${escapeHtml(title)}</title></head>
<body><main><h1>${escapeHtml(title)}</h1>${inner}</main></body></html>`;

// Wording placeholders until Jade's strings land (→ jade-vending-marketing).
const failure = () => html(page('This link has expired', `<p>This link has expired or was already used.</p>
<p><a href="/login.html">Back to log in</a></p>`), { status: 400 });

export default publicRoute(async (req, context) => {
  if (req.method === 'GET') {
    const link = parseConfirm(new URL(req.url).searchParams);
    if (!link) return failure();
    const title = link.type === 'email' ? 'Confirm your email' : 'Reset your password';
    return html(page(title, `<form method="post" action="/api/auth/confirm">
<input type="hidden" name="token_hash" value="${escapeHtml(link.tokenHash)}">
<input type="hidden" name="type" value="${escapeHtml(link.type)}">
<button type="submit">Continue</button></form>`));
  }

  const bad = checkOrigin(req);
  if (bad) return bad;
  const type = (req.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (type !== 'application/x-www-form-urlencoded') return failure();
  const text = await req.text();
  if (text.length > 2048) return failure();
  const link = parseConfirm(new URLSearchParams(text));
  if (!link) return failure();

  const jar = new CookieJar(req);
  const supabase = createAuthClient(supabaseTarget(context), jar);
  const { data, error } = await supabase.auth.verifyOtp({ token_hash: link.tokenHash, type: link.type });
  if (error || !data.session) return failure();
  setSessionCookies(jar, data.session);
  return redirect(CONFIRM_LANDING[link.type], 303, { cookies: jar.setCookies });
});

export const config: Config = {
  path: '/api/auth/confirm',
  method: ['GET', 'POST'],
  rateLimit: { windowSize: 60, windowLimit: 10, aggregateBy: ['ip', 'domain'], action: 'rate_limit' },
};
