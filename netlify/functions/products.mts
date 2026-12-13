// /api/products: the product catalog (search, add, read, edit). super_admin only (Q22).
// GET /api/products[?q=]   POST /api/products   GET|PUT /api/products/:id
import type { Config, Context } from "@netlify/functions";
import { guarded } from "./_lib/auth.ts";
import {
  bodyOf,
  createProduct,
  getProduct,
  invalid,
  isId,
  listProducts,
  ok,
  saved,
  tryStores,
  updateProduct,
  validateProductInput,
} from "./_lib/catalog.ts";
import { problem } from "./_lib/http.ts";

export default guarded({ need: "super_admin" }, async (req: Request, context: Context) => {
  const stores = tryStores(context);
  if (stores instanceof Response) return stores;
  const id = context.params?.id;
  const now = new Date();

  if (id === undefined) {
    if (req.method === "GET") {
      const q = new URL(req.url).searchParams.get("q");
      if (q !== null && q.length > 80) return invalid({ field: "q", code: "too_long" });
      return ok({ products: await listProducts(stores.products, q) });
    }
    if (req.method === "POST") {
      const body = await bodyOf(req);
      if (body instanceof Response) return body;
      const checked = validateProductInput(body.data, "create");
      if (!checked.ok) return invalid(checked.error);
      const made = await createProduct(stores.products, checked.value as { name: string }, now);
      if (!made.ok) return problem(409, "conflict", { field: made.code === "duplicate_upc" ? "upc" : undefined });
      return saved({ product: made.product }, 201);
    }
    return problem(405, "method_not_allowed");
  }

  if (!isId(id)) return problem(404, "not_found");
  if (req.method === "GET") {
    const product = await getProduct(stores.products, id);
    return product ? ok({ product }) : problem(404, "not_found");
  }
  if (req.method === "PUT") {
    const body = await bodyOf(req);
    if (body instanceof Response) return body;
    const checked = validateProductInput(body.data, "update");
    if (!checked.ok) return invalid(checked.error);
    if (Object.keys(checked.value).length === 0) return invalid({ field: "body", code: "empty" });
    const made = await updateProduct(stores.products, id, checked.value, now);
    if (made.ok) return saved({ product: made.product });
    if (made.code === "not_found") return problem(404, "not_found");
    return problem(409, "conflict", { field: made.code === "duplicate_upc" ? "upc" : undefined });
  }
  return problem(405, "method_not_allowed");
});

export const config: Config = { path: ["/api/products", "/api/products/:id"], method: ["GET", "POST", "PUT"] };
