// Supabase access for Netlify Functions (ADR 0003 §2-§4): only the project URL
// and the PUBLISHABLE key, always as the signed-in user when a user is involved.
// - createAuthClient: per-request supabase-js client, PKCE flow, the code
//   verifier kept in an HttpOnly cookie (the official custom-storage hook).
//   Sessions are never kept by supabase-js: routes put them in cookies.
// - authRequest: small direct calls to /auth/v1 with the user's own token
//   (logout, update password, MFA, live user), each with a 5 s timeout.
// Owner: Nora.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { readAuthEnv, type EnvLike } from './env.ts';
import { upstreamBase, type DeployContextLike } from './upstream.ts';
import { COOKIES, type CookieJar } from './http.ts';

export const SUPABASE_TIMEOUT_MS = 5000;

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface SupabaseTarget {
  /** Origin to call: the production URL, or a loopback mock in `dev` only (upstream.ts). */
  base: string;
  /** Publishable key. */
  key: string;
}

/**
 * The Supabase origin and publishable key for this request. Throws if the
 * config holds anything but URL + publishable key (env.ts).
 */
export function supabaseTarget(context: DeployContextLike | undefined | null, env: EnvLike = process.env): SupabaseTarget {
  const cfg = readAuthEnv(env);
  return { base: upstreamBase('supabase', context, env), key: cfg.key };
}

const STORAGE_KEY = 'sb-auth';
// supabase-js 2.120 also writes per-flow slot keys and an index; only this
// fixed key is read back when the callback has no flow id (our case).
const VERIFIER_KEY = `${STORAGE_KEY}-code-verifier`;

function withTimeout(fetchImpl: FetchLike): FetchLike {
  return (input, init = {}) => fetchImpl(input, { ...init, signal: init.signal ?? AbortSignal.timeout(SUPABASE_TIMEOUT_MS) });
}

/**
 * Per-request supabase-js client. With `pkce: true` the code verifier goes into
 * the `__Secure-sb-pkce` cookie (Google start) and is read back from it
 * (callback). Otherwise nothing leaves the request.
 */
export function createAuthClient(target: SupabaseTarget, jar: CookieJar, opts: { pkce?: boolean; fetchImpl?: FetchLike } = {}): SupabaseClient {
  const memory = new Map<string, string>();
  const storage = {
    getItem: (k: string): string | null => {
      if (k === VERIFIER_KEY && opts.pkce) return jar.get(COOKIES.pkce.name);
      return memory.get(k) ?? null;
    },
    setItem: (k: string, v: string): void => {
      if (k === VERIFIER_KEY && opts.pkce) {
        jar.set({ ...COOKIES.pkce, value: v, maxAge: 600 });
        return;
      }
      memory.set(k, v);
    },
    removeItem: (k: string): void => {
      if (k === VERIFIER_KEY && opts.pkce) {
        jar.delete(COOKIES.pkce.name, COOKIES.pkce.path, COOKIES.pkce.sameSite);
        return;
      }
      memory.delete(k);
    },
  };
  return createClient(target.base, target.key, {
    auth: {
      flowType: 'pkce',
      storage,
      storageKey: STORAGE_KEY,
      persistSession: true,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: { fetch: withTimeout(opts.fetchImpl ?? fetch) as typeof fetch },
  });
}

export interface AuthResult {
  /** HTTP status, or 0 when Supabase couldn't be reached (network error or timeout). */
  status: number;
  data: unknown;
}

/** Direct call to `${base}/auth/v1${path}` with the publishable key and, if given, the user's token. */
export async function authRequest(
  target: SupabaseTarget,
  path: string,
  opts: { method?: string; token?: string; body?: unknown; fetchImpl?: FetchLike } = {},
): Promise<AuthResult> {
  const headers: Record<string, string> = { apikey: target.key, accept: 'application/json' };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  let res: Response;
  try {
    res = await (opts.fetchImpl ?? fetch)(`${target.base}/auth/v1${path}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: AbortSignal.timeout(SUPABASE_TIMEOUT_MS),
      redirect: 'manual',
    });
  } catch {
    return { status: 0, data: null };
  }
  let data: unknown = null;
  try {
    const text = await res.text();
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  return { status: res.status, data };
}

/** A session as Supabase returns it from /token and /verify. */
export interface SessionLike {
  access_token: string;
  refresh_token: string;
  expires_in?: number;
  user?: { id?: string; factors?: unknown };
}

export function asSession(data: unknown): SessionLike | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  if (typeof d.access_token !== 'string' || typeof d.refresh_token !== 'string' || !d.access_token || !d.refresh_token) return null;
  return {
    access_token: d.access_token,
    refresh_token: d.refresh_token,
    expires_in: typeof d.expires_in === 'number' ? d.expires_in : undefined,
    user: d.user && typeof d.user === 'object' ? (d.user as SessionLike['user']) : undefined,
  };
}

export interface Factor {
  id: string;
  factor_type: string;
  status: string;
}

/** Factors listed on a live /auth/v1/user answer. */
export function factorsOf(user: unknown): Factor[] {
  const list = user && typeof user === 'object' ? (user as { factors?: unknown }).factors : null;
  if (!Array.isArray(list)) return [];
  return list.filter((f): f is Factor => !!f && typeof f === 'object'
    && typeof (f as Factor).id === 'string' && typeof (f as Factor).factor_type === 'string' && typeof (f as Factor).status === 'string');
}

export const verifiedTotp = (user: unknown): Factor[] => factorsOf(user).filter((f) => f.factor_type === 'totp' && f.status === 'verified');
