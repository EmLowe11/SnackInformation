// Favorites with a restock quantity and an alert rule (the `watch` store).
// GET /api/favorites   PUT /api/favorites/:productId   DELETE /api/favorites/:productId
// The restock list is the favorites with restockQty > 0 (build plan §0). A favorite alerts only
// when it has a rule: alertBelowHc (cost per unit, hundredths of a cent) or alertDropBps.
import type { Config, Context } from "@netlify/functions";
import { guarded } from "./_lib/auth.ts";
import {
  bodyOf,
  deleteWatch,
  getProduct,
  invalid,
  isId,
  listProducts,
  listWatch,
  ok,
  putWatch,
  readLatest,
  saved,
  tryStores,
  validateFavoriteInput,
} from "./_lib/catalog.ts";
import { problem } from "./_lib/http.ts";
import { readSettings } from "./_lib/settings.ts";

export default guarded({ need: "super_admin" }, async (req: Request, context: Context) => {
  const stores = tryStores(context);
  if (stores instanceof Response) return stores;
  const productId = context.params?.productId;

  if (productId === undefined) {
    if (req.method !== "GET") return problem(405, "method_not_allowed");
    const [watches, products, latest] = await Promise.all([listWatch(stores.watch), listProducts(stores.products, null, 1000), readLatest(stores.prices)]);
    const byId = new Map(products.map((p) => [p.id, p]));
    const favorites = watches
      .map((w) => {
        const p = byId.get(w.productId);
        const best = latest.filter((d) => d.productId === w.productId).reduce<(typeof latest)[number] | null>((m, d) => (m === null || d.costPerUnitHc < m.costPerUnitHc ? d : m), null);
        return {
          ...w,
          product: p ? { id: p.id, name: p.name, brand: p.brand, size: p.size, imageUrl: p.imageUrl, vendPriceCents: p.vendPriceCents, sample: p.sample === true } : null,
          best: best
            ? { dealId: best.id, store: best.store, costPerUnitHc: best.costPerUnitHc, costIncludesShipping: best.costIncludesShipping, checkedAt: best.checkedAt, sample: best.sample === true }
            : null,
        };
      })
      .sort((a, b) => (a.product?.name ?? "").localeCompare(b.product?.name ?? "", "en") || a.productId.localeCompare(b.productId));
    return ok({ favorites });
  }

  if (!isId(productId)) return problem(404, "not_found");
  if (req.method === "PUT") {
    const body = await bodyOf(req, { optional: true });
    if (body instanceof Response) return body;
    const { settings } = await readSettings(stores.settings);
    const checked = validateFavoriteInput(body.data, settings.stores);
    if (!checked.ok) return invalid(checked.error);
    if (!(await getProduct(stores.products, productId))) return problem(404, "not_found", { field: "productId" });
    const out = await putWatch(stores.watch, productId, checked.value, new Date());
    if (!out.ok) return problem(409, "conflict");
    return saved({ favorite: out.watch }, out.created ? 201 : 200);
  }
  if (req.method === "DELETE") {
    await deleteWatch(stores.watch, productId); // deleting a favorite that is not there is fine
    return saved({ ok: true });
  }
  return problem(405, "method_not_allowed");
});

export const config: Config = { path: ["/api/favorites", "/api/favorites/:productId"], method: ["GET", "PUT", "DELETE"] };
