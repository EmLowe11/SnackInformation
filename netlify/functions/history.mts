// GET /api/history/:productId[?store=&limit=&includeLeads=1]: one product's price history, oldest first.
// Confirmed prices only, unless includeLeads=1 (agent leads are not prices until confirmed).
import type { Config, Context } from "@netlify/functions";
import { guarded } from "./_lib/auth.ts";
import { getProduct, invalid, isId, ok, readHistory, tryStores } from "./_lib/catalog.ts";
import { problem } from "./_lib/http.ts";

export default guarded({ need: "super_admin" }, async (req: Request, context: Context) => {
  if (req.method !== "GET") return problem(405, "method_not_allowed");
  const productId = context.params?.productId;
  if (!isId(productId)) return problem(404, "not_found");
  const stores = tryStores(context);
  if (stores instanceof Response) return stores;
  const qs = new URL(req.url).searchParams;
  const store = qs.get("store");
  if (store !== null && (store.length === 0 || store.length > 40)) return invalid({ field: "store", code: "bad_choice" });
  const rawLimit = qs.get("limit");
  if (rawLimit !== null && (!/^\d{1,3}$/.test(rawLimit) || Number(rawLimit) < 1)) return invalid({ field: "limit", code: "must_be_whole_number" });
  const includeLeads = qs.get("includeLeads") === "1";

  const product = await getProduct(stores.products, productId);
  if (!product) return problem(404, "not_found");
  const rows = await readHistory(stores.prices, productId, { store, includeLeads, limit: rawLimit ? Number(rawLimit) : 200 });
  const points = rows.map((d) => ({
    id: d.id,
    store: d.store,
    checkedAt: d.checkedAt,
    salePriceCents: d.salePriceCents,
    regularPriceCents: d.regularPriceCents,
    unitsPerPack: d.unitsPerPack,
    costPerUnitHc: d.costPerUnitHc,
    costIncludesShipping: d.costIncludesShipping,
    source: d.source,
    status: d.status,
    sample: d.sample === true,
  }));
  const confirmed = points.filter((p) => p.status === "confirmed");
  const lowest = confirmed.reduce<(typeof confirmed)[number] | null>((m, p) => (m === null || p.costPerUnitHc < m.costPerUnitHc ? p : m), null);
  return ok({
    productId,
    productName: product.name,
    points,
    lowestCostPerUnitHc: lowest ? lowest.costPerUnitHc : null,
    lowestStore: lowest ? lowest.store : null,
    latestCostPerUnitHc: confirmed.length ? confirmed[confirmed.length - 1]!.costPerUnitHc : null,
  });
});

export const config: Config = { path: "/api/history/:productId", method: ["GET"] };
