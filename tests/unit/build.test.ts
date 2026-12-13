import { mkdirSync, mkdtempSync, readFileSync, rmSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs scripts
import { build } from "../../scripts/build.mjs";
// @ts-expect-error plain .mjs scripts
import { scan } from "../../scripts/secret-scan.mjs";

const dirs: string[] = [];
function fixture(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "sdf-build-"));
  dirs.push(root);
  for (const [rel, text] of Object.entries(files)) {
    const p = join(root, rel);
    mkdirSync(join(p, ".."), { recursive: true });
    writeFileSync(p, text);
  }
  return root;
}
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

const SW = "const V='__BUILD_VERSION__';const P=__PRECACHE__;";

describe("build.mjs", () => {
  it("copies src and data to dist and stamps sw.js", () => {
    const root = fixture({ "src/index.html": "<p>hi</p>", "src/sw.js": SW, "src/css/app.css": "a{}", "data/resources.json": "[]" });
    const r = build({ root, runAgents: false, log: () => {} });
    expect(existsSync(join(root, "dist/index.html"))).toBe(true);
    expect(existsSync(join(root, "dist/data/resources.json"))).toBe(true);
    const sw = readFileSync(join(root, "dist/sw.js"), "utf8");
    expect(sw).not.toContain("__BUILD_VERSION__");
    expect(sw).not.toContain("__PRECACHE__");
    expect(sw).toContain(r.version);
    const list = JSON.parse(/const P=(.*);/.exec(sw)![1]);
    expect(list).toContain("/index.html");
    expect(list).toContain("/css/app.css");
    expect(list).not.toContain("/sw.js");
  });

  it("the version changes when a file changes and is stable otherwise", () => {
    const a = build({ root: fixture({ "src/index.html": "1", "src/sw.js": SW }), runAgents: false, log: () => {} }).version;
    const b = build({ root: fixture({ "src/index.html": "1", "src/sw.js": SW }), runAgents: false, log: () => {} }).version;
    const c = build({ root: fixture({ "src/index.html": "2", "src/sw.js": SW }), runAgents: false, log: () => {} }).version;
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it("fails when sw.js lacks the placeholders or src/ is missing", () => {
    expect(() => build({ root: fixture({ "src/index.html": "x", "src/sw.js": "nothing" }), runAgents: false, log: () => {} })).toThrow(/placeholder/);
    expect(() => build({ root: fixture({ "data/x.json": "{}" }), runAgents: false, log: () => {} })).toThrow(/src/);
  });

  it("refuses to publish agents.json or _generated", () => {
    expect(() => build({ root: fixture({ "src/_generated/agents.json": "{}" }), runAgents: false, log: () => {} })).toThrow(/forbidden/);
    expect(() => build({ root: fixture({ "src/x/agents.json": "{}" }), runAgents: false, log: () => {} })).toThrow(/forbidden/);
  });

  it("does not copy netlify/ into dist", () => {
    const root = fixture({ "src/index.html": "x", "netlify/functions/a.mts": "export default 1" });
    build({ root, runAgents: false, log: () => {} });
    expect(existsSync(join(root, "dist/netlify"))).toBe(false);
  });
});

// Build the fake keys at runtime so this file itself is clean for the scan.
const fake = (prefix: string, n: number) => prefix + "A1b2C3d4E5".repeat(Math.ceil(n / 10)).slice(0, n);

describe("secret-scan.mjs", () => {
  it("passes a clean tree", () => {
    const root = fixture({ "dist/index.html": "hello", "netlify/functions/a.mts": "const x = 1;", "src/a.js": "x" });
    expect(scan(root)).toEqual([]);
  });

  it("catches a key-shaped value in source, and prints only a short hint", () => {
    const root = fixture({ "netlify/functions/a.mts": `const k = "${fake("sk-ant-", 40)}";` });
    const f = scan(root);
    expect(f).toHaveLength(1);
    expect(f[0].file).toBe("netlify/functions/a.mts");
    expect(f[0].hint.length).toBeLessThan(12);
  });

  it("allows the bare words in function source (the guard names them) but not in dist", () => {
    const words = "// refuses sb_secret_ values and service_role JWTs";
    expect(scan(fixture({ "netlify/functions/_lib/env.ts": words }))).toEqual([]);
    expect(scan(fixture({ "dist/app.js": words })).length).toBeGreaterThan(0);
  });

  it("catches github tokens, supabase secret keys and JWTs", () => {
    for (const bad of [fake("github_pat_", 30), fake("ghp_", 30), fake("sb_secret_", 30), "eyJ" + "a".repeat(30) + "." + "b".repeat(30) + ".sig"]) {
      expect(scan(fixture({ "src/a.js": bad })).length).toBeGreaterThan(0);
    }
  });

  it("flags agents.json or an env file in dist/", () => {
    expect(scan(fixture({ "dist/agents.json": "{}" })).length).toBeGreaterThan(0);
    expect(scan(fixture({ "dist/_generated/a.json": "{}" })).length).toBeGreaterThan(0);
    expect(scan(fixture({ "dist/.env": "X=1" })).length).toBeGreaterThan(0);
  });

  it("scans a built function bundle when present", () => {
    expect(scan(fixture({ ".netlify/functions-internal/a.mjs": fake("sk-ant-", 40) })).length).toBeGreaterThan(0);
  });
});
