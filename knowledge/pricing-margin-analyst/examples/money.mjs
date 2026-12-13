// Snack Deal Finder money math. All money in integer cents.
// Per-unit cost can be a fraction of a cent, so it is kept in
// "micro-dollars" (1 = $0.0001, i.e. 1/100 of a cent) and only rounded for display.

/** Round half away from zero for a positive rational a/b. */
function roundDiv(a, b) {
  if (b <= 0) throw new RangeError('divisor must be > 0');
  return Math.floor((2 * a + b) / (2 * b));
}

/**
 * Landed cost per unit.
 * items: [{ priceCents, units }] lines on one order (units = sellable units in that line)
 * shippingCents: shipping + pickup fees for the whole order, shared by units
 * Returns cost per unit for each line in micro-dollars (1/10000 dollar).
 */
export function landedCostPerUnit(items, shippingCents = 0) {
  const totalUnits = items.reduce((s, i) => s + i.units, 0);
  if (!Number.isInteger(shippingCents) || shippingCents < 0) throw new RangeError('shippingCents');
  if (totalUnits <= 0) throw new RangeError('no units');
  return items.map((i) => {
    if (!Number.isInteger(i.priceCents) || !Number.isInteger(i.units) || i.units <= 0) {
      throw new RangeError('priceCents and units must be positive integers');
    }
    // (line price + share of shipping by units) / units, in 1/100 cent
    const shareNum = shippingCents * i.units;            // cents * units
    const num = (i.priceCents * totalUnits + shareNum) * 100; // in 1/100 cent * totalUnits
    return roundDiv(num, i.units * totalUnits);           // micro-dollars per unit
  });
}

/**
 * Profit per item for one vend.
 * vendCents: price on the machine (tax included)
 * divisor: Florida vending divisor as a string, e.g. "1.0686" (kept exact)
 * cardFeeBps: card fee in basis points of the vend price (600 = 6%), 0 for cash
 * costMicro: landed cost per unit in micro-dollars (from landedCostPerUnit)
 * Returns values in micro-dollars plus margin in basis points.
 */
export function profitPerItem({ vendCents, divisor, cardFeeBps = 0, costMicro }) {
  const [whole, frac = ''] = divisor.split('.');
  const scale = 10 ** frac.length;
  const divInt = Number(whole) * scale + Number(frac || 0); // 1.0686 -> 10686 / 10000
  const vendMicro = vendCents * 100;
  const netMicro = roundDiv(vendMicro * scale, divInt);   // taxable sales (price without tax)
  const taxMicro = vendMicro - netMicro;
  const feeMicro = roundDiv(vendMicro * cardFeeBps, 10000);
  const profitMicro = netMicro - feeMicro - costMicro;
  const marginBps = roundDiv(profitMicro * 10000, netMicro);
  return { netMicro, taxMicro, feeMicro, profitMicro, marginBps };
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
}
