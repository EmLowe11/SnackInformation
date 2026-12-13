// POST /api/agents/:name/chat: streaming chat with one agent (docs/06 §2). Owner: Otto.
//
// Request  JSON { conversationId?: uuid, message?: string, continue?: true }
// Response text/event-stream, events (data is JSON):
//   meta     { conversationId, agent, newConversation }
//   text     { text }                      model text delta (render with textContent only)
//   status   { code: "searching" }         a web search started
//   proposal { id, title, files }          a proposal was saved for review
//   notice   { code: "truncated" | "needs_continue" }
//   refusal  { message }                   replace any partial text with this message
//   error    { code }                      upstream_*, budget_exceeded, conflict, server_error
//   done     { conversationId, turns, needsContinue, stopReason }
//
// Everything that can fail before the model is called answers with a plain
// HTTP status first (401/403 guard, 503 kill switch, 404 agent, 400 input,
// 429 quota or budget, 409 conflict). After the stream starts, failures are
// `error` events. The system prompt and tool inputs never reach the browser.

import type { Config, Context } from "@netlify/functions";
import { guarded, type GuardUser } from "./_lib/auth.ts";
import { problem, readJson, securityHeaders } from "./_lib/http.ts";
import { openStore } from "./_lib/blobs.ts";
import { upstreamBase } from "./_lib/upstream.ts";
import { getAgent, type ResolvedAgent } from "./_lib/agents.ts";
import {
  MAX_CONTINUES,
  agentsEnabled,
  buildChatRequest,
  classifyStop,
  costOfUsage,
  createClient,
  estimateWorstCaseMicroUsd,
  streamOnce,
  toolsFor,
  upstreamErrorCode,
  type FinalMessage,
} from "./_lib/claude.ts";
import { bumpUserCounter, readLimits, reserve, settle, type KV } from "./_lib/budget.ts";
import { checkProposal, MAX_FILE_BYTES } from "./_lib/path-policy.ts";
import {
  GitHubError,
  PROPOSAL_TTL_MS,
  getBlobText,
  getHeadSha,
  getTreeIndex,
  newNonce,
  proposalKey,
  readGitHubConfig,
  type ConsoleProposal,
} from "./_lib/github.ts";
import type { Conversation } from "./_lib/types.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const MAX_TURNS = 30; // ADR 0004 §4
const MAX_MESSAGE_CHARS = 8000; // ASSUMPTION
const DAILY_MESSAGE_QUOTA = 200; // ASSUMPTION: per user per UTC day
const DAILY_PROPOSAL_QUOTA = 20; // ASSUMPTION: per user per UTC day
const BUSY_MS = 70_000; // longer than one function run (60 s)
const NO_NEW_CALL_AFTER_MS = 38_000; // leave room for a full call inside 60 s
const HARD_ABORT_MS = 54_000;
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

/** Conversation as stored: types.ts Conversation plus the two Console fields. */
interface StoredConversation extends Conversation {
  /** History ends where the API must be called again without a new user message (pause_turn or an unanswered tool_result). */
  needsContinue: boolean;
  /** A request owns this conversation until then (two tabs can't interleave). */
  busyUntil: string | null;
}

type Msg = { role: "user" | "assistant"; content: unknown };

const enc = new TextEncoder();
const env = (n: string) => process.env[n];

export default guarded({ need: "super_admin" }, async (req: Request, context: Context, user: GuardUser) => {
  if (!agentsEnabled()) return problem(503, "agents_disabled");
  const agent = getAgent(context.params?.name);
  if (!agent) return problem(404, "not_found");

  const body = await readJson(req, 64 * 1024);
  if (body instanceof Response) return body;
  const { conversationId, message, continue: cont } = body.data;
  if (cont !== undefined && cont !== true) return problem(400, "invalid_field", { field: "continue" });
  if (conversationId !== undefined && conversationId !== null && (typeof conversationId !== "string" || !UUID.test(conversationId)))
    return problem(400, "invalid_field", { field: "conversationId" });
  let text: string | null = null;
  if (cont !== true) {
    if (typeof message !== "string") return problem(400, "invalid_field", { field: "message" });
    text = message.replace(/\r\n/g, "\n").trim();
    if (!text || text.length > MAX_MESSAGE_CHARS || CONTROL.test(text)) return problem(400, "invalid_field", { field: "message" });
  } else if (message !== undefined) return problem(400, "invalid_field", { field: "message" });

  const apiKey = env("ANTHROPIC_API_KEY")?.trim();
  if (!apiKey) return problem(503, "agents_disabled");
  const limits = readLimits(env);
  if (!limits) return problem(503, "budget_not_configured");
  let baseURL: string;
  try {
    baseURL = upstreamBase("anthropic", context);
  } catch {
    return problem(503, "unavailable");
  }
  const conversations = openStore("conversations", context, { consistency: "strong" }) as unknown as ConvKV;
  const usage = openStore("usage", context, { consistency: "strong" }) as unknown as KV;

  // Load (or start) the conversation. The key always holds the verified sub.
  const now = new Date();
  let conv: StoredConversation | null = null;
  let etag: string | undefined;
  let newConversation = false;
  if (typeof conversationId === "string") {
    const got = await conversations.getWithMetadata(convKey(user.id, conversationId), { type: "json" });
    const c = got?.data as StoredConversation | undefined;
    if (!got || !c || c.agent !== agent.name || c.userId !== user.id) return problem(404, "not_found");
    if (c.busyUntil && Date.parse(c.busyUntil) > now.getTime()) return problem(409, "conflict", { field: "busy" });
    if (cont === true && !c.needsContinue) return problem(400, "invalid_field", { field: "continue" });
    if (cont !== true && c.needsContinue) return problem(409, "conflict", { field: "needs_continue" });
    if (!c.closed && c.turns < MAX_TURNS) {
      conv = c;
      etag = got.etag;
    } else if (cont === true) return problem(409, "conflict", { field: "closed" });
  } else if (cont === true) return problem(400, "invalid_field", { field: "continue" });
  if (!conv) {
    // ADR 0004 §4: 30 completed turns close a conversation; the next message starts a new one.
    newConversation = true;
    conv = {
      id: crypto.randomUUID(),
      agent: agent.name,
      userId: user.id,
      messages: [],
      turns: 0,
      closed: false,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      needsContinue: false,
      busyUntil: null,
    };
  }

  // Per-user daily quota, then claim the conversation (onlyIfNew / onlyIfMatch).
  if (!(await bumpUserCounter(usage, { userId: user.id, counter: "messages", limit: DAILY_MESSAGE_QUOTA, now })))
    return problem(429, "quota_exceeded");
  const claimed = { ...conv, busyUntil: new Date(now.getTime() + BUSY_MS).toISOString() };
  const claim = etag
    ? await conversations.setJSON(convKey(user.id, conv.id), claimed, { onlyIfMatch: etag })
    : await conversations.setJSON(convKey(user.id, conv.id), claimed, { onlyIfNew: true });
  if (!claim.modified || !claim.etag) return problem(409, "conflict");
  const claimEtag = claim.etag;
  const original = conv;

  const client = createClient({ apiKey, baseURL });
  const started = Date.now();
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), HARD_ABORT_MS);

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      const send = (event: string, data: unknown) => {
        if (!open) return;
        try {
          controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          open = false; // the page went away; keep going so the history is saved
        }
      };
      send("meta", { conversationId: original.id, agent: agent.name, newConversation });

      const messages: Msg[] = [...(original.messages as Msg[])];
      const startLen = messages.length;
      if (text !== null) messages.push({ role: "user", content: [{ type: "text", text }] });
      let needsContinue = false;
      let keep = true; // false → roll back this request's messages
      let stopReason: string | null = null;
      let calls = 0;
      const { maxUses } = toolsFor(agent.consoleTools);

      try {
        for (;;) {
          if (calls > MAX_CONTINUES || (calls > 0 && Date.now() - started > NO_NEW_CALL_AFTER_MS)) {
            needsContinue = true;
            send("notice", { code: "needs_continue" });
            break;
          }
          const params = buildChatRequest(agent, messages);
          const r = await reserve(usage, { userId: user.id, microUsd: estimateWorstCaseMicroUsd(params as never, maxUses), limits });
          if (!r.ok) {
            send("error", { code: "budget_exceeded", scope: r.scope });
            keep = calls > 0;
            needsContinue = calls > 0;
            break;
          }
          let msg: FinalMessage;
          try {
            msg = await streamOnce(client, params, {
              signal: abort.signal,
              onText: (t) => send("text", { text: t }),
              onSearch: () => send("status", { code: "searching" }),
            });
          } catch (e) {
            await settle(usage, r.reservation, null).catch(() => {}); // usage unknown: count the whole hold
            const code = upstreamErrorCode(e);
            log({ ev: "chat_upstream_error", agent: agent.name, code, calls });
            send("error", { code });
            keep = calls > 0;
            needsContinue = calls > 0;
            break;
          }
          calls++;
          await settle(usage, r.reservation, costOfUsage(msg.usage, String(params.model), msg.model));
          stopReason = msg.stop_reason;
          const kind = classifyStop(msg.stop_reason);
          // Check the stop reason before reading content.
          if (kind === "refusal") {
            log({ ev: "chat_refusal", agent: agent.name, category: msg.stop_details?.category ?? null });
            send("refusal", { message: "The assistant couldn't help with that request." });
            keep = calls > 1;
            needsContinue = calls > 1;
            break;
          }
          if (kind === "truncated") {
            // A cut-off tool input is never stored or acted on; keep only the text.
            const textOnly = msg.content.filter((b) => b.type === "text" && typeof b.text === "string" && b.text);
            if (textOnly.length) messages.push({ role: "assistant", content: textOnly });
            else keep = calls > 1;
            needsContinue = !textOnly.length && calls > 1;
            send("notice", { code: "truncated" });
            break;
          }
          if (kind === "unknown") {
            log({ ev: "chat_unknown_stop", agent: agent.name, stop: String(msg.stop_reason).slice(0, 40) });
            send("error", { code: "server_error" });
            keep = calls > 1;
            needsContinue = calls > 1;
            break;
          }
          messages.push({ role: "assistant", content: msg.content });
          if (kind === "done") break;
          if (kind === "pause") continue; // same tools, no new user message
          // tool_use: answer every client tool_use block in one user message.
          const results = [];
          for (const b of msg.content) {
            if (b.type !== "tool_use") continue;
            const res = await runTool(agent, b, { user, context, conversationId: original.id, usage, send });
            results.push({ type: "tool_result", tool_use_id: String(b.id), content: res.content, ...(res.isError ? { is_error: true } : {}) });
          }
          if (!results.length) break; // tool_use with only server tools: nothing to answer
          messages.push({ role: "user", content: results });
        }
      } catch (e) {
        log({ ev: "chat_error", agent: agent.name, err: (e as Error)?.name ?? "error" });
        send("error", { code: "server_error" });
        keep = calls > 0;
        needsContinue = calls > 0;
      } finally {
        clearTimeout(timer);
      }

      // Save (or roll back) with onlyIfMatch on our claim; a lost race is 409 conflict.
      const finalMessages = keep ? messages : messages.slice(0, startLen);
      const addedTurn = keep && text !== null ? 1 : 0;
      const turns = original.turns + addedTurn;
      const saved: StoredConversation = {
        ...original,
        messages: finalMessages,
        turns,
        closed: turns >= MAX_TURNS,
        needsContinue: keep ? needsContinue : original.needsContinue,
        busyUntil: null,
        updatedAt: new Date().toISOString(),
      };
      try {
        const w = await conversations.setJSON(convKey(user.id, original.id), saved, { onlyIfMatch: claimEtag });
        if (!w.modified) send("error", { code: "conflict" });
      } catch {
        send("error", { code: "server_error" });
      }
      log({ ev: "chat", agent: agent.name, calls, stop: stopReason, kept: keep, ms: Date.now() - started });
      send("done", { conversationId: original.id, turns, closed: saved.closed, needsContinue: saved.needsContinue, stopReason });
      if (open) controller.close();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      ...securityHeaders(),
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  });
});

export const config: Config = {
  path: "/api/agents/:name/chat",
  method: ["POST"],
  rateLimit: { windowSize: 60, windowLimit: 20, aggregateBy: ["ip", "domain"], action: "rate_limit" },
};

// ---------------------------------------------------------------------------

interface ConvKV {
  getWithMetadata(key: string, opts: { type: "json" }): Promise<{ data: unknown; etag?: string } | null>;
  setJSON(key: string, value: unknown, opts?: { onlyIfMatch?: string; onlyIfNew?: boolean }): Promise<{ modified: boolean; etag?: string }>;
}

function convKey(userId: string, id: string): string {
  if (!UUID.test(id) || !UUID.test(userId)) throw new Error("bad key");
  return `c/${userId}/${id}`;
}

function log(o: Record<string, unknown>): void {
  console.log(JSON.stringify(o)); // events and counts only: never prompts, text, tokens or user data
}

interface ToolEnv {
  user: GuardUser;
  context: Context;
  conversationId: string;
  usage: KV;
  send: (event: string, data: unknown) => void;
}

/** Runs one client tool call. Only propose_change exists, and only for agents granted it. */
async function runTool(agent: ResolvedAgent, block: Record<string, unknown>, t: ToolEnv): Promise<{ content: string; isError: boolean }> {
  if (block.name !== "propose_change" || !agent.consoleTools.includes("propose_change"))
    return { content: "Unknown tool. Nothing was done.", isError: true };
  const nothing = "Nothing was saved.";
  const shape = checkProposal(block.input);
  if (!shape.ok) return { content: `${nothing} Fix these and call propose_change again:\n- ${shape.problems.slice(0, 15).join("\n- ")}`, isError: true };

  const gh = readGitHubConfig(env, safeBase("github", t.context));
  if (!gh) return { content: `Proposals are turned off on this site (no repository access). ${nothing}`, isError: true };
  if (!(await bumpUserCounter(t.usage, { userId: t.user.id, counter: "proposals", limit: DAILY_PROPOSAL_QUOTA })))
    return { content: `The daily proposal limit is reached. ${nothing}`, isError: true };

  try {
    const baseSha = await getHeadSha(gh);
    const tree = await getTreeIndex(gh, baseSha);
    const full = checkProposal(block.input, tree);
    if (!full.ok) return { content: `${nothing} Fix these and call propose_change again:\n- ${full.problems.slice(0, 15).join("\n- ")}`, isError: true };
    const baseFiles: ConsoleProposal["baseFiles"] = [];
    for (const f of full.value.files) {
      if (f.action === "create") {
        baseFiles.push({ path: f.path, content: null });
        continue;
      }
      const text = await getBlobText(gh, tree.get(f.path)!.sha);
      if (new TextEncoder().encode(text).length > MAX_FILE_BYTES) return { content: `${f.path} is too large to review here. ${nothing}`, isError: true };
      baseFiles.push({ path: f.path, content: text });
    }
    const now = new Date();
    const p: ConsoleProposal = {
      id: crypto.randomUUID(),
      agent: agent.name,
      conversationId: t.conversationId,
      title: full.value.title,
      summary: full.value.summary,
      files: full.value.files,
      baseSha,
      status: "pending",
      nonce: newNonce(),
      createdBy: t.user.id,
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + PROPOSAL_TTL_MS).toISOString(),
      decidedAt: null,
      decidedBy: null,
      commitSha: null,
      error: null,
      baseFiles,
      approvingSince: null,
      commitUrl: null,
    };
    const store = openStore("proposals", t.context, { consistency: "strong" });
    const w = await store.setJSON(proposalKey(p.id), p, { onlyIfNew: true });
    if (!w.modified) return { content: `Couldn't save the proposal. ${nothing}`, isError: true };
    t.send("proposal", { id: p.id, title: p.title, files: p.files.length });
    log({ ev: "proposal_saved", agent: agent.name, files: p.files.length });
    return { content: `Proposal ${p.id} saved for owner review. Nothing is committed until the owner approves it in the Console.`, isError: false };
  } catch (e) {
    log({ ev: "proposal_error", agent: agent.name, status: e instanceof GitHubError ? e.status : "error" });
    return { content: `Couldn't read the repository to check the change. ${nothing}`, isError: true };
  }
}

function safeBase(service: "github", context: Context): string {
  try {
    return upstreamBase(service, context);
  } catch {
    return "";
  }
}
