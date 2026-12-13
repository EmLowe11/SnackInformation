// GitHub REST for the Agent Console. Owner: Otto.
// One atomic commit with the Git Data API (knowledge/agent-console-engineer/
// docs/github-git-data-commit.md): ref → commit → tree (base_tree) → commit
// (parents [head]) → PATCH ref with force:false (fast-forward only).
// Token: GITHUB_TOKEN, fine-grained, this repo only, Contents read/write,
// production context only. Never logged, never echoed, never sent to a model.

import { structuredPatch } from "diff";
import { indexTree, type TreeEntry, type TreeIndex } from "./path-policy.ts";
import type { Proposal } from "./types.ts";

export const GITHUB_API_VERSION = "2026-03-10";
const NAME = /^[A-Za-z0-9_.-]{1,100}$/;
const BRANCH = /^[A-Za-z0-9._/-]{1,100}$/;
const SHA = /^[0-9a-f]{40}$/;

export interface GitHubConfig {
  token: string;
  owner: string;
  repo: string;
  branch: string;
  baseURL: string;
  fetch?: typeof fetch;
}

/** null when the token or target is missing or malformed (previews have no token). */
export function readGitHubConfig(get: (n: string) => string | undefined, baseURL: string): GitHubConfig | null {
  const token = get("GITHUB_TOKEN")?.trim();
  const owner = get("GITHUB_OWNER")?.trim();
  const repo = get("GITHUB_REPO")?.trim();
  const branch = get("GITHUB_BRANCH")?.trim() || "main";
  if (!token || !owner || !repo || !/^https?:\/\//.test(baseURL)) return null;
  if (!NAME.test(owner) || !NAME.test(repo) || !BRANCH.test(branch) || branch.includes("..")) return null;
  return { token, owner, repo, branch, baseURL: baseURL.replace(/\/+$/, "") };
}

export class GitHubError extends Error {
  status: number;
  op: string;
  constructor(op: string, status: number) {
    super(`GitHub ${op} → ${status}`);
    this.status = status;
    this.op = op;
  }
}

async function gh<T>(cfg: GitHubConfig, op: string, method: string, path: string, body?: unknown): Promise<T> {
  const f = cfg.fetch ?? fetch;
  let res: Response;
  try {
    res = await f(`${cfg.baseURL}/repos/${cfg.owner}/${cfg.repo}${path}`, {
      method,
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${cfg.token}`,
        "X-GitHub-Api-Version": GITHUB_API_VERSION,
        "User-Agent": "snack-deal-finder-console",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new GitHubError(op, 0);
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    throw new GitHubError(op, res.status);
  }
  return (await res.json()) as T;
}

function checkSha(sha: unknown, op: string): string {
  if (typeof sha !== "string" || !SHA.test(sha)) throw new GitHubError(`${op} (bad sha)`, 502);
  return sha;
}

export async function getHeadSha(cfg: GitHubConfig): Promise<string> {
  const ref = await gh<{ object?: { sha?: string } }>(cfg, "get ref", "GET", `/git/ref/heads/${cfg.branch}`);
  return checkSha(ref.object?.sha, "get ref");
}

export async function getCommit(cfg: GitHubConfig, sha: string): Promise<{ treeSha: string; message: string }> {
  const c = await gh<{ tree?: { sha?: string }; message?: string }>(cfg, "get commit", "GET", `/git/commits/${checkSha(sha, "get commit")}`);
  return { treeSha: checkSha(c.tree?.sha, "get commit"), message: typeof c.message === "string" ? c.message : "" };
}

/** Every path at a commit. A truncated listing is refused (we can't check twins against half a tree). */
export async function getTreeIndex(cfg: GitHubConfig, commitSha: string): Promise<TreeIndex> {
  const { treeSha } = await getCommit(cfg, commitSha);
  const t = await gh<{ tree?: TreeEntry[]; truncated?: boolean }>(cfg, "get tree", "GET", `/git/trees/${treeSha}?recursive=1`);
  if (t.truncated || !Array.isArray(t.tree)) throw new GitHubError("get tree (truncated)", 502);
  return indexTree(t.tree.map((e) => ({ path: String(e.path), mode: String(e.mode), type: e.type, sha: String(e.sha) })));
}

/** UTF-8 text of a blob (the diff base). */
export async function getBlobText(cfg: GitHubConfig, blobSha: string): Promise<string> {
  const b = await gh<{ content?: string; encoding?: string }>(cfg, "get blob", "GET", `/git/blobs/${checkSha(blobSha, "get blob")}`);
  if (b.encoding !== "base64" || typeof b.content !== "string") throw new GitHubError("get blob (encoding)", 502);
  const bytes = Uint8Array.from(atob(b.content.replace(/\s+/g, "")), (c) => c.charCodeAt(0));
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

export interface CommitFile {
  path: string;
  action: "create" | "update" | "delete";
  content: string;
}

/**
 * Creates one commit on top of `headSha` and fast-forwards the branch to it.
 * The caller has already checked that headSha is the current head and that the
 * proposal is not stale. PATCH with force:false is the last safety net: a
 * concurrent push makes it fail with 422 (not a fast-forward), never overwrite.
 */
export async function commitFiles(
  cfg: GitHubConfig,
  args: { headSha: string; headTreeSha: string; files: CommitFile[]; message: string },
): Promise<{ commitSha: string; url: string | null }> {
  const tree = await gh<{ sha?: string }>(cfg, "create tree", "POST", "/git/trees", {
    base_tree: checkSha(args.headTreeSha, "create tree"),
    tree: args.files.map((f) =>
      f.action === "delete"
        ? { path: f.path, mode: "100644", type: "blob", sha: null }
        : { path: f.path, mode: "100644", type: "blob", content: f.content },
    ),
  });
  const commit = await gh<{ sha?: string; html_url?: string }>(cfg, "create commit", "POST", "/git/commits", {
    message: args.message,
    tree: checkSha(tree.sha, "create tree"),
    parents: [checkSha(args.headSha, "create commit")],
  });
  const commitSha = checkSha(commit.sha, "create commit");
  await gh(cfg, "update ref", "PATCH", `/git/refs/heads/${cfg.branch}`, { sha: commitSha, force: false });
  const url = typeof commit.html_url === "string" && commit.html_url.startsWith("https://github.com/") ? commit.html_url : null;
  return { commitSha, url };
}

/** 409 and 422 from GitHub mean "someone else moved the branch": stale, re-propose. */
export function isStaleError(e: unknown): boolean {
  return e instanceof GitHubError && (e.status === 409 || e.status === 422);
}

// ---------------------------------------------------------------------------
// Proposals (store `proposals`, strong, key `prop/{id}`; docs/06 §3, ADR 0001)
// ---------------------------------------------------------------------------


export const PROPOSAL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const PROPOSAL_TTL_MS = 24 * 60 * 60 * 1000;
/** A crashed Approve holds `approving` this long before a retry is allowed. */
export const APPROVING_TIMEOUT_MS = 2 * 60 * 1000;

export function proposalKey(id: string): string {
  if (!PROPOSAL_ID.test(id)) throw new Error("bad proposal id");
  return `prop/${id}`;
}

/** Proposal plus the base file texts the diff is drawn against (fetched once, at base_sha). */
export interface ConsoleProposal extends Proposal {
  /** Text of each update/delete path at baseSha; null for create. */
  baseFiles: { path: string; content: string | null }[];
  /** When the current Approve attempt started (status `approving`). */
  approvingSince: string | null;
  commitUrl: string | null;
}

export function newNonce(): string {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Constant-time compare of two short ASCII strings. */
export function sameNonce(a: unknown, b: string): boolean {
  if (typeof a !== "string" || a.length !== b.length || b.length < 32) return false;
  let x = 0;
  for (let i = 0; i < b.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

export interface DiffFile {
  path: string;
  action: "create" | "update" | "delete";
  hunks: { oldStart: number; oldLines: number; newStart: number; newLines: number; lines: string[] }[];
  added: number;
  removed: number;
}

/** Diff of every file against its text at baseSha. Lines start with "+", "-" or " " (and "\\" for no newline). */
export function diffProposal(p: Pick<ConsoleProposal, "files" | "baseFiles">): DiffFile[] {
  return p.files.map((f) => {
    const before = p.baseFiles.find((b) => b.path === f.path)?.content ?? "";
    const after = f.action === "delete" ? "" : f.content;
    const patch = structuredPatch(f.path, f.path, before, after, undefined, undefined, { context: 3 });
    let added = 0;
    let removed = 0;
    for (const h of patch.hunks) for (const l of h.lines) {
      if (l.startsWith("+")) added++;
      else if (l.startsWith("-")) removed++;
    }
    return { path: f.path, action: f.action, hunks: patch.hunks.map((h) => ({ ...h, lines: [...h.lines] })), added, removed };
  });
}

/** Fields safe to list (no file contents, no nonce). */
export function proposalSummary(p: ConsoleProposal) {
  return {
    id: p.id,
    agent: p.agent,
    title: p.title,
    summary: p.summary,
    status: p.status,
    files: p.files.map((f) => ({ path: f.path, action: f.action })),
    baseSha: p.baseSha,
    createdAt: p.createdAt,
    expiresAt: p.expiresAt,
    decidedAt: p.decidedAt,
    commitSha: p.commitSha,
    commitUrl: p.commitUrl,
    error: p.error,
  };
}

export function isExpired(p: Pick<Proposal, "expiresAt">, now: Date): boolean {
  return now.getTime() >= Date.parse(p.expiresAt);
}
