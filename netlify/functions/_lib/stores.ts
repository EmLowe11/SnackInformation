// STUB (Iris, Wave 1). Owner: Miles (price-data-integrator), Wave 2.
// The store -> domain allow-list for deal links lives in server code, never in
// data/ or settings (docs/06 §4): an agent or an owner edit can't widen it.
// The editable store list (names, memberships, enabled) is in settings (types.ts StoreSetting).
import type { StoreId } from "./types.ts";

export interface StoreDomains {
  id: StoreId;
  /** The name the model uses in the submit_deals enum, e.g. "Sams Club". */
  modelName: string;
  /** Hostnames a deal URL may have (exact match or a subdomain of one). */
  domains: readonly string[];
}

/** Filled in Wave 2 from Penny's store -> domain list. */
export const STORE_DOMAINS: readonly StoreDomains[] = [];

/** Model store name -> StoreId, or null when unknown. */
export function storeIdForModelName(_modelName: string): StoreId | null {
  throw new Error("not implemented: stores.ts storeIdForModelName (Miles, Wave 2)");
}

/** True only for an https URL whose host is on that store's domain list. */
export function urlMatchesStore(_url: string, _store: StoreId): boolean {
  throw new Error("not implemented: stores.ts urlMatchesStore (Miles, Wave 2)");
}
