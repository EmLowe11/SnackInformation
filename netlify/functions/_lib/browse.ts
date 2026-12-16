// Public browsing (owner request, 2026-12-16): when PUBLIC_BROWSE is exactly "true", anyone may
// read the Deals list and product details, read-only. Everything here is an ALLOW-LIST: a field
// is public only if it is named below. Never machine prices (vendPriceCents), target costs,
// profit, margin, settings, memberships held, favorites, history, alerts, owner notes or user ids.
// No Claude API or GitHub call is reachable from here, and only the `products` and `prices`
// stores are opened.
import type { Product } from "./types.ts";
import type { StoredDeal } from "./catalog.ts";
import { percentOffBps } from "./money.ts";

/** Exactly "true" turns it on. Anything else, or missing, keeps the app owner-only. */
export function publicBrowseEnabled(get: (n: string) => string | undefined = (n) => process.env[n]): boolean {
  return get("PUBLIC_BROWSE") === "true";
}

export interface PublicProduct {
  id: string;
  name: string;
  brand: string;
  size: string;
  category: string;
  imageUrl: string | null;
  sample: boolean;
}

export function publicProduct(p: Product): PublicProduct {
  return {
    id: p.id,
    name: p.name,
    brand: p.brand,
    size: p.size,
    category: p.category,
    imageUrl: typeof p.imageUrl === "string" && p.imageUrl.startsWith("https://images.openfoodfacts.org/") ? p.imageUrl : null,
    sample: p.sample === true,
  };
}

export interface PublicDeal {
  id: string;
  productId: string;
  productName: string;
  store: string;
  url: string | null;
  salePriceCents: number | null;
  regularPriceCents: number | null;
  percentOffBps: number | null;
  unitsPerPack: number;
  unitSize: string;
  fulfillment: string;
  shippingCents: number | null;
  costPerUnitHc: number;
  costIncludesShipping: boolean;
  membershipRequired: boolean;
  membershipName: string;
  checkedAt: string;
  status: "confirmed";
  sample: boolean;
}

const safeUrl = (u: unknown): string | null => (typeof u === "string" && /^https:\/\/[^\s]+$/.test(u) ? u : null);
const cents = (v: unknown): number | null => (Number.isInteger(v) && (v as number) >= 0 ? (v as number) : null);

/** Confirmed prices only. Agent leads are not prices until the owner confirms them. */
export function publicDeal(d: StoredDeal): PublicDeal | null {
  if (d.status !== "confirmed" || !Number.isInteger(d.costPerUnitHc) || !Number.isInteger(d.unitsPerPack)) return null;
  let pct: number | null = null;
  try { pct = percentOffBps({ salePriceCents: cents(d.salePriceCents), regularPriceCents: cents(d.regularPriceCents) }); } catch { pct = null; }
  return {
    id: d.id,
    productId: d.productId,
    productName: d.productName,
    store: d.store,
    url: safeUrl(d.url),
    salePriceCents: cents(d.salePriceCents),
    regularPriceCents: cents(d.regularPriceCents),
    percentOffBps: pct,
    unitsPerPack: d.unitsPerPack,
    unitSize: typeof d.unitSize === "string" ? d.unitSize : "",
    fulfillment: d.fulfillment,
    shippingCents: cents(d.shippingCents),
    costPerUnitHc: d.costPerUnitHc,
    costIncludesShipping: d.costIncludesShipping === true,
    membershipRequired: d.membershipRequired === true,
    membershipName: typeof d.membershipName === "string" ? d.membershipName : "",
    checkedAt: d.checkedAt,
    status: "confirmed",
    sample: d.sample === true,
  };
}

/** Same order as the owner's list: shipping known first, then cost per unit, cheapest first. */
export function rankPublic(list: PublicDeal[]): PublicDeal[] {
  return [...list].sort((a, b) =>
    Number(b.costIncludesShipping) - Number(a.costIncludesShipping) || a.costPerUnitHc - b.costPerUnitHc || a.id.localeCompare(b.id));
}
