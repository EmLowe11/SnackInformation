// Snack Deal Finder money math (server only). All money is integer cents.
// Per-unit cost can be a fraction of a cent, so it is kept in hundredths of a
// cent ("Hc": 1 Hc = $0.0001; the deal format calls it costPerUnitHc) and is
// only rounded for display.
// Owner decisions: shipping is shared by units (D8); a membership fee is shown
// separately and never added to cost per unit (D9); margin target 40%, red
// under 25% (D10); warnings (D11); card fee 6% (D3).
//
// This file is the TypeScript port of knowledge/pricing-margin-analyst/examples/money.mjs
// (same math, same names) plus dealView, rankDeals and bestTrip.
// It imports nothing, so it runs the same in a function, a test and the build.

/** Round half away from zero for a rational a/b (b > 0). Ties round up: 0.5 -> 1, 1.5 -> 2, -0.5 -> -1. */
function roundDiv(a: number, b: number): number {
  if (b <= 0) throw new RangeError('divisor must be > 0');
  if (a < 0) return -roundDiv(-a, b);
  return Math.floor((2 * a + b) / (2 * b));
}
const isInt = (n: unknown, min = 0): n is number => typeof n === 'number' && Number.isInteger(n) && n >= min;

/** D3: card fee 6% of the vend price. Editable per machine; used only when a machine gives no fee. */
export const DEFAULT_CARD_FEE_BPS = 600;

// ---------------------------------------------------------------------------
// Pack price and percent off
// ---------------------------------------------------------------------------

export interface PackPriceInput { salePriceCents?: number | null; regularPriceCents?: number | null }

/** pack_price = sale_price ?? regular_price. Null when neither exists. */
export function packPriceCents({ salePriceCents = null, regularPriceCents = null }: PackPriceInput = {}): number | null {
  for (const [k, v] of Object.entries({ salePriceCents, regularPriceCents })) {
    if (v != null && !isInt(v)) throw new RangeError(`${k} must be whole cents >= 0`);
  }
  return salePriceCents ?? regularPriceCents ?? null;
}

/**
 * Percent off in basis points (1365 = 13.65%), rounded half up. Null unless both
 * prices exist, the regular price is above 0, and the sale price is not above it
 * (a sale above regular is flagged by the sale_above_regular warning instead).
 */
export function percentOffBps({ salePriceCents = null, regularPriceCents = null }: PackPriceInput = {}): number | null {
  for (const [k, v] of Object.entries({ salePriceCents, regularPriceCents })) {
    if (v != null && !isInt(v)) throw new RangeError(`${k} must be whole cents >= 0`);
  }
  if (salePriceCents == null || regularPriceCents == null) return null;
  if (regularPriceCents === 0 || salePriceCents > regularPriceCents) return null;
  return roundDiv((regularPriceCents - salePriceCents) * 10000, regularPriceCents);
}

// ---------------------------------------------------------------------------
// Landed cost per unit
// ---------------------------------------------------------------------------

export interface CostLine { priceCents: number; units: number; couponCents?: number; taxCents?: number }

/**
 * Landed cost per unit.
 * items: lines on one order (units = sellable units in that line; tax is 0 when the resale certificate is used)
 * shippingCents, pickupCents: order-level costs, shared by units across the order (D8)
 * Returns cost per unit for each line in hundredths of a cent (1 Hc = $0.0001).
 * Only these inputs enter the cost. Anything else on a line is ignored.
 */
export function landedCostPerUnit(items: CostLine[], shippingCents = 0, pickupCents = 0): number[] {
  if (!isInt(shippingCents) || !isInt(pickupCents)) throw new RangeError('shippingCents and pickupCents must be whole cents >= 0');
  for (const i of items) {
    if (!isInt(i.units, 1)) throw new RangeError('units must be a whole number > 0 (flag the record "needs pack count")');
  }
  const totalUnits = items.reduce((s, i) => s + i.units, 0);
  if (!(totalUnits > 0)) throw new RangeError('no units');
  const shared = shippingCents + pickupCents;
  return items.map((i) => {
    const { priceCents, units, couponCents = 0, taxCents = 0 } = i;
    if (!isInt(priceCents) || !isInt(couponCents) || !isInt(taxCents)) {
      throw new RangeError('priceCents, couponCents and taxCents must be whole cents >= 0');
    }
    const lineCents = priceCents - couponCents + taxCents;
    if (lineCents < 0) throw new RangeError('coupon larger than price');
    // (line + share of shipping and pickup by units) / units, in 1/100 cent
    const num = (lineCents * totalUnits + shared * units) * 100;
    return roundDiv(num, units * totalUnits);
  });
}

/**
 * Split an order-level amount (shipping, pickup) across lines by units, in whole
 * cents, so the shares add back to the total exactly (largest remainder; ties go
 * to the earlier line). Use it to SHOW each line's share. Cost per unit itself
 * keeps fractions of a cent (landedCostPerUnit).
 */
export function allocateByUnits(totalCents: number, unitsPerLine: number[]): number[] {
  if (!isInt(totalCents)) throw new RangeError('totalCents must be whole cents >= 0');
  if (!unitsPerLine.every((u) => isInt(u, 1))) throw new RangeError('units must be whole numbers > 0');
  const totalUnits = unitsPerLine.reduce((s, u) => s + u, 0);
  if (!(totalUnits > 0)) throw new RangeError('no units');
  const shares = unitsPerLine.map((u) => Math.floor((totalCents * u) / totalUnits));
  const rems = unitsPerLine.map((u, idx) => ({ idx, rem: (totalCents * u) % totalUnits }));
  let left = totalCents - shares.reduce((s, x) => s + x, 0);
  rems.sort((a, b) => b.rem - a.rem || a.idx - b.idx);
  for (const { idx } of rems) { if (left <= 0) break; shares[idx] += 1; left -= 1; }
  return shares;
}

// ---------------------------------------------------------------------------
// Florida vending divisors (Rule 12A-15.011(2)(b)); see knowledge/pricing-margin-analyst/docs/florida-vending-tax.md
// ---------------------------------------------------------------------------

export type DivisorKind = 'food' | 'other';
export type DivisorRow = Readonly<{ food: string; other: string }>;

/** County surtax in basis points (50 = 1/2%) -> divisor strings. Food and beverage, and other items. */
export const FLORIDA_VENDING_DIVISORS: Readonly<Record<number, DivisorRow>> = Object.freeze({
  0:   Object.freeze({ food: '1.0645',  other: '1.0659' }),
  25:  Object.freeze({ food: '1.06655', other: '1.0683' }),
  50:  Object.freeze({ food: '1.0686',  other: '1.0707' }),
  75:  Object.freeze({ food: '1.0706',  other: '1.0727' }),
  100: Object.freeze({ food: '1.0726',  other: '1.0749' }),
  125: Object.freeze({ food: '1.07465', other: '1.0770' }),
  150: Object.freeze({ food: '1.0767',  other: '1.0791' }),
  175: Object.freeze({ food: '1.0788',  other: '1.0812' }),
  200: Object.freeze({ food: '1.0808',  other: '1.0833' }),
});

/**
 * ASSUMPTION: county surtax rates, NOT confirmed with the Florida DOR (form DR-15DSS).
 * Orange 1/2% and Seminole 1% are believed, not checked. Keep this in settings,
 * and set machine.divisorConfirmed only after the check (warning divisor_unconfirmed).
 */
export const DEFAULT_COUNTY_SURTAX_BPS: Readonly<{ orange: number; seminole: number }> = Object.freeze({ orange: 50, seminole: 100 });

/** Divisor string for a county surtax in basis points. kind: 'food' (snacks and drinks) or 'other'. */
export function divisorFor(surtaxBps: unknown, kind: DivisorKind = 'food'): string {
  const row = typeof surtaxBps === 'number' && Object.hasOwn(FLORIDA_VENDING_DIVISORS, surtaxBps)
    ? FLORIDA_VENDING_DIVISORS[surtaxBps] : undefined;
  if (!row) throw new RangeError(`no Florida divisor for a surtax of ${String(surtaxBps)} bps`);
  if (kind !== 'food' && kind !== 'other') throw new RangeError('kind must be "food" or "other"');
  return row[kind];
}

/** "1.0686" -> { scale: 10000, divInt: 10686 }, exact (no floats). */
function parseDivisor(divisor: unknown): { scale: number; divInt: number } {
  if (typeof divisor !== 'string' || !/^\d+(\.\d+)?$/.test(divisor)) throw new RangeError('divisor must be a decimal string like "1.0686"');
  const [whole, frac = ''] = divisor.split('.');
  const scale = 10 ** frac.length;
  const divInt = Number(whole) * scale + Number(frac || 0);
  if (divInt < scale) throw new RangeError('divisor must be at least 1');
  return { scale, divInt };
}

// ---------------------------------------------------------------------------
// Profit per item
// ---------------------------------------------------------------------------

/** Per-machine fee settings. Every field is optional; defaults are D3 (card 6%, 100% cashless, no commission, no shrink). */
export interface Fees {
  cardFeeBps?: number;
  cardFixedCents?: number;
  cashlessShareBps?: number;
  commissionBps?: number;
  shrinkBps?: number;
}

export interface ProfitInput extends Fees { vendCents: number; divisor: string; costHc: number }

export interface ProfitResult {
  netHc: number; taxHc: number; feeHc: number; commissionHc: number; shrinkHc: number; profitHc: number; marginBps: number;
}

/**
 * Profit per item for one vend.
 * vendCents: price on the machine (tax included, Florida), >= 1
 * divisor: Florida vending divisor for the machine's county, as a string, e.g. "1.0686"
 * cardFeeBps: card fee in basis points of the vend price (600 = 6%, D3; used when omitted)
 * cardFixedCents: fixed card fee per card sale, in cents
 * cashlessShareBps: share of vends paid by card (10000 = 100%)
 * commissionBps: host commission, basis points of net sales (price without tax)
 * shrinkBps: expired, damaged or stolen allowance, basis points of cost per unit
 * costHc: landed cost per unit in hundredths of a cent (from landedCostPerUnit)
 * Returns hundredths of a cent plus margin in basis points of net sales.
 */
export function profitPerItem({ vendCents, divisor, cardFeeBps = DEFAULT_CARD_FEE_BPS, cardFixedCents = 0, cashlessShareBps = 10000,
  commissionBps = 0, shrinkBps = 0, costHc }: ProfitInput): ProfitResult {
  for (const [k, v] of Object.entries({ cardFeeBps, cardFixedCents, cashlessShareBps, commissionBps, shrinkBps, costHc })) {
    if (!isInt(v)) throw new RangeError(`${k} must be a whole number >= 0`);
  }
  if (!isInt(vendCents, 1)) throw new RangeError('vendCents must be a whole number >= 1');
  if (cashlessShareBps > 10000) throw new RangeError('cashlessShareBps over 100%');
  const { scale, divInt } = parseDivisor(divisor);
  const vendHc = vendCents * 100;
  const netHc = roundDiv(vendHc * scale, divInt);   // taxable sales (price without tax)
  const taxHc = vendHc - netHc;
  // card fee = cashless share x (vend x card % + fixed fee)
  const feeHc = roundDiv((vendHc * cardFeeBps + cardFixedCents * 100 * 10000) * cashlessShareBps, 10000 * 10000);
  const commissionHc = roundDiv(netHc * commissionBps, 10000);
  const shrinkHc = roundDiv(costHc * shrinkBps, 10000);
  const profitHc = netHc - feeHc - commissionHc - shrinkHc - costHc;
  const marginBps = netHc > 0 ? roundDiv(profitHc * 10000, netHc) : 0;   // display value; warnings compare exactly
  return { netHc, taxHc, feeHc, commissionHc, shrinkHc, profitHc, marginBps };
}

/**
 * Smallest whole-cent machine price that reaches the target margin
 * (targetMarginBps = 0 gives break-even: profit >= 0). Exact: profit >= target x net.
 */
export function breakEvenVendCents({ targetMarginBps = 0, ...fees }: Omit<ProfitInput, 'vendCents'> & { targetMarginBps?: number }): number | null {
  const ok = (v: number) => { const r = profitPerItem({ ...fees, vendCents: v }); return r.profitHc * 10000 >= targetMarginBps * r.netHc; };
  let lo = 1, hi = 100_000;                       // $0.01 .. $1,000
  if (!ok(hi)) return null;                       // unreachable (fees take it all)
  while (lo < hi) { const mid = Math.floor((lo + hi) / 2); if (ok(mid)) hi = mid; else lo = mid + 1; }
  return lo;
}

/** Highest landed cost per unit (hundredths of a cent) that still reaches the target margin at this price. */
export function maxCostHcForMargin({ targetMarginBps = 0, ...fees }: Omit<ProfitInput, 'costHc'> & { targetMarginBps?: number }): number {
  const r = profitPerItem({ ...fees, costHc: 0 });
  const room = r.netHc * (10000 - targetMarginBps) - (r.feeHc + r.commissionHc) * 10000;
  if (room <= 0) return 0;
  return Math.floor(room / (10000 + (fees.shrinkBps ?? 0)));
}

// ---------------------------------------------------------------------------
// Warnings (D11)
// ---------------------------------------------------------------------------

export interface Thresholds { targetMarginBps: number; redMarginBps: number; maxCogsBps: number; staleDays: number }

/**
 * Thresholds for the warnings (owner decision D11). They come from settings.
 * ASSUMPTION: the exact 11 warnings the owner accepted were not saved in the
 * repo. The list is rebuilt from the docs (D2, D8 to D10, A15, docs/03) and
 * must be confirmed by Morgan and the owner. A 12th code, free_shipping_needs_order,
 * is kept from the free-shipping rule and is NOT in D11's 11: the owner confirms it.
 */
export const DEFAULT_THRESHOLDS: Readonly<Thresholds> = Object.freeze({
  targetMarginBps: 4000,       // D10: target floor 40%
  redMarginBps: 2500,          // D10: red under 25%
  maxCogsBps: 5000,            // cost of goods 50% of the price or less (business context)
  staleDays: 14,               // ASSUMPTION: a price older than 14 days needs a re-check
});

export type WarningCode =
  | 'needs_pack_count' | 'sale_above_regular' | 'unconfirmed_lead' | 'shipping_unknown' | 'membership_required'
  | 'divisor_unconfirmed' | 'stale_price' | 'loss' | 'margin_red' | 'margin_below_target' | 'cogs_over_half'
  | 'free_shipping_needs_order';
export interface Warning { code: WarningCode; text: string }

/** What warnings() reads from one price record. */
export interface WarnRecord {
  unitsPerPack?: number | null;
  salePriceCents?: number | null;
  regularPriceCents?: number | null;
  costPerUnitHc?: number | null;
  costIncludesShipping?: boolean;
  membershipRequired?: boolean;
  source?: string;
  status?: string;
  checkedAt?: string | null;
  freeShippingOnlyInOrder?: boolean;
}

/** What warnings() reads from the machine. vendCents may be null (no machine price yet): the margin warnings are then skipped. */
export interface WarnMachine {
  vendCents: number | null;
  divisor: string;
  divisorConfirmed?: boolean;
  fees?: Fees;
}

/** 2500 -> "25%", 2550 -> "25.5%" (text only). */
const pct = (bps: number) => `${Number((bps / 100).toFixed(2))}%`;

export type MarginBand = 'loss' | 'red' | 'below_target' | 'ok';

/** Margin band, compared exactly (profit x 10000 against bps x net), never on the rounded display value. */
export function marginBand(r: Pick<ProfitResult, 'profitHc' | 'netHc'>, t: Thresholds = DEFAULT_THRESHOLDS): MarginBand {
  const under = (bps: number) => r.profitHc * 10000 < bps * r.netHc;
  if (r.profitHc < 0) return 'loss';                  // exactly zero profit is a 0% margin: red
  if (under(t.redMarginBps)) return 'red';
  if (under(t.targetMarginBps)) return 'below_target';
  return 'ok';
}

export function warnings(rec: WarnRecord, machine: WarnMachine, thresholds: Thresholds = DEFAULT_THRESHOLDS, now: Date = new Date()): Warning[] {
  const w: Warning[] = [];
  const add = (code: WarningCode, text: string) => w.push({ code, text });
  if (!isInt(rec.unitsPerPack, 1)) { add('needs_pack_count', 'Needs a pack count'); return w; }
  if (rec.salePriceCents != null && rec.regularPriceCents != null && rec.salePriceCents > rec.regularPriceCents) add('sale_above_regular', 'Sale price is higher than the regular price');
  if (rec.source === 'agent_lead' && rec.status !== 'confirmed') add('unconfirmed_lead', 'Possible deal: check the price');
  if (rec.costIncludesShipping === false) add('shipping_unknown', 'Shipping unknown: cost per unit leaves it out');
  if (rec.membershipRequired) add('membership_required', 'Membership needed (fee shown separately)');
  if (!machine.divisorConfirmed) add('divisor_unconfirmed', 'County tax divisor not yet checked with Florida DOR');
  const checked = rec.checkedAt ? new Date(rec.checkedAt).getTime() : NaN;
  if (Number.isNaN(checked)) add('stale_price', 'Price has no check date');
  else if ((now.getTime() - checked) / 86_400_000 > thresholds.staleDays) add('stale_price', `Price checked more than ${thresholds.staleDays} days ago`);
  if (machine.vendCents != null && rec.costPerUnitHc != null) {
    const r = profitPerItem({ ...machine.fees, divisor: machine.divisor, vendCents: machine.vendCents, costHc: rec.costPerUnitHc });
    const band = marginBand(r, thresholds);
    if (band === 'loss') add('loss', 'Loses money at this machine price');
    else if (band === 'red') add('margin_red', `Margin under ${pct(thresholds.redMarginBps)}`);
    else if (band === 'below_target') add('margin_below_target', `Margin under the ${pct(thresholds.targetMarginBps)} target`);
    if (rec.costPerUnitHc * 10000 > thresholds.maxCogsBps * machine.vendCents * 100) add('cogs_over_half', `Cost is more than ${pct(thresholds.maxCogsBps)} of the machine price`);
  }
  if (rec.freeShippingOnlyInOrder) add('free_shipping_needs_order', 'Free shipping only in a qualifying order');
  return w;
}

// ---------------------------------------------------------------------------
// Display (the only place money is turned into text)
// ---------------------------------------------------------------------------

const usd4 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 4, maximumFractionDigits: 4 });
const usd2 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
/** Hundredths of a cent as dollars with 4 decimals: 3796 -> "$0.3796". */
export const showHc = (hc: number): string => usd4.format(hc / 10000);
/** Hundredths of a cent as whole cents, half up (away from zero), as dollars: 50 -> "$0.01", 49 -> "$0.00". */
export const showCents = (hc: number): string => { const c = roundDiv(hc, 100); return usd2.format((c === 0 ? 0 : c) / 100); };
/** Whole cents as dollars: 1598 -> "$15.98". */
export const showWholeCents = (cents: number): string => usd2.format(cents / 100);
/** Basis points as a percent with one decimal, half up: 7041 -> "70.4%", 1365 -> "13.7%" (13.65 rounds up). */
export const showPct = (bps: number): string => { const t = roundDiv(bps, 10); return `${t < 0 ? '-' : ''}${Math.floor(Math.abs(t) / 10)}.${Math.abs(t) % 10}%`; };

// ===========================================================================
// Settings used by the money code (the defaults below are ASSUMPTIONS, kept in settings)
// ===========================================================================

/** One machine (D2). Settings hold the divisor as a string; when it is missing it comes from the county surtax. */
export interface MachineSettings {
  id: string;
  name: string;
  county: string;
  surtaxBps: number;
  divisor?: string;
  divisorConfirmed: boolean;
  fees: Required<Fees>;
}

/** One store (D1). The membership fee is shown on its own line and is never in cost per unit (D9). */
export interface StoreSettings {
  name: string;
  membershipName: string | null;
  membershipFeeAnnualCents: number | null;
  membershipHeld: boolean;
  usesResaleCertificate: boolean;
  pickupTripCents: number;
  freeShippingThresholdCents: number | null;
}

export interface MoneySettings {
  thresholds: Thresholds;
  stores: StoreSettings[];
  machines: MachineSettings[];
  defaultMachineId: string;
  divisorKind: DivisorKind;
}

const DEFAULT_FEES: Required<Fees> = Object.freeze({ cardFeeBps: 600, cardFixedCents: 0, cashlessShareBps: 10000, commissionBps: 0, shrinkBps: 0 });

/**
 * ASSUMPTION (owner can overrule, all editable in settings, none hard-coded in the math):
 * - D1: only Sam's Club is a held membership. Membership fees are unverified placeholders (Sam's Club 5000 = $50, Costco 6500, BJs 6000): the owner confirms them.
 * - D2: two machines, Seminole (1% surtax) and Orange (1/2% surtax); county rates unconfirmed (DR-15DSS), so divisorConfirmed is false.
 * - D3: card fee 6%, cashless 100%, commission 0%, shrink 0%.
 * - D10 and D11: thresholds from DEFAULT_THRESHOLDS.
 * - Resale certificate: not assumed used at any store (a purchase tax of 0 applies unless a price record gives one).
 * - Store-run cost (pickupTripCents): 0 until the owner enters a figure.
 * - The default machine is Seminole (lower divisor gives the lower profit, so the cautious choice).
 */
export const DEFAULT_MONEY_SETTINGS: MoneySettings = {
  thresholds: { ...DEFAULT_THRESHOLDS },
  stores: [
    { name: 'Sams Club', membershipName: "Sam's Club", membershipFeeAnnualCents: 5000, membershipHeld: true, usesResaleCertificate: false, pickupTripCents: 0, freeShippingThresholdCents: null },
    { name: 'Costco', membershipName: 'Costco', membershipFeeAnnualCents: 6500, membershipHeld: false, usesResaleCertificate: false, pickupTripCents: 0, freeShippingThresholdCents: null },
    { name: 'BJs', membershipName: "BJ's", membershipFeeAnnualCents: 6000, membershipHeld: false, usesResaleCertificate: false, pickupTripCents: 0, freeShippingThresholdCents: null },
    { name: 'Walmart', membershipName: null, membershipFeeAnnualCents: null, membershipHeld: false, usesResaleCertificate: false, pickupTripCents: 0, freeShippingThresholdCents: null },
    { name: 'Amazon', membershipName: null, membershipFeeAnnualCents: null, membershipHeld: false, usesResaleCertificate: false, pickupTripCents: 0, freeShippingThresholdCents: null },
    { name: 'Target', membershipName: null, membershipFeeAnnualCents: null, membershipHeld: false, usesResaleCertificate: false, pickupTripCents: 0, freeShippingThresholdCents: null },
    { name: 'Publix', membershipName: null, membershipFeeAnnualCents: null, membershipHeld: false, usesResaleCertificate: false, pickupTripCents: 0, freeShippingThresholdCents: null },
    { name: 'Vistar', membershipName: null, membershipFeeAnnualCents: null, membershipHeld: false, usesResaleCertificate: false, pickupTripCents: 0, freeShippingThresholdCents: null },
    { name: 'Other', membershipName: null, membershipFeeAnnualCents: null, membershipHeld: false, usesResaleCertificate: false, pickupTripCents: 0, freeShippingThresholdCents: null },
  ],
  machines: [
    { id: 'seminole', name: 'Seminole machine', county: 'Seminole', surtaxBps: DEFAULT_COUNTY_SURTAX_BPS.seminole, divisor: '1.0726', divisorConfirmed: false, fees: { ...DEFAULT_FEES } },
    { id: 'orange', name: 'Orange machine', county: 'Orange', surtaxBps: DEFAULT_COUNTY_SURTAX_BPS.orange, divisor: '1.0686', divisorConfirmed: false, fees: { ...DEFAULT_FEES } },
  ],
  defaultMachineId: 'seminole',
  divisorKind: 'food',
};

/** "Sams Club", "Sam's Club" and "SAMS CLUB" are the same store. */
export const normalizeStore = (name: unknown): string => String(name ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

const OTHER_STORE: StoreSettings = Object.freeze({
  name: 'Other', membershipName: null, membershipFeeAnnualCents: null, membershipHeld: false, usesResaleCertificate: false, pickupTripCents: 0, freeShippingThresholdCents: null,
});

/** Store settings by name (case and punctuation ignored). An unknown store gets the "Other" defaults, never a held membership. */
export function findStore(settings: Pick<MoneySettings, 'stores'>, name: string): StoreSettings {
  const key = normalizeStore(name);
  return settings.stores.find((s) => normalizeStore(s.name) === key) ?? OTHER_STORE;
}

/** The machine with this id, else the default machine, else the first one. */
export function findMachine(settings: Pick<MoneySettings, 'machines' | 'defaultMachineId'>, id?: string | null): MachineSettings {
  const m = settings.machines.find((x) => x.id === id) ?? settings.machines.find((x) => x.id === settings.defaultMachineId) ?? settings.machines[0];
  if (!m) throw new RangeError('settings have no machines');
  return m;
}

/** The divisor for a machine: its own string if set, else the table value for its county surtax. */
export function machineDivisor(machine: Pick<MachineSettings, 'divisor' | 'surtaxBps'>, kind: DivisorKind = 'food'): string {
  return machine.divisor ?? divisorFor(machine.surtaxBps, kind);
}

// ===========================================================================
// dealView, rankDeals, bestTrip
// ===========================================================================

export type Fulfillment = 'pickup' | 'shipping' | 'delivery' | 'in_store_only' | 'unknown';

/** What the money code reads from one deal record (the one deal format, A15). Extra fields are ignored. */
export interface DealInput {
  id?: string;
  productId?: string;
  productName?: string;
  store: string;
  url?: string;
  salePriceCents?: number | null;
  regularPriceCents?: number | null;
  unitsPerPack?: number | null;
  fulfillment?: Fulfillment;
  /** Shipping for this item alone; null = unknown. */
  shippingCents?: number | null;
  membershipRequired?: boolean;
  membershipName?: string | null;
  source?: string;
  status?: string;
  checkedAt?: string | null;
  dealEnds?: string | null;
  sample?: boolean;
  couponCents?: number | null;
  /** Purchase tax per pack; ignored (0) when the store's resale certificate is used. */
  purchaseTaxCents?: number | null;
  /** Free shipping from this order size (cents); overrides the store setting. */
  freeShippingThresholdCents?: number | null;
  /** Cost of the store run, shared by units; overrides the store setting. */
  pickupTripCents?: number | null;
}

export interface ProductInput { id?: string; name?: string; vendPriceCents?: number | null }

export type Blocked = 'needs_pack_count' | 'needs_price' | 'bad_data';

export interface MembershipView { required: boolean; name: string | null; annualFeeCents: number | null; held: boolean }

export interface ProfitView extends ProfitResult { band: MarginBand }

export interface DealView {
  id: string | null;
  productId: string | null;
  productName: string | null;
  store: string;
  url: string | null;
  source: string | null;
  status: string | null;
  sample: boolean;
  fulfillment: Fulfillment;
  checkedAt: string | null;
  dealEnds: string | null;
  machineId: string;
  county: string;
  divisorConfirmed: boolean;
  salePriceCents: number | null;
  regularPriceCents: number | null;
  packPriceCents: number | null;
  percentOffBps: number | null;
  unitsPerPack: number | null;
  /** Shipping for this item alone, known or not. Null when unknown. */
  shippingCents: number | null;
  /** Cost per unit leaves shipping out when this is false. */
  costIncludesShipping: boolean;
  freeShippingThresholdCents: number | null;
  freeShippingOnlyInOrder: boolean;
  /** Cost per unit for this item alone, hundredths of a cent. Null when blocked. */
  costPerUnitHc: number | null;
  /** Cost per unit inside an order that qualifies for free shipping (store has a threshold). Null otherwise. */
  costPerUnitInOrderHc: number | null;
  vendCents: number | null;
  profit: ProfitView | null;
  profitInOrder: ProfitView | null;
  breakEvenVendCents: number | null;
  targetVendCents: number | null;
  maxCostHcForTarget: number | null;
  membership: MembershipView;
  warnings: Warning[];
  /** Why no cost per unit was computed, else null. */
  blocked: Blocked | null;
}

const isPickupLike = (f: Fulfillment | undefined) => f === 'pickup' || f === 'in_store_only';

function membershipOf(deal: Pick<DealInput, 'membershipRequired' | 'membershipName'>, store: StoreSettings): MembershipView {
  return {
    required: deal.membershipRequired === true,
    name: deal.membershipName || store.membershipName || null,
    annualFeeCents: store.membershipFeeAnnualCents,
    held: store.membershipHeld,
  };
}

/**
 * Everything the screens show for one deal, computed on the server from integers:
 * pack price, percent off, cost per unit (alone, and in a qualifying free-shipping order),
 * profit per item at the machine, break-even and target prices, margin band, warnings.
 * The membership is a separate line and is never in cost per unit (D9).
 * A record that can't be computed (no pack count, no price, bad numbers) comes back with
 * `blocked` set and null money, never a thrown error, so one bad record can't break a list.
 */
export function dealView(deal: DealInput, product: ProductInput | null | undefined, machine: MachineSettings, settings: Pick<MoneySettings, 'thresholds' | 'stores' | 'divisorKind'>, now: Date = new Date()): DealView {
  const store = findStore(settings, deal.store);
  const fulfillment: Fulfillment = deal.fulfillment ?? 'unknown';
  const divisor = machineDivisor(machine, settings.divisorKind ?? 'food');
  const vendCents = isInt(product?.vendPriceCents, 1) ? product!.vendPriceCents as number : null;
  const view: DealView = {
    id: deal.id ?? null, productId: deal.productId ?? product?.id ?? null, productName: deal.productName ?? product?.name ?? null,
    store: deal.store, url: deal.url ?? null, source: deal.source ?? null, status: deal.status ?? null, sample: deal.sample === true,
    fulfillment, checkedAt: deal.checkedAt ?? null, dealEnds: deal.dealEnds ?? null,
    machineId: machine.id, county: machine.county, divisorConfirmed: machine.divisorConfirmed === true,
    salePriceCents: deal.salePriceCents ?? null, regularPriceCents: deal.regularPriceCents ?? null,
    packPriceCents: null, percentOffBps: null, unitsPerPack: deal.unitsPerPack ?? null,
    shippingCents: null, costIncludesShipping: false, freeShippingThresholdCents: null, freeShippingOnlyInOrder: false,
    costPerUnitHc: null, costPerUnitInOrderHc: null, vendCents, profit: null, profitInOrder: null,
    breakEvenVendCents: null, targetVendCents: null, maxCostHcForTarget: null,
    membership: membershipOf(deal, store), warnings: [], blocked: null,
  };
  if (!isInt(deal.unitsPerPack, 1)) {
    view.blocked = 'needs_pack_count';
    view.warnings = warnings({ unitsPerPack: deal.unitsPerPack }, { vendCents, divisor, divisorConfirmed: machine.divisorConfirmed, fees: machine.fees }, settings.thresholds, now);
    return view;
  }
  try {
    const units = deal.unitsPerPack;
    const pack = packPriceCents(deal);
    view.packPriceCents = pack;
    view.percentOffBps = percentOffBps(deal);
    if (pack == null) { view.blocked = 'needs_price'; return view; }

    // Shipping is known when the record gives a number, or when the item is picked up in the store.
    const shipKnown = deal.shippingCents != null || isPickupLike(fulfillment);
    if (deal.shippingCents != null && !isInt(deal.shippingCents)) throw new RangeError('shippingCents must be whole cents >= 0');
    const shipAlone = shipKnown ? (deal.shippingCents ?? 0) : 0;
    view.shippingCents = shipKnown ? shipAlone : null;
    view.costIncludesShipping = shipKnown;
    const pickup = isPickupLike(fulfillment) ? (deal.pickupTripCents ?? store.pickupTripCents ?? 0) : 0;
    const coupon = deal.couponCents ?? 0;
    const tax = store.usesResaleCertificate ? 0 : (deal.purchaseTaxCents ?? 0);
    const line: CostLine = { priceCents: pack, units, couponCents: coupon, taxCents: tax };
    const costHc = landedCostPerUnit([line], shipAlone, pickup)[0];
    view.costPerUnitHc = costHc;

    // Free-shipping threshold: show the cost alone and inside a qualifying order.
    const threshold = deal.freeShippingThresholdCents ?? store.freeShippingThresholdCents ?? null;
    view.freeShippingThresholdCents = threshold;
    const shipped = !isPickupLike(fulfillment);
    const alonePays = !shipKnown || shipAlone > 0;
    if (threshold != null && shipped && alonePays) {
      view.freeShippingOnlyInOrder = pack - coupon < threshold;
      view.costPerUnitInOrderHc = landedCostPerUnit([line], 0, 0)[0];
    }

    const fees = machine.fees;
    if (vendCents != null) {
      const base = { ...fees, divisor, vendCents };
      const p = profitPerItem({ ...base, costHc });
      view.profit = { ...p, band: marginBand(p, settings.thresholds) };
      if (view.costPerUnitInOrderHc != null) {
        const pi = profitPerItem({ ...base, costHc: view.costPerUnitInOrderHc });
        view.profitInOrder = { ...pi, band: marginBand(pi, settings.thresholds) };
      }
      const feeOnly = { ...fees, divisor, costHc };
      view.breakEvenVendCents = breakEvenVendCents(feeOnly);
      view.targetVendCents = breakEvenVendCents({ ...feeOnly, targetMarginBps: settings.thresholds.targetMarginBps });
      view.maxCostHcForTarget = maxCostHcForMargin({ ...fees, divisor, vendCents, targetMarginBps: settings.thresholds.targetMarginBps });
    }
    view.warnings = warnings({
      unitsPerPack: units, salePriceCents: deal.salePriceCents, regularPriceCents: deal.regularPriceCents, costPerUnitHc: costHc,
      costIncludesShipping: shipKnown, membershipRequired: deal.membershipRequired === true, source: deal.source, status: deal.status,
      checkedAt: deal.checkedAt, freeShippingOnlyInOrder: view.freeShippingOnlyInOrder,
    }, { vendCents, divisor, divisorConfirmed: machine.divisorConfirmed, fees }, settings.thresholds, now);
  } catch (e) {
    if (!(e instanceof RangeError)) throw e;
    return { ...view, blocked: 'bad_data', costPerUnitHc: null, costPerUnitInOrderHc: null, profit: null, profitInOrder: null,
      breakEvenVendCents: null, targetVendCents: null, maxCostHcForTarget: null, warnings: [] };
  }
  return view;
}

/**
 * Cheapest first: cost per unit ascending (alone). Deals whose shipping is unknown come
 * after every deal with known shipping (their cost per unit leaves shipping out, so it
 * would look too good), and deals with no cost at all come last. Ties: store name, then id.
 * Returns a new array; the input is not changed.
 */
export function rankDeals<T extends Pick<DealView, 'costPerUnitHc' | 'costIncludesShipping' | 'store' | 'id'>>(views: readonly T[]): T[] {
  const group = (v: T) => (v.costPerUnitHc == null ? 2 : v.costIncludesShipping ? 0 : 1);
  return [...views].sort((a, b) => {
    const g = group(a) - group(b);
    if (g) return g;
    if (a.costPerUnitHc != null && b.costPerUnitHc != null && a.costPerUnitHc !== b.costPerUnitHc) return a.costPerUnitHc - b.costPerUnitHc;
    const s = a.store.localeCompare(b.store, 'en');
    if (s) return s;
    return String(a.id ?? '').localeCompare(String(b.id ?? ''), 'en');
  });
}

// ---------------------------------------------------------------------------
// Best trip
// ---------------------------------------------------------------------------

/** One item on the restock list. qty = SELLABLE UNITS the owner needs (ASSUMPTION: units, not packs); whole packs are bought. */
export interface RestockItem { productId: string; qty: number }

export interface TripLine {
  productId: string;
  productName: string | null;
  dealId: string | null;
  url: string | null;
  fulfillment: Fulfillment;
  source: string | null;
  status: string | null;
  sample: boolean;
  qtyUnits: number;
  unitsPerPack: number;
  packs: number;
  unitsBought: number;
  leftoverUnits: number;
  packPriceCents: number;
  /** packs x (pack price - coupon + purchase tax), whole cents. */
  lineCents: number;
  membershipRequired: boolean;
}

export interface TripStop {
  store: string;
  /** Items on the list this store covers, and the list size. */
  covered: number;
  listSize: number;
  missingProductIds: string[];
  lines: TripLine[];
  itemsCents: number;
  /** Order shipping (the highest single-item shipping; 0 when the order reaches the free-shipping threshold). */
  shippingCents: number;
  shippingUnknown: boolean;
  freeShippingApplied: boolean;
  /** Cost of the store run, once per store. */
  tripCents: number;
  /** items + shipping. */
  cashCents: number;
  /** cash + store run. The membership fee is NOT in it (D9). */
  totalCents: number;
  membership: MembershipView;
  unconfirmedLines: number;
  sampleLines: number;
  excludedReason: 'membership_not_held' | null;
}

export interface TripResult {
  /** The first ranked stop, or null when nothing on the list is covered. */
  best: TripStop | null;
  /** Ranked: most items covered, then shipping known, then least total. Only stops the owner can use today. */
  stops: TripStop[];
  /** Stores that need a membership the owner does not hold, shown with what they would cover and cost. */
  excluded: TripStop[];
  listSize: number;
  /** List items with no usable price anywhere. */
  uncoveredProductIds: string[];
}

interface Candidate { deal: DealInput; line: TripLine; taxCents: number }

/** The usable deal for one product at one store: whole packs for the quantity, cheapest line first. */
function candidateFor(deals: DealInput[], item: RestockItem, store: StoreSettings): Candidate | null {
  let best: Candidate | null = null;
  for (const deal of deals) {
    if (!isInt(deal.unitsPerPack, 1)) continue;
    let pack: number | null;
    try { pack = packPriceCents(deal); } catch { continue; }
    if (pack == null) continue;
    const coupon = deal.couponCents ?? 0;
    const tax = store.usesResaleCertificate ? 0 : (deal.purchaseTaxCents ?? 0);
    if (!isInt(coupon) || !isInt(tax) || pack - coupon < 0) continue;
    const packs = Math.ceil(item.qty / deal.unitsPerPack);
    const line: TripLine = {
      productId: item.productId, productName: deal.productName ?? null, dealId: deal.id ?? null, url: deal.url ?? null,
      fulfillment: deal.fulfillment ?? 'unknown', source: deal.source ?? null, status: deal.status ?? null, sample: deal.sample === true,
      qtyUnits: item.qty, unitsPerPack: deal.unitsPerPack, packs, unitsBought: packs * deal.unitsPerPack,
      leftoverUnits: packs * deal.unitsPerPack - item.qty, packPriceCents: pack, lineCents: packs * (pack - coupon + tax),
      membershipRequired: deal.membershipRequired === true,
    };
    if (!best || line.lineCents < best.line.lineCents || (line.lineCents === best.line.lineCents && line.unitsBought > best.line.unitsBought)) best = { deal, line, taxCents: tax };
  }
  return best;
}

function buildStop(storeName: string, store: StoreSettings, cands: Candidate[], listProductIds: string[], excludedReason: TripStop['excludedReason']): TripStop {
  const lines = cands.map((c) => c.line);
  const itemsCents = lines.reduce((s, l) => s + l.lineCents, 0);
  // Shipping applies to the lines that are not picked up.
  let ship = 0, shippingUnknown = false, anyShipped = false, anyPickup = false, tripCents = 0;
  let threshold: number | null = null;
  for (const { deal, line } of cands) {
    if (isPickupLike(line.fulfillment)) {
      anyPickup = true;
      tripCents = Math.max(tripCents, deal.pickupTripCents ?? store.pickupTripCents ?? 0);
      continue;
    }
    anyShipped = true;
    if (deal.shippingCents == null) shippingUnknown = true; else ship = Math.max(ship, deal.shippingCents);
    const t = deal.freeShippingThresholdCents ?? store.freeShippingThresholdCents ?? null;
    if (t != null) threshold = threshold == null ? t : Math.min(threshold, t);
  }
  void anyPickup;
  const freeShippingApplied = anyShipped && threshold != null && itemsCents >= threshold;
  if (freeShippingApplied) { ship = 0; shippingUnknown = false; }
  const covered = new Set(lines.map((l) => l.productId));
  const cashCents = itemsCents + ship;
  return {
    store: storeName, covered: covered.size, listSize: listProductIds.length,
    missingProductIds: listProductIds.filter((id) => !covered.has(id)),
    lines, itemsCents, shippingCents: ship, shippingUnknown, freeShippingApplied, tripCents,
    cashCents, totalCents: cashCents + tripCents,
    membership: {
      required: lines.some((l) => l.membershipRequired), name: store.membershipName, annualFeeCents: store.membershipFeeAnnualCents, held: store.membershipHeld,
    },
    unconfirmedLines: cands.filter((c) => c.deal.source === 'agent_lead' && c.deal.status !== 'confirmed').length,
    sampleLines: lines.filter((l) => l.sample).length,
    excludedReason,
  };
}

/**
 * Which store to go to for the restock list (favorites with a quantity).
 * Rank: most list items covered; then known shipping before unknown; then the least
 * total for whole packs (items + shipping + store run). Ties: store name.
 * A store whose price needs a membership the owner does not hold is left out of `stops`
 * but still listed in `excluded` with what it would cover and cost, so the owner can
 * see what the membership would buy. The membership fee is never added to a total (D9).
 * Unconfirmed leads and sample prices still count but are counted in the stop, so the screen can say so.
 */
export function bestTrip(
  restock: readonly RestockItem[],
  latestByProduct: Readonly<Record<string, readonly DealInput[]>>,
  settings: Pick<MoneySettings, 'stores'>,
): TripResult {
  for (const r of restock) {
    if (typeof r.productId !== 'string' || r.productId === '') throw new RangeError('restock productId must be a non-empty string');
    if (!isInt(r.qty)) throw new RangeError('restock qty must be a whole number >= 0');
  }
  const list = restock.filter((r) => r.qty > 0);
  const listIds = [...new Set(list.map((r) => r.productId))];
  const wanted = new Map<string, RestockItem>();
  for (const r of list) { const prev = wanted.get(r.productId); wanted.set(r.productId, prev ? { productId: r.productId, qty: prev.qty + r.qty } : r); }

  // Group the deals by store (case and punctuation ignored), keeping the first spelling seen.
  const storeNames = new Map<string, string>();
  for (const id of listIds) for (const d of latestByProduct[id] ?? []) {
    const k = normalizeStore(d.store);
    if (!storeNames.has(k)) storeNames.set(k, d.store);
  }

  const stops: TripStop[] = [];
  const excluded: TripStop[] = [];
  const everCovered = new Set<string>();
  for (const [key, name] of storeNames) {
    const store = findStore(settings, name);
    const all: Candidate[] = [];
    for (const id of listIds) {
      const deals = (latestByProduct[id] ?? []).filter((d) => normalizeStore(d.store) === key);
      const c = candidateFor(deals, wanted.get(id)!, store);
      if (c) all.push(c);
    }
    if (!all.length) continue;
    const usable = all.filter((c) => !(c.line.membershipRequired && !store.membershipHeld));
    if (usable.length) { stops.push(buildStop(name, store, usable, listIds, null)); usable.forEach((c) => everCovered.add(c.line.productId)); }
    if (usable.length < all.length) excluded.push(buildStop(name, store, all, listIds, 'membership_not_held'));
  }
  const rank = (a: TripStop, b: TripStop) =>
    b.covered - a.covered
    || Number(a.shippingUnknown) - Number(b.shippingUnknown)
    || a.totalCents - b.totalCents
    || a.store.localeCompare(b.store, 'en');
  stops.sort(rank);
  excluded.sort(rank);
  return {
    best: stops[0] ?? null, stops, excluded, listSize: listIds.length,
    uncoveredProductIds: listIds.filter((id) => !everCovered.has(id)),
  };
}

// ===========================================================================
// Worked example (also the end-to-end vector)
// ===========================================================================

/**
 * The fixture to keep: a 50-count chip pack at $18.98 (regular $21.98), picked up, resale certificate
 * used, $1.75 on an Orange-county machine (divisor 1.0686, 6% card fee). Expected: cost per unit $0.3796,
 * profit $1.1531, margin 70.4%, 13.65% off, break-even 44 cents, 40% margin at 76 cents.
 * Tests and e2e seed their data from it. The machine is Orange on purpose: the default (Seminole, 1.0726) gives a
 * different profit. Display strings are what the app shows.
 */
export const WORKED_EXAMPLE = Object.freeze({
  product: Object.freeze({ id: 'worked-example-chips', name: 'Chip variety pack, 50 count', vendPriceCents: 175 }),
  deal: Object.freeze({
    id: 'worked-example-deal', productId: 'worked-example-chips', productName: 'Chip variety pack, 50 count', store: 'Sams Club',
    salePriceCents: 1898, regularPriceCents: 2198, unitsPerPack: 50, fulfillment: 'pickup' as Fulfillment, shippingCents: 0,
    membershipRequired: true, source: 'owner', status: 'confirmed',
  }),
  machineId: 'orange',
  expected: Object.freeze({
    packPriceCents: 1898, percentOffBps: 1365, costPerUnitHc: 3796, netHc: 16377, feeHc: 1050, profitHc: 11531, marginBps: 7041,
    breakEvenVendCents: 44, targetVendCents: 76,
    display: Object.freeze({ costPerUnit: '$0.3796', profit: '$1.1531', margin: '70.4%', packPrice: '$18.98', percentOff: '13.7%' }),
  }),
});
