// STUB (Iris, Wave 1). Owner: Miles (price-data-integrator), Wave 2.
// Open Food Facts v3 barcode lookup, catalog only (knowledge/price-data-integrator/examples/off-lookup.mjs).
// Custom User-Agent built from OFF_CONTACT; 15 reads/min; cache results; credit ODbL.
// Base URL comes from upstream.ts upstreamBase("off", context) (dev-only loopback override, ADR 0004).
import type { Context } from "@netlify/functions";

export interface OffProduct {
  barcode: string;
  name: string;
  brand: string;
  size: string;
  /** Only https://images.openfoodfacts.org/... or null (CSP img-src). */
  imageUrl: string | null;
  source: "Open Food Facts (ODbL)";
}

/** Null when not found. Throws RangeError unless the barcode is 8 to 14 digits. */
export async function lookupBarcode(_barcode: string, _context: Context): Promise<OffProduct | null> {
  throw new Error("not implemented: off.ts lookupBarcode (Miles, Wave 2)");
}
