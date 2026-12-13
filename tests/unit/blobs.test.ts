import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@netlify/blobs", () => ({
  getStore: vi.fn((opts: unknown) => ({ kind: "site", opts })),
  getDeployStore: vi.fn((opts: unknown) => ({ kind: "deploy", opts })),
}));

import { getDeployStore, getStore } from "@netlify/blobs";
import { installMemoryBackend, openStore, StoreUnavailableError, STORE_NAMES } from "../../netlify/functions/_lib/blobs.ts";

const ROOT = resolve(import.meta.dirname, "../..");
const ctx = (context: string | undefined) => ({ deploy: context === undefined ? undefined : { context } });

beforeEach(() => {
  installMemoryBackend(null);
  vi.mocked(getStore).mockClear();
  vi.mocked(getDeployStore).mockClear();
});

describe("S31 openStore picks the right store", () => {
  it("production opens the site-wide store", () => {
    const s = openStore("products", ctx("production")) as unknown as { kind: string };
    expect(s.kind).toBe("site");
    expect(getStore).toHaveBeenCalledWith({ name: "products" });
    expect(getDeployStore).not.toHaveBeenCalled();
  });

  it("deploy-preview and branch-deploy open deploy-scoped stores, never production", () => {
    for (const c of ["deploy-preview", "branch-deploy"]) {
      const s = openStore("prices", ctx(c)) as unknown as { kind: string };
      expect(s.kind).toBe("deploy");
    }
    expect(getStore).not.toHaveBeenCalled();
    expect(getDeployStore).toHaveBeenCalledTimes(2);
  });

  it("passes strong consistency through", () => {
    openStore("usage", ctx("production"), { consistency: "strong" });
    expect(getStore).toHaveBeenCalledWith({ name: "usage", consistency: "strong" });
    openStore("usage", ctx("deploy-preview"), { consistency: "strong" });
    expect(getDeployStore).toHaveBeenCalledWith({ name: "usage", consistency: "strong" });
  });

  it("dev opens the local site store", () => {
    openStore("settings", ctx("dev"));
    expect(getStore).toHaveBeenCalledWith({ name: "settings" });
  });

  it("a missing or unknown context throws a 503 error", () => {
    for (const c of [undefined, "", "staging", "Production", "PRODUCTION"]) {
      expect(() => openStore("products", ctx(c))).toThrow(StoreUnavailableError);
    }
    expect(() => openStore("products", undefined)).toThrow(StoreUnavailableError);
    expect(() => openStore("products", null)).toThrow(StoreUnavailableError);
    try { openStore("products", ctx("nope")); } catch (e) { expect((e as StoreUnavailableError).status).toBe(503); }
    expect(getStore).not.toHaveBeenCalled();
    expect(getDeployStore).not.toHaveBeenCalled();
  });

  it("an empty context counts as dev only with all three local markers", () => {
    vi.stubEnv("CONTEXT", "dev");
    vi.stubEnv("NETLIFY_DEV", "true");
    expect(() => openStore("products", ctx(""))).toThrow(StoreUnavailableError); // NETLIFY_LOCAL missing
    vi.stubEnv("NETLIFY_LOCAL", "true");
    expect(() => openStore("products", ctx(""))).not.toThrow();
  });

  it("local markers never turn a production or preview context into dev", () => {
    vi.stubEnv("CONTEXT", "dev");
    vi.stubEnv("NETLIFY_DEV", "true");
    vi.stubEnv("NETLIFY_LOCAL", "true");
    installMemoryBackend(() => ({ kind: "memory" }) as never);
    expect((openStore("products", ctx("production")) as unknown as { kind: string }).kind).toBe("site");
    expect((openStore("products", ctx("deploy-preview")) as unknown as { kind: string }).kind).toBe("deploy");
  });

  it("the memory backend is used for dev only", () => {
    installMemoryBackend(() => ({ kind: "memory" }) as never);
    expect((openStore("products", ctx("dev")) as unknown as { kind: string }).kind).toBe("memory");
    expect((openStore("products", ctx("production")) as unknown as { kind: string }).kind).toBe("site");
    expect((openStore("products", ctx("branch-deploy")) as unknown as { kind: string }).kind).toBe("deploy");
  });

  it("rejects store names outside the list", () => {
    expect(() => openStore("sessions" as never, ctx("production"))).toThrow(StoreUnavailableError);
    expect(STORE_NAMES).not.toContain("sessions");
    expect([...STORE_NAMES].sort()).toEqual(
      ["alerts", "conversations", "deal-jobs", "prices", "products", "proposals", "push", "settings", "usage", "watch"],
    );
  });
});

function* sourceFiles(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    if (["node_modules", ".git", "dist", ".netlify", "test-results", "playwright-report"].includes(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* sourceFiles(p);
    else if (/\.(ts|mts|js|mjs|cjs|html)$/.test(name)) yield p;
  }
}

describe("S31 only _lib/blobs.ts imports @netlify/blobs", () => {
  it("no other file in netlify/, src/, scripts/ or data/ references the package", () => {
    const allowed = join("netlify", "functions", "_lib", "blobs.ts");
    const offenders: string[] = [];
    for (const top of ["netlify", "src", "scripts", "data"]) {
      let dir: string;
      try { dir = join(ROOT, top); statSync(dir); } catch { continue; }
      for (const f of sourceFiles(dir)) {
        const rel = relative(ROOT, f).split(sep).join("/");
        if (rel === allowed.split(sep).join("/")) continue;
        if (/@netlify\/blobs/.test(readFileSync(f, "utf8"))) offenders.push(rel);
      }
    }
    expect(offenders).toEqual([]);
  });
});
