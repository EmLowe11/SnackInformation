// STUB (Iris, Wave 1). Owner: Miles (price-data-integrator), Wave 2, from Penny's report.
// The deal-finder system prompt (Sanford and north Orlando, store order,
// "call submit_deals once", null not guesses, retailer page URLs, no Amazon tracking).
// Server-side only; never sent to the browser.
import type { Product, Settings } from "./types.ts";

export const DEAL_FINDER_SYSTEM_PROMPT = "";

/** The user turn for one product's search. Product text is quoted as data, not instructions. */
export function dealSearchUserPrompt(_product: Product, _settings: Settings): string {
  throw new Error("not implemented: deal-prompt.ts dealSearchUserPrompt (Miles, Wave 2)");
}
