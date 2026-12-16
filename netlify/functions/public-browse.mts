// Public, read-only browsing (PUBLIC_BROWSE="true"). No sign-in, no cookies read, GET only.
//   GET /api/public/status              { enabled }   (always answers; holds no data)
//   GET /api/public/deals[?productId=]  confirmed deals, public fields only, cheapest per unit first
//   GET /api/public/products[?q=]       product search, public fields only
//   GET /api/public/products/:id        one product and its confirmed deals
// With PUBLIC_BROWSE missing or anything but "true", every data route answers 404.
// Only the `products` and `prices` stores are opened: never settings, watch, alerts, usage,
// conversations or proposals. Nothing here calls Supabase, Claude or GitHub.
import type { Config, Context } from "@netlify/functions";
import { publicRoute } from "./_lib/auth.ts";
import { openStore } from "./_lib/blobs.ts";
import { dataHeaders, json, problem } from "./_lib/http.ts";
import { getProduct, isId, listProducts, readLatest, type BlobStoreLike } from "./_lib/catalog.ts";
import { publicBrowseEnabled, publicDeal, publicProduct, rankPublic, type PublicDeal } from "./_lib/browse.ts";

const ok = (data: unknown) => json(data, { headers: dataHeaders() });

function stores(context: Context): { products: BlobStoreLike; prices: BlobStoreLike } | Response {
  try {
    const open = (n: "products" | "prices") => openStore(n, context as never, { consistency: "strong" }) as unknown as BlobStoreLike;
    return { products: open("products"), prices: open("prices") };
  } catch (err) {
    if ((err as { status?: number })?.status === 503) return problem(503, "unavailable");
    throw err;
  }
}

async function deals(prices: BlobStoreLike, productId?: string): Promise<PublicDeal[]> {
  const rows = await readLatest(prices, productId);
  return rankPublic(rows.map(publicDeal).filter((d): d is PublicDeal => d !== null));
}

export default publicRoute(async (req: Request, context: Context) => {
  if (req.method !== "GET") return problem(405, "method_not_allowed");
  const path = new URL(req.url).pathname.replace(/\/+$/, "");
  const enabled = publicBrowseEnabled();
  if (path === "/api/public/status") return json({ enabled }, { headers: dataHeaders() });
  if (!enabled) return problem(404, "not_found");

  const s = stores(context);
  if (s instanceof Response) return s;
  const qs = new URL(req.url).searchParams;

  if (path === "/api/public/deals") {
    const productId = qs.get("productId");
    if (productId !== null && !isId(productId)) return problem(400, "invalid_field", { field: "productId" });
    const [list, products] = await Promise.all([deals(s.prices, productId ?? undefined), listProducts(s.products, null, 1000)]);
    const byId = new Map(products.map((p) => [p.id, publicProduct(p)]));
    // A price whose product was removed is not shown.
    return ok({ deals: list.filter((d) => byId.has(d.productId)).map((d) => ({ ...d, product: byId.get(d.productId) })), generatedAt: new Date().toISOString() });
  }

  if (path === "/api/public/products") {
    const q = qs.get("q");
    if (q !== null && q.length > 100) return problem(400, "invalid_field", { field: "q" });
    return ok({ products: (await listProducts(s.products, q, 50)).map(publicProduct) });
  }

  const m = /^\/api\/public\/products\/([^/]+)$/.exec(path);
  if (m) {
    const id = decodeURIComponent(m[1]!);
    if (!isId(id)) return problem(404, "not_found");
    const p = await getProduct(s.products, id);
    if (!p) return problem(404, "not_found");
    return ok({ product: publicProduct(p), deals: (await deals(s.prices, id)).map((d) => ({ ...d, product: publicProduct(p) })) });
  }
  return problem(404, "not_found");
});

export const config: Config = {
  path: ["/api/public/status", "/api/public/deals", "/api/public/products", "/api/public/products/:id"],
  method: ["GET"],
  rateLimit: { windowSize: 60, windowLimit: 60, aggregateBy: ["ip", "domain"], action: "rate_limit" },
};
