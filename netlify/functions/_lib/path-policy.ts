// Agent Console path and content policy (docs/06 §4, Vera S22). Owner: Otto.
// Ported from knowledge/security-expert/examples/path-allowlist.mjs and tightened
// per S22. This file lives under netlify/functions/** so the Console can never
// edit it; it changes only in reviewed Claude Code sessions.
//
// Order (the first failure wins; deny always beats allow):
//  1. ASCII-only charset regex, before anything else (no look-alikes, bidi,
//     zero-width, control, space, backslash, NUL, %, leading "/", "//").
//  2. No segment starts or ends with "." (no "..", ".claude", ".env", "sw.js.").
//  3. Deny list on the LOWERCASED path.
//  4. Allow list, case-sensitive, with file types by folder (S22).
//  5. Tree checks at a commit (base_sha when stored, branch head at Approve):
//     case-only twins, parent that is a file, path that is a folder, non-100644
//     modes (symlinks, submodules, executables), create/update/delete vs existence.
// Content: size caps, UTF-8 well-formed text only, no bidi/zero-width/tag/control
// characters, no service-worker hooks (also hidden), no secret-looking strings.

export const MAX_FILES = 10;
export const MAX_PATH_CHARS = 200;
export const MAX_FILE_BYTES = 200 * 1024;
export const MAX_PROPOSAL_BYTES = 1024 * 1024;
export const MAX_TITLE_CHARS = 120;
export const MAX_SUMMARY_CHARS = 2000;

const SAFE_PATH = /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/;

// Matched against the lowercased path, so every pattern is lowercase.
const DENY: readonly RegExp[] = [
  /(^|\/)\.claude(\/|$)/, // agent prompts, at any depth
  /(^|\/)claude(\.local)?\.md$/, // nested CLAUDE.md, CLAUDE.local.md
  /(^|\/)\.mcp\.json$/,
  /^knowledge\//, // the notes agents prefer over memory
  /^netlify\//, // functions, edge functions, _generated: the security boundary
  /(^|\/)\.netlify(\/|$)/,
  /^supabase\//, // RLS and migrations
  /^tests?\//, // the checks that guard this policy
  /(^|\/)netlify\.toml$/,
  /(^|\/)_headers$/,
  /(^|\/)_redirects$/,
  /(^|\/)sw\.(m?js|cjs|ts)(\.map)?$/, // the service worker sees every request
  /(^|\/)[a-z0-9._-]*worker[a-z0-9._-]*\.(m?js|cjs|ts)(\.map)?$/,
  /(^|\/)package(-lock)?\.json$/,
  /(^|\/)(yarn\.lock|pnpm-lock\.yaml|npm-shrinkwrap\.json)$/,
  /^\.github\//,
  /^scripts\//,
  /(^|\/)\.env/,
  /secret/,
  /\.(pem|key)$/,
  /(^|\/)agents\.json$/, // agent prompts, if ever copied
  /^docs\/05-architecture\.md$/,
  /^docs\/06-agent-console-and-security\.md$/,
  /^docs\/adr\//,
  /^docs\/expert-roster\.md$/,
  /^docs\/agent-brains\.md$/,
  /^docs\/08-owner-decisions\.md$/,
  /^docs\/10-build-plan\.md$/,
  // The Console front end (S3) and anything named agents.* or agents/ beside it (S22).
  /^(src|public)\/console(\/|$)/,
  /^(src|public)\/agents(\.|\/|$)/,
];

// Case-sensitive allow list with file types by folder (S22).
// Scripts (.js) only inside src/js/** or public/js/**; no .ts in the front end
// (the front end is vanilla ES modules with no compile step, ADR 0004).
const SEG = "[A-Za-z0-9_-][A-Za-z0-9._-]*";
const ALLOW: readonly RegExp[] = [
  new RegExp(`^(src|public)/js/(${SEG}/)*${SEG}\\.js$`),
  new RegExp(`^(src|public)/(${SEG}/)*${SEG}\\.(html|css|json|svg|md)$`),
  new RegExp(`^docs/(${SEG}/)*${SEG}\\.md$`),
  new RegExp(`^data/${SEG}\\.json$`),
];

export type PathProblem =
  | "bad path"
  | "absolute path"
  | "dot or empty segment"
  | "bad characters"
  | "dot segment"
  | "denied path"
  | "not on allow-list";

export function isDenied(path: string): boolean {
  const p = path.toLowerCase();
  return DENY.some((re) => re.test(p));
}

/** Rules 1 to 4: no tree needed. Returns null when the path is allowed. */
export function checkPath(raw: unknown): PathProblem | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > MAX_PATH_CHARS) return "bad path";
  if (!SAFE_PATH.test(raw)) {
    if (raw.startsWith("/")) return "absolute path";
    if (raw.includes("//") || raw.endsWith("/")) return "dot or empty segment";
    return "bad characters";
  }
  if (raw.split("/").some((s) => s.startsWith(".") || s.endsWith("."))) return "dot segment";
  if (isDenied(raw)) return "denied path";
  if (!ALLOW.some((re) => re.test(raw))) return "not on allow-list";
  return null;
}

// ---------------------------------------------------------------------------
// Tree checks (rule 5 and S22 "non-folder prefixes and non-100644 modes")
// ---------------------------------------------------------------------------

export interface TreeEntry {
  path: string;
  mode: string;
  type: "blob" | "tree" | "commit";
  sha: string;
}
/** Every entry of a recursive git tree, keyed by exact path. */
export type TreeIndex = Map<string, TreeEntry>;

export function indexTree(entries: readonly TreeEntry[]): TreeIndex {
  const m: TreeIndex = new Map();
  for (const e of entries) m.set(e.path, e);
  // Folders implied by file paths (a recursive tree lists them, but be safe).
  for (const e of entries) {
    const parts = e.path.split("/");
    for (let i = 1; i < parts.length; i++) {
      const prefix = parts.slice(0, i).join("/");
      if (!m.has(prefix)) m.set(prefix, { path: prefix, mode: "040000", type: "tree", sha: "" });
    }
  }
  return m;
}

export function checkAgainstTree(file: { path: string; action: string }, tree: TreeIndex): string | null {
  const parts = file.path.split("/");
  const lower = new Map<string, string[]>();
  for (const k of tree.keys()) {
    const l = k.toLowerCase();
    const list = lower.get(l);
    if (list) list.push(k);
    else lower.set(l, [k]);
  }
  for (let i = 1; i <= parts.length; i++) {
    const prefix = parts.slice(0, i).join("/");
    const same = lower.get(prefix.toLowerCase());
    if (same && !same.includes(prefix)) return "case collision with existing path";
    const entry = tree.get(prefix);
    if (i < parts.length && entry && entry.type !== "tree") return "a parent folder is a file";
  }
  const entry = tree.get(file.path);
  if (entry && entry.type === "tree") return "path is a folder";
  if (entry && entry.type === "commit") return "path is a submodule";
  if (entry && entry.mode !== "100644") return `not a regular file (mode ${entry.mode})`;
  if (file.action === "create" && entry) return "already exists (use update)";
  if ((file.action === "update" || file.action === "delete") && !entry) return "does not exist at the base commit";
  return null;
}

// ---------------------------------------------------------------------------
// Content checks
// ---------------------------------------------------------------------------

const SW_WORDS = /serviceworker|importscripts|service-worker-allowed/i;
const SECRET_WORDS =
  /sk-ant-|ghp_|gho_|ghs_|github_pat_|-----BEGIN|sb_secret_|service_role|eyJ[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]{10,}/;
// Bidi controls, zero-width and invisible formatters, the BOM, and Unicode tag characters.
const INVISIBLE = /[؜​-‏‪-‮⁠-⁤⁦-⁯﻿᠎]|\uDB40[\uDC00-\uDC7F]/;
// C0 controls except tab, LF and CR; DEL; C1 controls.
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

const encoder = new TextEncoder();
export function utf8Bytes(s: string): number {
  return encoder.encode(s).length;
}

export function checkContent(path: string, text: unknown): string | null {
  if (typeof text !== "string") return "bad content";
  if (LONE_SURROGATE.test(text)) return "malformed text";
  if (CONTROL.test(text)) return "control characters";
  if (INVISIBLE.test(text)) return "invisible or bidi characters";
  if (utf8Bytes(text) > MAX_FILE_BYTES) return "file too large";
  if (SW_WORDS.test(text)) return "service worker code";
  if (SECRET_WORDS.test(text)) return "secret-looking content";
  if (!/\.md$/i.test(path)) {
    // Undo common hiding tricks: \u escapes, \x escapes, string joins, whitespace.
    const flat = text
      .replace(/\\u\{([0-9a-f]+)\}|\\u([0-9a-f]{4})|\\x([0-9a-f]{2})/gi, (_m, a, b, c) => {
        const cp = parseInt(a ?? b ?? c, 16);
        return cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
      })
      .replace(/['"`+\s\\]/g, "");
    if (SW_WORDS.test(flat)) return "service worker code (hidden)";
    if (SECRET_WORDS.test(flat)) return "secret-looking content (hidden)";
  }
  return null;
}

/** Title and summary are shown to the owner as plain text. */
export function checkLabel(text: unknown, max: number, allowNewlines: boolean): string | null {
  if (typeof text !== "string") return "must be text";
  const t = text.trim();
  if (t.length === 0) return "is empty";
  if (t.length > max) return `is longer than ${max} characters`;
  if (LONE_SURROGATE.test(t) || CONTROL.test(t) || INVISIBLE.test(t)) return "has hidden or control characters";
  if (!allowNewlines && /[\r\n\t]/.test(t)) return "must be one line";
  return null;
}

// ---------------------------------------------------------------------------
// Whole proposal (the `propose_change` input). Shape is re-checked here even
// though the tool is strict: strict guarantees shape, never meaning.
// ---------------------------------------------------------------------------

export interface ProposalInput {
  title: string;
  summary: string;
  files: { path: string; action: "create" | "update" | "delete"; content: string }[];
}

export type PolicyResult = { ok: true; value: ProposalInput } | { ok: false; problems: string[] };

const ACTIONS = new Set(["create", "update", "delete"]);

/**
 * Checks shape, labels, every path and every file's content. With `tree`
 * (the recursive tree at base_sha, or the branch head at Approve) it also
 * runs the tree checks. Returns every problem, so the agent can fix them all.
 */
export function checkProposal(input: unknown, tree: TreeIndex | null = null): PolicyResult {
  const problems: string[] = [];
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, problems: ["input: must be an object"] };
  const o = input as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!["title", "summary", "files"].includes(k)) problems.push(`input: unknown field ${k}`);
  const t = checkLabel(o.title, MAX_TITLE_CHARS, false);
  if (t) problems.push(`title ${t}`);
  const s = checkLabel(o.summary, MAX_SUMMARY_CHARS, true);
  if (s) problems.push(`summary ${s}`);
  const files = o.files;
  if (!Array.isArray(files) || files.length === 0 || files.length > MAX_FILES) {
    problems.push(`files: between 1 and ${MAX_FILES} files`);
    return { ok: false, problems };
  }
  const seen = new Set<string>();
  let total = 0;
  const clean: ProposalInput["files"] = [];
  for (const f of files as unknown[]) {
    if (!f || typeof f !== "object" || Array.isArray(f)) {
      problems.push("files: each file must be an object");
      continue;
    }
    const r = f as Record<string, unknown>;
    const label = typeof r.path === "string" ? JSON.stringify(r.path.slice(0, MAX_PATH_CHARS)) : "(no path)";
    const extra = Object.keys(r).filter((k) => !["path", "action", "content"].includes(k));
    if (extra.length) problems.push(`${label}: unknown field ${extra[0]}`);
    if (typeof r.action !== "string" || !ACTIONS.has(r.action)) {
      problems.push(`${label}: action must be create, update or delete`);
      continue;
    }
    const pathProblem = checkPath(r.path);
    if (pathProblem) {
      problems.push(`${label}: ${pathProblem}`);
      continue;
    }
    const path = r.path as string;
    const key = path.toLowerCase();
    if (seen.has(key)) {
      problems.push(`${label}: duplicate path`);
      continue;
    }
    seen.add(key);
    if (r.action === "delete") {
      if (r.content !== "") problems.push(`${label}: content must be empty for delete`);
    } else {
      const c = checkContent(path, r.content);
      if (c) problems.push(`${label}: ${c}`);
      else total += utf8Bytes(r.content as string);
    }
    if (tree) {
      const tp = checkAgainstTree({ path, action: r.action }, tree);
      if (tp) problems.push(`${label}: ${tp}`);
    }
    clean.push({ path, action: r.action as "create" | "update" | "delete", content: r.action === "delete" ? "" : String(r.content) });
  }
  if (total > MAX_PROPOSAL_BYTES) problems.push(`files: more than ${MAX_PROPOSAL_BYTES} bytes in total`);
  if (problems.length) return { ok: false, problems };
  return { ok: true, value: { title: (o.title as string).trim(), summary: (o.summary as string).trim(), files: clean } };
}
