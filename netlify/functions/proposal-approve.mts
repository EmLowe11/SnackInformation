// POST /api/proposals/:id/approve  body { totp, nonce }  (docs/06 §3). Owner: Otto.
//
// 1. guarded(): Origin check, super_admin at aal2, step-up (Nora: the `totp`
//    code in this body is verified for this request, plus a live getUser()).
// 2. Kill switch, nonce (constant time), proposal pending and unexpired.
// 3. Claim: status → approving with onlyIfMatch (a double click commits once).
// 4. Re-check the whole path and content policy, then the tree checks against
//    the CURRENT head (case twins, parent files, modes, existence).
// 5. Stale check: if the branch moved and any proposed path changed between
//    base_sha and head → stale (409). Never commit over someone else's change.
// 6. One commit: tree (base_tree = head tree) → commit (parents [head]) →
//    PATCH ref force:false. 409/422 from GitHub → stale.
// 7. Store committed + commit SHA. Netlify deploys the push to the branch.
import type { Config, Context } from "@netlify/functions";
import { guarded, type GuardUser } from "./_lib/auth.ts";
import { json, problem, readJson } from "./_lib/http.ts";
import { openStore } from "./_lib/blobs.ts";
import { upstreamBase } from "./_lib/upstream.ts";
import { agentsEnabled } from "./_lib/claude.ts";
import { checkProposal, type TreeIndex } from "./_lib/path-policy.ts";
import {
  APPROVING_TIMEOUT_MS,
  GitHubError,
  PROPOSAL_ID,
  commitFiles,
  getCommit,
  getHeadSha,
  getTreeIndex,
  isExpired,
  isStaleError,
  proposalKey,
  proposalSummary,
  readGitHubConfig,
  sameNonce,
  type ConsoleProposal,
  type GitHubConfig,
} from "./_lib/github.ts";

type Store = ReturnType<typeof openStore>;

export default guarded({ need: "super_admin", stepUp: true }, async (req: Request, context: Context, user: GuardUser) => {
  if (!agentsEnabled()) return problem(503, "agents_disabled");
  const id = context.params?.id;
  if (typeof id !== "string" || !PROPOSAL_ID.test(id)) return problem(404, "not_found");
  const body = await readJson(req, 8 * 1024);
  if (body instanceof Response) return body;

  let gh: GitHubConfig | null = null;
  try {
    gh = readGitHubConfig((n) => process.env[n], upstreamBase("github", context));
  } catch {
    gh = null;
  }
  if (!gh) return problem(503, "github_not_configured");

  const store = openStore("proposals", context, { consistency: "strong" });
  const key = proposalKey(id);
  const got = await store.getWithMetadata(key, { type: "json" });
  const p = got?.data as ConsoleProposal | undefined;
  if (!got?.etag || !p) return problem(404, "not_found");
  let etag: string = got.etag;
  if (!sameNonce(body.data.nonce, p.nonce)) return problem(403, "bad_nonce");

  const now = new Date();
  const retryOfCrash = p.status === "approving" && (!p.approvingSince || now.getTime() - Date.parse(p.approvingSince) > APPROVING_TIMEOUT_MS);
  if (p.status === "approving" && !retryOfCrash) return problem(409, "conflict", { field: "approving" });
  if (p.status !== "pending" && !retryOfCrash) return problem(409, "conflict", { field: "status" });
  if (isExpired(p, now)) {
    await write(store, key, { ...p, status: "expired", error: "Expired before approval." }, etag);
    return problem(410, "proposal_expired");
  }

  // Claim. Losing this race means another click is already committing.
  const claimed: ConsoleProposal = { ...p, status: "approving", approvingSince: now.toISOString() };
  const claim = await store.setJSON(key, claimed, { onlyIfMatch: got.etag });
  if (!claim.modified || !claim.etag) return problem(409, "conflict", { field: "approving" });
  etag = claim.etag;

  const finish = async (patch: Partial<ConsoleProposal>) => {
    const next: ConsoleProposal = { ...claimed, ...patch, approvingSince: null };
    const ok = await write(store, key, next, etag);
    if (!ok) log({ ev: "approve_state_write_lost", status: next.status });
    return next;
  };

  try {
    // Re-validate the stored copy against the policy in THIS deploy (never trust what was stored).
    const input = { title: p.title, summary: p.summary, files: p.files };
    const policy = checkProposal(input);
    if (!policy.ok) {
      await finish({ status: "failed", error: "No longer allowed by the path policy." });
      return problem(400, "path_denied", { field: policy.problems[0]?.slice(0, 200) });
    }

    const headSha = await getHeadSha(gh);
    const head = await getCommit(gh, headSha);

    // An earlier attempt that crashed or timed out after the push may already have landed it.
    if (head.message.includes(`Proposal ${p.id} `)) {
      const done = await finish({ status: "committed", commitSha: headSha, decidedAt: now.toISOString(), decidedBy: user.id });
      return json({ proposal: proposalSummary(done) });
    }

    const headTree = await getTreeIndex(gh, headSha);
    if (headSha !== p.baseSha) {
      const baseTree = await getTreeIndex(gh, p.baseSha);
      const changed = p.files.filter((f) => blobSha(baseTree, f.path) !== blobSha(headTree, f.path));
      if (changed.length) {
        await finish({ status: "stale", error: "These files changed since the proposal was made." });
        return problem(409, "proposal_stale");
      }
    }
    const treeCheck = checkProposal(input, headTree);
    if (!treeCheck.ok) {
      await finish({ status: "failed", error: "The repository no longer matches this proposal." });
      return problem(400, "path_denied", { field: treeCheck.problems[0]?.slice(0, 200) });
    }

    const message = `Console: ${p.title}\n\n${p.summary}\n\nProposal ${p.id} by agent ${p.agent}, approved by owner.\n`;
    const out = await commitFiles(gh, { headSha, headTreeSha: head.treeSha, files: treeCheck.value.files, message });
    const done = await finish({ status: "committed", commitSha: out.commitSha, commitUrl: out.url, decidedAt: new Date().toISOString(), decidedBy: user.id, error: null });
    log({ ev: "approve_committed", agent: p.agent, files: p.files.length });
    return json({ proposal: proposalSummary(done) });
  } catch (e) {
    if (isStaleError(e)) {
      await finish({ status: "stale", error: "The branch moved during the commit." });
      return problem(409, "proposal_stale");
    }
    // Nothing reached the branch (or a retry will find it): back to pending so the owner can try again.
    log({ ev: "approve_github_error", status: e instanceof GitHubError ? e.status : "error" });
    await finish({ status: "pending", error: "GitHub didn't accept the commit. Nothing was changed." });
    return problem(502, "github_error");
  }

  async function write(s: Store, k: string, v: ConsoleProposal, match: string): Promise<boolean> {
    const w = await s.setJSON(k, v, { onlyIfMatch: match });
    if (w.modified && w.etag) etag = w.etag;
    return w.modified;
  }
});

function blobSha(tree: TreeIndex, path: string): string | null {
  const e = tree.get(path);
  return e ? `${e.type}:${e.mode}:${e.sha}` : null;
}

function log(o: Record<string, unknown>): void {
  console.log(JSON.stringify(o));
}

export const config: Config = {
  path: "/api/proposals/:id/approve",
  method: ["POST"],
  rateLimit: { windowSize: 60, windowLimit: 5, aggregateBy: ["ip", "domain"], action: "rate_limit" },
};
