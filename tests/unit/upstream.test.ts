import { describe, expect, it } from "vitest";
import { isDevContext, upstreamBase, UpstreamError } from "../../netlify/functions/_lib/upstream.ts";

const ctx = (context: string | undefined) => ({ deploy: context === undefined ? undefined : { context } });
const OVERRIDES = {
  DEV_UPSTREAM_SUPABASE_URL: "http://127.0.0.1:54321",
  DEV_UPSTREAM_ANTHROPIC_URL: "http://127.0.0.1:54322/",
  DEV_UPSTREAM_GITHUB_URL: "http://localhost:54323",
  DEV_UPSTREAM_OFF_URL: "http://[::1]:54324",
};

describe("upstreamBase", () => {
  it("production uses the real hosts and ignores every override", () => {
    const env = { ...OVERRIDES, SUPABASE_URL: "https://abc.supabase.co/" };
    expect(upstreamBase("anthropic", ctx("production"), env)).toBe("https://api.anthropic.com");
    expect(upstreamBase("github", ctx("production"), env)).toBe("https://api.github.com");
    expect(upstreamBase("off", ctx("production"), env)).toBe("https://world.openfoodfacts.org");
    expect(upstreamBase("supabase", ctx("production"), env)).toBe("https://abc.supabase.co");
  });

  it("previews, branch deploys and a missing context ignore overrides too", () => {
    for (const c of ["deploy-preview", "branch-deploy", undefined, "", "staging"]) {
      expect(upstreamBase("anthropic", ctx(c), OVERRIDES)).toBe("https://api.anthropic.com");
      expect(upstreamBase("github", ctx(c), OVERRIDES)).toBe("https://api.github.com");
    }
    expect(upstreamBase("github", null, OVERRIDES)).toBe("https://api.github.com");
  });

  it("dev honors a loopback override and strips the trailing slash", () => {
    expect(upstreamBase("supabase", ctx("dev"), OVERRIDES)).toBe("http://127.0.0.1:54321");
    expect(upstreamBase("anthropic", ctx("dev"), OVERRIDES)).toBe("http://127.0.0.1:54322");
    expect(upstreamBase("github", ctx("dev"), OVERRIDES)).toBe("http://localhost:54323");
    expect(upstreamBase("off", ctx("dev"), OVERRIDES)).toBe("http://[::1]:54324");
  });

  it("dev without an override uses the real host", () => {
    expect(upstreamBase("github", ctx("dev"), {})).toBe("https://api.github.com");
  });

  it("dev refuses a non-loopback override instead of calling it", () => {
    for (const bad of [
      "https://evil.example",
      "http://127.0.0.1.evil.example",
      "http://localhost.evil.example:1",
      "http://user:pw@127.0.0.1:1",
      "ftp://127.0.0.1",
      "http://10.0.0.5:1",
      "http://0.0.0.0:1",
      "not a url",
    ]) {
      expect(() => upstreamBase("anthropic", ctx("dev"), { DEV_UPSTREAM_ANTHROPIC_URL: bad })).toThrow(UpstreamError);
    }
  });

  it("supabase needs SUPABASE_URL when there is no dev override", () => {
    expect(() => upstreamBase("supabase", ctx("production"), {})).toThrow(UpstreamError);
  });

  it("an unknown service throws", () => {
    expect(() => upstreamBase("stripe" as never, ctx("dev"), {})).toThrow(UpstreamError);
  });
});

describe("dev detection under `netlify dev` (spike: deploy.context is empty)", () => {
  const local = { CONTEXT: "dev", NETLIFY_DEV: "true", NETLIFY_LOCAL: "true" };
  it("accepts an empty context only with all three local markers", () => {
    expect(isDevContext(ctx(""), local)).toBe(true);
    expect(isDevContext(ctx(""), { ...local, NETLIFY_LOCAL: undefined })).toBe(false);
    expect(isDevContext(ctx(""), { ...local, CONTEXT: "production" })).toBe(false);
    expect(isDevContext(ctx(""), {})).toBe(false);
  });
  it("never upgrades a real context", () => {
    expect(isDevContext(ctx("production"), local)).toBe(false);
    expect(isDevContext(ctx("deploy-preview"), local)).toBe(false);
  });
  it("applies overrides under netlify dev", () => {
    expect(upstreamBase("github", ctx(""), { ...local, ...OVERRIDES })).toBe("http://localhost:54323");
  });
});
