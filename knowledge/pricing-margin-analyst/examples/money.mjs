// Snack Deal Finder money math. All money in integer cents.
// Per-unit cost can be a fraction of a cent, so it is kept in
// "micro-dollars" (1 = $0.0001, i.e. 1/100 of a cent; the deal format calls it
// costPerUnitHc) and only rounded for display.
// Owner decisions: shipping is shared by units (D8); a membership fee is shown
// separately and never added to cost per unit (D9); margin target 40%, red
// under 25% (D10); warnings (D11); card fee 6% (D3).

/** Round half away from zero for a positive rational a/b. */
function roundDiv(a, b) {
  if (b <= 0) throw new RangeError('divisor must be > 0');
  if (a < 0) return -roundDiv(-a, b);
  return Math.floor((2 * a + b) / (2 * b));
}
const isInt = (n, min = 0) => Number.isInteger(n) && n >= min;

/**
 * Landed cost per unit.
 * items: [{ priceCents, units, couponCents = 0, taxCents = 0 }] lines on one order
 *   (units = sellable units in that line; tax is 0 when the resale certificate is used)
 * shippingCents, pickupCents: order-level costs, shared by units across the order (D8)
 * Returns cost per unit for each line in micro-dollars (1/10000 dollar).
 */
export function landedCostPerUnit(items, shippingCents = 0, pickupCents = 0) {
  if (!isInt(shippingCents) || !isInt(pickupCents)) throw new RangeError('shippingCents and pickupCents must be whole cents >= 0');
  const totalUnits = items.reduce((s, i) => s + i.units, 0);
  if (!(totalUnits > 0)) throw new RangeError('no units');
  const shared = shippingCents + pickupCents;
  return items.map((i) => {
    const { priceCents, units, couponCents = 0, taxCents = 0 } = i;
    if (!isInt(priceCents) || !isInt(units, 1) || !isInt(couponCents) || !isInt(taxCents)) {
      throw new RangeError('priceCents, units, couponCents and taxCents must be whole numbers (units > 0)');
    }
    const lineCents = priceCents - couponCents + taxCents;
    if (lineCents < 0) throw new RangeError('coupon larger than price');
    // (line + share of shipping and pickup by units) / units, in 1/100 cent
    const num = (lineCents * totalUnits + shared * units) * 100;
    return roundDiv(num, units * totalUnits);
  });
}

/** "1.0686" -> { scale: 10000, divInt: 10686 }, exact (no floats). */
function parseDivisor(divisor) {
  if (!/^\d+(\.\d+)?$/.test(divisor)) throw new RangeError('divisor must be a decimal string like "1.0686"');
  const [whole, frac = ''] = divisor.split('.');
  const scale = 10 ** frac.length;
  return { scale, divInt: Number(whole) * scale + Number(frac || 0) };
}

/**
 * Profit per item for one vend.
 * vendCents: price on the machine (tax included, Florida)
 * divisor: Florida vending divisor for the machine's county, as a string, e.g. "1.0686"
 * cardFeeBps: card fee in basis points of the vend price (600 = 6%)
 * cardFixedCents: fixed card fee per card sale, in cents
 * cashlessShareBps: share of vends paid by card (10000 = 100%)
 * commissionBps: host commission, basis points of net sales (price without tax)
 * shrinkBps: expired, damaged or stolen allowance, basis points of cost per unit
 * costMicro: landed cost per unit in micro-dollars (from landedCostPerUnit)
 * Returns micro-dollars plus margin in basis points of net sales.
 */
export function profitPerItem({ vendCents, divisor, cardFeeBps = 0, cardFixedCents = 0, cashlessShareBps = 10000,
  commissionBps = 0, shrinkBps = 0, costMicro }) {
  for (const [k, v] of Object.entries({ vendCents, cardFeeBps, cardFixedCents, cashlessShareBps, commissionBps, shrinkBps, costMicro })) {
    if (!isInt(v)) throw new RangeError(`${k} must be a whole number >= 0`);
  }
  if (cashlessShareBps > 10000) throw new RangeError('cashlessShareBps over 100%');
  const { scale, divInt } = parseDivisor(divisor);
  const vendMicro = vendCents * 100;
  const netMicro = roundDiv(vendMicro * scale, divInt);   // taxable sales (price without tax)
  const taxMicro = vendMicro - netMicro;
  // card fee = cashless share x (vend x card % + fixed fee)
  const feeMicro = roundDiv((vendMicro * cardFeeBps + cardFixedCents * 100 * 10000) * cashlessShareBps, 10000 * 10000);
  const commissionMicro = roundDiv(netMicro * commissionBps, 10000);
  const shrinkMicro = roundDiv(costMicro * shrinkBps, 10000);
  const profitMicro = netMicro - feeMicro - commissionMicro - shrinkMicro - costMicro;
  const marginBps = netMicro > 0 ? roundDiv(profitMicro * 10000, netMicro) : 0;
  return { netMicro, taxMicro, feeMicro, commissionMicro, shrinkMicro, profitMicro, marginBps };
}

/**
 * Smallest whole-cent machine price that reaches the target margin
 * (targetMarginBps = 0 gives break-even: profit >= 0). Exact: profit >= target x net.
 */
export function breakEvenVendCents({ targetMarginBps = 0, ...fees }) {
  const ok = (v) => { const r = profitPerItem({ ...fees, vendCents: v }); return r.profitMicro * 10000 >= targetMarginBps * r.netMicro; };
  let lo = 1, hi = 100_000;                       // $0.01 .. $1,000
  if (!ok(hi)) return null;                       // unreachable (fees take it all)
  while (lo < hi) { const mid = Math.floor((lo + hi) / 2); if (ok(mid)) hi = mid; else lo = mid + 1; }
  return lo;
}

/** Highest landed cost per unit (micro-dollars) that still reaches the target margin at this price. */
export function maxCostMicroForMargin({ targetMarginBps = 0, ...fees }) {
  const r = profitPerItem({ ...fees, costMicro: 0 });
  const room = r.netMicro * (10000 - targetMarginBps) - (r.feeMicro + r.commissionMicro) * 10000;
  if (room <= 0) return 0;
  return Math.floor(room / (10000 + (fees.shrinkBps ?? 0)));
}

/**
 * Warnings for one price record at one machine (owner decision D11).
 * ASSUMPTION: the exact 11 warnings the owner accepted were not saved in the
 * repo. This list is rebuilt from the docs (D2, D8 to D10, A15, docs/03) and
 * must be confirmed by Morgan and the owner. Thresholds come from settings.
 */
export const DEFAULT_THRESHOLDS = {
  targetMarginBps: 4000,       // D10: target floor 40%
  redMarginBps: 2500,          // D10: red under 25%
  maxCogsBps: 5000,            // cost of goods 50% of the price or less (business context)
  staleDays: 14,               // ASSUMPTION: a price older than 14 days needs a re-check
};

export function warnings(rec, machine, thresholds = DEFAULT_THRESHOLDS, now = new Date()) {
  const w = [];
  const add = (code, text) => w.push({ code, text });
  if (!isInt(rec.unitsPerPack, 1)) { add('needs_pack_count', 'Needs a pack count'); return w; }
  if (rec.salePriceCents != null && rec.regularPriceCents != null && rec.salePriceCents > rec.regularPriceCents) add('sale_above_regular', 'Sale price is higher than the regular price');
  if (rec.source === 'agent_lead' && rec.status !== 'confirmed') add('unconfirmed_lead', 'Possible deal: check the price');
  if (rec.costIncludesShipping === false) add('shipping_unknown', 'Shipping unknown: cost per unit leaves it out');
  if (rec.membershipRequired) add('membership_required', 'Membership needed (fee shown separately)');
  if (!machine.divisorConfirmed) add('divisor_unconfirmed', 'County tax divisor not yet checked with Florida DOR');
  if (rec.checkedAt && (now - new Date(rec.checkedAt)) / 86_400_000 > thresholds.staleDays) add('stale_price', `Price checked more than ${thresholds.staleDays} days ago`);
  const r = profitPerItem({ ...machine.fees, divisor: machine.divisor, vendCents: machine.vendCents, costMicro: rec.costPerUnitHc });
  if (r.profitMicro <= 0) add('loss', 'Loses money at this machine price');
  else if (r.marginBps < thresholds.redMarginBps) add('margin_red', 'Margin under 25%');
  else if (r.marginBps < thresholds.targetMarginBps) add('margin_below_target', 'Margin under the 40% target');
  if (rec.costPerUnitHc * 10000 > thresholds.maxCogsBps * machine.vendCents * 100) add('cogs_over_half', 'Cost is more than half the machine price');
  if (rec.freeShippingOnlyInOrder) add('free_shipping_needs_order', 'Free shipping only in a qualifying order');
  return w;
}

const usd4 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 4, maximumFractionDigits: 4 });
export const showMicro = (m) => usd4.format(m / 10000);

if (import.meta.url === `file://${process.argv[1]}`) {
  // Order: one case of 48 chips at $16.99 and one case of 24 drinks at $9.49,
  // $2.50 shipping for the whole order.
  const [chips, drinks] = landedCostPerUnit(
    [{ priceCents: 1699, units: 48 }, { priceCents: 949, units: 24 }], 250);
  console.log('chips cost/unit', showMicro(chips), 'drinks cost/unit', showMicro(drinks));
  const r = profitPerItem({ vendCents: 175, divisor: '1.0686', cardFeeBps: 600, costMicro: 3796 });
  console.log('net', showMicro(r.netMicro), 'tax', showMicro(r.taxMicro), 'fee', showMicro(r.feeMicro),
    'profit', showMicro(r.profitMicro), 'margin', (r.marginBps / 100).toFixed(2) + '%');
  const fees = { divisor: '1.0686', cardFeeBps: 600, costMicro: 3796 };
  console.log('break-even price', breakEvenVendCents(fees), 'cents; 40% margin price', breakEvenVendCents({ ...fees, targetMarginBps: 4000 }), 'cents');
}
