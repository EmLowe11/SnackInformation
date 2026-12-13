// supabase-js setup for Snack Deal Finder (ADR 0003): only the project URL and
// the PUBLISHABLE key. Used inside Netlify Functions, one client per request,
// PKCE flow. The browser never holds Supabase tokens: the functions put them in
// HttpOnly cookies. Checked by client-key-check.mjs.
import { need } from './_deps.mjs';

const { createClient } = need('@supabase/supabase-js');

export function publicConfig(env) {
  const url = env.SUPABASE_URL, key = env.SUPABASE_PUBLISHABLE_KEY;
  if (!/^https:\/\/[a-z0-9.-]+$/.test(url ?? '')) throw new Error('SUPABASE_URL must be an https origin');
  if (!(key ?? '').startsWith('sb_publishable_')) throw new Error('only a publishable key (sb_publishable_...) is allowed');
  return { url, key };
}

// Cookie names. __Host- needs Secure + Path=/ + no Domain.
export const COOKIES = {
  access: '__Host-sb-access',                                    // read by every /api function
  refresh: { name: '__Secure-sb-refresh', path: '/api/auth' },    // sent only to auth routes
  pkce: { name: '__Secure-sb-pkce', path: '/api/auth' },          // OAuth / email-link code verifier
};

/**
 * cookies: { get(name), set({ name, value, ...attrs }), delete({ name, path }) }
 * (the same shape as Netlify's context.cookies).
 */
export function createAuthClient(env, cookies, fetchImpl) {
  const { url, key } = publicConfig(env);
  // supabase-js keeps the PKCE verifier in "storage"; we keep only that part,
  // in a short-lived cookie. Sessions are written by issueSessionCookies().
  const memory = new Map();
  const storage = {
    getItem: (k) => (k.endsWith('-code-verifier') ? cookies.get(COOKIES.pkce.name) ?? null : memory.get(k) ?? null),
    setItem: (k, v) => {
      if (k.endsWith('-code-verifier')) {
        cookies.set({ name: COOKIES.pkce.name, value: v, path: COOKIES.pkce.path, httpOnly: true, secure: true, sameSite: 'Lax', maxAge: 600 });
      } else memory.set(k, v);
    },
    removeItem: (k) => (k.endsWith('-code-verifier') ? cookies.delete({ name: COOKIES.pkce.name, path: COOKIES.pkce.path }) : memory.delete(k)),
  };
  return createClient(url, key, {
    auth: { flowType: 'pkce', storage, storageKey: 'sb-auth', persistSession: true, autoRefreshToken: false, detectSessionInUrl: false },
    ...(fetchImpl ? { global: { fetch: fetchImpl } } : {}),
  });
}

/** After sign-in, code exchange or refresh: tokens go into HttpOnly cookies only. */
export function issueSessionCookies(session, cookies) {
  cookies.set({ name: COOKIES.access, value: session.access_token, path: '/', httpOnly: true, secure: true, sameSite: 'Lax', maxAge: session.expires_in });
  cookies.set({ name: COOKIES.refresh.name, value: session.refresh_token, path: COOKIES.refresh.path, httpOnly: true, secure: true, sameSite: 'Strict', maxAge: 60 * 60 * 24 * 30 });
}

export function clearSessionCookies(cookies) {
  cookies.delete({ name: COOKIES.access, path: '/' });
  cookies.delete({ name: COOKIES.refresh.name, path: COOKIES.refresh.path });
}

// /api/auth/confirm: only the two link types we send, and a fixed landing page
// per type. The request's own `next` is never used (no open redirect).
// ASSUMPTION: token hashes are URL-safe text; Supabase checks the value itself.
const CONFIRM_NEXT = { email: '/', recovery: '/reset-password' };
export function parseConfirmLink(url) {
  const u = new URL(url);
  const type = u.searchParams.get('type');
  const tokenHash = u.searchParams.get('token_hash');
  if (!Object.hasOwn(CONFIRM_NEXT, type)) return null;
  if (!tokenHash || !/^[A-Za-z0-9_-]{8,256}$/.test(tokenHash)) return null;
  return { type, token_hash: tokenHash, next: CONFIRM_NEXT[type] };
}

/**
 * Sign-up and forgot password: answer no sooner than `minMs`, whatever happened,
 * so response time doesn't reveal whether an account exists. Never throws; the
 * route always answers "Check your email".
 */
export async function answerNoSoonerThan(minMs, work) {
  const floor = new Promise((r) => setTimeout(r, minMs));
  let outcome;
  try { outcome = { ok: true, value: await work() }; } catch { outcome = { ok: false }; }
  await floor;
  return outcome;
}
