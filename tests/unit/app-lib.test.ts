// Unit tests for the app libs: settings.ts, catalog.ts, alerts.ts (Leo).
// Blobs are an in-memory fake with the same conditional-write rules as Netlify Blobs.
import { describe, expect, it } from "vitest";
import { detectPriceDrop, listAlerts, raisePriceDropAlert } from "../../netlify/functions/_lib/alerts.ts";
import {
  buildOwnerDeal,
  computeCost,
  confirmLead,
  createProduct,
  latestKey,
  leadKey,
  putWatch,
  readHistory,
  readLatest,
  readLeads,
  recordDeal,
  updateProduct,
  validateConfirmInput,
  validateFavoriteInput,
  validatePriceInput,
  validateProductInput,
} from "../../netlify/functions/_lib/catalog.ts";
import { WORKED_EXAMPLE } from "../../netlify/functions/_lib/money.ts";
import {
  defaultSettings,
  moneySettings,
  readSettings,
  validateSettings,
  writeSettings,
  type BlobStoreLike,
} from "../../netlify/functions/_lib/settings.ts";
import type { Deal, Product, Watch } from "../../netlify/functions/_lib/types.ts";

function memoryStore(): BlobStoreLike & { dump(): string[] } {
  const m = new Map<string, { data: string; etag: string }>();
  let n = 0;
  return {
    async get(key) {
      const e = m.get(key);
      return e ? JSON.parse(e.data) : null;
    },
    async getWithMetadata(key) {
      const e = m.get(key);
      return e ? { data: JSON.parse(e.data), etag: e.etag, metadata: {} } : null;
    },
    async setJSON(key, value, opts = {}) {
      const e = m.get(key);
      if (opts.onlyIfNew && e) return { modified: false };
      if (opts.onlyIfMatch && (!e || e.etag !== opts.onlyIfMatch)) return { modified: false };
      const etag = `"${++n}"`;
      m.set(key, { data: JSON.stringify(value), etag });
      return { modified: true, etag };
    },
    async list({ prefix = "" } = {}) {
      return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key, etag: m.get(key)!.etag })) };
    },
    async delete(key) {
      m.delete(key);
    },
    dump: () => [...m.keys()].sort(),
  };
}

const NOW = new Date("2026-12-13T15:00:00.000Z");
const later = (min: number) => new Date(NOW.getTime() + min * 60_000);
const settings = defaultSettings();
const chips: Product = {
  id: "chips-1",
  name: "Chip variety pack, 50 count",
  brand: "Acme",
  upc: null,
  size: "1 oz",
  category: "snack",
  taxKind: "food",
  vendPriceCents: 175,
  targetCostHc: null,
  imageUrl: null,
  fromOpenFoodFacts: false,
  createdAt: NOW.toISOString(),
  updatedAt: NOW.toISOString(),
  sample: false,
};

const priceBody = (over: Record<string, unknown> = {}) => ({
  productId: "chips-1",
  store: "Sams Club",
  salePriceCents: 1898,
  regularPriceCents: 2198,
  unitsPerPack: 50,
  fulfillment: "pickup",
  ...over,
});

function ownerDeal(over: Record<string, unknown> = {}, when = NOW): Deal {
  const input = validatePriceInput(priceBody(over), settings.stores);
  if (!input.ok) throw new Error(JSON.stringify(input.error));
  const built = buildOwnerDeal(input.value, chips, settings.stores.find((s) => s.id === input.value.store)!, settings, "user-1", when);
  if (!built.ok) throw new Error(JSON.stringify(built.error));
  return built.value;
}

// ---------------------------------------------------------------------------
describe("settings defaults and validation", () => {
  it("defaults follow the owner decisions: Sam's only membership (D1), two machines (D2), 6% card fee (D3)", () => {
    const d = defaultSettings();
    expect(d.stores.filter((s) => s.membershipHeld).map((s) => s.id)).toEqual(["Sams Club"]);
    expect(d.machines.map((m) => m.county)).toEqual(["seminole", "orange"]);
    expect(d.machines.every((m) => m.cardFeeBps === 600 && m.cashlessShareBps === 10000 && m.commissionBps === 0 && m.shrinkBps === 0)).toBe(true);
    expect(d.machines.map((m) => m.divisor)).toEqual(["1.0726", "1.0686"]);
    expect(d.machines.every((m) => m.divisorConfirmed === false)).toBe(true); // ASSUMPTION until DR-15DSS
    expect(d.thresholds).toMatchObject({ targetMarginBps: 4000, redMarginBps: 2500 }); // D10
    expect(d.updatedAt).toBeNull();
  });

  it("the defaults pass their own validation, and the money code reads them", () => {
    expect(validateSettings(defaultSettings()).ok).toBe(true);
    expect(moneySettings(defaultSettings()).machines).toHaveLength(2);
  });

  it("names the bad field and refuses unknown keys", () => {
    const s = defaultSettings();
    const bad = (mut: (x: any) => void) => {
      const c = structuredClone(s) as any;
      mut(c);
      return validateSettings(c);
    };
    expect(bad((x) => (x.machines[0].cardFeeBps = 600.5))).toEqual({ ok: false, error: { field: "machines[0].cardFeeBps", code: "must_be_whole_number" } });
    expect(bad((x) => (x.machines[1].surtaxBps = 77))).toMatchObject({ ok: false, error: { field: "machines[1].surtaxBps", code: "unknown_rate" } });
    expect(bad((x) => (x.defaultMachineId = "nope"))).toMatchObject({ ok: false, error: { field: "defaultMachineId" } });
    expect(bad((x) => (x.stores[0].extra = 1))).toMatchObject({ ok: false, error: { field: "stores[0].extra", code: "unknown_field" } });
    expect(bad((x) => (x.stores[1].id = "Sams Club West"))).toMatchObject({ ok: true }); // a different name is fine...
    expect(bad((x) => (x.stores[1].id = "sams-club"))).toMatchObject({ ok: false, error: { field: "stores[1].id", code: "duplicate" } }); // ...same after normalizing is not
    expect(bad((x) => (x.stores[0].label = "Evil‮"))).toMatchObject({ ok: false, error: { field: "stores[0].label", code: "bad_characters" } });
    expect(bad((x) => (x.thresholds.redMarginBps = 9000))).toMatchObject({ ok: false, error: { field: "thresholds.redMarginBps", code: "above_target" } });
    expect(bad((x) => (x.stores[0].membershipName = null))).toMatchObject({ ok: false, error: { field: "stores[0].membershipName" } }); // held but unnamed
    expect(validateSettings("nope")).toMatchObject({ ok: false });
  });

  it("the server sets the divisor from the county rate; a client divisor is ignored", () => {
    const c = structuredClone(defaultSettings()) as any;
    c.machines[0].divisor = "9.9999";
    c.machines[0].surtaxBps = 50;
    const r = validateSettings(c);
    expect(r.ok && r.value.machines[0]!.divisor).toBe("1.0686");
  });

  it("settings never hold budgets or keys", () => {
    const text = JSON.stringify(defaultSettings()).toLowerCase();
    for (const w of ["budget", "key", "secret", "token"]) expect(text).not.toContain(w);
  });
});

describe("settings storage: onlyIfNew, onlyIfMatch", () => {
  it("returns the defaults before the first save, then saves with onlyIfNew", async () => {
    const store = memoryStore();
    expect((await readSettings(store)).etag).toBeNull();
    const first = await writeSettings(store, defaultSettings(), null, NOW);
    expect(first.ok).toBe(true);
    const second = await writeSettings(store, defaultSettings(), null, NOW); // "nothing saved" is no longer true
    expect(second).toEqual({ ok: false, conflict: true });
    expect((await readSettings(store)).settings.updatedAt).toBe(NOW.toISOString());
  });

  it("refuses a stale etag and accepts the current one", async () => {
    const store = memoryStore();
    await writeSettings(store, defaultSettings(), null, NOW);
    const cur = await readSettings(store);
    const next = { ...cur.settings, defaultMachineId: "orange" };
    const ok = await writeSettings(store, next, cur.etag, later(1));
    expect(ok.ok).toBe(true);
    const stale = await writeSettings(store, next, cur.etag, later(2));
    expect(stale).toEqual({ ok: false, conflict: true });
  });

  it("without an etag it reads and writes with onlyIfMatch (retrying)", async () => {
    const store = memoryStore();
    await writeSettings(store, defaultSettings(), undefined, NOW);
    await writeSettings(store, { ...defaultSettings(), defaultMachineId: "orange" }, undefined, later(1));
    expect((await readSettings(store)).settings.defaultMachineId).toBe("orange");
  });

  it("a stored record that no longer validates falls back to the defaults", async () => {
    const store = memoryStore();
    await store.setJSON("settings", { version: 1, stores: "broken" });
    const r = await readSettings(store);
    expect(r.settings.stores.length).toBeGreaterThan(1);
    expect(r.etag).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------
describe("products", () => {
  it("validates fields, names the bad one, and refuses unknown fields", () => {
    expect(validateProductInput({ name: "Chips" }, "create")).toMatchObject({ ok: true });
    expect(validateProductInput({}, "create")).toEqual({ ok: false, error: { field: "name", code: "required" } });
    expect(validateProductInput({ name: "x", upc: "12" }, "create")).toMatchObject({ ok: false, error: { field: "upc" } });
    expect(validateProductInput({ name: "x", vendPriceCents: 1.5 }, "create")).toMatchObject({ ok: false, error: { field: "vendPriceCents" } });
    expect(validateProductInput({ name: "x", category: "toys" }, "create")).toMatchObject({ ok: false, error: { field: "category" } });
    expect(validateProductInput({ name: "x", sample: true }, "create")).toMatchObject({ ok: false, error: { field: "sample", code: "unknown_field" } });
    expect(validateProductInput({ name: "x", id: "evil" }, "update")).toMatchObject({ ok: false, error: { field: "id" } });
    expect(validateProductInput({ name: "x", imageUrl: "https://evil.example/a.png" }, "create")).toMatchObject({ ok: false, error: { field: "imageUrl" } });
    expect(validateProductInput({ name: "x", imageUrl: "https://images.openfoodfacts.org/a.jpg" }, "create")).toMatchObject({ ok: true });
    expect(validateProductInput({ name: "x", imageUrl: "http://images.openfoodfacts.org/a.jpg" }, "create")).toMatchObject({ ok: false });
  });

  it("keeps hostile names as plain text (the UI renders with textContent)", () => {
    const r = validateProductInput({ name: '<img src=x onerror=alert(1)>' }, "create");
    expect(r.ok && r.value.name).toBe('<img src=x onerror=alert(1)>');
  });

  it("creates with a server id, flags sample false, and refuses a duplicate UPC", async () => {
    const store = memoryStore();
    const a = await createProduct(store, { name: "Chips", upc: "012345678905" }, NOW);
    expect(a.ok && a.product.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(a.ok && a.product.sample).toBe(false);
    expect(a.ok && a.product.taxKind).toBe("food");
    expect(await createProduct(store, { name: "Other", upc: "012345678905" }, NOW)).toEqual({ ok: false, code: "duplicate_upc" });
  });

  it("edits with onlyIfMatch and keeps untouched fields", async () => {
    const store = memoryStore();
    const a = await createProduct(store, { name: "Chips", vendPriceCents: 150 }, NOW);
    if (!a.ok) throw new Error("create");
    const b = await updateProduct(store, a.product.id, { vendPriceCents: 175 }, later(1));
    expect(b).toMatchObject({ ok: true, product: { name: "Chips", vendPriceCents: 175, createdAt: NOW.toISOString(), updatedAt: later(1).toISOString() } });
    expect(await updateProduct(store, "missing", { name: "x" }, NOW)).toEqual({ ok: false, code: "not_found" });
  });
});

// ---------------------------------------------------------------------------
describe("price entry and cost per unit (money.ts)", () => {
  it("the worked example: 50 packs at $18.98, picked up -> $0.3796 each", () => {
    const d = ownerDeal();
    expect(d.costPerUnitHc).toBe(WORKED_EXAMPLE.expected.costPerUnitHc);
    expect(d).toMatchObject({ status: "confirmed", source: "owner", costIncludesShipping: true, shippingCents: 0, membershipRequired: true, membershipName: "Sam's Club", sample: false, confirmedBy: "user-1" });
    expect(Number.isInteger(d.costPerUnitHc)).toBe(true);
  });

  it("the server sets id and time; the request cannot", () => {
    expect(validatePriceInput(priceBody({ id: "x" }), settings.stores)).toMatchObject({ ok: false, error: { field: "id", code: "unknown_field" } });
    expect(validatePriceInput(priceBody({ checkedAt: "2020-01-01" }), settings.stores)).toMatchObject({ ok: false, error: { field: "checkedAt" } });
    expect(validatePriceInput(priceBody({ costPerUnitHc: 1 }), settings.stores)).toMatchObject({ ok: false, error: { field: "costPerUnitHc" } });
    const d = ownerDeal();
    expect(d.checkedAt).toBe(NOW.toISOString());
    expect(d.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("unknown shipping is left out of cost per unit and says so (never silently 0)", () => {
    const d = ownerDeal({ fulfillment: "shipping", shippingCents: null });
    expect(d.costIncludesShipping).toBe(false);
    expect(d.shippingCents).toBeNull();
    expect(d.costPerUnitHc).toBe(3796);
  });

  it("known shipping is shared into the cost: $5 over 50 units adds 10 cents each", () => {
    const d = ownerDeal({ fulfillment: "shipping", shippingCents: 500 });
    expect(d.costIncludesShipping).toBe(true);
    expect(d.costPerUnitHc).toBe(3796 + 1000);
  });

  it("pickup ignores a shipping figure (A15: 0 for pickup)", () => {
    expect(ownerDeal({ fulfillment: "pickup", shippingCents: 999 }).shippingCents).toBe(0);
  });

  it("coupons lower the cost; a coupon above the price is refused naming the field", () => {
    expect(ownerDeal({ couponCents: 100 }).costPerUnitHc).toBe(3596);
    const input = validatePriceInput(priceBody({ couponCents: 999_999 }), settings.stores);
    expect(input.ok).toBe(true);
    const c = computeCost({ ...(input as any).value, shippingCents: null }, chips, settings, NOW);
    expect(c).toMatchObject({ ok: false, error: { field: "couponCents" } });
  });

  it("rejects bad input and names the field", () => {
    const f = (over: Record<string, unknown>) => validatePriceInput(priceBody(over), settings.stores);
    expect(f({ salePriceCents: 18.98 })).toMatchObject({ ok: false, error: { field: "salePriceCents", code: "must_be_whole_number" } });
    expect(f({ salePriceCents: -1 })).toMatchObject({ ok: false, error: { field: "salePriceCents" } });
    expect(f({ salePriceCents: null, regularPriceCents: null })).toMatchObject({ ok: false, error: { code: "price_required" } });
    expect(f({ unitsPerPack: 0 })).toMatchObject({ ok: false, error: { field: "unitsPerPack" } });
    expect(f({ unitsPerPack: null })).toMatchObject({ ok: false, error: { field: "unitsPerPack" } });
    expect(f({ store: "Nowhere" })).toMatchObject({ ok: false, error: { field: "store", code: "unknown_store" } });
    expect(f({ url: "http://store.example/p" })).toMatchObject({ ok: false, error: { field: "url" } });
    expect(f({ url: "javascript:alert(1)" })).toMatchObject({ ok: false, error: { field: "url" } });
    expect(f({ url: "https://user:pw@store.example/p" })).toMatchObject({ ok: false, error: { field: "url" } });
    expect(f({ fulfillment: "teleport" })).toMatchObject({ ok: false, error: { field: "fulfillment" } });
    expect(f({ source: "agent_lead" })).toMatchObject({ ok: false, error: { field: "source" } }); // leads never come through the owner route
    expect(f({ productId: "../x" })).toMatchObject({ ok: false, error: { field: "productId" } });
    expect(f({ url: "https://www.samsclub.com/p/chips" })).toMatchObject({ ok: true });
  });

  it("a sale above the regular price is accepted (the money code warns about it later)", () => {
    expect(ownerDeal({ salePriceCents: 2500, regularPriceCents: 2198 }).salePriceCents).toBe(2500);
  });
});

// ---------------------------------------------------------------------------
describe("history, latest and leads", () => {
  it("appends to history and overwrites latest per store; keys use normalizeStore", async () => {
    const prices = memoryStore();
    await recordDeal(prices, ownerDeal({}, NOW));
    await recordDeal(prices, ownerDeal({ salePriceCents: 1700 }, later(5)));
    const keys = prices.dump();
    expect(keys.filter((k) => k.startsWith("h/chips-1/"))).toHaveLength(2);
    expect(keys).toContain("latest/chips-1/samsclub");
    expect(latestKey("chips-1", "Sams Club")).toBe("latest/chips-1/samsclub");
    const latest = await readLatest(prices, "chips-1");
    expect(latest).toHaveLength(1);
    expect(latest[0]!.salePriceCents).toBe(1700);
    const hist = await readHistory(prices, "chips-1");
    expect(hist.map((d) => d.salePriceCents)).toEqual([1898, 1700]); // oldest first
  });

  it("history keys are append-only (onlyIfNew)", async () => {
    const prices = memoryStore();
    const d = ownerDeal();
    await recordDeal(prices, d);
    await recordDeal(prices, d); // same time, different random tail: both kept
    expect((await readHistory(prices, "chips-1")).length).toBe(2);
  });

  it("a lead never overwrites a confirmed price and stays out of confirmed history", async () => {
    const prices = memoryStore();
    await recordDeal(prices, ownerDeal());
    const lead: Deal = { ...ownerDeal({ salePriceCents: 100 }, later(1)), id: "lead-1", source: "agent_lead", status: "unconfirmed", confirmedAt: null, confirmedBy: null, enteredBy: null, couponCents: null, purchaseTaxCents: null };
    await recordDeal(prices, lead);
    expect((await readLatest(prices, "chips-1"))[0]!.salePriceCents).toBe(1898);
    expect((await readLeads(prices, "chips-1"))[0]!.id).toBe("lead-1");
    expect(prices.dump()).toContain(leadKey("chips-1", "Sams Club"));
    expect((await readHistory(prices, "chips-1")).map((d) => d.id)).not.toContain("lead-1");
    expect((await readHistory(prices, "chips-1", { includeLeads: true })).map((d) => d.id)).toContain("lead-1");
  });

  it("filters history by store and caps the limit", async () => {
    const prices = memoryStore();
    await recordDeal(prices, ownerDeal({}, NOW));
    await recordDeal(prices, ownerDeal({ store: "Costco" }, later(1)));
    await recordDeal(prices, ownerDeal({ store: "Costco", salePriceCents: 1500 }, later(2)));
    expect((await readHistory(prices, "chips-1", { store: "Costco" })).length).toBe(2);
    expect((await readHistory(prices, "chips-1", { limit: 1 })).map((d) => d.salePriceCents)).toEqual([1500]);
  });
});

describe("Confirm a lead", () => {
  const lead = (): Deal => ({
    ...ownerDeal({ salePriceCents: 1600, fulfillment: "shipping", shippingCents: null }, NOW),
    id: "lead-1",
    source: "agent_lead",
    status: "unconfirmed",
    confirmedAt: null,
    confirmedBy: null,
    enteredBy: null,
    couponCents: null,
    purchaseTaxCents: null,
  });

  it("makes the lead a price, recomputes cost from the corrected numbers, and removes the lead pointer", async () => {
    const prices = memoryStore();
    await recordDeal(prices, ownerDeal({}, NOW));
    await recordDeal(prices, lead());
    const out = await confirmLead(prices, "lead-1", { shippingCents: 500 }, settings, "user-1", later(10));
    expect(out).toMatchObject({ ok: true, alreadyConfirmed: false, deal: { id: "lead-1", status: "confirmed", source: "agent_lead", confirmedBy: "user-1", costIncludesShipping: true } });
    expect(out.ok && out.deal.costPerUnitHc).toBe(3200 + 1000);
    expect(out.ok && out.previous).toHaveLength(1);
    expect((await readLeads(prices)).length).toBe(0);
    expect((await readLatest(prices, "chips-1"))[0]!.id).toBe("lead-1");
  });

  it("is safe to repeat: no second history row", async () => {
    const prices = memoryStore();
    await recordDeal(prices, lead());
    await confirmLead(prices, "lead-1", {}, settings, "user-1", later(1));
    const again = await confirmLead(prices, "lead-1", {}, settings, "user-1", later(2));
    expect(again).toMatchObject({ ok: true, alreadyConfirmed: true });
    expect((await readHistory(prices, "chips-1", { includeLeads: true })).length).toBe(2); // the lead + one confirmed copy
  });

  it("an unknown id is not found; a bad correction names the field", async () => {
    const prices = memoryStore();
    expect(await confirmLead(prices, "nope", {}, settings, "u", NOW)).toEqual({ ok: false, code: "not_found" });
    await recordDeal(prices, lead());
    expect(await confirmLead(prices, "lead-1", { salePriceCents: null, regularPriceCents: null }, settings, "u", NOW)).toMatchObject({ ok: false, code: "invalid_field", field: "salePriceCents" });
    expect((await readLatest(prices)).length).toBe(0); // nothing confirmed by the failed attempt
  });

  it("validates the optional body", () => {
    expect(validateConfirmInput(undefined)).toEqual({ ok: true, value: {} });
    expect(validateConfirmInput({ unitsPerPack: 0 })).toMatchObject({ ok: false, error: { field: "unitsPerPack" } });
    expect(validateConfirmInput({ status: "confirmed" })).toMatchObject({ ok: false, error: { field: "status" } });
  });
});

// ---------------------------------------------------------------------------
describe("favorites", () => {
  it("validates and creates with restock 0 and no alert rule", async () => {
    expect(validateFavoriteInput({ restockQty: -1 }, settings.stores)).toMatchObject({ ok: false, error: { field: "restockQty" } });
    expect(validateFavoriteInput({ stores: ["Nowhere"] }, settings.stores)).toMatchObject({ ok: false, error: { field: "stores" } });
    expect(validateFavoriteInput({ alertDropBps: 0 }, settings.stores)).toMatchObject({ ok: false, error: { field: "alertDropBps" } });
    expect(validateFavoriteInput({ alertBelowHc: 3000.5 }, settings.stores)).toMatchObject({ ok: false });
    const watch = memoryStore();
    const a = await putWatch(watch, "chips-1", {}, NOW);
    expect(a).toMatchObject({ ok: true, created: true, watch: { restockQty: 0, alertBelowHc: null, alertDropBps: null, stores: null } });
    const b = await putWatch(watch, "chips-1", { restockQty: 100 }, later(1));
    expect(b).toMatchObject({ ok: true, created: false, watch: { restockQty: 100, createdAt: NOW.toISOString() } });
  });
});

// ---------------------------------------------------------------------------
describe("detectPriceDrop (exact integer rules)", () => {
  const base = { store: "Sams Club", previousSameStoreHc: 4000, previousBestHc: 3800 };
  const w = (over: Partial<Pick<Watch, "alertBelowHc" | "alertDropBps" | "stores">> = {}) => ({ alertBelowHc: null, alertDropBps: null, stores: null, ...over });

  it("a favorite with no rule never alerts", () => {
    expect(detectPriceDrop({ ...base, newCostHc: 1, watch: w() })).toBeNull();
  });
  it("threshold: at or under, and the price fell at that store", () => {
    expect(detectPriceDrop({ ...base, newCostHc: 3500, watch: w({ alertBelowHc: 3500 }) })).toBe("below");
    expect(detectPriceDrop({ ...base, newCostHc: 3501, watch: w({ alertBelowHc: 3500 }) })).toBeNull();
    // same price again is not a drop
    expect(detectPriceDrop({ ...base, previousSameStoreHc: 3400, newCostHc: 3400, watch: w({ alertBelowHc: 3500 }) })).toBeNull();
    // first price at a store counts
    expect(detectPriceDrop({ ...base, previousSameStoreHc: null, newCostHc: 3400, watch: w({ alertBelowHc: 3500 }) })).toBe("below");
  });
  it("drop: at least X basis points under the previous best, exactly (no rounding)", () => {
    // 10% of 3800 = 380 -> 3420 qualifies, 3421 does not
    expect(detectPriceDrop({ ...base, newCostHc: 3420, watch: w({ alertDropBps: 1000 }) })).toBe("drop");
    expect(detectPriceDrop({ ...base, newCostHc: 3421, watch: w({ alertDropBps: 1000 }) })).toBeNull();
    expect(detectPriceDrop({ ...base, previousBestHc: null, newCostHc: 1, watch: w({ alertDropBps: 1000 }) })).toBeNull();
  });
  it("a store filter limits which stores count", () => {
    expect(detectPriceDrop({ ...base, newCostHc: 3000, watch: w({ alertBelowHc: 3500, stores: ["Costco"] }) })).toBeNull();
    expect(detectPriceDrop({ ...base, newCostHc: 3000, watch: w({ alertBelowHc: 3500, stores: ["Sams Club"] }) })).toBe("below");
  });
});

describe("raisePriceDropAlert", () => {
  const watchRule: Watch = { productId: "chips-1", restockQty: 0, alertBelowHc: 3500, alertDropBps: null, stores: null, createdAt: "", updatedAt: "" };

  it("saves an Alert with profit at the default machine (D13) and queues the push", async () => {
    const alerts = memoryStore();
    const queued: string[] = [];
    const deal = ownerDeal({ salePriceCents: 1700 });
    const out = await raisePriceDropAlert({
      alerts, settings, watch: watchRule, product: chips, deal, previous: [ownerDeal()], now: later(3),
      queue: async (a) => void queued.push(a.id),
    });
    expect(out).toMatchObject({ kind: "price_drop", productId: "chips-1", dealId: deal.id, store: "Sams Club", newCostHc: 3400, previousBestHc: 3796, sample: false });
    // $1.75 at the default (Seminole, 1.0726): net 16315, fee 1050, cost 3400 -> 11865
    expect(out!.profitHc).toBe(11865);
    expect(queued).toEqual([out!.id]);
    expect((await listAlerts(alerts)).map((a) => a.id)).toEqual([out!.id]);
  });

  it("a push failure never fails the alert", async () => {
    const alerts = memoryStore();
    const out = await raisePriceDropAlert({
      alerts, settings, watch: watchRule, product: chips, deal: ownerDeal({ salePriceCents: 1700 }), previous: [], now: NOW,
      queue: async () => { throw new Error("push down"); },
    });
    expect(out).not.toBeNull();
    expect((await listAlerts(alerts)).length).toBe(1);
  });

  it("no profit without a machine price; no alert without a watch or for a lead", async () => {
    const alerts = memoryStore();
    const noVend = await raisePriceDropAlert({ alerts, settings, watch: watchRule, product: { ...chips, vendPriceCents: null }, deal: ownerDeal({ salePriceCents: 1700 }), previous: [], now: NOW });
    expect(noVend!.profitHc).toBeNull();
    expect(await raisePriceDropAlert({ alerts, settings, watch: null, product: chips, deal: ownerDeal({ salePriceCents: 1700 }), previous: [], now: later(1) })).toBeNull();
    const lead = { ...ownerDeal({ salePriceCents: 1000 }), status: "unconfirmed" as const };
    expect(await raisePriceDropAlert({ alerts, settings, watch: watchRule, product: chips, deal: lead, previous: [], now: later(2) })).toBeNull();
  });

  it("two alerts in the same millisecond do not overwrite each other", async () => {
    const alerts = memoryStore();
    const args = { alerts, settings, watch: watchRule, product: chips, deal: ownerDeal({ salePriceCents: 1700 }), previous: [] as Deal[], now: NOW };
    await raisePriceDropAlert(args);
    await raisePriceDropAlert(args);
    expect((await listAlerts(alerts)).length).toBe(2);
  });

  it("lists newest first and clamps the limit", async () => {
    const alerts = memoryStore();
    for (let i = 0; i < 3; i += 1) await raisePriceDropAlert({ alerts, settings, watch: watchRule, product: chips, deal: ownerDeal({ salePriceCents: 1700 }), previous: [], now: later(i) });
    const list = await listAlerts(alerts, 2);
    expect(list.map((a) => a.createdAt)).toEqual([later(2).toISOString(), later(1).toISOString()]);
    expect((await listAlerts(alerts, 9999)).length).toBe(3);
  });
});
