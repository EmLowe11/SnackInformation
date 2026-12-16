// Public browsing (owner request, 2026-12-16): when PUBLIC_BROWSE is exactly "true", anyone may
// read the Deals list and product details, read-only. Everything here is an ALLOW-LIST: a field
// is public only if it is named below. Never machine prices (vendPriceCents), target costs,
// profit, margin, settings, memberships held, favorites, history, alerts, owner notes or user ids.
// No Claude API or GitHub call is reachable from here, and only the `products` and `prices`
// stores are opened.
import type { Product } from "./types.ts";
import type { StoredDeal } from "./catalog.ts";
import { landedCostPerUnit, packPriceCents, percentOffBps } from "./money.ts";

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

/**
 * Public cost per unit from public fields only: (pack price + shipping) / units. Never the stored
 * costPerUnitHc, which can include the owner's coupon, purchase tax and store-run cost (Settings),
 * and could be worked back out by subtraction (Vera, must-fix 2).
 */
export function publicCost(d: Pick<StoredDeal, "salePriceCents" | "regularPriceCents" | "unitsPerPack" | "fulfillment" | "shippingCents">): { costPerUnitHc: number; costIncludesShipping: boolean } | null {
  try {
    const pack = packPriceCents({ salePriceCents: cents(d.salePriceCents), regularPriceCents: cents(d.regularPriceCents) });
    if (pack === null || !Number.isInteger(d.unitsPerPack) || d.unitsPerPack < 1) return null;
    const pickupLike = d.fulfillment === "pickup" || d.fulfillment === "in_store_only";
    const ship = pickupLike ? 0 : cents(d.shippingCents);
    const [hc] = landedCostPerUnit([{ priceCents: pack, units: d.unitsPerPack }], ship ?? 0, 0);
    if (!Number.isInteger(hc)) return null;
    return { costPerUnitHc: hc!, costIncludesShipping: pickupLike || ship !== null };
  } catch {
    return null;
  }
}

/** Confirmed prices only. Agent leads are not prices until the owner confirms them. */
export function publicDeal(d: StoredDeal): PublicDeal | null {
  if (d.status !== "confirmed") return null;
  const cost = publicCost(d);
  if (!cost) return null;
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
    costPerUnitHc: cost.costPerUnitHc,
    costIncludesShipping: cost.costIncludesShipping,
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
