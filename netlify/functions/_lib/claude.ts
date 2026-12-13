// Claude API for the Agent Console (and the price table the budget uses).
// Owner: Otto. Server side only; the key is ANTHROPIC_API_KEY (Functions scope,
// production context only). Facts from docs/00 and the claude-api-integration
// skill (2026-12): exact model IDs only; thinking always on for Opus 5.5 (omit
// `thinking`); set output_config.effort explicitly; tool_choice `auto` only
// (forced any/tool → 400); refusal fallback via the beta header and
// `fallbacks: "default"`; check stop_reason before reading content.

import Anthropic from "@anthropic-ai/sdk";
import type { MicroUsd, UsageTotals } from "./types.ts";

// ---------------------------------------------------------------------------
// Models: one alias table, in server code only (docs/06 §1).
// ---------------------------------------------------------------------------

export const MODEL_ALIASES = {
  opus: "claude-opus-5-5",
  sonnet: "claude-sonnet-5-5",
  haiku: "claude-haiku-5-5",
  fable: "claude-fable-5-2",
} as const;
export type ModelAlias = keyof typeof MODEL_ALIASES;
export type ModelId = (typeof MODEL_ALIASES)[ModelAlias];
export const DEFAULT_ALIAS: ModelAlias = "opus";

/**
 * Prices in micro-USD per million tokens (integers). Source: docs/00 and the
 * rate-spend-limits skill (2026-12-13). Cache reads on Opus 5.5 are $0.20/MTok
 * (docs/00). ASSUMPTION: the other cache prices are not in our notes, so the
 * ledger uses conservative upper bounds: cache reads at the full input price,
 * cache writes at 1.25 × input. Over-counting spend is the safe direction.
 */
export const PRICES: Record<ModelId, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  "claude-opus-5-5": { input: 4_000_000, output: 20_000_000, cacheRead: 200_000, cacheWrite: 5_000_000 },
  "claude-sonnet-5-5": { input: 2_000_000, output: 10_000_000, cacheRead: 2_000_000, cacheWrite: 2_500_000 },
  "claude-haiku-5-5": { input: 100_000, output: 500_000, cacheRead: 100_000, cacheWrite: 125_000 },
  "claude-fable-5-2": { input: 8_000_000, output: 40_000_000, cacheRead: 8_000_000, cacheWrite: 10_000_000 },
};
/** $10 per 1,000 searches. */
export const WEB_SEARCH_MICRO_USD: MicroUsd = 10_000;
/** The most expensive row: used when a response names a model we don't price. */
const MAX_PRICE = PRICES["claude-fable-5-2"];

const MODEL_IDS = new Set<string>(Object.values(MODEL_ALIASES));

/** alias or full ID → model ID. `inherit` or missing → the default alias. Anything else throws. */
export function resolveModel(model: string | null | undefined): ModelId {
  if (model == null || model === "" || model === "inherit") return MODEL_ALIASES[DEFAULT_ALIAS];
  if (Object.hasOwn(MODEL_ALIASES, model)) return MODEL_ALIASES[model as ModelAlias];
  if (MODEL_IDS.has(model)) return model as ModelId;
  throw new Error(`model not on the allow-list: ${model}`);
}

export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORTS)[number];
export function resolveEffort(effort: string | null | undefined): Effort {
  if (effort == null || effort === "") return "medium";
  if ((EFFORTS as readonly string[]).includes(effort)) return effort as Effort;
  throw new Error(`unknown effort: ${effort}`);
}

// ---------------------------------------------------------------------------
// Per-request caps (docs/06 §2, rate-spend-limits)
// ---------------------------------------------------------------------------

export const CHAT_MAX_TOKENS = 8000;
export const CHAT_WEB_SEARCH_MAX_USES = 3;
/** pause_turn and tool_result continues within one chat request. */
export const MAX_CONTINUES = 3;
export const FALLBACK_BETA = "server-side-fallback-2026-07-01";
/** ASSUMPTION: input tokens one search can add (results are billed as input in the same call). */
export const SEARCH_INPUT_ALLOWANCE_TOKENS = 25_000;

// ---------------------------------------------------------------------------
// Console tools: at most one per agent, never both (agent-safety).
// ---------------------------------------------------------------------------

export type ConsoleTool = "web_search" | "propose_change";

export const PROPOSE_CHANGE_TOOL = {
  name: "propose_change",
  description:
    "Propose file changes for the owner to review. Nothing is committed until the owner approves. " +
    "Send complete file contents. Allowed: src/** front-end files (.html .css .json .svg .md; .js only under src/js/), " +
    "docs/**/*.md, data/*.json. Server code, config, agents, knowledge and the Console screens are refused.",
  strict: true,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["title", "summary", "files"],
    properties: {
      title: { type: "string", description: "One line, under 120 characters." },
      summary: { type: "string", description: "What changes and why, in plain words." },
      files: {
        type: "array",
        description: "1 to 10 files.",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["path", "action", "content"],
          properties: {
            path: { type: "string" },
            action: { type: "string", enum: ["create", "update", "delete"] },
            content: { type: "string", description: "The full new file text. Empty string for delete." },
          },
        },
      },
    },
  },
} as const;

export function webSearchTool(maxUses = CHAT_WEB_SEARCH_MAX_USES) {
  return {
    type: "web_search_20260318",
    name: "web_search",
    max_uses: maxUses,
    allowed_callers: ["direct"],
    user_location: { type: "approximate", city: "Sanford", region: "Florida", country: "US", timezone: "America/New_York" },
  } as const;
}

/** Throws on both tools or an unknown one: the registry build refuses those too. */
export function toolsFor(consoleTools: readonly string[]): { tools: unknown[]; maxUses: number } {
  const set = new Set(consoleTools);
  for (const t of set) if (t !== "web_search" && t !== "propose_change") throw new Error(`unknown console tool ${t}`);
  if (set.has("web_search") && set.has("propose_change")) throw new Error("web_search and propose_change together");
  if (set.has("web_search")) return { tools: [webSearchTool()], maxUses: CHAT_WEB_SEARCH_MAX_USES };
  if (set.has("propose_change")) return { tools: [PROPOSE_CHANGE_TOOL], maxUses: 0 };
  return { tools: [], maxUses: 0 };
}

// ---------------------------------------------------------------------------
// Request builder
// ---------------------------------------------------------------------------

export interface ChatAgent {
  name: string;
  model: string;
  effort: string;
  consoleTools: readonly string[];
  systemPrompt: string;
}

export function buildChatRequest(agent: ChatAgent, messages: unknown[]) {
  const { tools } = toolsFor(agent.consoleTools);
  const params: Record<string, unknown> = {
    model: resolveModel(agent.model),
    max_tokens: CHAT_MAX_TOKENS,
    // The prompt stays server-side; cached because it is large and repeats every turn.
    system: [{ type: "text", text: agent.systemPrompt, cache_control: { type: "ephemeral" } }],
    messages,
    output_config: { effort: resolveEffort(agent.effort) },
    fallbacks: "default",
    betas: [FALLBACK_BETA],
    stream: true,
  };
  if (tools.length) {
    params.tools = tools;
    params.tool_choice = { type: "auto" };
  }
  return params;
}

// ---------------------------------------------------------------------------
// Cost: worst case before the call, real usage after it.
// ---------------------------------------------------------------------------

function micro(tokens: number, pricePerMTok: number): number {
  return Math.ceil((Math.max(0, tokens) * pricePerMTok) / 1_000_000);
}

/**
 * Worst case for one call (rate-spend-limits): input estimate + max_tokens at the
 * output price + max_uses × ($0.01 + the input a search adds). The input estimate
 * is 1 token per 3 UTF-8 bytes of the JSON body (English averages about 4).
 */
export function estimateWorstCaseMicroUsd(params: { model: string; max_tokens: number; [k: string]: unknown }, maxUses: number): MicroUsd {
  const price = PRICES[resolveModel(params.model)];
  const { model: _m, max_tokens: _x, ...rest } = params;
  const bytes = new TextEncoder().encode(JSON.stringify(rest)).length;
  const inputTokens = Math.ceil(bytes / 3) + maxUses * SEARCH_INPUT_ALLOWANCE_TOKENS;
  return micro(inputTokens, price.input) + micro(params.max_tokens, price.output) + maxUses * WEB_SEARCH_MICRO_USD;
}

export function emptyTotals(): UsageTotals {
  return { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, webSearches: 0, costMicroUsd: 0 };
}

export function addTotals(a: UsageTotals, b: UsageTotals): UsageTotals {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
    webSearches: a.webSearches + b.webSearches,
    costMicroUsd: a.costMicroUsd + b.costMicroUsd,
  };
}

function priceFor(model: unknown) {
  return typeof model === "string" && Object.hasOwn(PRICES, model) ? PRICES[model as ModelId] : MAX_PRICE;
}

type UsageLike = {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  server_tool_use?: { web_search_requests?: number | null } | null;
  iterations?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number; model?: string | null }[] | null;
};

/**
 * Prices a response's `usage`. With a server-side fallback the answering model
 * can differ from the requested one, so: the top-level usage is priced at the
 * dearer of the requested and the reported model, the per-iteration breakdown
 * is priced per model, and the ledger takes the larger of the two. Unknown
 * models are priced at the most expensive row.
 */
export function costOfUsage(usage: UsageLike | null | undefined, requestedModel: string, reportedModel?: string | null): UsageTotals {
  const u = usage ?? {};
  const t = {
    inputTokens: u.input_tokens ?? 0,
    outputTokens: u.output_tokens ?? 0,
    cacheReadTokens: u.cache_read_input_tokens ?? 0,
    cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
    webSearches: u.server_tool_use?.web_search_requests ?? 0,
  };
  const a = priceFor(requestedModel);
  const b = priceFor(reportedModel ?? requestedModel);
  const p = { input: Math.max(a.input, b.input), output: Math.max(a.output, b.output), cacheRead: Math.max(a.cacheRead, b.cacheRead), cacheWrite: Math.max(a.cacheWrite, b.cacheWrite) };
  const top =
    micro(t.inputTokens, p.input) + micro(t.outputTokens, p.output) + micro(t.cacheReadTokens, p.cacheRead) + micro(t.cacheWriteTokens, p.cacheWrite);
  let iter = 0;
  for (const it of u.iterations ?? []) {
    const ip = priceFor(it.model ?? reportedModel ?? requestedModel);
    iter += micro(it.input_tokens ?? 0, ip.input) + micro(it.output_tokens ?? 0, ip.output) + micro(it.cache_read_input_tokens ?? 0, ip.cacheRead) + micro(it.cache_creation_input_tokens ?? 0, ip.cacheWrite);
  }
  return { ...t, costMicroUsd: Math.max(top, iter) + t.webSearches * WEB_SEARCH_MICRO_USD };
}

// ---------------------------------------------------------------------------
// Stop reasons (knowledge/agent-console-engineer/docs/claude-stop-reasons.md)
// ---------------------------------------------------------------------------

export type StopKind = "done" | "pause" | "tool_use" | "refusal" | "truncated" | "unknown";

export function classifyStop(stopReason: string | null | undefined): StopKind {
  switch (stopReason) {
    case "end_turn":
    case "stop_sequence":
      return "done";
    case "pause_turn":
      return "pause";
    case "tool_use":
      return "tool_use";
    case "refusal":
      return "refusal";
    case "max_tokens":
    case "model_context_window_exceeded":
      return "truncated";
    default:
      return "unknown";
  }
}

/** Upstream failure → a short code for the owner. Never echoes the upstream body. */
export function upstreamErrorCode(err: unknown): "upstream_auth" | "upstream_rate_limited" | "upstream_overloaded" | "upstream_bad_request" | "upstream_timeout" | "upstream_unavailable" {
  const e = err as { status?: number; name?: string; error?: { error?: { type?: string } }; message?: string } | null;
  const type = e?.error?.error?.type;
  if (e?.name === "APIUserAbortError" || e?.name === "AbortError" || e?.name === "TimeoutError" || e?.name === "APIConnectionTimeoutError") return "upstream_timeout";
  if (type === "overloaded_error" || e?.status === 529) return "upstream_overloaded";
  if (e?.status === 401 || e?.status === 403) return "upstream_auth";
  if (e?.status === 429 || type === "rate_limit_error") return "upstream_rate_limited";
  if (e?.status === 400 || e?.status === 413 || e?.status === 422 || type === "invalid_request_error") return "upstream_bad_request";
  if (typeof e?.message === "string" && /overloaded/i.test(e.message)) return "upstream_overloaded";
  return "upstream_unavailable";
}

// ---------------------------------------------------------------------------
// Client and streaming
// ---------------------------------------------------------------------------

export interface ClientOptions {
  apiKey: string;
  baseURL: string;
  fetch?: typeof fetch;
}

export function createClient(opts: ClientOptions): Anthropic {
  return new Anthropic({
    apiKey: opts.apiKey,
    baseURL: opts.baseURL,
    // One SDK retry at most: the function has 60 s in total.
    maxRetries: 1,
    timeout: 50_000,
    ...(opts.fetch ? { fetch: opts.fetch } : {}),
  });
}

export interface StreamHooks {
  onText?: (text: string) => void;
  onSearch?: () => void;
  signal?: AbortSignal;
}

export interface FinalMessage {
  id?: string;
  model?: string;
  content: Record<string, unknown>[];
  stop_reason: string | null;
  stop_details?: { category?: string | null } | null;
  usage?: UsageLike;
}

/** One streamed call. Text deltas go to onText; tool inputs stay on the server. */
export async function streamOnce(client: Anthropic, params: Record<string, unknown>, hooks: StreamHooks = {}): Promise<FinalMessage> {
  // The SDK's param types trail the API (fallbacks, allowed_callers): build the body ourselves.
  const { stream: _s, ...body } = params;
  const stream = client.beta.messages.stream(body as never, hooks.signal ? { signal: hooks.signal } : undefined);
  stream.on("text", (delta: string) => hooks.onText?.(delta));
  stream.on("streamEvent", (ev: { type: string; content_block?: { type?: string; name?: string } }) => {
    if (ev.type === "content_block_start" && ev.content_block?.type === "server_tool_use" && ev.content_block.name === "web_search") hooks.onSearch?.();
  });
  const msg = await stream.finalMessage();
  return msg as unknown as FinalMessage;
}

// ---------------------------------------------------------------------------
// Kill switch (agent-safety): only the exact value "true" turns agents on.
// Deploy previews set AGENTS_ENABLED=false and have no ANTHROPIC_API_KEY.
// ---------------------------------------------------------------------------

export function agentsEnabled(get: (n: string) => string | undefined = (n) => process.env[n]): boolean {
  return get("AGENTS_ENABLED")?.trim() === "true";
}
