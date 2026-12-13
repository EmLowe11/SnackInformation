// API tests for the app routes (Leo): products, deals, prices (+confirm), history, settings,
// favorites, alerts, trip. The handlers run for real, with:
//   - the auth guard replaced by a pass-through that records the options each route asked for
//     (the real guard is tested by Nora's auth tests and Quinn's route matrix),
//   - Blobs in memory through `installMemoryBackend`, in the "dev" deploy context,
//   - push mocked.
import { beforeEach, describe, expect, it, vi } from "vitest";

const guardCalls = vi.hoisted(() => [] as Array<{ file: string; opts: Record<string, unknown> }>);

vi.mock("../../netlify/functions/_lib/auth.ts", () => ({
  guarded: (opts: Record<string, unknown>, handler: (req: Request, ctx: unknown, user: unknown) => Promise<Response>) => {
    guardCalls.push({ file: "?", opts });
    return async (req: Request, ctx: unknown) =>
      handler(req, ctx, { id: "owner-1", role: "super_admin", sessionId: null, aal: "aal2", mfa: true, email: null, accessToken: "access-token-1" });
  },
}));

const queueAlertSend = vi.hoisted(() => vi.fn(async (_input: { alertId: string; token: string }, _ctx: unknown) => ({ queued: true })));
vi.mock("../../netlify/functions/_lib/push.ts", () => ({ queueAlertSend: (i: any, c: any) => queueAlertSend(i, c) }));

import { installMemoryBackend } from "../../netlify/functions/_lib/blobs.ts";
import { defaultSettings } from "../../netlify/functions/_lib/settings.ts";
import alerts from "../../netlify/functions/alerts.mts";
import deals from "../../netlify/functions/deals.mts";
import favorites from "../../netlify/functions/favorites.mts";
import history from "../../netlify/functions/history.mts";
import prices from "../../netlify/functions/prices.mts";
import products from "../../netlify/functions/products.mts";
import settingsRoute from "../../netlify/functions/settings.mts";
import trip from "../../netlify/functions/trip.mts";
import * as productsMod from "../../netlify/functions/products.mts";
import * as pricesMod from "../../netlify/functions/prices.mts";
import * as favoritesMod from "../../netlify/functions/favorites.mts";
import * as dealsMod from "../../netlify/functions/deals.mts";
import * as historyMod from "../../netlify/functions/history.mts";
import * as settingsMod from "../../netlify/functions/settings.mts";
import * as alertsMod from "../../netlify/functions/alerts.mts";
import * as tripMod from "../../netlify/functions/trip.mts";

// ---- in-memory Blobs ------------------------------------------------------------------------
function memoryStore() {
  const m = new Map<string, { data: string; etag: string }>();
  let n = 0;
  return {
    async get(key: string) {
      const e = m.get(key);
      return e ? JSON.parse(e.data) : null;
    },
    async getWithMetadata(key: string) {
      const e = m.get(key);
      return e ? { data: JSON.parse(e.data), etag: e.etag, metadata: {} } : null;
    },
    async setJSON(key: string, value: unknown, opts: { onlyIfNew?: boolean; onlyIfMatch?: string } = {}) {
      const e = m.get(key);
      if (opts.onlyIfNew && e) return { modified: false };
      if (opts.onlyIfMatch && (!e || e.etag !== opts.onlyIfMatch)) return { modified: false };
      const etag = `"${++n}"`;
      m.set(key, { data: JSON.stringify(value), etag });
      return { modified: true, etag };
    },
    async list({ prefix = "" }: { prefix?: string } = {}) {
      return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key })) };
    },
    async delete(key: string) {
      m.delete(key);
    },
    keys: () => [...m.keys()],
  };
}
type Mem = ReturnType<typeof memoryStore>;
let backing: Record<string, Mem>;

beforeEach(() => {
  backing = {};
  installMemoryBackend(((name: string) => (backing[name] ??= memoryStore())) as never);
  queueAlertSend.mockClear();
  queueAlertSend.mockResolvedValue({ queued: true });
});

// ---- request helpers ------------------------------------------------------------------------
type Handler = (req: Request, ctx: any) => Promise<Response>;
const ctxOf = (params: Record<string, string> = {}, deployContext = "dev") => ({ params, deploy: { context: deployContext } });

async function call(h: Handler, method: string, url: string, body?: unknown, params: Record<string, string> = {}) {
  const init: RequestInit = { method, headers: {} };
  if (body !== undefined) {
    (init.headers as Record<string, string>)["content-type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const res = await h(new Request(`http://localhost${url}`, init), ctxOf(params));
  const text = await res.text();
  return { status: res.status, headers: res.headers, json: text ? JSON.parse(text) : null, text };
}

const addProduct = async (over: Record<string, unknown> = {}) =>
  (await call(products, "POST", "/api/products", { name: "Chip variety pack, 50 count", brand: "Acme", size: "1 oz", vendPriceCents: 175, ...over })).json.product;

const priceBody = (productId: string, over: Record<string, unknown> = {}) => ({
  productId, store: "Sams Club", salePriceCents: 1898, regularPriceCents: 2198, unitsPerPack: 50, fulfillment: "pickup", ...over,
});

// ---------------------------------------------------------------------------------------------
describe("guards and headers", () => {
  it("every route asks for super_admin, with no step-up, reset or bearer", () => {
    expect(guardCalls.length).toBeGreaterThanOrEqual(8);
    for (const c of guardCalls) expect(c.opts).toEqual({ need: "super_admin" });
  });

  it("each route declares its /api paths and methods (contract, docs/10 §1)", () => {
    expect(productsMod.config).toMatchObject({ path: ["/api/products", "/api/products/:id"] });
    expect(pricesMod.config).toMatchObject({ path: ["/api/prices", "/api/prices/:id/confirm"], method: ["POST"] });
    expect(favoritesMod.config).toMatchObject({ path: ["/api/favorites", "/api/favorites/:productId"], method: ["GET", "PUT", "DELETE"] });
    expect(dealsMod.config).toMatchObject({ path: "/api/deals", method: ["GET"] });
    expect(historyMod.config).toMatchObject({ path: "/api/history/:productId" });
    expect(settingsMod.config).toMatchObject({ path: "/api/settings", method: ["GET", "PUT"] });
    expect(alertsMod.config).toMatchObject({ path: "/api/alerts" });
    expect(tripMod.config).toMatchObject({ path: "/api/trip", method: ["POST"] });
  });

  it("GET data carries the offline-friendly headers; writes are no-store; all send nosniff", async () => {
    const get = await call(deals, "GET", "/api/deals");
    expect(get.headers.get("cache-control")).toBe("private, no-cache");
    expect(get.headers.get("netlify-cdn-cache-control")).toBe("no-store");
    expect(get.headers.get("x-content-type-options")).toBe("nosniff");
    const post = await call(products, "POST", "/api/products", { name: "x" });
    expect(post.headers.get("cache-control")).toBe("no-store");
    const err = await call(products, "POST", "/api/products", { nope: 1 });
    expect(err.status).toBe(400);
    expect(err.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("answers 503 (never a stack) when the deploy context is unknown", async () => {
    const res = await (deals as Handler)(new Request("http://localhost/api/deals"), { params: {}, deploy: { context: "mystery" } });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "unavailable" });
  });

  it("refuses the wrong method with 405", async () => {
    expect((await call(deals, "POST", "/api/deals", {})).status).toBe(405);
    expect((await call(alerts, "DELETE", "/api/alerts")).status).toBe(405);
    expect((await call(trip, "GET", "/api/trip")).status).toBe(405);
  });
});

// ---------------------------------------------------------------------------------------------
describe("products", () => {
  it("creates (201, server id), reads, edits, searches", async () => {
    const created = await call(products, "POST", "/api/products", { name: "Salted Peanuts", brand: "Nutco", upc: "012345678905", id: undefined });
    expect(created.status).toBe(201);
    const p = created.json.product;
    expect(p.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(p).toMatchObject({ sample: false, taxKind: "food", category: "snack", vendPriceCents: null });
    expect((await call(products, "GET", `/api/products/${p.id}`, undefined, { id: p.id })).json.product.name).toBe("Salted Peanuts");
    const put = await call(products, "PUT", `/api/products/${p.id}`, { vendPriceCents: 150 }, { id: p.id });
    expect(put.json.product).toMatchObject({ vendPriceCents: 150, name: "Salted Peanuts" });
    await addProduct();
    expect((await call(products, "GET", "/api/products")).json.products.map((x: any) => x.name)).toEqual(["Chip variety pack, 50 count", "Salted Peanuts"]);
    expect((await call(products, "GET", "/api/products?q=NUTCO")).json.products).toHaveLength(1);
    expect((await call(products, "GET", "/api/products?q=012345678905")).json.products).toHaveLength(1);
    expect((await call(products, "GET", "/api/products?q=zzz")).json.products).toEqual([]);
  });

  it("names the bad field with a 400 and never takes id, sample or timestamps from the request", async () => {
    const r = await call(products, "POST", "/api/products", { name: "x", vendPriceCents: 1.5 });
    expect(r.json).toMatchObject({ error: "invalid_field", field: "vendPriceCents" });
    for (const f of ["id", "sample", "createdAt", "updatedAt"]) {
      const bad = await call(products, "POST", "/api/products", { name: "x", [f]: "evil" });
      expect(bad.json).toMatchObject({ error: "invalid_field", field: f });
    }
    expect((await call(products, "POST", "/api/products", {})).json).toMatchObject({ field: "name" });
    expect((await call(products, "GET", `/api/products?q=${"a".repeat(81)}`)).json).toMatchObject({ field: "q" });
    const p = await addProduct();
    expect((await call(products, "PUT", `/api/products/${p.id}`, {}, { id: p.id })).json).toMatchObject({ field: "body" });
  });

  it("404 for a missing or malformed id; 409 for a duplicate UPC; 415 for a non-JSON body", async () => {
    expect((await call(products, "GET", "/api/products/nope", undefined, { id: "nope" })).status).toBe(404);
    expect((await call(products, "GET", "/api/products/..%2Fx", undefined, { id: "../x" })).status).toBe(404);
    expect((await call(products, "PUT", "/api/products/nope", { name: "x" }, { id: "nope" })).status).toBe(404);
    await addProduct({ upc: "012345678905" });
    const dupe = await call(products, "POST", "/api/products", { name: "Other", upc: "012345678905" });
    expect(dupe.status).toBe(409);
    expect(dupe.json).toMatchObject({ error: "conflict", field: "upc" });
    const res = await (products as Handler)(new Request("http://localhost/api/products", { method: "POST", headers: { "content-type": "text/plain" }, body: "name=x" }), ctxOf());
    expect(res.status).toBe(415);
  });

  it("stores hostile text as plain text (rendered with textContent by the UI)", async () => {
    const name = '<script>alert(1)</script>"><img src=x onerror=alert(1)>';
    const p = await addProduct({ name });
    expect(p.name).toBe(name);
    expect((await call(products, "GET", "/api/products")).json.products[0].name).toBe(name);
  });
});

// ---------------------------------------------------------------------------------------------
describe("settings", () => {
  it("shows the defaults and an empty etag before the first save", async () => {
    const r = await call(settingsRoute, "GET", "/api/settings");
    expect(r.json.etag).toBeNull();
    expect(r.json.settings).toEqual(defaultSettings());
  });

  it("saves with onlyIfNew, then onlyIfMatch; a stale etag is a 409", async () => {
    const first = await call(settingsRoute, "GET", "/api/settings");
    const edited = structuredClone(first.json.settings);
    edited.machines[0].cardFeeBps = 550;
    const saved = await call(settingsRoute, "PUT", "/api/settings", { settings: edited, etag: first.json.etag });
    expect(saved.status).toBe(200);
    expect(saved.json.settings.updatedAt).toEqual(expect.any(String));
    expect(saved.json.etag).toEqual(expect.any(String));
    // the owner's other tab still holds the first etag (null = "nothing saved")
    const stale = await call(settingsRoute, "PUT", "/api/settings", { settings: edited, etag: null });
    expect(stale.status).toBe(409);
    const stale2 = await call(settingsRoute, "PUT", "/api/settings", { settings: edited, etag: '"nope"' });
    expect(stale2.status).toBe(409);
    const current = await call(settingsRoute, "PUT", "/api/settings", { settings: edited, etag: saved.json.etag });
    expect(current.status).toBe(200);
    expect((await call(settingsRoute, "GET", "/api/settings")).json.settings.machines[0].cardFeeBps).toBe(550);
  });

  it("names the field on bad input, refuses unknown keys, and ignores a client divisor", async () => {
    const s = defaultSettings() as any;
    const bad = structuredClone(s);
    bad.machines[1].surtaxBps = 33;
    expect((await call(settingsRoute, "PUT", "/api/settings", { settings: bad })).json).toMatchObject({ error: "invalid_field", field: "machines[1].surtaxBps", reason: "unknown_rate" });
    expect((await call(settingsRoute, "PUT", "/api/settings", { settings: s, extra: 1 })).json).toMatchObject({ field: "extra" });
    expect((await call(settingsRoute, "PUT", "/api/settings", { settings: s, etag: 5 })).json).toMatchObject({ field: "etag" });
    expect((await call(settingsRoute, "PUT", "/api/settings", { settings: { ...s, budget: 1 } })).json).toMatchObject({ field: "budget" });
    const forged = structuredClone(s);
    forged.machines[0].divisor = "9.0000";
    const ok = await call(settingsRoute, "PUT", "/api/settings", { settings: forged });
    expect(ok.json.settings.machines[0].divisor).toBe("1.0726");
  });
});

// ---------------------------------------------------------------------------------------------
describe("prices and deals", () => {
  it("the worked example end to end: cost $0.3796, profit at the default machine, 13.65% off", async () => {
    const p = await addProduct();
    const r = await call(prices, "POST", "/api/prices", priceBody(p.id));
    expect(r.status).toBe(201);
    expect(r.json.deal).toMatchObject({ costPerUnitHc: 3796, status: "confirmed", source: "owner", confirmedBy: "owner-1", enteredBy: "owner-1", sample: false, costIncludesShipping: true });
    expect(r.json.view).toMatchObject({ costPerUnitHc: 3796, percentOffBps: 1365, packPriceCents: 1898, machineId: "seminole", profitHc: 11469 });
    const list = await call(deals, "GET", "/api/deals");
    expect(list.json.deals).toHaveLength(1);
    expect(list.json.deals[0]).toMatchObject({ costPerUnitHc: 3796, profitHc: 11469, product: { id: p.id, name: p.name } });
    expect(list.json.deals[0].membership).toMatchObject({ required: true, held: true });
    expect(list.json.deals[0].warnings.map((w: any) => w.code)).toContain("divisor_unconfirmed");
    // Orange machine = the worked example's 1.0686 divisor
    const orange = await call(deals, "GET", "/api/deals?machineId=orange");
    expect(orange.json.deals[0]).toMatchObject({ profitHc: 11531, marginBps: 7041, machineId: "orange" });
    expect(orange.json.machine).toMatchObject({ id: "orange", divisorConfirmed: false });
  });

  it("ranks deals cheapest first, unknown shipping after known", async () => {
    const p = await addProduct();
    await call(prices, "POST", "/api/prices", priceBody(p.id, { store: "Sams Club", salePriceCents: 1898 }));
    await call(prices, "POST", "/api/prices", priceBody(p.id, { store: "Costco", salePriceCents: 1700 }));
    await call(prices, "POST", "/api/prices", priceBody(p.id, { store: "Amazon", salePriceCents: 1000, fulfillment: "shipping", shippingCents: null }));
    const list = (await call(deals, "GET", `/api/deals?productId=${p.id}`)).json.deals;
    expect(list.map((d: any) => d.store)).toEqual(["Costco", "Sams Club", "Amazon"]);
    expect(list[2]).toMatchObject({ costIncludesShipping: false });
    expect(list[2].warnings.map((w: any) => w.code)).toContain("shipping_unknown");
  });

  it("rejects bad prices with the field name, an unknown product with 404, and keeps nothing", async () => {
    const p = await addProduct();
    const bad = async (over: Record<string, unknown>) => (await call(prices, "POST", "/api/prices", priceBody(p.id, over))).json;
    expect(await bad({ salePriceCents: 18.98 })).toMatchObject({ error: "invalid_field", field: "salePriceCents" });
    expect(await bad({ unitsPerPack: 0 })).toMatchObject({ field: "unitsPerPack" });
    expect(await bad({ store: "Nowhere" })).toMatchObject({ field: "store", reason: "unknown_store" });
    expect(await bad({ couponCents: 999999 })).toMatchObject({ field: "couponCents" });
    expect(await bad({ costPerUnitHc: 1 })).toMatchObject({ field: "costPerUnitHc", reason: "unknown_field" });
    expect(await bad({ status: "confirmed", source: "agent_lead" })).toMatchObject({ field: "status" });
    expect((await call(prices, "POST", "/api/prices", priceBody("missing"))).status).toBe(404);
    expect(backing.prices?.keys() ?? []).toEqual([]);
  });

  it("history is append-only and latest is per store", async () => {
    const p = await addProduct();
    await call(prices, "POST", "/api/prices", priceBody(p.id));
    await call(prices, "POST", "/api/prices", priceBody(p.id, { salePriceCents: 1700 }));
    const keys = backing.prices!.keys();
    expect(keys.filter((k) => k.startsWith(`h/${p.id}/`))).toHaveLength(2);
    expect(keys.filter((k) => k.startsWith(`latest/${p.id}/`))).toEqual([`latest/${p.id}/samsclub`]);
  });

  it("an unknown deals filter is a 400", async () => {
    expect((await call(deals, "GET", "/api/deals?productId=../x")).json).toMatchObject({ field: "productId" });
    expect((await call(deals, "GET", "/api/deals?machineId=nope")).json).toMatchObject({ field: "machineId" });
    expect((await call(deals, "GET", "/api/deals?productId=missing")).status).toBe(404);
  });
});

describe("leads stay unconfirmed until the owner confirms", () => {
  async function withLead() {
    const p = await addProduct();
    await call(prices, "POST", "/api/prices", priceBody(p.id, { store: "Sams Club", salePriceCents: 1898 }));
    const { recordDeal } = await import("../../netlify/functions/_lib/catalog.ts");
    const now = new Date().toISOString();
    await recordDeal(backing.prices as never, {
      id: "lead-1", productId: p.id, productName: p.name, brand: "Acme", store: "Costco", url: "https://www.costco.com/chips", unitSize: "1 oz",
      dealEnds: null, evidence: "page said $15.98", salePriceCents: 1598, regularPriceCents: 1998, unitsPerPack: 50, fulfillment: "shipping", shippingCents: null,
      membershipRequired: true, membershipName: "Costco", freeShippingOnlyInOrder: false, couponCents: null, purchaseTaxCents: null,
      costPerUnitHc: 3196, costIncludesShipping: false, source: "agent_lead", status: "unconfirmed", checkedAt: now, pageAge: null,
      confirmedAt: null, confirmedBy: null, jobId: "job-1", enteredBy: null, sample: false,
    });
    return p;
  }

  it("shows the lead in `leads`, never in `deals`, history or the trip", async () => {
    const p = await withLead();
    const list = (await call(deals, "GET", "/api/deals")).json;
    expect(list.deals.map((d: any) => d.store)).toEqual(["Sams Club"]);
    expect(list.leads.map((d: any) => d.store)).toEqual(["Costco"]);
    expect(list.leads[0].warnings.map((w: any) => w.code)).toContain("unconfirmed_lead");
    expect((await call(history, "GET", `/api/history/${p.id}`, undefined, { productId: p.id })).json.points).toHaveLength(1);
    expect((await call(history, "GET", `/api/history/${p.id}?includeLeads=1`, undefined, { productId: p.id })).json.points).toHaveLength(2);
    await call(favorites, "PUT", `/api/favorites/${p.id}`, { restockQty: 100 }, { productId: p.id });
    const t = (await call(trip, "POST", "/api/trip")).json.trip;
    expect(t.stops.map((s: any) => s.store)).toEqual(["Sams Club"]);
  });

  it("Confirm makes it a price (with the owner's corrections), is safe to repeat, and 404s on an unknown id", async () => {
    const p = await withLead();
    const first = await call(prices, "POST", "/api/prices/lead-1/confirm", { shippingCents: 500 }, { id: "lead-1" });
    expect(first.status).toBe(200);
    expect(first.json.deal).toMatchObject({ id: "lead-1", status: "confirmed", costIncludesShipping: true, costPerUnitHc: 3196 + 1000, confirmedBy: "owner-1" });
    expect(first.json.alreadyConfirmed).toBe(false);
    const again = await call(prices, "POST", "/api/prices/lead-1/confirm", undefined, { id: "lead-1" });
    expect(again.json.alreadyConfirmed).toBe(true);
    const list = (await call(deals, "GET", "/api/deals")).json;
    expect(list.deals.map((d: any) => d.store).sort()).toEqual(["Costco", "Sams Club"]);
    expect(list.leads).toEqual([]);
    expect((await call(history, "GET", `/api/history/${p.id}`, undefined, { productId: p.id })).json.points).toHaveLength(2);
    expect((await call(prices, "POST", "/api/prices/nope/confirm", {}, { id: "nope" })).status).toBe(404);
    expect((await call(prices, "POST", "/api/prices/x/confirm", { status: "x" }, { id: "x" })).json).toMatchObject({ field: "status" });
  });

  it("a Confirm that would give a lower cost for a favorite raises an alert", async () => {
    const p = await withLead();
    await call(favorites, "PUT", `/api/favorites/${p.id}`, { alertBelowHc: 3500 }, { productId: p.id });
    const r = await call(prices, "POST", "/api/prices/lead-1/confirm", { shippingCents: 0 }, { id: "lead-1" });
    expect(r.json.alert).toMatchObject({ kind: "price_drop", store: "Costco", newCostHc: 3196, previousBestHc: 3796 });
    expect(queueAlertSend).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------------------------
describe("history", () => {
  it("returns points oldest first with the lowest and latest cost", async () => {
    const p = await addProduct();
    for (const sale of [1898, 1700, 1800]) await call(prices, "POST", "/api/prices", priceBody(p.id, { salePriceCents: sale }));
    const r = (await call(history, "GET", `/api/history/${p.id}`, undefined, { productId: p.id })).json;
    expect(r.points.map((x: any) => x.costPerUnitHc)).toEqual([3796, 3400, 3600]);
    expect(r).toMatchObject({ lowestCostPerUnitHc: 3400, latestCostPerUnitHc: 3600, productName: p.name });
    const limited = (await call(history, "GET", `/api/history/${p.id}?limit=1`, undefined, { productId: p.id })).json;
    expect(limited.points).toHaveLength(1);
  });

  it("validates its parameters and 404s on a missing product", async () => {
    const p = await addProduct();
    expect((await call(history, "GET", `/api/history/${p.id}?limit=0`, undefined, { productId: p.id })).json).toMatchObject({ field: "limit" });
    expect((await call(history, "GET", `/api/history/${p.id}?limit=abc`, undefined, { productId: p.id })).json).toMatchObject({ field: "limit" });
    expect((await call(history, "GET", "/api/history/missing", undefined, { productId: "missing" })).status).toBe(404);
    expect((await call(history, "GET", "/api/history/x", undefined, { productId: "a/b" })).status).toBe(404);
  });
});

// ---------------------------------------------------------------------------------------------
describe("favorites, alerts and the restock list", () => {
  it("adds, lists with product and best price, edits and removes", async () => {
    const p = await addProduct();
    await call(prices, "POST", "/api/prices", priceBody(p.id));
    const add = await call(favorites, "PUT", `/api/favorites/${p.id}`, { restockQty: 100, alertBelowHc: 3500 }, { productId: p.id });
    expect(add.status).toBe(201);
    expect(add.json.favorite).toMatchObject({ productId: p.id, restockQty: 100, alertBelowHc: 3500, alertDropBps: null, stores: null });
    const edit = await call(favorites, "PUT", `/api/favorites/${p.id}`, { restockQty: 50 }, { productId: p.id });
    expect(edit.status).toBe(200);
    const list = (await call(favorites, "GET", "/api/favorites")).json.favorites;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ restockQty: 50, alertBelowHc: 3500, product: { name: p.name }, best: { store: "Sams Club", costPerUnitHc: 3796 } });
    expect((await call(favorites, "DELETE", `/api/favorites/${p.id}`, undefined, { productId: p.id })).status).toBe(200);
    expect((await call(favorites, "DELETE", `/api/favorites/${p.id}`, undefined, { productId: p.id })).status).toBe(200); // repeat is fine
    expect((await call(favorites, "GET", "/api/favorites")).json.favorites).toEqual([]);
  });

  it("accepts an empty body (a plain favorite) and rejects bad input with the field", async () => {
    const p = await addProduct();
    const res = await (favorites as Handler)(new Request(`http://localhost/api/favorites/${p.id}`, { method: "PUT" }), ctxOf({ productId: p.id }));
    expect(res.status).toBe(201);
    const bad = (body: unknown) => call(favorites, "PUT", `/api/favorites/${p.id}`, body, { productId: p.id });
    expect((await bad({ restockQty: -3 })).json).toMatchObject({ field: "restockQty" });
    expect((await bad({ restockQty: 1.5 })).json).toMatchObject({ field: "restockQty" });
    expect((await bad({ stores: ["Nowhere"] })).json).toMatchObject({ field: "stores" });
    expect((await bad({ alertDropBps: 20000 })).json).toMatchObject({ field: "alertDropBps" });
    expect((await bad({ productId: "other" })).json).toMatchObject({ field: "productId" });
    expect((await call(favorites, "PUT", "/api/favorites/missing", {}, { productId: "missing" })).status).toBe(404);
  });

  it("a cheaper price for a favorite saves an alert (profit included) and queues one push with the caller's token", async () => {
    const p = await addProduct();
    await call(prices, "POST", "/api/prices", priceBody(p.id));
    await call(favorites, "PUT", `/api/favorites/${p.id}`, { alertBelowHc: 3500 }, { productId: p.id });
    const drop = await call(prices, "POST", "/api/prices", priceBody(p.id, { store: "Costco", salePriceCents: 1700 }));
    expect(drop.json.alert).toMatchObject({ kind: "price_drop", store: "Costco", newCostHc: 3400, previousBestHc: 3796, profitHc: 11865, productName: p.name, sample: false });
    expect(queueAlertSend).toHaveBeenCalledTimes(1);
    expect(queueAlertSend.mock.calls[0]![0]).toEqual({ alertId: drop.json.alert.id, token: "access-token-1" });
    // a price that is not a drop, or above the threshold, raises nothing
    const same = await call(prices, "POST", "/api/prices", priceBody(p.id, { store: "Costco", salePriceCents: 1700 }));
    expect(same.json.alert).toBeNull();
    const high = await call(prices, "POST", "/api/prices", priceBody(p.id, { store: "Walmart", salePriceCents: 2500 }));
    expect(high.json.alert).toBeNull();
    const list = (await call(alerts, "GET", "/api/alerts")).json.alerts;
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe(drop.json.alert.id);
  });

  it("a push that fails does not fail the price save", async () => {
    const p = await addProduct();
    await call(favorites, "PUT", `/api/favorites/${p.id}`, { alertBelowHc: 5000 }, { productId: p.id });
    queueAlertSend.mockRejectedValueOnce(new Error("push down"));
    const r = await call(prices, "POST", "/api/prices", priceBody(p.id));
    expect(r.status).toBe(201);
    expect(r.json.alert).toMatchObject({ kind: "price_drop" });
    expect((await call(alerts, "GET", "/api/alerts")).json.alerts).toHaveLength(1);
  });

  it("no favorite or no rule means no alert", async () => {
    const p = await addProduct();
    expect((await call(prices, "POST", "/api/prices", priceBody(p.id))).json.alert).toBeNull();
    await call(favorites, "PUT", `/api/favorites/${p.id}`, { restockQty: 10 }, { productId: p.id });
    expect((await call(prices, "POST", "/api/prices", priceBody(p.id, { salePriceCents: 1000 }))).json.alert).toBeNull();
    expect(queueAlertSend).not.toHaveBeenCalled();
  });

  it("validates the alerts limit", async () => {
    expect((await call(alerts, "GET", "/api/alerts?limit=0")).json).toMatchObject({ field: "limit" });
    expect((await call(alerts, "GET", "/api/alerts?limit=x")).json).toMatchObject({ field: "limit" });
    expect((await call(alerts, "GET", "/api/alerts?limit=500")).status).toBe(200);
  });
});

// ---------------------------------------------------------------------------------------------
describe("best trip", () => {
  it("covers the restock list with whole packs, leaves out a membership the owner does not hold, and shows it", async () => {
    const chips = await addProduct();
    const nuts = await addProduct({ name: "Salted Peanuts", brand: "Nutco", size: "2 oz" });
    // Sam's (held): both. Costco (membership not held): both, cheaper.
    await call(prices, "POST", "/api/prices", priceBody(chips.id, { store: "Sams Club", salePriceCents: 1898 }));
    await call(prices, "POST", "/api/prices", priceBody(nuts.id, { store: "Sams Club", salePriceCents: 1200, unitsPerPack: 24 }));
    await call(prices, "POST", "/api/prices", priceBody(chips.id, { store: "Costco", salePriceCents: 1500 }));
    await call(prices, "POST", "/api/prices", priceBody(nuts.id, { store: "Costco", salePriceCents: 900, unitsPerPack: 24 }));
    await call(favorites, "PUT", `/api/favorites/${chips.id}`, { restockQty: 100 }, { productId: chips.id });
    await call(favorites, "PUT", `/api/favorites/${nuts.id}`, { restockQty: 30 }, { productId: nuts.id });
    await call(favorites, "PUT", "/api/favorites/" + chips.id, { restockQty: 100 }, { productId: chips.id });
    const r = await call(trip, "POST", "/api/trip");
    expect(r.status).toBe(200);
    expect(r.json.restock.map((x: any) => [x.productName, x.restockQty]).sort()).toEqual([["Chip variety pack, 50 count", 100], ["Salted Peanuts", 30]]);
    expect(r.json.trip.best.store).toBe("Sams Club");
    // 100 units of 50-packs = 2 packs; 30 units of 24-packs = 2 packs
    expect(r.json.trip.best.itemsCents).toBe(2 * 1898 + 2 * 1200);
    expect(r.json.trip.best.lines.map((l: any) => l.packs).sort()).toEqual([2, 2]);
    expect(r.json.trip.excluded.map((s: any) => s.store)).toEqual(["Costco"]);
    expect(r.json.trip.excluded[0]).toMatchObject({ excludedReason: "membership_not_held", itemsCents: 2 * 1500 + 2 * 900 });
  });

  it("a favorite with quantity 0 is not on the list; an empty list gives no best store", async () => {
    const p = await addProduct();
    await call(prices, "POST", "/api/prices", priceBody(p.id));
    await call(favorites, "PUT", `/api/favorites/${p.id}`, { restockQty: 0 }, { productId: p.id });
    const r = (await call(trip, "POST", "/api/trip")).json;
    expect(r.restock).toEqual([]);
    expect(r.trip.best).toBeNull();
  });

  it("takes no parameters from the request", async () => {
    expect((await call(trip, "POST", "/api/trip", { restock: [] })).json).toMatchObject({ error: "invalid_field", field: "restock" });
  });
});
