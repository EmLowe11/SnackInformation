// Run: node --test knowledge/pricing-margin-analyst/examples/money.test.mjs
// Units: cents are whole cents; "Hc" is hundredths of a cent (1 Hc = $0.0001).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  landedCostPerUnit, profitPerItem, breakEvenVendCents, maxCostHcForMargin, warnings, DEFAULT_THRESHOLDS,
  DEFAULT_CARD_FEE_BPS, packPriceCents, percentOffBps, allocateByUnits,
  FLORIDA_VENDING_DIVISORS, DEFAULT_COUNTY_SURTAX_BPS, divisorFor, showHc, showCents,
} from './money.mjs';

const MONEY_PATH = fileURLToPath(new URL('./money.mjs', import.meta.url));

// ---------------------------------------------------------------------------
// Cost per unit
// ---------------------------------------------------------------------------

test('shipping is shared by units across the order', () => {
  // 1699c/48 + 250c*(48/72)/48 = 35.3958c + 3.4722c = 38.8681c -> 3887 Hc
  // 949c/24  + 250c*(24/72)/24 = 39.5417c + 3.4722c = 43.0139c -> 4301 Hc
  assert.deepEqual(landedCostPerUnit([{ priceCents: 1699, units: 48 }, { priceCents: 949, units: 24 }], 250), [3887, 4301]);
});

test('no shipping: cost per unit is price / units', () => {
  assert.deepEqual(landedCostPerUnit([{ priceCents: 1000, units: 40 }]), [2500]); // $0.25
});

test('worked example from doc 03: 50-count pack at $18.98 costs $0.3796 per unit', () => {
  assert.deepEqual(landedCostPerUnit([{ priceCents: 1898, units: 50 }]), [3796]);
});

test('coupons, purchase tax and pickup trip are in landed cost; pickup shared by units', () => {
  // (1699 - 200 coupon + 0 tax) / 48 + (250 + 600 pickup) * 48/72 / 48
  // = 31.2292c + 11.8056c = 43.0347c -> 4303
  const [chips, drinks] = landedCostPerUnit(
    [{ priceCents: 1699, units: 48, couponCents: 200 }, { priceCents: 949, units: 24, taxCents: 66 }], 250, 600);
  assert.equal(chips, 4303);
  // (949 + 66) / 24 + 850 / 72 = 42.2917c + 11.8056c = 54.0972c -> 5410
  assert.equal(drinks, 5410);
  assert.throws(() => landedCostPerUnit([{ priceCents: 100, units: 1, couponCents: 101 }]), RangeError);
});

test('bad money input throws', () => {
  assert.throws(() => landedCostPerUnit([{ priceCents: 1.5, units: 2 }]), RangeError);
  assert.throws(() => landedCostPerUnit([{ priceCents: -1, units: 2 }]), RangeError);
  assert.throws(() => landedCostPerUnit([{ priceCents: 100, units: 2 }], 1.5), RangeError);
  assert.throws(() => landedCostPerUnit([{ priceCents: 100, units: 2 }], 0, -1), RangeError);
});

test('zero, missing, negative or fractional units are rejected, never divided by', () => {
  for (const units of [0, undefined, null, -1, 1.5, NaN, '5']) {
    assert.throws(() => landedCostPerUnit([{ priceCents: 100, units }]), RangeError, `units ${String(units)}`);
  }
  assert.throws(() => landedCostPerUnit([]), RangeError);
  // one good line must not hide a bad one
  assert.throws(() => landedCostPerUnit([{ priceCents: 100, units: 5 }, { priceCents: 100, units: 0 }], 100), RangeError);
  assert.throws(() => landedCostPerUnit([{ priceCents: 100, units: 5 }, { priceCents: 100 }], 100), RangeError);
});

test('half a hundredth of a cent rounds up (half away from zero), at the cost per unit step', () => {
  assert.deepEqual(landedCostPerUnit([{ priceCents: 1, units: 200 }]), [1]);  // 0.5 Hc  -> 1
  assert.deepEqual(landedCostPerUnit([{ priceCents: 3, units: 200 }]), [2]);  // 1.5 Hc  -> 2 (banker's would give 2 too)
  assert.deepEqual(landedCostPerUnit([{ priceCents: 5, units: 200 }]), [3]);  // 2.5 Hc  -> 3 (banker's would give 2)
  assert.deepEqual(landedCostPerUnit([{ priceCents: 1, units: 400 }]), [0]);  // 0.25 Hc -> 0
  assert.deepEqual(landedCostPerUnit([{ priceCents: 1, units: 300 }]), [0]);  // 0.33 Hc -> 0
});

test('no membership field enters cost per unit (D9)', () => {
  const plain = landedCostPerUnit([{ priceCents: 1699, units: 48 }, { priceCents: 949, units: 24 }], 250, 600);
  const withFees = landedCostPerUnit([
    { priceCents: 1699, units: 48, membershipCents: 5000, membershipFeeCents: 5000, membershipFeeAnnualCents: 5000, membershipRequired: true },
    { priceCents: 949, units: 24, membershipFeeAnnualCents: 5000 },
  ], 250, 600, 5000);
  assert.deepEqual(withFees, plain);
  // and the cost code never mentions a membership at all
  const src = readFileSync(MONEY_PATH, 'utf8');
  const body = src.slice(src.indexOf('export function landedCostPerUnit'), src.indexOf('export function allocateByUnits'));
  assert.ok(body.length > 200 && !/member/i.test(body), 'landedCostPerUnit must not read a membership field');
  const profitBody = src.slice(src.indexOf('export function profitPerItem'), src.indexOf('export function breakEvenVendCents'));
  assert.ok(profitBody.length > 200 && !/member/i.test(profitBody), 'profitPerItem must not read a membership field');
});

// ---------------------------------------------------------------------------
// Shipping split, pack price, percent off
// ---------------------------------------------------------------------------

test('shipping split across three lines sums back to the order shipping, to the cent', () => {
  assert.deepEqual(allocateByUnits(1000, [10, 10, 10]), [334, 333, 333]);
  assert.deepEqual(allocateByUnits(100, [1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(allocateByUnits(250, [48, 24, 12]), [143, 71, 36]);   // 142.86 / 71.43 / 35.71
  assert.deepEqual(allocateByUnits(0, [5, 5, 5]), [0, 0, 0]);
  assert.deepEqual(allocateByUnits(250, [72]), [250]);
  for (let total = 0; total <= 60; total += 1) {
    for (const units of [[1, 1, 1], [48, 24, 12], [7, 3, 90], [50, 1, 1]]) {
      const shares = allocateByUnits(total, units);
      assert.equal(shares.reduce((s, x) => s + x, 0), total, `total ${total} units ${units}`);
      shares.forEach((s, i) => assert.ok(Math.abs(s - (total * units[i]) / units.reduce((a, b) => a + b, 0)) < 1));
    }
  }
  assert.throws(() => allocateByUnits(100, [1, 0, 1]), RangeError);
  assert.throws(() => allocateByUnits(100, []), RangeError);
  assert.throws(() => allocateByUnits(1.5, [1, 1]), RangeError);
});

test('cost per unit keeps the order shipping within rounding of the order total (3 lines)', () => {
  const units = [48, 24, 12];
  const costs = landedCostPerUnit(units.map((u) => ({ priceCents: 0, units: u })), 250);
  const totalUnits = units.reduce((a, b) => a + b, 0);
  const backHc = costs.reduce((s, c, i) => s + c * units[i], 0);   // 298 Hc x 84 units = 25032 Hc
  assert.ok(Math.abs(backHc - 250 * 100) <= totalUnits / 2, `off by ${backHc - 25000} Hc`);
  assert.equal(Math.round(backHc / 100), 250);                     // back to $2.50
});

test('pack price is the sale price, and falls back to the regular price', () => {
  assert.equal(packPriceCents({ salePriceCents: 1898, regularPriceCents: 2198 }), 1898);
  assert.equal(packPriceCents({ salePriceCents: null, regularPriceCents: 2198 }), 2198);
  assert.equal(packPriceCents({ regularPriceCents: 2198 }), 2198);
  assert.equal(packPriceCents({ salePriceCents: 1898, regularPriceCents: null }), 1898);
  assert.equal(packPriceCents({}), null);
  assert.throws(() => packPriceCents({ salePriceCents: 18.98 }), RangeError);
  assert.throws(() => packPriceCents({ regularPriceCents: -1 }), RangeError);
});

test('percent off, in basis points, only when both prices exist', () => {
  assert.equal(percentOffBps({ salePriceCents: 1898, regularPriceCents: 2198 }), 1365);  // 13.65%
  assert.equal(percentOffBps({ salePriceCents: 1000, regularPriceCents: 2000 }), 5000);
  assert.equal(percentOffBps({ salePriceCents: 2198, regularPriceCents: 2198 }), 0);
  assert.equal(percentOffBps({ salePriceCents: 19999, regularPriceCents: 20000 }), 1);   // 0.005% ties up
  assert.equal(percentOffBps({ salePriceCents: null, regularPriceCents: 2198 }), null);  // sale missing
  assert.equal(percentOffBps({ salePriceCents: 1898, regularPriceCents: null }), null);  // regular missing
  assert.equal(percentOffBps({}), null);
  assert.equal(percentOffBps({ salePriceCents: 0, regularPriceCents: 0 }), null);        // no divide by zero
  assert.equal(percentOffBps({ salePriceCents: 1999, regularPriceCents: 1898 }), null);  // sale above regular
  assert.throws(() => percentOffBps({ salePriceCents: 1.5, regularPriceCents: 10 }), RangeError);
});

// ---------------------------------------------------------------------------
// Profit per item
// ---------------------------------------------------------------------------

test('profit per item, $1.75 vend, 1/2% surtax county, 6% card fee', () => {
  const r = profitPerItem({ vendCents: 175, divisor: '1.0686', cardFeeBps: 600, costHc: 3796 });
  assert.equal(r.netHc, 16377);   // 1.75 / 1.0686 = $1.6377
  assert.equal(r.taxHc, 1123);    // $0.1123 tax
  assert.equal(r.feeHc, 1050);    // 6% of $1.75 = $0.105
  assert.equal(r.profitHc, 11531); // $1.1531
  assert.equal(r.marginBps, 7041);   // 70.41% of taxable sales
});

test('card fee defaults to 6% (D3) when a machine gives none; 0% only when set on purpose', () => {
  assert.equal(DEFAULT_CARD_FEE_BPS, 600);
  const base = { vendCents: 175, divisor: '1.0686', costHc: 3796 };
  const omitted = profitPerItem(base);
  assert.equal(omitted.feeHc, 1050);
  assert.equal(omitted.profitHc, 11531);
  assert.deepEqual(omitted, profitPerItem({ ...base, cardFeeBps: 600 }));
  assert.deepEqual(omitted, profitPerItem({ ...base, cardFeeBps: undefined }));
  assert.equal(profitPerItem({ ...base, cardFeeBps: 0 }).feeHc, 0);      // an explicit 0% is allowed
  assert.throws(() => profitPerItem({ ...base, cardFeeBps: null }), RangeError);
  assert.throws(() => profitPerItem({ ...base, cardFeeBps: -1 }), RangeError);
  // The default flows into break-even and into warnings
  assert.equal(breakEvenVendCents({ divisor: '1.0686', costHc: 3796 }), 44);
  assert.equal(breakEvenVendCents({ divisor: '1.0686', costHc: 3796, targetMarginBps: 4000 }), 76);
  const noFees = { vendCents: 175, divisor: '1.0686', divisorConfirmed: true };           // machine with no fees setting
  const rec = { ...good(), costPerUnitHc: 8800 };                                          // 6% fee: 38.2% margin; at 0%: 46.3%
  assert.deepEqual(warnings(rec, noFees, DEFAULT_THRESHOLDS, NOW).map((x) => x.code), ['margin_below_target', 'cogs_over_half']);
  assert.deepEqual(warnings(rec, { ...noFees, fees: { cardFeeBps: 0 } }, DEFAULT_THRESHOLDS, NOW).map((x) => x.code), ['cogs_over_half']);
});

test('all fees: 6% + 10c card fee on 80% of sales, 10% commission, 2% shrink', () => {
  const r = profitPerItem({ vendCents: 175, divisor: '1.0686', cardFeeBps: 600, cardFixedCents: 10,
    cashlessShareBps: 8000, commissionBps: 1000, shrinkBps: 200, costHc: 3796 });
  assert.equal(r.netHc, 16377);
  assert.equal(r.feeHc, 1640);        // 0.8 x (6% x $1.75 + $0.10) = $0.1640
  assert.equal(r.commissionHc, 1638); // 10% x $1.6377 = $0.16377 -> $0.1638
  assert.equal(r.shrinkHc, 76);       // 2% x $0.3796 = $0.0076
  assert.equal(r.profitHc, 9227);     // 1.6377 - 0.1640 - 0.1638 - 0.0076 - 0.3796
  assert.equal(r.marginBps, 5634);
});

test('defaults keep the original fixture: 100% cashless, no fixed fee, no commission, no shrink', () => {
  const r = profitPerItem({ vendCents: 175, divisor: '1.0686', cardFeeBps: 600, costHc: 3796 });
  assert.deepEqual([r.feeHc, r.commissionHc, r.shrinkHc, r.profitHc], [1050, 0, 0, 11531]);
});

test('Seminole divisor (1% surtax, to be confirmed) lowers profit', () => {
  const a = profitPerItem({ vendCents: 175, divisor: '1.0686', costHc: 3796 });
  const b = profitPerItem({ vendCents: 175, divisor: '1.0726', costHc: 3796 });
  assert.equal(b.netHc, 16315);
  assert.ok(b.profitHc < a.profitHc);
});

test('explicit half-cent rounding: ties go up (half away from zero) in every fee step', () => {
  const base = { vendCents: 175, divisor: '1.0686', cardFeeBps: 0 };
  // shrink = cost x 1%: 0.5 -> 1, 1.5 -> 2, 0.49 -> 0
  assert.equal(profitPerItem({ ...base, costHc: 50, shrinkBps: 100 }).shrinkHc, 1);
  assert.equal(profitPerItem({ ...base, costHc: 150, shrinkBps: 100 }).shrinkHc, 2);
  assert.equal(profitPerItem({ ...base, costHc: 250, shrinkBps: 100 }).shrinkHc, 3);   // banker's would give 2
  assert.equal(profitPerItem({ ...base, costHc: 49, shrinkBps: 100 }).shrinkHc, 0);
  // card fee: fixed 1 cent on 0.5% / 1.5% / 0.49% of sales = 0.5 / 1.5 / 0.49 Hc
  assert.equal(profitPerItem({ ...base, cardFixedCents: 1, cashlessShareBps: 50, costHc: 0 }).feeHc, 1);
  assert.equal(profitPerItem({ ...base, cardFixedCents: 1, cashlessShareBps: 150, costHc: 0 }).feeHc, 2);
  assert.equal(profitPerItem({ ...base, cardFixedCents: 1, cashlessShareBps: 49, costHc: 0 }).feeHc, 0);
  // net sale: 1 cent / 8 = 12.5 Hc -> 13; 3 cents / 8 = 37.5 Hc -> 38 (divisor 8 is a test value, not a Florida one)
  assert.equal(profitPerItem({ vendCents: 1, divisor: '8', cardFeeBps: 0, costHc: 0 }).netHc, 13);
  assert.equal(profitPerItem({ vendCents: 3, divisor: '8', cardFeeBps: 0, costHc: 0 }).netHc, 38);
});

test('display rounds half up to the cent, and never shows -$0.00', () => {
  assert.equal(showCents(50), '$0.01');     // $0.005
  assert.equal(showCents(49), '$0.00');
  assert.equal(showCents(150), '$0.02');
  assert.equal(showCents(250), '$0.03');    // banker's would give $0.02
  assert.equal(showCents(350), '$0.04');
  assert.equal(showCents(-50), '-$0.01');
  assert.equal(showCents(-49), '$0.00');
  assert.equal(showCents(0), '$0.00');
  assert.equal(showCents(3796), '$0.38');
  assert.equal(showHc(3796), '$0.3796');
  assert.equal(showHc(11531), '$1.1531');
});

test('bad profit input throws', () => {
  const ok = { vendCents: 175, divisor: '1.0686', costHc: 3796 };
  assert.throws(() => profitPerItem({ ...ok, vendCents: 0 }), RangeError);
  assert.throws(() => profitPerItem({ ...ok, vendCents: 1.75 }), RangeError);
  assert.throws(() => profitPerItem({ ...ok, costHc: undefined }), RangeError);
  assert.throws(() => profitPerItem({ ...ok, costHc: 37.96 }), RangeError);
  assert.throws(() => profitPerItem({ ...ok, cashlessShareBps: 10001 }), RangeError);
  assert.throws(() => profitPerItem({ ...ok, divisor: 1.0686 }), RangeError);   // a number, not a string
  assert.throws(() => profitPerItem({ ...ok, divisor: '0.9' }), RangeError);    // below 1
  assert.throws(() => profitPerItem({ ...ok, divisor: 'abc' }), RangeError);
});

test('break-even machine price', () => {
  const fees = { divisor: '1.0686', cardFeeBps: 600, costHc: 3796 };
  assert.equal(breakEvenVendCents(fees), 44);                          // 43c loses 0.30c, 44c makes 0.58c
  assert.ok(profitPerItem({ ...fees, vendCents: 43 }).profitHc < 0);
  assert.ok(profitPerItem({ ...fees, vendCents: 44 }).profitHc >= 0);
  assert.equal(breakEvenVendCents({ ...fees, targetMarginBps: 4000 }), 76); // 40% target
  assert.equal(breakEvenVendCents({ ...fees, costHc: 10_000_000_000 }), null);
});

test('highest cost per unit that still makes 40% at $1.75', () => {
  const fees = { vendCents: 175, divisor: '1.0686', cardFeeBps: 600 };
  const max = maxCostHcForMargin({ ...fees, targetMarginBps: 4000 });
  assert.equal(max, 8776);  // $0.8776: 1.6377 - 0.1050 - 0.4 x 1.6377 = 0.87762
  const at = profitPerItem({ ...fees, costHc: max }), over = profitPerItem({ ...fees, costHc: max + 1 });
  assert.ok(at.profitHc * 10000 >= 4000 * at.netHc);
  assert.ok(over.profitHc * 10000 < 4000 * over.netHc);
});

// ---------------------------------------------------------------------------
// Florida divisor table
// ---------------------------------------------------------------------------

test('divisor table lookups match Rule 12A-15.011(2)(b), food and other', () => {
  const expected = [
    [0, '1.0645', '1.0659'], [25, '1.06655', '1.0683'], [50, '1.0686', '1.0707'],
    [75, '1.0706', '1.0727'], [100, '1.0726', '1.0749'], [125, '1.07465', '1.0770'],
    [150, '1.0767', '1.0791'], [175, '1.0788', '1.0812'], [200, '1.0808', '1.0833'],
  ];
  assert.equal(Object.keys(FLORIDA_VENDING_DIVISORS).length, expected.length);
  for (const [bps, food, other] of expected) {
    assert.equal(divisorFor(bps), food, `food ${bps}`);
    assert.equal(divisorFor(bps, 'food'), food);
    assert.equal(divisorFor(bps, 'other'), other, `other ${bps}`);
  }
  // sanity: divisors rise with the rate, and "other" is above "food" in every row
  const rows = Object.entries(FLORIDA_VENDING_DIVISORS).sort((a, b) => a[0] - b[0]);
  rows.forEach(([, row], i) => {
    assert.ok(Number(row.other) > Number(row.food));
    if (i > 0) assert.ok(Number(row.food) > Number(rows[i - 1][1].food));
  });
});

test('divisor lookup refuses unknown rates and kinds', () => {
  for (const bad of [30, -25, 225, 0.5, '50x', undefined, null, 'constructor', '__proto__']) {
    assert.throws(() => divisorFor(bad), RangeError, String(bad));
  }
  assert.throws(() => divisorFor(50, 'drinks'), RangeError);
  assert.throws(() => { FLORIDA_VENDING_DIVISORS[50].food = '1'; }, TypeError);   // frozen: a setting, not a free-for-all
});

test('county settings (ASSUMPTION: Orange 1/2%, Seminole 1%, unconfirmed) feed the profit math', () => {
  assert.deepEqual({ ...DEFAULT_COUNTY_SURTAX_BPS }, { orange: 50, seminole: 100 });
  const orange = divisorFor(DEFAULT_COUNTY_SURTAX_BPS.orange), seminole = divisorFor(DEFAULT_COUNTY_SURTAX_BPS.seminole);
  assert.equal(orange, '1.0686');
  assert.equal(seminole, '1.0726');
  assert.equal(profitPerItem({ vendCents: 175, divisor: orange, costHc: 3796 }).netHc, 16377);
  assert.equal(profitPerItem({ vendCents: 175, divisor: seminole, costHc: 3796 }).netHc, 16315);
});

// ---------------------------------------------------------------------------
// Warnings (D11 plus the 12th, free_shipping_needs_order)
// ---------------------------------------------------------------------------

const NOW = new Date('2026-12-13T15:00:00Z');
const machine = { vendCents: 175, divisor: '1.0686', divisorConfirmed: true, fees: { cardFeeBps: 600 } };
// A real $1.75 machine can't show every margin band with cost <= half the price, so
// the band tests use a machine with a chosen card fee (net $1.6377, cost $0.8750 = exactly half).
const feeMachine = (cardFeeBps) => ({ ...machine, fees: { cardFeeBps } });
function good() {
  return { unitsPerPack: 50, salePriceCents: 1598, regularPriceCents: 1898, costPerUnitHc: 3196,
    costIncludesShipping: true, membershipRequired: false, source: 'owner', status: 'confirmed', checkedAt: '2026-12-12T15:00:00Z' };
}
const warn = (rec, m = machine, t = DEFAULT_THRESHOLDS) => warnings({ ...good(), ...rec }, m, t, NOW);
const codes = (rec, m, t) => warn(rec, m, t).map((x) => x.code);

test('a healthy confirmed price has no warnings', () => {
  assert.deepEqual(codes({}), []);
});

test('thresholds are the owner settings: 40% target, red under 25% (D10), 50% cost, 14 days', () => {
  assert.deepEqual({ ...DEFAULT_THRESHOLDS }, { targetMarginBps: 4000, redMarginBps: 2500, maxCogsBps: 5000, staleDays: 14 });
  assert.ok(Object.isFrozen(DEFAULT_THRESHOLDS));
});

test('each of the 12 warning codes fires on its own', () => {
  const cases = [
    ['needs_pack_count', { unitsPerPack: 0 }, machine],
    ['sale_above_regular', { salePriceCents: 1999 }, machine],
    ['unconfirmed_lead', { source: 'agent_lead', status: 'unconfirmed' }, machine],
    ['shipping_unknown', { costIncludesShipping: false }, machine],
    ['membership_required', { membershipRequired: true }, machine],
    ['divisor_unconfirmed', {}, { ...machine, divisorConfirmed: false }],
    ['stale_price', { checkedAt: '2026-11-01T15:00:00Z' }, machine],
    // $1.75 machine, net $1.6377, cost $0.8750 (exactly half, so cogs_over_half stays quiet):
    ['loss', { costPerUnitHc: 8750 }, feeMachine(6000)],                // fee $1.05  -> profit -$0.2873
    ['margin_red', { costPerUnitHc: 7500 }, feeMachine(4000)],          // fee $0.70  -> profit $0.1877, 11.5%
    ['margin_below_target', { costPerUnitHc: 7500 }, feeMachine(2000)], // fee $0.35  -> profit $0.5377, 32.8%
    ['cogs_over_half', { costPerUnitHc: 8760 }, machine],               // margin 40.1%, cost over $0.8750
    ['free_shipping_needs_order', { freeShippingOnlyInOrder: true }, machine],
  ];
  assert.equal(cases.length, 12);
  assert.equal(new Set(cases.map((c) => c[0])).size, 12);
  for (const [code, rec, m] of cases) assert.deepEqual(codes(rec, m), [code], code);
});

test('missing or bad pack count gives only needs_pack_count and no math', () => {
  for (const unitsPerPack of [0, undefined, null, -1, 1.5, NaN]) {
    assert.deepEqual(codes({ unitsPerPack, costPerUnitHc: undefined }), ['needs_pack_count'], String(unitsPerPack));
  }
});

test('margin bands switch exactly at 25.00% and 40.00% (net $10.00, cost exactly half of the price)', () => {
  // Test machine: $10.00 vend, divisor 1.0000 (net = price), cost $5.00 = half the price, so only the fee moves the margin.
  const m = (cardFeeBps, extra = {}) => ({ vendCents: 1000, divisor: '1.0000', divisorConfirmed: true, fees: { cardFeeBps, ...extra } });
  const rec = { costPerUnitHc: 50000 };
  const margin = (mm) => profitPerItem({ ...mm.fees, divisor: mm.divisor, vendCents: mm.vendCents, costHc: rec.costPerUnitHc }).marginBps;
  assert.equal(margin(m(2500)), 2500);
  assert.equal(margin(m(2501)), 2499);
  assert.equal(margin(m(1000)), 4000);
  assert.equal(margin(m(1001)), 3999);
  assert.deepEqual(codes(rec, m(2500)), ['margin_below_target']);   // 25.00% is not red
  assert.deepEqual(codes(rec, m(2501)), ['margin_red']);            // 24.99% is red
  assert.deepEqual(codes(rec, m(1000)), []);                        // 40.00% meets the target
  assert.deepEqual(codes(rec, m(1001)), ['margin_below_target']);   // 39.99% misses it
  // zero profit: not a "loss" (nothing lost), it is a 0% margin
  assert.deepEqual(codes(rec, m(5000)), ['margin_red']);
  assert.deepEqual(codes(rec, m(5001)), ['loss']);                  // one tenth of a cent under
  // compared exactly, not on the rounded display value: 24.996% shows as 25.00% but is still red
  const sneaky = m(2500, { shrinkBps: 1000 });
  const r = profitPerItem({ ...sneaky.fees, divisor: sneaky.divisor, vendCents: 1000, costHc: 45458 });
  assert.equal(r.profitHc, 24996);
  assert.equal(r.marginBps, 2500);
  assert.deepEqual(codes({ costPerUnitHc: 45458 }, sneaky), ['margin_red']);
});

test('the margin bands move with the thresholds passed in, and the text shows them', () => {
  const m = feeMachine(2000), rec = { costPerUnitHc: 7500 };      // 32.8% margin
  const custom = { ...DEFAULT_THRESHOLDS, redMarginBps: 3500, targetMarginBps: 5000 };
  assert.deepEqual(codes(rec, m, custom), ['margin_red']);
  assert.equal(warn(rec, m, custom)[0].text, 'Margin under 35%');
  assert.equal(warn(rec, m)[0].text, 'Margin under the 40% target');
  assert.equal(warn(rec, m, { ...DEFAULT_THRESHOLDS, targetMarginBps: 5000 })[0].text, 'Margin under the 50% target');
  assert.equal(warn({ costPerUnitHc: 7500 }, feeMachine(4000), { ...DEFAULT_THRESHOLDS, redMarginBps: 2550 })[0].text, 'Margin under 25.5%');
  assert.equal(warn({ costPerUnitHc: 7500 }, feeMachine(4000))[0].text, 'Margin under 25%');
  assert.equal(warn({ costPerUnitHc: 8760 })[0].text, 'Cost is more than 50% of the machine price');
  assert.equal(warn({ costPerUnitHc: 8760 }, machine, { ...DEFAULT_THRESHOLDS, maxCogsBps: 4000 }).find((x) => x.code === 'cogs_over_half').text,
    'Cost is more than 40% of the machine price');
  assert.equal(warn({ costPerUnitHc: 8750 }, feeMachine(6000))[0].text, 'Loses money at this machine price');
});

test('cost is over half the price only above 50.00% of the machine price', () => {
  assert.deepEqual(codes({ costPerUnitHc: 8750 }), []);                    // exactly half of $1.75
  assert.deepEqual(codes({ costPerUnitHc: 8751 }), ['cogs_over_half']);
});

test('price is stale only after more than 14 days (staleDays is pinned)', () => {
  assert.deepEqual(codes({ checkedAt: '2026-11-29T15:00:00Z' }), []);                 // exactly 14 days
  assert.deepEqual(codes({ checkedAt: '2026-11-29T14:59:00Z' }), ['stale_price']);    // 14 days and 1 minute
  assert.deepEqual(codes({ checkedAt: '2026-11-30T15:00:00Z' }), []);                 // 13 days
  assert.deepEqual(codes({ checkedAt: '2026-11-01T15:00:00Z' }), ['stale_price']);     // 42 days
  assert.equal(warn({ checkedAt: '2026-11-29T14:59:00Z' })[0].text, 'Price checked more than 14 days ago');
  const sevenDays = { ...DEFAULT_THRESHOLDS, staleDays: 7 };
  assert.deepEqual(codes({ checkedAt: '2026-12-05T15:00:00Z' }, machine, sevenDays), ['stale_price']);
  assert.equal(warn({ checkedAt: '2026-12-05T15:00:00Z' }, machine, sevenDays)[0].text, 'Price checked more than 7 days ago');
  // no usable check date: the age is unknown, so it is treated as stale
  assert.deepEqual(codes({ checkedAt: undefined }), ['stale_price']);
  assert.deepEqual(codes({ checkedAt: 'not a date' }), ['stale_price']);
});

// ---------------------------------------------------------------------------
// The example file checks itself
// ---------------------------------------------------------------------------

test('node money.mjs runs its self-checks and prints a PASS line', () => {
  const out = execFileSync(process.execPath, [MONEY_PATH], { encoding: 'utf8' });
  assert.match(out, /^PASS money\.mjs self-checks \(\d+ checks\)$/m);
  assert.match(out, /break-even price 44 cents; 40% margin price 76 cents/);
});
