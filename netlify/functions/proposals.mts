// Proposals for owner review (docs/06 §3). Owner: Otto.
//   GET  /api/proposals             newest first, no file contents
//   GET  /api/proposals/:id         full files, diff against base_sha, and the one-time nonce while pending
//   POST /api/proposals/:id/reject  body { nonce }  (Origin check by guarded())
// GET never changes state: an expired proposal is shown as `expired` but only
// written as such by Approve or Reject.
import type { Config, Context } from "@netlify/functions";
import { guarded, type GuardUser } from "./_lib/auth.ts";
import { json, problem, readJson } from "./_lib/http.ts";
import { openStore } from "./_lib/blobs.ts";
import { PROPOSAL_ID, diffProposal, isExpired, proposalKey, proposalSummary, sameNonce, type ConsoleProposal } from "./_lib/github.ts";

const LIST_MAX = 50;

function shown(p: ConsoleProposal, now: Date): ConsoleProposal {
  return p.status === "pending" && isExpired(p, now) ? { ...p, status: "expired" } : p;
}

export default guarded({ need: "super_admin" }, async (req: Request, context: Context, user: GuardUser) => {
  const store = openStore("proposals", context, { consistency: "strong" });
  const id = context.params?.id;
  const now = new Date();
  const isReject = new URL(req.url).pathname.endsWith("/reject");

  if (req.method === "GET" && !id) {
    const { blobs } = await store.list({ prefix: "prop/" });
    const all: ConsoleProposal[] = [];
    for (const b of blobs) {
      const p = (await store.get(b.key, { type: "json" })) as ConsoleProposal | null;
      if (p && typeof p.id === "string") all.push(p);
    }
    all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return json({ proposals: all.slice(0, LIST_MAX).map((p) => proposalSummary(shown(p, now))) });
  }

  if (typeof id !== "string" || !PROPOSAL_ID.test(id)) return problem(404, "not_found");

  if (req.method === "GET" && !isReject) {
    const p = (await store.get(proposalKey(id), { type: "json" })) as ConsoleProposal | null;
    if (!p) return problem(404, "not_found");
    const s = shown(p, now);
    return json({
      proposal: {
        ...proposalSummary(s),
        files: s.files.map((f) => ({ path: f.path, action: f.action, content: f.content })),
        diff: diffProposal(s),
        // The nonce is needed by Approve and Reject; only handed out while the proposal can still be decided.
        nonce: s.status === "pending" || s.status === "stale" ? s.nonce : null,
      },
    });
  }

  if (req.method === "POST" && isReject) {
    const body = await readJson(req, 4 * 1024);
    if (body instanceof Response) return body;
    const got = await store.getWithMetadata(proposalKey(id), { type: "json" });
    const p = got?.data as ConsoleProposal | undefined;
    if (!got || !p) return problem(404, "not_found");
    if (!sameNonce(body.data.nonce, p.nonce)) return problem(403, "bad_nonce");
    if (p.status !== "pending" && p.status !== "stale") return problem(409, "conflict", { field: "status" });
    const next: ConsoleProposal = { ...p, status: "rejected", decidedAt: now.toISOString(), decidedBy: user.id };
    const w = await store.setJSON(proposalKey(id), next, { onlyIfMatch: got.etag! });
    if (!w.modified) return problem(409, "conflict");
    return json({ proposal: proposalSummary(next) });
  }

  return problem(405, "method_not_allowed");
});

export const config: Config = {
  path: ["/api/proposals", "/api/proposals/:id", "/api/proposals/:id/reject"],
  method: ["GET", "POST"],
  rateLimit: { windowSize: 60, windowLimit: 60, aggregateBy: ["ip", "domain"], action: "rate_limit" },
};
