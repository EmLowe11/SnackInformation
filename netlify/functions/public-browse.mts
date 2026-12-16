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
import { isId, listProducts, readLatest, type BlobStoreLike } from "./_lib/catalog.ts";
import { publicBrowseEnabled, publicDeal, publicProduct, rankPublic, type PublicDeal, type PublicProduct } from "./_lib/browse.ts";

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

// Short in-memory cache per function instance (Vera should-fix 4): public lists are read at most
// once a minute per instance, so anonymous traffic can't drive a full Blobs scan on every call.
const TTL_MS = 60_000;
let cache: { at: number; deals: PublicDeal[]; products: Map<string, PublicProduct> } | null = null;

async function snapshot(s: { products: BlobStoreLike; prices: BlobStoreLike }) {
  if (cache && Date.now() - cache.at < TTL_MS) return cache;
  const [rows, products] = await Promise.all([readLatest(s.prices), listProducts(s.products, null, 1000)]);
  const byId = new Map(products.map((p) => [p.id, publicProduct(p)]));
  // A price whose product was removed is not shown.
  const deals = rankPublic(rows.map(publicDeal).filter((d): d is PublicDeal => d !== null && byId.has(d.productId)));
  cache = { at: Date.now(), deals, products: byId };
  return cache;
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
    const snap = await snapshot(s);
    const list = productId ? snap.deals.filter((d) => d.productId === productId) : snap.deals;
    return ok({ deals: list.map((d) => ({ ...d, product: snap.products.get(d.productId) })), generatedAt: new Date(snap.at).toISOString() });
  }

  if (path === "/api/public/products") {
    const q = qs.get("q");
    if (q !== null && q.length > 100) return problem(400, "invalid_field", { field: "q" });
    const needle = (q ?? "").trim().toLowerCase();
    const all = [...(await snapshot(s)).products.values()];
    return ok({ products: all.filter((p) => !needle || `${p.name}\n${p.brand}`.toLowerCase().includes(needle)).slice(0, 50) });
  }

  const m = /^\/api\/public\/products\/([^/]+)$/.exec(path);
  if (m) {
    let id: string;
    try { id = decodeURIComponent(m[1]!); } catch { return problem(404, "not_found"); }
    if (!isId(id)) return problem(404, "not_found");
    const snap = await snapshot(s);
    const p = snap.products.get(id);
    if (!p) return problem(404, "not_found");
    return ok({ product: p, deals: snap.deals.filter((d) => d.productId === id).map((d) => ({ ...d, product: p })) });
  }
  return problem(404, "not_found");
});

export const config: Config = {
  path: ["/api/public/status", "/api/public/deals", "/api/public/products", "/api/public/products/:id"],
  method: ["GET"],
  rateLimit: { windowSize: 60, windowLimit: 30, aggregateBy: ["ip", "domain"], action: "rate_limit" },
};
