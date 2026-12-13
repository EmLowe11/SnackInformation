// Auth config check (ADR 0003 §2, D7, Vera S7 and N25). Only the project URL
// and a PUBLISHABLE key may exist. A function that sees a Supabase secret key,
// a legacy privileged JWT key, or a variable named like one refuses to start.
// The error names the variable, never its value.
// Owner: Nora.

// Split so the secret scans (doc 07, client-key-check) don't match this file.
const SECRET_KEY_MARK = ['sb', 'secret', ''].join('_');
const PRIVILEGED_JWT_ROLE = ['service', 'role'].join('_');
const FORBIDDEN_NAME = /(SUPABASE|SB)_.*(SECRET|SERVICE|ADMIN)/i;
// A JWT-shaped run anywhere in a value: header.payload[.signature], base64url parts.
const JWT_SHAPED = /eyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]*)?/g;
const ORIGIN = /^https:\/\/[a-z0-9.-]+$/;
const LOOPBACK_ORIGIN = /^http:\/\/(127\.0\.0\.1|localhost):\d{1,5}$/;

/**
 * `netlify dev` on a developer machine: all three markers, which Netlify never
 * sets in a deployed function (same rule as upstream.ts). Only then may
 * SUPABASE_URL be an http loopback origin (the local mock).
 */
function isLocalDevEnv(env: EnvLike): boolean {
  return env.CONTEXT === 'dev' && env.NETLIFY_DEV === 'true' && env.NETLIFY_LOCAL === 'true';
}

export interface AuthEnv {
  /** Production Supabase origin (https, no trailing slash). */
  url: string;
  /** Publishable key (`sb_publishable_...`). */
  key: string;
}

export type EnvLike = Record<string, string | undefined>;

function base64UrlJson(part: string): unknown {
  try {
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

/** True if any JWT-shaped substring of `value` has a payload whose `role` is the privileged one. */
export function holdsPrivilegedJwt(value: string): boolean {
  for (const m of value.matchAll(JWT_SHAPED)) {
    const payload = base64UrlJson(m[0].split('.')[1] ?? '');
    if (payload && typeof payload === 'object' && (payload as { role?: unknown }).role === PRIVILEGED_JWT_ROLE) return true;
  }
  return false;
}

/** True if `value` contains a Supabase secret key anywhere (not only at the start). */
export function holdsSecretKey(value: string): boolean {
  return value.toLowerCase().includes(SECRET_KEY_MARK);
}

/**
 * Throws if any variable is NAMED like a Supabase secret/service/admin key, or
 * any VALUE (trimmed, searched whole) holds a secret key or a JWT-shaped
 * substring whose role is the privileged one (N25). Runs at module load in
 * every function (`guarded` and `publicRoute`), so the function refuses to start.
 */
export function assertNoSupabaseSecrets(env: EnvLike = process.env): void {
  for (const [name, raw] of Object.entries(env)) {
    if (FORBIDDEN_NAME.test(name)) throw new Error(`remove ${name}: no Supabase secret key is allowed`);
    if (typeof raw !== 'string') continue;
    const value = raw.trim();
    if (holdsSecretKey(value)) throw new Error(`remove ${name}: it holds a Supabase secret key`);
    if (holdsPrivilegedJwt(value)) throw new Error(`remove ${name}: it holds a legacy privileged Supabase key`);
  }
}

/**
 * Check the whole environment and return the Supabase config. Throws on
 * anything but URL + publishable key. The guard calls it on every request.
 */
export function readAuthEnv(env: EnvLike = process.env): AuthEnv {
  assertNoSupabaseSecrets(env);
  const url = env.SUPABASE_URL?.trim();
  const key = env.SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url || !(ORIGIN.test(url) || (isLocalDevEnv(env) && LOOPBACK_ORIGIN.test(url)))) {
    throw new Error('SUPABASE_URL must be an https origin (https://<ref>.supabase.co or a custom domain)');
  }
  if (!key || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) throw new Error('SUPABASE_PUBLISHABLE_KEY must be a publishable key (sb_publishable_...)');
  return { url, key };
}
