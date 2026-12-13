// Base URLs for the outside services (Supabase, Anthropic, GitHub, Open Food Facts).
//
// Production code paths are unchanged: the real hosts. A local mock may replace a
// base URL ONLY when the deploy context is "dev" AND the override host is a
// loopback address. In every other context an override variable is ignored, so
// a stray variable in the Netlify UI can never redirect a production call.
// (docs/10-build-plan.md section 0; ASSUMPTION: dev detection below.)
//
// Dev detection: the contract says `context.deploy.context === 'dev'`. Spike
// result (2026-12-13, netlify-cli 27.29.0, `netlify dev --offline`): there the
// runtime gives `context.deploy.context === ""` while `CONTEXT=dev`,
// `NETLIFY_DEV=true` and `NETLIFY_LOCAL=true` are set. So "dev" is either the
// string 'dev', or an empty context together with all three env values. Netlify
// itself never sets NETLIFY_DEV in a deployed function.

export type UpstreamService = "supabase" | "anthropic" | "github" | "off";

/** Minimal shape of the Netlify `Context` this module reads. */
export interface DeployContextLike {
  deploy?: { context?: string | null } | null;
}

export class UpstreamError extends Error {
  readonly status = 503;
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "UpstreamError";
    this.code = code;
  }
}

const DEFAULTS: Record<Exclude<UpstreamService, "supabase">, string> = {
  anthropic: "https://api.anthropic.com",
  github: "https://api.github.com",
  off: "https://world.openfoodfacts.org",
};

const OVERRIDE_VAR: Record<UpstreamService, string> = {
  supabase: "DEV_UPSTREAM_SUPABASE_URL",
  anthropic: "DEV_UPSTREAM_ANTHROPIC_URL",
  github: "DEV_UPSTREAM_GITHUB_URL",
  off: "DEV_UPSTREAM_OFF_URL",
};

type Env = Record<string, string | undefined>;

/** The deploy context string, or null if the context is missing. Shared with blobs.ts. */
export function deployContextName(context: DeployContextLike | undefined | null, env: Env = process.env): string | null {
  const raw = context?.deploy?.context;
  if (typeof raw !== "string") return null;
  if (raw === "") {
    // `netlify dev` reports an empty context; accept it only with all three local markers.
    return env.CONTEXT === "dev" && env.NETLIFY_DEV === "true" && env.NETLIFY_LOCAL === "true" ? "dev" : null;
  }
  return raw;
}

export function isDevContext(context: DeployContextLike | undefined | null, env: Env = process.env): boolean {
  return deployContextName(context, env) === "dev";
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function normalize(url: string): string {
  return url.replace(/\/+$/, "");
}

function loopbackOrThrow(raw: string, varName: string): string {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new UpstreamError("bad_override", `${varName} is not a valid URL`);
  }
  if ((u.protocol !== "http:" && u.protocol !== "https:") || !LOOPBACK_HOSTS.has(u.hostname) || u.username || u.password) {
    throw new UpstreamError("override_not_loopback", `${varName} must be a loopback http(s) URL`);
  }
  return normalize(u.origin + u.pathname);
}

export function upstreamBase(service: UpstreamService, context: DeployContextLike | undefined | null, env: Env = process.env): string {
  if (!(service in OVERRIDE_VAR)) throw new UpstreamError("unknown_service", "unknown upstream service");

  if (isDevContext(context, env)) {
    const varName = OVERRIDE_VAR[service];
    const override = env[varName]?.trim();
    if (override) return loopbackOrThrow(override, varName);
  }

  if (service === "supabase") {
    const url = env.SUPABASE_URL?.trim();
    if (!url) throw new UpstreamError("supabase_not_configured", "SUPABASE_URL is not set");
    return normalize(url);
  }
  return DEFAULTS[service];
}
