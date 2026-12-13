// POST /api/trip: which store to visit for the restock list (favorites with restockQty > 0).
// Uses confirmed prices only (leads are not prices). All math is `money.ts` `bestTrip`.
// POST changes nothing; it is a POST so the owner's list is never put in a URL.
import type { Config, Context } from "@netlify/functions";
import { guarded } from "./_lib/auth.ts";
import { bodyOf, invalid, listProducts, listWatch, readLatest, saved, tryStores } from "./_lib/catalog.ts";
import { problem } from "./_lib/http.ts";
import { bestTrip, type DealInput } from "./_lib/money.ts";
import { readSettings } from "./_lib/settings.ts";

export default guarded({ need: "super_admin" }, async (req: Request, context: Context) => {
  if (req.method !== "POST") return problem(405, "method_not_allowed");
  const stores = tryStores(context);
  if (stores instanceof Response) return stores;
  const body = await bodyOf(req, { optional: true });
  if (body instanceof Response) return body;
  if (body.data !== undefined && Object.keys(body.data as object).length > 0) return invalid({ field: Object.keys(body.data as object)[0]!, code: "unknown_field" });

  const [{ settings }, watches, products, latest] = await Promise.all([
    readSettings(stores.settings),
    listWatch(stores.watch),
    listProducts(stores.products, null, 1000),
    readLatest(stores.prices),
  ]);
  const restock = watches.filter((w) => w.restockQty > 0);
  const latestByProduct: Record<string, DealInput[]> = {};
  for (const d of latest) (latestByProduct[d.productId] ??= []).push(d as unknown as DealInput);
  const names = new Map(products.map((p) => [p.id, p.name]));
  const trip = bestTrip(restock, latestByProduct, settings);
  return saved({
    trip,
    restock: restock.map((w) => ({ productId: w.productId, productName: names.get(w.productId) ?? null, restockQty: w.restockQty })),
    generatedAt: new Date().toISOString(),
  });
});

export const config: Config = { path: "/api/trip", method: ["POST"] };
