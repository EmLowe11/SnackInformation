// Log in through the real /api/auth/* routes (backed by the Supabase mock) and talk to /api/*
// with the browser context's cookie jar, as the page would.
//
// ASSUMPTION (Quinn, Wave 1; Nora confirms in her W1 report). Request shapes:
//   POST /api/auth/login        { email, password }  -> sets __Host-sb-access + __Secure-sb-refresh
//   POST /api/auth/mfa/verify   { code }             -> upgrades the session to aal2
//   GET  /api/me                -> { id, role, aal }  (401 when signed out)
//   POST /api/auth/logout       {}                   -> clears both cookies
// Every state-changing call carries a same-site Origin header (CSRF check, doc 07).
import type { BrowserContext } from '@playwright/test';
import { msToNextStep, totpCode } from './totp.ts';
import { seededUsers } from './users.ts';

export type Who = 'owner' | 'user';
export type Me = { id: string; role: string; aal: string };

export type ApiResult<T = unknown> = {
  status: number;
  ok: boolean;
  headers: Record<string, string>;
  data: T;
  text: string;
};

const originOf = (baseURL: string) => new URL(baseURL).origin;

/** Call an /api route with the context's cookies. Sends a same-site Origin on non-GET calls. */
export async function apiAs<T = unknown>(
  context: BrowserContext,
  baseURL: string,
  path: string,
  init: { method?: string; body?: unknown; headers?: Record<string, string>; origin?: string | null } = {},
): Promise<ApiResult<T>> {
  const method = init.method ?? 'GET';
  const headers: Record<string, string> = { ...init.headers };
  if (method !== 'GET' && method !== 'HEAD' && init.origin !== null) {
    headers.origin = init.origin ?? originOf(baseURL);
  }
  const res = await context.request.fetch(new URL(path, baseURL).href, {
    method,
    headers,
    ...(init.body === undefined ? {} : { data: init.body }),
    failOnStatusCode: false,
    maxRedirects: 0,
  });
  const text = await res.text();
  let data: unknown = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // leave as text
  }
  return { status: res.status(), ok: res.ok(), headers: res.headers(), data: data as T, text };
}

export async function whoAmI(context: BrowserContext, baseURL: string): Promise<ApiResult<Me>> {
  return apiAs<Me>(context, baseURL, '/api/me');
}

/**
 * Sign the context in. The owner also passes the authenticator step (aal2), because every
 * super_admin route needs it (Q24). Pass `mfa: false` to stay at aal1, for step-up tests.
 */
export async function login(
  context: BrowserContext,
  baseURL: string,
  who: Who,
  opts: { mfa?: boolean } = {},
): Promise<Me> {
  const users = await seededUsers();
  const creds = users[who];
  const res = await apiAs(context, baseURL, '/api/auth/login', {
    method: 'POST',
    body: { email: creds.email, password: creds.password },
  });
  if (!res.ok) throw new Error(`login as ${who} failed: HTTP ${res.status}`);

  if (who === 'owner' && opts.mfa !== false) {
    const secret = users.owner.totpSecret;
    let verified = await apiAs(context, baseURL, '/api/auth/mfa/verify', {
      method: 'POST',
      body: { code: totpCode(secret) },
    });
    if (!verified.ok && verified.status < 500) {
      // A code can be refused when the same step was already used (replay guard). Wait for the next one.
      await new Promise((r) => setTimeout(r, msToNextStep() + 250));
      verified = await apiAs(context, baseURL, '/api/auth/mfa/verify', {
        method: 'POST',
        body: { code: totpCode(secret) },
      });
    }
    if (!verified.ok) throw new Error(`authenticator step for owner failed: HTTP ${verified.status}`);
  }

  const me = await whoAmI(context, baseURL);
  if (!me.ok) throw new Error(`/api/me after login as ${who}: HTTP ${me.status}`);
  return me.data;
}

export async function logout(context: BrowserContext, baseURL: string): Promise<void> {
  await apiAs(context, baseURL, '/api/auth/logout', { method: 'POST', body: {} });
}
