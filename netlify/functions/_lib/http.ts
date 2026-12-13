// Shared response, request and cookie helpers for every Netlify Function.
// Netlify's _headers and [[headers]] rules don't reach function responses, so
// every response built here carries nosniff and COOP itself (Vera N17, N26).
// Owner: Nora (docs/10-build-plan.md §1).

/** Auth-specific error codes not (yet) in types.ts ERROR_CODES (→ Iris). */
export type AuthErrorCode = 'login_failed' | 'code_invalid' | 'already_enrolled';

/** Headers on every function response, errors included. */
export function securityHeaders(): Record<string, string> {
  return {
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Opener-Policy': 'same-origin',
  };
}

/** Data routes the service worker may keep for offline use (N28). */
export function dataHeaders(): Record<string, string> {
  return {
    'Cache-Control': 'private, no-cache',
    'Netlify-CDN-Cache-Control': 'no-store',
  };
}

/** Auth and `me` responses: never stored anywhere. */
export function noStoreHeaders(): Record<string, string> {
  return { 'Cache-Control': 'no-store' };
}

export interface JsonInit {
  status?: number;
  /** Extra headers. A `Cache-Control` here replaces the `no-store` default. */
  headers?: Record<string, string>;
  /** Serialized Set-Cookie values (see `serializeCookie` and `CookieJar`). */
  cookies?: readonly string[];
}

function build(body: BodyInit | null, contentType: string | null, init: JsonInit = {}): Response {
  const headers = new Headers({ ...securityHeaders(), ...noStoreHeaders() });
  if (contentType) headers.set('Content-Type', contentType);
  for (const [k, v] of Object.entries(init.headers ?? {})) headers.set(k, v);
  for (const c of init.cookies ?? []) headers.append('Set-Cookie', c);
  return new Response(body, { status: init.status ?? 200, headers });
}

/** JSON response. Default `Cache-Control: no-store`; pass `dataHeaders()` for cacheable data. */
export function json(data: unknown, init: JsonInit = {}): Response {
  return build(JSON.stringify(data), 'application/json; charset=utf-8', init);
}

/** Error response `{ error: code }`. Never a stack trace, never an upstream body. */
export function problem(status: number, code: string, init: Omit<JsonInit, 'status'> & { field?: string } = {}): Response {
  const body: Record<string, string> = { error: code };
  if (init.field) body.field = init.field;
  return build(JSON.stringify(body), 'application/json; charset=utf-8', { ...init, status });
}

/** Empty response (204 by default) with the security headers. */
export function empty(status = 204, init: Omit<JsonInit, 'status'> = {}): Response {
  return build(null, null, { ...init, status });
}

/** Redirect to a fixed relative path (never a URL taken from the request). */
export function redirect(location: string, status = 302, init: Omit<JsonInit, 'status'> = {}): Response {
  if (!location.startsWith('/') || location.startsWith('//') || location.includes('\\')) {
    throw new Error('redirect target must be a fixed relative path');
  }
  return build(null, null, { ...init, status, headers: { ...init.headers, Location: location } });
}

/** Redirect to an absolute URL the server built itself (Supabase authorize URL). */
export function redirectExternal(url: string, init: Omit<JsonInit, 'status'> = {}): Response {
  const u = new URL(url);
  if (u.protocol !== 'https:' && !isLoopback(u.hostname)) throw new Error('external redirect must be https');
  return build(null, null, { ...init, status: 302, headers: { ...init.headers, Location: u.href } });
}

/** Small HTML page (confirm interstitial, error page). Own CSP: no script, no style. */
export function html(body: string, init: JsonInit = {}): Response {
  return build(body, 'text/html; charset=utf-8', {
    ...init,
    headers: {
      'Content-Security-Policy': "default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      'Referrer-Policy': 'no-referrer',
      ...init.headers,
    },
  });
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
}

export function isLoopback(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname === '::1';
}

// ---------------------------------------------------------------------------
// Request checks
// ---------------------------------------------------------------------------

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * CSRF check for state-changing requests (OWASP: Sec-Fetch-Site first, Origin
 * as the fallback). Returns null when fine, or a 403 `bad_origin` Response.
 * The allowed origin is the request's own origin: a cross-site page can't make
 * the victim's browser send another Host. `APP_ORIGIN`, when set, is also allowed.
 */
export function checkOrigin(req: Request, env: Record<string, string | undefined> = process.env): Response | null {
  if (!UNSAFE.has(req.method.toUpperCase())) return null;
  const site = req.headers.get('sec-fetch-site');
  if (site) {
    if (site === 'same-origin') return null;
    if (site === 'same-site' || site === 'cross-site' || site === 'none') return problem(403, 'bad_origin');
    // unknown future value: fall through to the Origin check
  }
  const origin = req.headers.get('origin');
  if (!origin || origin === 'null') return problem(403, 'bad_origin');
  const allowed = new Set([new URL(req.url).origin]);
  const app = env.APP_ORIGIN?.trim();
  if (app) {
    try { allowed.add(new URL(app).origin); } catch { /* ignore a bad APP_ORIGIN here */ }
  }
  return allowed.has(origin) ? null : problem(403, 'bad_origin');
}

/**
 * Read a JSON object body of at most `maxBytes`. Returns `{ data }` or an
 * error Response (415 not JSON, 413 too large, 400 malformed or not an object).
 */
export async function readJson(req: Request, maxBytes = 16 * 1024): Promise<{ data: Record<string, unknown> } | Response> {
  const type = (req.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (type !== 'application/json') return problem(415, 'bad_request');
  const declared = Number(req.headers.get('content-length') ?? '0');
  if (declared > maxBytes) return problem(413, 'payload_too_large');
  if (!req.body) return problem(400, 'bad_request');
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => {});
        return problem(413, 'payload_too_large');
      }
      chunks.push(value);
    }
  } catch {
    return problem(400, 'bad_request');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(concat(chunks, size)));
  } catch {
    return problem(400, 'bad_request');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return problem(400, 'bad_request');
  return { data: parsed as Record<string, unknown> };
}

function concat(chunks: Uint8Array[], size: number): Uint8Array {
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.byteLength; }
  return out;
}

// ---------------------------------------------------------------------------
// Cookies (tokens live only in HttpOnly cookies, ADR 0003 §3)
// ---------------------------------------------------------------------------

export const COOKIES = {
  /** Access token. Read by every /api function. */
  access: { name: '__Host-sb-access', path: '/', sameSite: 'Lax' },
  /** Refresh token. Sent only to /api/auth/*. */
  refresh: { name: '__Secure-sb-refresh', path: '/api/auth', sameSite: 'Strict' },
  /** PKCE code verifier (Google sign-in), 10 minutes. */
  pkce: { name: '__Secure-sb-pkce', path: '/api/auth', sameSite: 'Lax' },
} as const;

/** 30 days (ADR 0003 §3, ASSUMPTION). Supabase decides whether the token is still valid. */
export const REFRESH_MAX_AGE_S = 60 * 60 * 24 * 30;

export interface CookieOptions {
  name: string;
  value: string;
  path: string;
  sameSite: 'Lax' | 'Strict';
  maxAge: number;
  httpOnly?: boolean;
}

const COOKIE_NAME = /^[A-Za-z0-9_-]+$|^__(Host|Secure)-[A-Za-z0-9_-]+$/;

/** Serialize one Set-Cookie value. Always Secure and HttpOnly unless told otherwise; never a Domain. */
export function serializeCookie(o: CookieOptions): string {
  if (!COOKIE_NAME.test(o.name)) throw new Error('bad cookie name');
  if (!o.path.startsWith('/') || /[;\s]/.test(o.path)) throw new Error('bad cookie path');
  if (o.name.startsWith('__Host-') && o.path !== '/') throw new Error('__Host- cookies need Path=/');
  const parts = [`${o.name}=${encodeURIComponent(o.value)}`, `Path=${o.path}`, `Max-Age=${Math.max(0, Math.floor(o.maxAge))}`, 'Secure'];
  if (o.httpOnly !== false) parts.push('HttpOnly');
  parts.push(`SameSite=${o.sameSite}`);
  return parts.join('; ');
}

/** A Set-Cookie value that deletes the cookie. */
export function clearCookie(name: string, path: string, sameSite: 'Lax' | 'Strict' = 'Lax'): string {
  return serializeCookie({ name, value: '', path, sameSite, maxAge: 0 });
}

/** All cookies sent with the request (first value wins for a repeated name). */
export function parseCookies(req: Request): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of (req.headers.get('cookie') ?? '').split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    const name = part.slice(0, eq).trim();
    if (!name || out.has(name)) continue;
    let value = part.slice(eq + 1).trim();
    if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) value = value.slice(1, -1);
    try { value = decodeURIComponent(value); } catch { /* keep the raw value */ }
    out.set(name, value);
  }
  return out;
}

export function readCookie(req: Request, name: string): string | null {
  const v = parseCookies(req).get(name);
  return v ? v : null;
}

/**
 * Request-scoped cookie jar: reads what the browser sent, collects Set-Cookie
 * values for the response. Same shape as the jar supabase-js storage needs.
 */
export class CookieJar {
  readonly #incoming: Map<string, string>;
  readonly #outgoing = new Map<string, string>();
  readonly #current = new Map<string, string | null>();

  constructor(req: Request) {
    this.#incoming = parseCookies(req);
  }

  get(name: string): string | null {
    if (this.#current.has(name)) return this.#current.get(name) ?? null;
    return this.#incoming.get(name) ?? null;
  }

  set(o: CookieOptions): void {
    this.#current.set(o.name, o.value);
    this.#outgoing.set(`${o.name};${o.path}`, serializeCookie(o));
  }

  delete(name: string, path: string, sameSite: 'Lax' | 'Strict' = 'Lax'): void {
    this.#current.set(name, null);
    this.#outgoing.set(`${name};${path}`, clearCookie(name, path, sameSite));
  }

  /** Set-Cookie values to send. */
  get setCookies(): string[] {
    return [...this.#outgoing.values()];
  }
}

/** Put the session tokens into the two HttpOnly cookies (never in a body, URL or log). */
export function setSessionCookies(jar: CookieJar, session: { access_token: string; refresh_token: string; expires_in?: number }): void {
  const accessAge = Number.isInteger(session.expires_in) && (session.expires_in ?? 0) > 0 ? session.expires_in! : 3600;
  jar.set({ ...COOKIES.access, value: session.access_token, maxAge: accessAge });
  jar.set({ ...COOKIES.refresh, value: session.refresh_token, maxAge: REFRESH_MAX_AGE_S });
}

/** Log out: clear both session cookies (and a stale PKCE verifier). */
export function clearSessionCookies(jar: CookieJar): void {
  jar.delete(COOKIES.access.name, COOKIES.access.path, COOKIES.access.sameSite);
  jar.delete(COOKIES.refresh.name, COOKIES.refresh.path, COOKIES.refresh.sameSite);
}

/** Copy a handler's response and append Set-Cookie values (handler responses may have immutable headers). */
export function withCookies(res: Response, cookies: readonly string[]): Response {
  if (cookies.length === 0) return res;
  const headers = new Headers(res.headers);
  for (const c of cookies) headers.append('Set-Cookie', c);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}
