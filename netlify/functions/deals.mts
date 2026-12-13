// GET /api/deals[?productId=&machineId=]: computed deal views, cheapest first.
// `deals` are confirmed prices (owner entries, receipts, confirmed leads). `leads` are agent
// leads the owner has not confirmed: they are never mixed into the ranking.
// All money math is `money.ts` `dealView` + `rankDeals` on the server; the browser only formats.
import type { Config, Context } from "@netlify/functions";
import { guarded } from "./_lib/auth.ts";
import { getProduct, invalid, isId, listProducts, ok, readLatest, readLeads, tryStores, type StoredDeal } from "./_lib/catalog.ts";
import { problem } from "./_lib/http.ts";
import { dealView, findMachine, rankDeals, type DealInput } from "./_lib/money.ts";
import { pickMachineId, readSettings } from "./_lib/settings.ts";
import type { Product } from "./_lib/types.ts";

function summary(p: Product | undefined) {
  return p
    ? { id: p.id, name: p.name, brand: p.brand, size: p.size, category: p.category, imageUrl: p.imageUrl, vendPriceCents: p.vendPriceCents, sample: p.sample === true }
    : null;
}

export default guarded({ need: "super_admin" }, async (req: Request, context: Context) => {
  if (req.method !== "GET") return problem(405, "method_not_allowed");
  const stores = tryStores(context);
  if (stores instanceof Response) return stores;
  const qs = new URL(req.url).searchParams;
  const productId = qs.get("productId");
  if (productId !== null && !isId(productId)) return invalid({ field: "productId", code: "bad_id" });
  const { settings } = await readSettings(stores.settings);
  const wanted = qs.get("machineId");
  if (wanted !== null && !settings.machines.some((m) => m.id === wanted)) return invalid({ field: "machineId", code: "unknown_machine" });
  const machine = findMachine(settings, pickMachineId(settings, wanted));

  const byId = new Map<string, Product>();
  if (productId) {
    const p = await getProduct(stores.products, productId);
    if (!p) return problem(404, "not_found");
    byId.set(p.id, p);
  } else {
    for (const p of await listProducts(stores.products, null, 1000)) byId.set(p.id, p);
  }
  const [confirmed, leads] = await Promise.all([readLatest(stores.prices, productId ?? undefined), readLeads(stores.prices, productId ?? undefined)]);
  const now = new Date();
  const build = (list: StoredDeal[]) =>
    rankDeals(
      list.map((d) => {
        const product = byId.get(d.productId);
        const view = dealView(d as unknown as DealInput, product ?? null, machine, settings, now);
        return { ...view, product: summary(product) };
      }),
    );
  return ok({
    deals: build(confirmed),
    leads: build(leads),
    machine: { id: machine.id, name: machine.name, county: machine.county, divisorConfirmed: machine.divisorConfirmed },
    machines: settings.machines.map((m) => ({ id: m.id, name: m.name })),
    thresholds: settings.thresholds,
    generatedAt: now.toISOString(),
  });
});

export const config: Config = { path: "/api/deals", method: ["GET"] };
