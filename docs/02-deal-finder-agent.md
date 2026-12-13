# 02 — Deal-finder agent: Claude web search from a Netlify Function

Goal: an agent that searches the web for current snack/drink deals and
returns them as **structured data** (store, product, prices, pack size,
shipping/pickup, membership, **direct link**, **time checked**) without
breaking Netlify's function time limits.

## Facts from the official docs that shape the design

**Claude web search tool** (platform.claude.com, web-search-tool):

- Add `{ "type": "web_search_20260318", "name": "web_search" }` to `tools`.
  `_20260209` and later add *dynamic filtering* (Claude runs code to filter
  results before they enter context, fewer tokens); `_20260318` adds
  `response_inclusion`. Basic `web_search_20250305` has no filtering.
- Options: `max_uses` (cap searches per turn), `allowed_domains` **or**
  `blocked_domains` (not both), `user_location`
  (`{type:"approximate", city, region, country, timezone}`).
- Response blocks: `server_tool_use` (the query), `web_search_tool_result`
  whose `content` is a list of `web_search_result` items with `url`, `title`,
  `page_age`, `encrypted_content`; Claude's text carries `citations`
  (`web_search_result_location` with `url`, `title`, `cited_text`).
- Errors do **not** raise: HTTP 200 with `content` = an error object
  (`too_many_requests`, `invalid_tool_input`, `max_uses_exceeded`,
  `query_too_long`, `request_too_large`, `unavailable`). Branch on
  "list vs object" before indexing.
- Long turns may stop with `stop_reason: "pause_turn"`: send the assistant
  content back unchanged as the next assistant message and call again (no
  extra "continue" user message). Cap the number of resumes.
- **Price: $10 per 1,000 searches** plus normal token costs; search results
  count as input tokens. Failed searches are not billed.
- An org admin can disable web search in the Claude Console; requests then
  fail with a 400.
- Citations are always on for web search, and **structured outputs
  (`output_config.format`) are incompatible with citations** (400). So do not
  combine `output_config.format` with the web search tool in one request.
  Two safe patterns follow.

**Netlify Functions** (docs.netlify.com, functions configuration):

| Function type | Limit |
|---|---|
| Synchronous | 60 s (not configurable) |
| Streaming response | 60 s, 20 MB response |
| Scheduled | 30 s |
| Background (`config.background = true`) | 15 min; client gets an immediate `202`; retried after 1 min, then 2 min on error; request payload ≤ 256 KB |
| Buffered request/response payload | 6 MB |

A multi-store deal search (5–15 searches plus reasoning) can exceed 60 s.
**Run deal searches in background functions, one per product, with
checkpoints in Netlify Blobs; the page polls for results**
([adr/0002-deal-search-fan-out.md](adr/0002-deal-search-fan-out.md)). Only a
`super_admin` may start a paid search ([adr/0003-supabase-auth.md](adr/0003-supabase-auth.md), Q21).

## Recommended request shape

Model: the deal-finder agent's alias from its frontmatter (`sonnet`), mapped
to a model ID in server code only (no model IDs in docs). Set `effort`
explicitly (`low` for routine sweeps, `medium` for normal
searches). Thinking cannot be disabled on this model; leave `thinking`
unset. For refusals, Anthropic recommends the server-side fallback
(`fallbacks: "default"` with beta `server-side-fallback-2026-07-01`) and
always checking `stop_reason` before reading content.

**Pattern A (one call): web search + a strict "report" tool.**
Give Claude the web search tool plus one client tool, `submit_deals`, with
`strict: true` and a JSON schema. Instruct it to search, then call
`submit_deals` exactly once. Forced `tool_choice` (`any`/`tool`) returns a 400
on Opus 5.5, so use `auto` and say it in the prompt. When the response stops
with `tool_use` for `submit_deals`, its `input` is schema-valid JSON. (Strict
tool use constrains only the tool input, so it does not conflict with
citations; confirm with one test request before relying on it.)

**Pattern B (two calls): research, then extract.**
Call 1: web search, free text with citations. Call 2: no tools,
`output_config.format` with the deal schema (`client.messages.parse()` in the
TypeScript SDK) over call 1's text and citation URLs. More tokens, but each
step is simple. Use B if A misbehaves.

### Deal schema (keep it flat; all fields required)

Structured-output limits: `additionalProperties: false` on every object; no
`minimum`/`maximum`/`minLength` (the SDK strips and checks them locally);
at most 24 optional parameters across strict schemas; enums may come back with
different capitalization, so compare case-insensitively.

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["deals", "notes"],
  "properties": {
    "notes": { "type": "string" },
    "deals": {
      "type": "array",
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": ["product_name", "brand", "store", "url", "sale_price_cents",
                     "regular_price_cents", "units_per_pack", "unit_size",
                     "fulfillment", "shipping_cost_cents", "membership_required",
                     "membership_name", "deal_ends", "evidence"],
        "properties": {
          "product_name": { "type": "string" },
          "brand": { "type": "string" },
          "store": { "type": "string", "enum": ["Sams Club", "Costco", "BJs", "Walmart", "Amazon", "Target", "Publix", "Vistar", "Other"] },
          "url": { "type": "string", "format": "uri" },
          "sale_price_cents": { "type": ["integer", "null"] },
          "regular_price_cents": { "type": ["integer", "null"] },
          "units_per_pack": { "type": ["integer", "null"] },
          "unit_size": { "type": "string" },
          "fulfillment": { "type": "string", "enum": ["pickup", "shipping", "delivery", "in_store_only", "unknown"] },
          "shipping_cost_cents": { "type": ["integer", "null"] },
          "membership_required": { "type": "boolean" },
          "membership_name": { "type": "string" },
          "deal_ends": { "type": "string" },
          "evidence": { "type": "string" }
        }
      }
    }
  }
}
```

Note: each `["integer","null"]` counts toward the 16 union-type parameter limit
across strict schemas in one request — this schema uses 4.

### One deal format (owner approved A15, 2026-12-13)

The model reports **integer cents** (`$15.98` → `1598`), `null` when the page
doesn't say, and `fulfillment: "unknown"` when it can't tell pickup from
shipping. It never guesses. The server turns each kept deal into the one
record format used everywhere (`prices` store, history, alerts):

| Field | Type | Set by |
|---|---|---|
| `productName`, `brand`, `store`, `url`, `unitSize`, `dealEnds`, `evidence` | string | model, checked |
| `salePriceCents`, `regularPriceCents` | integer cents or `null` | model, checked |
| `unitsPerPack` | integer > 0 (otherwise dropped) | model, checked |
| `fulfillment` | `pickup` · `shipping` · `delivery` · `in_store_only` · `unknown` | model |
| `shippingCents` | integer cents, or `null` when unknown | model; `0` for pickup and in-store |
| `membershipRequired`, `membershipName` | boolean, string | model. The fee is never in cost per unit (D9) |
| `costPerUnitHc` | integer, **hundredths of a cent** (1 = $0.0001) | **server**, from `money.mjs` |
| `costIncludesShipping` | boolean (`false` when shipping is unknown) | server |
| `source` | `owner` · `receipt` · `agent_lead` · `import` | server (`agent_lead` here) |
| `status` | `unconfirmed` until the owner confirms, then `confirmed` | server |
| `checkedAt`, `pageAge` | ISO time | server, search results |

Checked by `knowledge/deal-finder/examples/validate-deals.mjs`.

### Server-side post-processing (never trust the model for these)

- **`checked_at`**: set by the function (`new Date().toISOString()`) when the
  response arrives. Also store each result's `page_age` from the search
  results as "page last updated".
- **URL check**: keep a deal only if its `url` (or same host + path) appears
  in a `web_search_result.url` or a citation URL from this response. This
  removes invented links.
- **Math**: compute percent off, cost per unit and profit yourself (see
  [03-true-cost-and-profit.md](03-true-cost-and-profit.md)); the model only
  supplies raw numbers.
- Label every agent result **"lead — verify on the store page"** in the UI.

### Sketch (TypeScript, Netlify background function)

Illustrative only; pin `@anthropic-ai/sdk` and confirm names against the SDK
before shipping.

```ts
// netlify/functions/deal-search.mts
import Anthropic from "@anthropic-ai/sdk";
import { openStore } from "./_lib/blobs.ts";
import type { Config, Context } from "@netlify/functions";

const client = new Anthropic(); // reads ANTHROPIC_API_KEY from the Functions env

export default async (req: Request, context: Context) => {
  const { jobId, productId } = await req.json();      // guard: internal secret + super_admin token (ADR 0002, 0003)
  const jobs = openStore("deal-jobs", context, { consistency: "strong" });

  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: query }];
  let response;
  for (let i = 0; i < 4; i++) {                       // cap pause_turn resumes
    response = await client.beta.messages.create({
      model: modelFor("deal-finder"),                  // alias from frontmatter → ID in server code
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium" },
      system: DEAL_FINDER_SYSTEM_PROMPT,               // store list, Sanford FL, "call submit_deals once"
      tools: [
        { type: "web_search_20260318", name: "web_search", max_uses: 8,
          allowed_callers: ["direct"],   // default on 20260209+ is code execution (dynamic filtering)
          user_location: { type: "approximate", city: "Sanford", region: "Florida",
                           country: "US", timezone: "America/New_York" } },
        { name: "submit_deals", description: "Report the deals you found.",
          strict: true, input_schema: DEAL_SCHEMA },
      ],
      messages,
    });
    if (response.stop_reason !== "pause_turn") break;
    messages.push({ role: "assistant", content: response.content });
  }
  // check stop_reason: "refusal" / "max_tokens" / "pause_turn" (gave up) → record failure
  // find tool_use block named submit_deals → validate → URL check → compute math
  // record usage.input_tokens, usage.output_tokens, usage.server_tool_use.web_search_requests
  await jobs.setJSON(jobId, { status: "done", checkedAt: new Date().toISOString(), /* deals */ });
};

export const config: Config = { background: true, path: "/api/deal-search-run" };
```

Flow ([ADR 0002](adr/0002-deal-search-fan-out.md)): `POST /api/deal-search`
(synchronous: token and `super_admin` check, rate and spend budget, create
`jobId` with one task per product in Blobs, start one background run per
product with the internal secret and the user's token) → returns `{ jobId }`
→ page polls `GET /api/deal-jobs/:id` every 3–5 s → shows results product by
product. Each background run claims its task with a conditional write and
checkpoints after every turn, so Netlify's retries never pay twice.

### Prompt guidance (system prompt for the deal finder)

- Location: Sanford / north Orlando, FL; preferred stores in order; pickup
  vs shipping matters.
- Target list: the owner's product list (name, brand, size, UPC) from the
  catalog, not open-ended "find snacks".
- Report pack count and unit size exactly as the page states; use `null`
  when unknown instead of guessing.
- Prefer the retailer's own product page as `url`; never a search-results
  page or a coupon aggregator if the retailer page exists.
- Do not search or report Amazon prices for tracking purposes (see
  [01-price-data-sources.md](01-price-data-sources.md)); a plain Amazon link
  for the owner to check manually is fine.

### Cost per run (estimate; measure real `usage`)

With `max_uses: 8`: searches ≤ 8 × $0.01 = $0.08; input ~20–40k tokens on
Opus 5.5 ($4/M) ≈ $0.08–$0.16; output ~2–4k tokens ($20/M) ≈ $0.04–$0.08.
Roughly **$0.20–$0.35 per multi-store search** on Opus; about half the token
cost on Sonnet, which the deal-finder uses. Dynamic filtering lowers
input tokens. Lower effort, or a cheaper model if the owner chooses one, can
cut cost further — compare cost per *useful deal found*, not per request.

## Scheduled sweeps (not used)

The owner chose **manual searches only** (D5), so there is no scheduled
sweep. If that changes, a scheduled function has no user token, so it would
need its own design and security review (ADR 0003 requires a token and role
check in every function).

## Sources

- Web search tool: https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool
- Structured outputs (limits, incompatible with citations): https://platform.claude.com/docs/en/build-with-claude/structured-outputs
- Server tools and `pause_turn`: https://platform.claude.com/docs/en/agents-and-tools/tool-use/server-tools
- Handling stop reasons: https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons
- Streaming: https://platform.claude.com/docs/en/build-with-claude/streaming
- Models overview: https://platform.claude.com/docs/en/about-claude/models/overview
- Pricing (Opus 5.5 $4/$20 per MTok; web search $10/1k): https://platform.claude.com/docs/en/about-claude/pricing
- Netlify functions configuration (limits table): https://docs.netlify.com/build/functions/configuration/
- Netlify background functions: https://docs.netlify.com/build/functions/background-functions/
- Netlify scheduled functions: https://docs.netlify.com/build/functions/scheduled-functions/
- Netlify Functions API (streaming 60 s / 20 MB, `rateLimit` config): https://docs.netlify.com/build/functions/api/
