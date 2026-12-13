// Catalog data: products, price observations (history, latest, leads) and
// favorites (the `watch` store). Data access plus validation: no Response
// objects here, so it is easy to test with an in-memory store.
//
// Money is integer cents; cost per unit is integer hundredths of a cent
// (`costPerUnitHc`). All cost math goes through `money.ts` (`dealView`), so the
// number saved in history is the number the deals screen shows.
//
// Blobs keys (ADR 0001 as amended for this build):
//   products  p/{productId}
//   prices    h/{productId}/{isoTime}-{rand6}     history, append-only (confirmed and leads)
//             latest/{productId}/{storeId}        newest CONFIRMED price per store
//             lead/{productId}/{storeId}          newest UNCONFIRMED agent lead per store (new, see report)
//   watch     w/{productId}                       a favorite: restock quantity + alert rule
// A lead never overwrites `latest/`: an agent lead is not a price until the owner
// confirms it (CLAUDE.md). Anything that records a deal (owner entry, Confirm, and
// Miles's deal search) goes through `recordDeal` so the keys stay the same.
import { openStore } from "./blobs.ts";
import { dataHeaders, json, problem, readJson } from "./http.ts";
import { dealView, findMachine, normalizeStore, type DealInput } from "./money.ts";
import {
  type BlobStoreLike,
  type Checked,
  type FieldError,
  checkHttpsUrl,
  checkInt,
  checkText,
  isPlainObject,
  pickMachineId,
} from "./settings.ts";
import type { Deal, Fulfillment, Product, ProductCategory, Settings, StoreSetting, TaxKind, Watch } from "./types.ts";

export type { BlobStoreLike } from "./settings.ts";

// ---------------------------------------------------------------------------
// Stores
// ---------------------------------------------------------------------------

export interface AppStores {
  products: BlobStoreLike;
  prices: BlobStoreLike;
  watch: BlobStoreLike;
  alerts: BlobStoreLike;
  settings: BlobStoreLike;
}

/**
 * Open every store the app routes use. All are opened with strong consistency:
 * this is a one-owner app, and the owner expects to see a price or a favorite the
 * moment it is saved (ADR 0001 allows strong reads; they cost a little speed).
 * Throws `StoreUnavailableError` (status 503) for a missing or unknown deploy context.
 */
export function openAppStores(context: unknown): AppStores {
  const strong = { consistency: "strong" as const };
  const open = (name: "products" | "prices" | "watch" | "alerts" | "settings") =>
    openStore(name, context as never, strong) as unknown as BlobStoreLike;
  return { products: open("products"), prices: open("prices"), watch: open("watch"), alerts: open("alerts"), settings: open("settings") };
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const fail = (field: string, code: string): { ok: false; error: FieldError } => ({ ok: false, error: { field, code } });

/** Product and deal ids: server-made UUIDs, or readable ids in seed data. No `/`, `~`, `:` or spaces. */
export const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
export const isId = (v: unknown): v is string => typeof v === "string" && ID_RE.test(v);

/** Run `fn` over `items` with at most `limit` in flight. Keeps the input order. */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!, i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

export const randomId = (): string => crypto.randomUUID();

function rand6(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => (b % 36).toString(36)).join("");
}

function unknownKey(obj: Record<string, unknown>, allowed: readonly string[]): FieldError | null {
  for (const k of Object.keys(obj)) if (!allowed.includes(k)) return { field: k, code: "unknown_field" };
  return null;
}

// ---------------------------------------------------------------------------
// Products
// ---------------------------------------------------------------------------

export const CATEGORIES: readonly ProductCategory[] = ["snack", "drink", "candy", "other"];
export const TAX_KINDS: readonly TaxKind[] = ["food", "other"];

export type ProductFields = Pick<
  Product,
  "name" | "brand" | "upc" | "size" | "category" | "taxKind" | "vendPriceCents" | "targetCostHc" | "imageUrl" | "fromOpenFoodFacts"
>;

const PRODUCT_KEYS = ["name", "brand", "upc", "size", "category", "taxKind", "vendPriceCents", "targetCostHc", "imageUrl", "fromOpenFoodFacts"] as const;
const OFF_IMAGE_HOST = "images.openfoodfacts.org";

/**
 * Check a product body. `create` needs `name`; `update` takes any subset of the
 * editable fields. Unknown fields (including `id`, `sample`, `createdAt`) are errors.
 */
export function validateProductInput(raw: unknown, mode: "create" | "update"): Checked<Partial<ProductFields>> {
  if (!isPlainObject(raw)) return fail("body", "must_be_object");
  const bad = unknownKey(raw, PRODUCT_KEYS);
  if (bad) return { ok: false, error: bad };
  const out: Partial<ProductFields> = {};
  if (mode === "create" && raw.name === undefined) return fail("name", "required");
  if (raw.name !== undefined) {
    const v = checkText(raw.name, "name", 120);
    if (!v.ok) return v;
    out.name = v.value;
  }
  for (const [key, max] of [["brand", 80], ["size", 60]] as const) {
    if (raw[key] === undefined) continue;
    const v = checkText(raw[key], key, max, { allowEmpty: true });
    if (!v.ok) return v;
    out[key] = v.value;
  }
  if (raw.category !== undefined) {
    if (typeof raw.category !== "string" || !(CATEGORIES as readonly string[]).includes(raw.category)) return fail("category", "bad_choice");
    out.category = raw.category as ProductCategory;
  }
  if (raw.taxKind !== undefined) {
    if (typeof raw.taxKind !== "string" || !(TAX_KINDS as readonly string[]).includes(raw.taxKind)) return fail("taxKind", "bad_choice");
    out.taxKind = raw.taxKind as TaxKind;
  }
  if (raw.upc !== undefined) {
    if (raw.upc === null || raw.upc === "") out.upc = null;
    else if (typeof raw.upc === "string" && /^\d{8,14}$/.test(raw.upc.trim())) out.upc = raw.upc.trim();
    else return fail("upc", "bad_upc");
  }
  if (raw.vendPriceCents !== undefined) {
    if (raw.vendPriceCents === null) out.vendPriceCents = null;
    else {
      const v = checkInt(raw.vendPriceCents, "vendPriceCents", 1, 100_000);
      if (!v.ok) return v;
      out.vendPriceCents = v.value;
    }
  }
  if (raw.targetCostHc !== undefined) {
    if (raw.targetCostHc === null) out.targetCostHc = null;
    else {
      const v = checkInt(raw.targetCostHc, "targetCostHc", 0, 10_000_000);
      if (!v.ok) return v;
      out.targetCostHc = v.value;
    }
  }
  if (raw.imageUrl !== undefined) {
    if (raw.imageUrl === null || raw.imageUrl === "") out.imageUrl = null;
    else {
      const u = checkHttpsUrl(raw.imageUrl, "imageUrl");
      if (!u.ok) return u;
      // The CSP allows pictures only from Open Food Facts (docs/06).
      if (new URL(u.value).hostname !== OFF_IMAGE_HOST) return fail("imageUrl", "bad_url");
      out.imageUrl = u.value;
    }
  }
  if (raw.fromOpenFoodFacts !== undefined) {
    if (typeof raw.fromOpenFoodFacts !== "boolean") return fail("fromOpenFoodFacts", "must_be_true_or_false");
    out.fromOpenFoodFacts = raw.fromOpenFoodFacts;
  }
  return { ok: true, value: out };
}

const productKey = (id: string) => `p/${id}`;

export async function listProducts(products: BlobStoreLike, q?: string | null, cap = 300): Promise<Product[]> {
  const { blobs } = await products.list({ prefix: "p/" });
  const rows = await mapLimit(blobs.slice(0, 1000), 12, (b) => products.get(b.key, { type: "json", consistency: "strong" }));
  let list = rows.filter((r): r is Product => isPlainObject(r) && typeof (r as any).id === "string");
  const needle = (q ?? "").trim().toLowerCase();
  if (needle) list = list.filter((p) => `${p.name}\n${p.brand}\n${p.upc ?? ""}`.toLowerCase().includes(needle));
  list.sort((a, b) => a.name.localeCompare(b.name, "en") || a.id.localeCompare(b.id));
  return list.slice(0, cap);
}

export async function getProduct(products: BlobStoreLike, id: string): Promise<Product | null> {
  if (!isId(id)) return null;
  const hit = await products.get(productKey(id), { type: "json", consistency: "strong" });
  return isPlainObject(hit) ? (hit as unknown as Product) : null;
}

export type CreateProductOutcome = { ok: true; product: Product } | { ok: false; code: "duplicate_upc" | "conflict" };

export async function createProduct(products: BlobStoreLike, fields: Partial<ProductFields> & { name: string }, now: Date): Promise<CreateProductOutcome> {
  if (fields.upc) {
    const dupe = (await listProducts(products, fields.upc, 5)).find((p) => p.upc === fields.upc);
    if (dupe) return { ok: false, code: "duplicate_upc" };
  }
  const iso = now.toISOString();
  const product: Product = {
    id: randomId(), // the server makes ids, never the request (ADR 0001)
    name: fields.name,
    brand: fields.brand ?? "",
    upc: fields.upc ?? null,
    size: fields.size ?? "",
    category: fields.category ?? "snack",
    taxKind: fields.taxKind ?? "food", // snacks and drinks use the food divisor
    vendPriceCents: fields.vendPriceCents ?? null,
    targetCostHc: fields.targetCostHc ?? null,
    imageUrl: fields.imageUrl ?? null,
    fromOpenFoodFacts: fields.fromOpenFoodFacts ?? false,
    createdAt: iso,
    updatedAt: iso,
    sample: false, // only seed scripts write sample data; the API never does
  };
  const res = await products.setJSON(productKey(product.id), product, { onlyIfNew: true });
  return res.modified ? { ok: true, product } : { ok: false, code: "conflict" };
}

export type UpdateProductOutcome = { ok: true; product: Product } | { ok: false; code: "not_found" | "conflict" | "duplicate_upc" };

/** Merge `patch` into the stored product with `onlyIfMatch`, retrying when another write wins. */
export async function updateProduct(products: BlobStoreLike, id: string, patch: Partial<ProductFields>, now: Date): Promise<UpdateProductOutcome> {
  if (!isId(id)) return { ok: false, code: "not_found" };
  if (patch.upc) {
    const dupe = (await listProducts(products, patch.upc, 5)).find((p) => p.upc === patch.upc && p.id !== id);
    if (dupe) return { ok: false, code: "duplicate_upc" };
  }
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const hit = await products.getWithMetadata(productKey(id), { type: "json", consistency: "strong" });
    if (!hit || !isPlainObject(hit.data)) return { ok: false, code: "not_found" };
    const next: Product = { ...(hit.data as unknown as Product), ...patch, id, updatedAt: now.toISOString() };
    const res = await products.setJSON(productKey(id), next, { onlyIfMatch: hit.etag });
    if (res.modified) return { ok: true, product: next };
  }
  return { ok: false, code: "conflict" };
}

// ---------------------------------------------------------------------------
// Deals (the one deal format, A15): owner entries, leads, history
// ---------------------------------------------------------------------------

/** A stored deal is the `Deal` of types.ts (couponCents and purchaseTaxCents are null for agent leads). */
export type StoredDeal = Deal;

export const FULFILLMENTS: readonly Fulfillment[] = ["pickup", "shipping", "delivery", "in_store_only", "unknown"];

export const historyKey = (productId: string, tail: string) => `h/${productId}/${tail}`;
// The store part of a key is normalizeStore(store) ("samsclub"), never the raw name (types.ts).
export const latestKey = (productId: string, store: string) => `latest/${productId}/${normalizeStore(store)}`;
export const leadKey = (productId: string, store: string) => `lead/${productId}/${normalizeStore(store)}`;

export interface PriceInput {
  productId: string;
  store: string;
  url: string | null;
  salePriceCents: number | null;
  regularPriceCents: number | null;
  unitsPerPack: number;
  unitSize: string;
  fulfillment: Fulfillment;
  shippingCents: number | null;
  couponCents: number;
  purchaseTaxCents: number;
  membershipRequired: boolean | null;
  freeShippingOnlyInOrder: boolean;
  source: "owner" | "receipt";
  note: string;
}

const PRICE_KEYS = [
  "productId", "store", "url", "salePriceCents", "regularPriceCents", "unitsPerPack", "unitSize", "fulfillment",
  "shippingCents", "couponCents", "purchaseTaxCents", "membershipRequired", "freeShippingOnlyInOrder", "source", "note",
] as const;

const MAX_PACK_CENTS = 1_000_000; // $10,000 a pack is the ceiling for a typo check

function optionalCents(raw: Record<string, unknown>, key: string, max: number): Checked<number | null> {
  if (raw[key] === undefined || raw[key] === null) return { ok: true, value: null };
  return checkInt(raw[key], key, 0, max);
}

/** Check an owner price entry. Unknown or disabled stores are errors that name the field. */
export function validatePriceInput(raw: unknown, stores: readonly StoreSetting[]): Checked<PriceInput> {
  if (!isPlainObject(raw)) return fail("body", "must_be_object");
  const bad = unknownKey(raw, PRICE_KEYS);
  if (bad) return { ok: false, error: bad };
  if (!isId(raw.productId)) return fail("productId", "bad_id");
  if (typeof raw.store !== "string" || !stores.some((s) => s.id === raw.store)) return fail("store", "unknown_store");
  let url: string | null = null;
  if (raw.url !== undefined && raw.url !== null && raw.url !== "") {
    const u = checkHttpsUrl(raw.url, "url");
    if (!u.ok) return u;
    url = u.value;
  }
  const sale = optionalCents(raw, "salePriceCents", MAX_PACK_CENTS);
  if (!sale.ok) return sale;
  const regular = optionalCents(raw, "regularPriceCents", MAX_PACK_CENTS);
  if (!regular.ok) return regular;
  if (sale.value === null && regular.value === null) return fail("salePriceCents", "price_required");
  const units = checkInt(raw.unitsPerPack, "unitsPerPack", 1, 10_000);
  if (!units.ok) return units;
  let unitSize = "";
  if (raw.unitSize !== undefined) {
    const t = checkText(raw.unitSize, "unitSize", 60, { allowEmpty: true });
    if (!t.ok) return t;
    unitSize = t.value;
  }
  let fulfillment: Fulfillment = "unknown";
  if (raw.fulfillment !== undefined) {
    if (typeof raw.fulfillment !== "string" || !(FULFILLMENTS as readonly string[]).includes(raw.fulfillment)) return fail("fulfillment", "bad_choice");
    fulfillment = raw.fulfillment as Fulfillment;
  }
  const shipping = optionalCents(raw, "shippingCents", 100_000);
  if (!shipping.ok) return shipping;
  const coupon = raw.couponCents === undefined ? ({ ok: true, value: 0 } as const) : checkInt(raw.couponCents, "couponCents", 0, MAX_PACK_CENTS);
  if (!coupon.ok) return coupon;
  const tax = raw.purchaseTaxCents === undefined ? ({ ok: true, value: 0 } as const) : checkInt(raw.purchaseTaxCents, "purchaseTaxCents", 0, MAX_PACK_CENTS);
  if (!tax.ok) return tax;
  let membershipRequired: boolean | null = null;
  if (raw.membershipRequired !== undefined && raw.membershipRequired !== null) {
    if (typeof raw.membershipRequired !== "boolean") return fail("membershipRequired", "must_be_true_or_false");
    membershipRequired = raw.membershipRequired;
  }
  let freeShippingOnlyInOrder = false;
  if (raw.freeShippingOnlyInOrder !== undefined) {
    if (typeof raw.freeShippingOnlyInOrder !== "boolean") return fail("freeShippingOnlyInOrder", "must_be_true_or_false");
    freeShippingOnlyInOrder = raw.freeShippingOnlyInOrder;
  }
  let source: "owner" | "receipt" = "owner";
  if (raw.source !== undefined) {
    if (raw.source !== "owner" && raw.source !== "receipt") return fail("source", "bad_choice"); // leads and imports never come through this route
    source = raw.source;
  }
  let note = "";
  if (raw.note !== undefined) {
    const t = checkText(raw.note, "note", 200, { allowEmpty: true });
    if (!t.ok) return t;
    note = t.value;
  }
  return {
    ok: true,
    value: {
      productId: raw.productId,
      store: raw.store as string,
      url,
      salePriceCents: sale.value,
      regularPriceCents: regular.value,
      unitsPerPack: units.value,
      unitSize,
      fulfillment,
      shippingCents: shipping.value,
      couponCents: coupon.value,
      purchaseTaxCents: tax.value,
      membershipRequired,
      freeShippingOnlyInOrder,
      source,
      note,
    },
  };
}

export interface CostResult {
  costPerUnitHc: number;
  costIncludesShipping: boolean;
  /** Pickup and in-store are 0 (A15); otherwise as given (null = unknown). */
  shippingCents: number | null;
}

/**
 * Landed cost per unit for one pack, from `money.ts` `dealView` (shipping by units, D8; the
 * membership fee is never in it, D9). Unknown shipping is left out and `costIncludesShipping`
 * says so. A record `dealView` cannot compute (no pack count, no price, a coupon larger than
 * the price) is an error naming the field.
 */
export function computeCost(
  draft: Pick<StoredDeal, "store" | "salePriceCents" | "regularPriceCents" | "unitsPerPack" | "fulfillment" | "shippingCents" | "couponCents" | "purchaseTaxCents" | "freeShippingOnlyInOrder">,
  product: Pick<Product, "id" | "name" | "vendPriceCents" | "taxKind"> | null,
  settings: Settings,
  now: Date,
): Checked<CostResult> {
  const shippingCents = draft.fulfillment === "pickup" || draft.fulfillment === "in_store_only" ? 0 : draft.shippingCents;
  const machine = findMachine(settings, pickMachineId(settings));
  const input: DealInput = {
    store: draft.store,
    salePriceCents: draft.salePriceCents,
    regularPriceCents: draft.regularPriceCents,
    unitsPerPack: draft.unitsPerPack,
    fulfillment: draft.fulfillment,
    shippingCents,
    couponCents: draft.couponCents ?? 0,
    purchaseTaxCents: draft.purchaseTaxCents ?? 0,
    freeShippingOnlyInOrder: draft.freeShippingOnlyInOrder,
    status: "confirmed",
  };
  const view = dealView(input, product, machine, settings, now);
  if (view.blocked || view.costPerUnitHc === null) {
    const field = view.blocked === "needs_pack_count" ? "unitsPerPack" : view.blocked === "needs_price" ? "salePriceCents" : "couponCents";
    return fail(field, view.blocked ?? "bad_price");
  }
  return { ok: true, value: { costPerUnitHc: view.costPerUnitHc, costIncludesShipping: view.costIncludesShipping, shippingCents } };
}

/** Build a confirmed owner deal. The server sets id, time, cost and status. */
export function buildOwnerDeal(
  input: PriceInput,
  product: Product,
  store: StoreSetting,
  settings: Settings,
  userId: string | null,
  now: Date,
): Checked<StoredDeal> {
  const cost = computeCost({ ...input, shippingCents: input.shippingCents }, product, settings, now);
  if (!cost.ok) return cost;
  const iso = now.toISOString();
  return {
    ok: true,
    value: {
      id: randomId(),
      productId: product.id,
      productName: product.name,
      brand: product.brand,
      store: input.store,
      url: input.url,
      unitSize: input.unitSize,
      dealEnds: null,
      evidence: input.note,
      salePriceCents: input.salePriceCents,
      regularPriceCents: input.regularPriceCents,
      unitsPerPack: input.unitsPerPack,
      fulfillment: input.fulfillment,
      shippingCents: cost.value.shippingCents,
      membershipRequired: input.membershipRequired ?? store.membershipName !== null,
      membershipName: store.membershipName ?? "",
      freeShippingOnlyInOrder: input.freeShippingOnlyInOrder,
      costPerUnitHc: cost.value.costPerUnitHc,
      costIncludesShipping: cost.value.costIncludesShipping,
      source: input.source,
      status: "confirmed",
      checkedAt: iso,
      pageAge: null,
      confirmedAt: iso,
      confirmedBy: userId,
      jobId: null,
      enteredBy: userId,
      couponCents: input.couponCents,
      purchaseTaxCents: input.purchaseTaxCents,
      sample: false,
    },
  };
}

/**
 * Write one deal: always to history (append-only, `onlyIfNew`); confirmed ones to
 * `latest/`, unconfirmed leads to `lead/`. Miles's deal search writes its leads through
 * this function so the keys stay the same everywhere.
 */
let historySeq = 0;
export async function recordDeal(prices: BlobStoreLike, deal: Deal): Promise<void> {
  if (!isId(deal.productId) || normalizeStore(deal.store) === "") throw new Error("bad deal keys");
  // Same-millisecond writes keep their order: a per-instance counter sorts before the random part.
  historySeq = (historySeq + 1) % 1_000_000;
  const tail = `${deal.checkedAt}-${String(historySeq).padStart(6, "0")}-${rand6()}`;
  const res = await prices.setJSON(historyKey(deal.productId, tail), deal, { onlyIfNew: true });
  if (!res.modified) throw new Error("history key already exists");
  if (deal.status === "confirmed") await prices.setJSON(latestKey(deal.productId, deal.store), deal);
  else await prices.setJSON(leadKey(deal.productId, deal.store), deal);
}

async function readAll(prices: BlobStoreLike, prefix: string): Promise<StoredDeal[]> {
  const { blobs } = await prices.list({ prefix });
  const rows = await mapLimit(blobs.slice(0, 2000), 12, (b) => prices.get(b.key, { type: "json", consistency: "strong" }));
  return rows.filter((r): r is StoredDeal => isPlainObject(r) && typeof (r as any).productId === "string");
}

/** Newest confirmed deal per store, for one product or for every product. */
export function readLatest(prices: BlobStoreLike, productId?: string): Promise<StoredDeal[]> {
  return readAll(prices, productId ? `latest/${productId}/` : "latest/");
}

/** Newest unconfirmed lead per store. */
export function readLeads(prices: BlobStoreLike, productId?: string): Promise<StoredDeal[]> {
  return readAll(prices, productId ? `lead/${productId}/` : "lead/");
}

export interface HistoryOptions {
  includeLeads?: boolean;
  store?: string | null;
  limit?: number;
}

/** One product's history, oldest first. Confirmed prices only unless `includeLeads`. */
export async function readHistory(prices: BlobStoreLike, productId: string, opts: HistoryOptions = {}): Promise<StoredDeal[]> {
  const limit = Math.max(1, Math.min(opts.limit ?? 200, 500));
  const { blobs } = await prices.list({ prefix: `h/${productId}/` });
  const keys = blobs.map((b) => b.key).sort(); // ISO time sorts as time
  const rows = await mapLimit(keys, 12, (k) => prices.get(k, { type: "json", consistency: "strong" }));
  let list = rows.filter((r): r is StoredDeal => isPlainObject(r) && typeof (r as any).productId === "string");
  if (!opts.includeLeads) list = list.filter((d) => d.status === "confirmed");
  if (opts.store) list = list.filter((d) => d.store === opts.store);
  return list.slice(-limit);
}

// ---------------------------------------------------------------------------
// Confirm a lead
// ---------------------------------------------------------------------------

export interface ConfirmInput {
  salePriceCents?: number | null;
  regularPriceCents?: number | null;
  shippingCents?: number | null;
  unitsPerPack?: number;
}

/** The optional body of Confirm: the owner may correct price, shipping or pack count. */
export function validateConfirmInput(raw: unknown): Checked<ConfirmInput> {
  if (raw === undefined || raw === null) return { ok: true, value: {} };
  if (!isPlainObject(raw)) return fail("body", "must_be_object");
  const bad = unknownKey(raw, ["salePriceCents", "regularPriceCents", "shippingCents", "unitsPerPack"]);
  if (bad) return { ok: false, error: bad };
  const out: ConfirmInput = {};
  for (const key of ["salePriceCents", "regularPriceCents", "shippingCents"] as const) {
    if (raw[key] === undefined) continue;
    const v = optionalCents(raw, key, key === "shippingCents" ? 100_000 : MAX_PACK_CENTS);
    if (!v.ok) return v;
    out[key] = v.value;
  }
  if (raw.unitsPerPack !== undefined) {
    const v = checkInt(raw.unitsPerPack, "unitsPerPack", 1, 10_000);
    if (!v.ok) return v;
    out.unitsPerPack = v.value;
  }
  return { ok: true, value: out };
}

export type ConfirmOutcome =
  | { ok: true; deal: StoredDeal; alreadyConfirmed: boolean; previous: StoredDeal[] }
  | { ok: false; code: "not_found" | "invalid_field"; field?: string; detail?: string };

/**
 * Turn a lead into a confirmed price. The lead stays in history as it was; a confirmed
 * copy with the same id is appended to history and becomes `latest/`, and the lead
 * pointer is removed. Safe to repeat: the second Confirm finds no lead pointer, sees the
 * confirmed copy under the same id in `latest/`, and returns it with `alreadyConfirmed`.
 */
export async function confirmLead(
  prices: BlobStoreLike,
  dealId: string,
  input: ConfirmInput,
  settings: Settings,
  userId: string | null,
  now: Date,
): Promise<ConfirmOutcome> {
  if (!isId(dealId)) return { ok: false, code: "not_found" };
  const leads = await readLeads(prices);
  const lead = leads.find((d) => d.id === dealId);
  if (!lead) {
    // Already confirmed? The confirmed copy keeps the lead's id.
    const done = (await readLatest(prices)).find((d) => d.id === dealId && d.status === "confirmed");
    return done ? { ok: true, deal: done, alreadyConfirmed: true, previous: [] } : { ok: false, code: "not_found" };
  }
  const merged = {
    store: lead.store,
    salePriceCents: input.salePriceCents !== undefined ? input.salePriceCents : lead.salePriceCents,
    regularPriceCents: input.regularPriceCents !== undefined ? input.regularPriceCents : lead.regularPriceCents,
    unitsPerPack: input.unitsPerPack ?? lead.unitsPerPack,
    fulfillment: lead.fulfillment,
    shippingCents: input.shippingCents !== undefined ? input.shippingCents : lead.shippingCents,
    couponCents: lead.couponCents ?? 0,
    purchaseTaxCents: lead.purchaseTaxCents ?? 0,
    freeShippingOnlyInOrder: lead.freeShippingOnlyInOrder === true,
  };
  const cost = computeCost(merged, null, settings, now);
  if (!cost.ok) return { ok: false, code: "invalid_field", field: cost.error.field, detail: cost.error.code };
  // Read the confirmed prices BEFORE writing the new one: price-drop detection compares against them.
  const previous = await readLatest(prices, lead.productId);
  const iso = now.toISOString();
  // The confirmed copy keeps the lead's id (the id the owner tapped) and its source `agent_lead`
  // (where it came from); status says it is now a price.
  const deal: StoredDeal = {
    ...lead,
    salePriceCents: merged.salePriceCents,
    regularPriceCents: merged.regularPriceCents,
    unitsPerPack: merged.unitsPerPack,
    shippingCents: cost.value.shippingCents,
    costPerUnitHc: cost.value.costPerUnitHc,
    costIncludesShipping: cost.value.costIncludesShipping,
    status: "confirmed",
    checkedAt: iso,
    confirmedAt: iso,
    confirmedBy: userId,
  };
  await recordDeal(prices, deal);
  // The lead pointer goes only if it still points at this lead (a newer lead stays).
  const pointer = await prices.get(leadKey(lead.productId, lead.store), { type: "json", consistency: "strong" });
  if (isPlainObject(pointer) && (pointer as any).id === lead.id) await prices.delete(leadKey(lead.productId, lead.store));
  return { ok: true, deal, alreadyConfirmed: false, previous };
}

// ---------------------------------------------------------------------------
// Favorites (the `watch` store): a product with a restock quantity and an alert rule
// ---------------------------------------------------------------------------

export type WatchFields = Pick<Watch, "restockQty" | "alertBelowHc" | "alertDropBps" | "stores">;

const WATCH_KEYS = ["restockQty", "alertBelowHc", "alertDropBps", "stores"] as const;

export function validateFavoriteInput(raw: unknown, stores: readonly StoreSetting[]): Checked<Partial<WatchFields>> {
  if (raw === undefined || raw === null) return { ok: true, value: {} };
  if (!isPlainObject(raw)) return fail("body", "must_be_object");
  const bad = unknownKey(raw, WATCH_KEYS);
  if (bad) return { ok: false, error: bad };
  const out: Partial<WatchFields> = {};
  if (raw.restockQty !== undefined) {
    const v = checkInt(raw.restockQty, "restockQty", 0, 99_999);
    if (!v.ok) return v;
    out.restockQty = v.value;
  }
  if (raw.alertBelowHc !== undefined) {
    if (raw.alertBelowHc === null) out.alertBelowHc = null;
    else {
      const v = checkInt(raw.alertBelowHc, "alertBelowHc", 1, 10_000_000);
      if (!v.ok) return v;
      out.alertBelowHc = v.value;
    }
  }
  if (raw.alertDropBps !== undefined) {
    if (raw.alertDropBps === null) out.alertDropBps = null;
    else {
      const v = checkInt(raw.alertDropBps, "alertDropBps", 1, 10000);
      if (!v.ok) return v;
      out.alertDropBps = v.value;
    }
  }
  if (raw.stores !== undefined) {
    if (raw.stores === null) out.stores = null;
    else if (Array.isArray(raw.stores) && raw.stores.length <= 40 && raw.stores.every((s) => typeof s === "string" && stores.some((x) => x.id === s))) {
      out.stores = [...new Set(raw.stores as string[])];
    } else return fail("stores", "unknown_store");
  }
  return { ok: true, value: out };
}

const watchKey = (productId: string) => `w/${productId}`;

export async function getWatch(watch: BlobStoreLike, productId: string): Promise<Watch | null> {
  if (!isId(productId)) return null;
  const hit = await watch.get(watchKey(productId), { type: "json", consistency: "strong" });
  return isPlainObject(hit) ? (hit as unknown as Watch) : null;
}

export async function listWatch(watch: BlobStoreLike): Promise<Watch[]> {
  const { blobs } = await watch.list({ prefix: "w/" });
  const rows = await mapLimit(blobs.slice(0, 1000), 12, (b) => watch.get(b.key, { type: "json", consistency: "strong" }));
  return rows.filter((r): r is Watch => isPlainObject(r) && typeof (r as any).productId === "string");
}

/** Create or update a favorite. A new one starts with restock 0 and no alert rule. */
export async function putWatch(
  watch: BlobStoreLike,
  productId: string,
  patch: Partial<WatchFields>,
  now: Date,
): Promise<{ ok: true; watch: Watch; created: boolean } | { ok: false; code: "conflict" }> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const hit = await watch.getWithMetadata(watchKey(productId), { type: "json", consistency: "strong" });
    const iso = now.toISOString();
    if (!hit || !isPlainObject(hit.data)) {
      const fresh: Watch = {
        productId,
        restockQty: patch.restockQty ?? 0,
        alertBelowHc: patch.alertBelowHc ?? null,
        alertDropBps: patch.alertDropBps ?? null,
        stores: patch.stores ?? null,
        createdAt: iso,
        updatedAt: iso,
      };
      const res = await watch.setJSON(watchKey(productId), fresh, { onlyIfNew: true });
      if (res.modified) return { ok: true, watch: fresh, created: true };
      continue;
    }
    const next: Watch = { ...(hit.data as unknown as Watch), ...patch, productId, updatedAt: iso };
    const res = await watch.setJSON(watchKey(productId), next, { onlyIfMatch: hit.etag });
    if (res.modified) return { ok: true, watch: next, created: false };
  }
  return { ok: false, code: "conflict" };
}

export async function deleteWatch(watch: BlobStoreLike, productId: string): Promise<void> {
  if (isId(productId)) await watch.delete(watchKey(productId));
}

// ---------------------------------------------------------------------------
// Route glue: small response helpers shared by the app routes
// ---------------------------------------------------------------------------

/** 200 for a GET of app data. Marked so the service worker may keep it for offline use (N28). */
export const ok = (data: unknown): Response => json(data, { headers: dataHeaders() });

/** A response to a write (POST, PUT, DELETE): never cached. */
export const saved = (data: unknown, status = 200): Response => json(data, { status });

/** 400 `invalid_field` naming the field, with a short machine reason ("unknown_store"). Never echoes input. */
export const invalid = (e: FieldError): Response => json({ error: "invalid_field", field: e.field, reason: e.code }, { status: 400 });

/** Open the app stores, or a 503 Response when the deploy context is missing or unknown. */
export function tryStores(context: unknown): AppStores | Response {
  try {
    return openAppStores(context);
  } catch (err) {
    if ((err as { status?: number })?.status === 503) return problem(503, "unavailable");
    throw err;
  }
}

/** The JSON body of a write. With `optional`, an empty body (no content type) is `undefined`, not an error. */
export async function bodyOf(req: Request, opts: { optional?: boolean; maxBytes?: number } = {}): Promise<{ data: unknown } | Response> {
  if (opts.optional && !req.headers.get("content-type") && (req.headers.get("content-length") ?? "0") === "0") return { data: undefined };
  const body = await readJson(req, opts.maxBytes ?? 16 * 1024);
  return body instanceof Response ? body : { data: body.data };
}
