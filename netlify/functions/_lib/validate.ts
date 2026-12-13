// STUB (Iris, Wave 1). Owner: Miles (price-data-integrator), Wave 2.
// Port of knowledge/deal-finder/examples/validate-deals.mjs into the one deal
// format in ./types.ts (docs/02, A15). Signatures are the contract; bodies are
// filled in Wave 2. Never trust the model: https only, URL in this run's search
// results and on the store's domain list (./stores.ts), units > 0 or drop,
// integer cents, server sets id, checkedAt, status and costPerUnitHc.
import type { Deal, Fulfillment } from "./types.ts";

/** One deal as the model sends it in the strict `submit_deals` tool (snake_case, docs/02). */
export interface RawDeal {
  product_name: string;
  brand: string;
  /** Model-facing store name from the tool enum ("Sams Club", ...); mapped to a StoreId by ./stores.ts. */
  store: string;
  url: string;
  sale_price_cents: number | null;
  regular_price_cents: number | null;
  units_per_pack: number | null;
  unit_size: string;
  fulfillment: Fulfillment;
  shipping_cost_cents: number | null;
  membership_required: boolean;
  membership_name: string;
  deal_ends: string | null;
  evidence: string;
}

export interface SubmitDealsInput {
  notes: string;
  deals: RawDeal[];
}

/** Server-side facts for one run; nothing here comes from the model. */
export interface DealRunContext {
  productId: string;
  jobId: string | null;
  userId: string;
  /** URLs from this response's web_search_result blocks and citations. */
  searchResultUrls: string[];
  /** Server time, ISO. */
  now: string;
  sample: boolean;
}

export interface ValidateDealsResult {
  kept: Deal[];
  dropped: { productName: string; why: string }[];
}

/** The strict `submit_deals` tool definition sent to Claude (docs/02). */
export const SUBMIT_DEALS_TOOL: Record<string, unknown> = {
  name: "submit_deals",
  description: "Report the deals you found.",
  strict: true,
  input_schema: { type: "object", additionalProperties: false, required: ["deals", "notes"], properties: {} },
};

export function validateDeals(_input: unknown, _ctx: DealRunContext): ValidateDealsResult {
  throw new Error("not implemented: validate.ts validateDeals (Miles, Wave 2)");
}
