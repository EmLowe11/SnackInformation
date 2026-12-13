// Snack Deal Finder money math. All money in integer cents.
// Per-unit cost can be a fraction of a cent, so it is kept in
// hundredths of a cent ("Hc": 1 Hc = $0.0001; the deal format calls the cost
// per unit costPerUnitHc) and only rounded for display.
// Owner decisions: shipping is shared by units (D8); a membership fee is shown
// separately and never added to cost per unit (D9); margin target 40%, red
// under 25% (D10); warnings (D11); card fee 6% (D3).
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

/** Round half away from zero for a rational a/b (b > 0). Ties round up: 0.5 -> 1, 1.5 -> 2, -0.5 -> -1. */
function roundDiv(a, b) {
  if (b <= 0) throw new RangeError('divisor must be > 0');
  if (a < 0) return -roundDiv(-a, b);
  return Math.floor((2 * a + b) / (2 * b));
}
const isInt = (n, min = 0) => Number.isInteger(n) && n >= min;

/** D3: card fee 6% of the vend price. Editable per machine; used only when a machine gives no fee. */
export const DEFAULT_CARD_FEE_BPS = 600;

// ---------------------------------------------------------------------------
// Pack price and percent off
// ---------------------------------------------------------------------------

/** pack_price = sale_price ?? regular_price. Null when neither exists. */
export function packPriceCents({ salePriceCents = null, regularPriceCents = null } = {}) {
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
export function percentOffBps({ salePriceCents = null, regularPriceCents = null } = {}) {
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

/**
 * Landed cost per unit.
 * items: [{ priceCents, units, couponCents = 0, taxCents = 0 }] lines on one order
 *   (units = sellable units in that line; tax is 0 when the resale certificate is used)
 * shippingCents, pickupCents: order-level costs, shared by units across the order (D8)
 * Returns cost per unit for each line in hundredths of a cent (1 Hc = $0.0001).
 * Only these inputs enter the cost. Anything else on a line is ignored.
 */
export function landedCostPerUnit(items, shippingCents = 0, pickupCents = 0) {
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
export function allocateByUnits(totalCents, unitsPerLine) {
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
// Florida vending divisors (Rule 12A-15.011(2)(b)); see docs/florida-vending-tax.md
// ---------------------------------------------------------------------------

/** County surtax in basis points (50 = 1/2%) -> divisor strings. Food and beverage, and other items. */
export const FLORIDA_VENDING_DIVISORS = Object.freeze({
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
export const DEFAULT_COUNTY_SURTAX_BPS = Object.freeze({ orange: 50, seminole: 100 });

/** Divisor string for a county surtax in basis points. kind: 'food' (snacks and drinks) or 'other'. */
export function divisorFor(surtaxBps, kind = 'food') {
  const row = Object.hasOwn(FLORIDA_VENDING_DIVISORS, surtaxBps) ? FLORIDA_VENDING_DIVISORS[surtaxBps] : undefined;
  if (!row) throw new RangeError(`no Florida divisor for a surtax of ${surtaxBps} bps`);
  if (kind !== 'food' && kind !== 'other') throw new RangeError('kind must be "food" or "other"');
  return row[kind];
}

/** "1.0686" -> { scale: 10000, divInt: 10686 }, exact (no floats). */
function parseDivisor(divisor) {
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
  commissionBps = 0, shrinkBps = 0, costHc }) {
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
export function breakEvenVendCents({ targetMarginBps = 0, ...fees }) {
  const ok = (v) => { const r = profitPerItem({ ...fees, vendCents: v }); return r.profitHc * 10000 >= targetMarginBps * r.netHc; };
  let lo = 1, hi = 100_000;                       // $0.01 .. $1,000
  if (!ok(hi)) return null;                       // unreachable (fees take it all)
  while (lo < hi) { const mid = Math.floor((lo + hi) / 2); if (ok(mid)) hi = mid; else lo = mid + 1; }
  return lo;
}

/** Highest landed cost per unit (hundredths of a cent) that still reaches the target margin at this price. */
export function maxCostHcForMargin({ targetMarginBps = 0, ...fees }) {
  const r = profitPerItem({ ...fees, costHc: 0 });
  const room = r.netHc * (10000 - targetMarginBps) - (r.feeHc + r.commissionHc) * 10000;
  if (room <= 0) return 0;
  return Math.floor(room / (10000 + (fees.shrinkBps ?? 0)));
}

// ---------------------------------------------------------------------------
// Warnings (D11)
// ---------------------------------------------------------------------------

/**
 * Warnings for one price record at one machine (owner decision D11).
 * ASSUMPTION: the exact 11 warnings the owner accepted were not saved in the
 * repo. This list is rebuilt from the docs (D2, D8 to D10, A15, docs/03) and
 * must be confirmed by Morgan and the owner. A 12th code, free_shipping_needs_order,
 * is kept from the free-shipping rule and is NOT in D11's 11: the owner confirms it.
 * Thresholds come from settings.
 */
export const DEFAULT_THRESHOLDS = Object.freeze({
  targetMarginBps: 4000,       // D10: target floor 40%
  redMarginBps: 2500,          // D10: red under 25%
  maxCogsBps: 5000,            // cost of goods 50% of the price or less (business context)
  staleDays: 14,               // ASSUMPTION: a price older than 14 days needs a re-check
});

/** 2500 -> "25%", 2550 -> "25.5%" (text only). */
const pct = (bps) => `${Number((bps / 100).toFixed(2))}%`;

export function warnings(rec, machine, thresholds = DEFAULT_THRESHOLDS, now = new Date()) {
  const w = [];
  const add = (code, text) => w.push({ code, text });
  if (!isInt(rec.unitsPerPack, 1)) { add('needs_pack_count', 'Needs a pack count'); return w; }
  if (rec.salePriceCents != null && rec.regularPriceCents != null && rec.salePriceCents > rec.regularPriceCents) add('sale_above_regular', 'Sale price is higher than the regular price');
  if (rec.source === 'agent_lead' && rec.status !== 'confirmed') add('unconfirmed_lead', 'Possible deal: check the price');
  if (rec.costIncludesShipping === false) add('shipping_unknown', 'Shipping unknown: cost per unit leaves it out');
  if (rec.membershipRequired) add('membership_required', 'Membership needed (fee shown separately)');
  if (!machine.divisorConfirmed) add('divisor_unconfirmed', 'County tax divisor not yet checked with Florida DOR');
  const checked = rec.checkedAt ? new Date(rec.checkedAt).getTime() : NaN;
  if (Number.isNaN(checked)) add('stale_price', 'Price has no check date');
  else if ((now - checked) / 86_400_000 > thresholds.staleDays) add('stale_price', `Price checked more than ${thresholds.staleDays} days ago`);
  const r = profitPerItem({ ...machine.fees, divisor: machine.divisor, vendCents: machine.vendCents, costHc: rec.costPerUnitHc });
  // Margin is compared exactly (profit x 10000 against bps x net), never on the rounded display value.
  const marginUnder = (bps) => r.profitHc * 10000 < bps * r.netHc;
  if (r.profitHc < 0) add('loss', 'Loses money at this machine price');   // exactly zero profit is a 0% margin: margin_red
  else if (marginUnder(thresholds.redMarginBps)) add('margin_red', `Margin under ${pct(thresholds.redMarginBps)}`);
  else if (marginUnder(thresholds.targetMarginBps)) add('margin_below_target', `Margin under the ${pct(thresholds.targetMarginBps)} target`);
  if (rec.costPerUnitHc * 10000 > thresholds.maxCogsBps * machine.vendCents * 100) add('cogs_over_half', `Cost is more than ${pct(thresholds.maxCogsBps)} of the machine price`);
  if (rec.freeShippingOnlyInOrder) add('free_shipping_needs_order', 'Free shipping only in a qualifying order');
  return w;
}

// ---------------------------------------------------------------------------
// Display (the only place money is turned into text)
// ---------------------------------------------------------------------------

const usd4 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 4, maximumFractionDigits: 4 });
const usd2 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
/** Hundredths of a cent as dollars with 4 decimals: 3796 -> "$0.3796". */
export const showHc = (hc) => usd4.format(hc / 10000);
/** Hundredths of a cent as whole cents, half up (away from zero), as dollars: 50 -> "$0.01", 49 -> "$0.00". */
export const showCents = (hc) => { const c = roundDiv(hc, 100); return usd2.format((c === 0 ? 0 : c) / 100); };

// ---------------------------------------------------------------------------
// Run `node money.mjs`: prints the worked examples, then checks them and prints PASS.
// ---------------------------------------------------------------------------

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let checks = 0;
  const check = (actual, expected, label) => { assert.deepEqual(actual, expected, label); checks += 1; };

  // Order: one case of 48 chips at $16.99 and one case of 24 drinks at $9.49,
  // $2.50 shipping for the whole order.
  const [chips, drinks] = landedCostPerUnit(
    [{ priceCents: 1699, units: 48 }, { priceCents: 949, units: 24 }], 250);
  console.log('chips cost/unit', showHc(chips), 'drinks cost/unit', showHc(drinks));
  check([chips, drinks], [3887, 4301], 'shipping shared by units');

  const r = profitPerItem({ vendCents: 175, divisor: '1.0686', cardFeeBps: 600, costHc: 3796 });
  console.log('net', showHc(r.netHc), 'tax', showHc(r.taxHc), 'fee', showHc(r.feeHc),
    'profit', showHc(r.profitHc), 'margin', (r.marginBps / 100).toFixed(2) + '%');
  check([r.netHc, r.taxHc, r.feeHc, r.profitHc, r.marginBps], [16377, 1123, 1050, 11531, 7041], 'worked example');
  check(profitPerItem({ vendCents: 175, divisor: '1.0686', costHc: 3796 }).feeHc, 1050, 'card fee defaults to 6% (D3)');

  const fees = { divisor: '1.0686', cardFeeBps: 600, costHc: 3796 };
  const be = breakEvenVendCents(fees), target = breakEvenVendCents({ ...fees, targetMarginBps: 4000 });
  console.log('break-even price', be, 'cents; 40% margin price', target, 'cents');
  check([be, target], [44, 76], 'break-even and 40% target price');

  check(packPriceCents({ salePriceCents: 1898, regularPriceCents: 2198 }), 1898, 'pack price uses sale price');
  check(packPriceCents({ regularPriceCents: 2198 }), 2198, 'pack price falls back to regular price');
  check(percentOffBps({ salePriceCents: 1898, regularPriceCents: 2198 }), 1365, 'percent off');
  check(allocateByUnits(1000, [10, 10, 10]).reduce((s, x) => s + x, 0), 1000, 'shipping shares add back to the order');
  check(divisorFor(DEFAULT_COUNTY_SURTAX_BPS.orange), '1.0686', 'divisor lookup');

  console.log(`PASS money.mjs self-checks (${checks} checks)`);
}
