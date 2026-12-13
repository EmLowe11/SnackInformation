// Ported from knowledge/pricing-margin-analyst/examples/money.test.mjs (34 tests; the last one is now the
// worked-example vector instead of the CLI self-check), plus dealView and rankDeals.
// Units: cents are whole cents; "Hc" is hundredths of a cent (1 Hc = $0.0001).
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  landedCostPerUnit, profitPerItem, breakEvenVendCents, maxCostHcForMargin, warnings, DEFAULT_THRESHOLDS,
  DEFAULT_CARD_FEE_BPS, packPriceCents, percentOffBps, allocateByUnits,
  FLORIDA_VENDING_DIVISORS, DEFAULT_COUNTY_SURTAX_BPS, divisorFor, showHc, showCents, showPct, showWholeCents,
  dealView, rankDeals, WORKED_EXAMPLE, type DealInput, type DealView, type MachineInput, type MoneySettings, type WarnRecord, type WarnMachine, type Thresholds,
} from '../../netlify/functions/_lib/money.ts';

const MONEY_PATH = fileURLToPath(new URL('../../netlify/functions/_lib/money.ts', import.meta.url));
/** Deliberately wrong input (the code must refuse it at run time). */
const wrong = (x: unknown) => x as never;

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
    assert.throws(() => landedCostPerUnit([{ priceCents: 100, units: wrong(units) }]), RangeError, `units ${String(units)}`);
  }
  assert.throws(() => landedCostPerUnit([]), RangeError);
  // one good line must not hide a bad one
  assert.throws(() => landedCostPerUnit([{ priceCents: 100, units: 5 }, { priceCents: 100, units: 0 }], 100), RangeError);
  assert.throws(() => landedCostPerUnit([{ priceCents: 100, units: 5 }, wrong({ priceCents: 100 })], 100), RangeError);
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
  const withFees = landedCostPerUnit(wrong([
    { priceCents: 1699, units: 48, membershipCents: 5000, membershipFeeCents: 5000, membershipFeeAnnualCents: 5000, membershipRequired: true },
    { priceCents: 949, units: 24, membershipFeeAnnualCents: 5000 },
  ]), 250, 600);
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
  assert.throws(() => profitPerItem({ ...base, cardFeeBps: wrong(null) }), RangeError);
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
  assert.throws(() => profitPerItem({ ...ok, costHc: wrong(undefined) }), RangeError);
  assert.throws(() => profitPerItem({ ...ok, costHc: 37.96 }), RangeError);
  assert.throws(() => profitPerItem({ ...ok, cashlessShareBps: 10001 }), RangeError);
  assert.throws(() => profitPerItem({ ...ok, divisor: wrong(1.0686) }), RangeError);   // a number, not a string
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
  const rows = Object.entries(FLORIDA_VENDING_DIVISORS).sort((a, b) => Number(a[0]) - Number(b[0]));
  rows.forEach(([, row], i) => {
    assert.ok(Number(row.other) > Number(row.food));
    if (i > 0) assert.ok(Number(row.food) > Number(rows[i - 1]![1].food));
  });
});

test('divisor lookup refuses unknown rates and kinds', () => {
  for (const badRate of [30, -25, 225, 0.5, '50x', undefined, null, 'constructor', '__proto__']) {
    assert.throws(() => divisorFor(badRate), RangeError, String(badRate));
  }
  assert.throws(() => divisorFor(50, wrong('drinks')), RangeError);
  assert.throws(() => { (FLORIDA_VENDING_DIVISORS[50] as { food: string }).food = '1'; }, TypeError);   // frozen: a setting, not a free-for-all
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
const machine: WarnMachine = { vendCents: 175, divisor: '1.0686', divisorConfirmed: true, fees: { cardFeeBps: 600 } };
// A real $1.75 machine can't show every margin band with cost <= half the price, so
// the band tests use a machine with a chosen card fee (net $1.6377, cost $0.8750 = exactly half).
const feeMachine = (cardFeeBps: number): WarnMachine => ({ ...machine, fees: { cardFeeBps } });
function good(): WarnRecord {
  return { unitsPerPack: 50, salePriceCents: 1598, regularPriceCents: 1898, costPerUnitHc: 3196,
    costIncludesShipping: true, membershipRequired: false, source: 'owner', status: 'confirmed', checkedAt: '2026-12-12T15:00:00Z' };
}
const warn = (rec: WarnRecord, m: WarnMachine = machine, t: Thresholds = DEFAULT_THRESHOLDS) => warnings({ ...good(), ...rec }, m, t, NOW);
const codes = (rec: WarnRecord, m?: WarnMachine, t?: Thresholds) => warn(rec, m, t).map((x) => x.code);

test('a healthy confirmed price has no warnings', () => {
  assert.deepEqual(codes({}), []);
});

test('thresholds are the owner settings: 40% target, red under 25% (D10), 50% cost, 14 days', () => {
  assert.deepEqual({ ...DEFAULT_THRESHOLDS }, { targetMarginBps: 4000, redMarginBps: 2500, maxCogsBps: 5000, staleDays: 14 });
  assert.ok(Object.isFrozen(DEFAULT_THRESHOLDS));
});

test('each of the 12 warning codes fires on its own', () => {
  const cases: Array<[string, WarnRecord, WarnMachine]> = [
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
  const m = (cardFeeBps: number, extra: Record<string, number> = {}): WarnMachine => ({ vendCents: 1000, divisor: '1.0000', divisorConfirmed: true, fees: { cardFeeBps, ...extra } });
  const rec = { costPerUnitHc: 50000 };
  const margin = (mm: WarnMachine) => profitPerItem({ ...mm.fees, divisor: mm.divisor, vendCents: mm.vendCents!, costHc: rec.costPerUnitHc }).marginBps;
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
  assert.equal(warn({ costPerUnitHc: 7500 }, feeMachine(4000))[0]!.text, 'Margin under 25%');
  assert.equal(warn({ costPerUnitHc: 8760 })[0]!.text, 'Cost is more than 50% of the machine price');
  assert.equal(warn({ costPerUnitHc: 8760 }, machine, { ...DEFAULT_THRESHOLDS, maxCogsBps: 4000 }).find((x) => x.code === 'cogs_over_half')!.text,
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
// The worked example, as the vector the e2e and API tests share (test 34 of 34)
// ---------------------------------------------------------------------------

const orange: MachineInput = { id: 'orange', county: 'orange', surtaxBps: 50, divisor: '1.0686', divisorConfirmed: true, cardFeeBps: 600 };
const settings: MoneySettings = {
  thresholds: { ...DEFAULT_THRESHOLDS },
  stores: [
    { id: 'Sams Club', label: "Sam's Club", membershipName: "Sam's Club", membershipHeld: true, membershipAnnualFeeCents: 5000, usesResaleCertificate: true },
    { id: 'Costco', label: 'Costco', membershipName: 'Costco', membershipHeld: false, membershipAnnualFeeCents: 6500, usesResaleCertificate: true },
    { id: 'Walmart', label: 'Walmart', membershipName: null, membershipHeld: false, membershipAnnualFeeCents: null, usesResaleCertificate: false },
    { id: 'Amazon', label: 'Amazon', membershipName: null, membershipHeld: false, membershipAnnualFeeCents: null, usesResaleCertificate: true },
  ],
  machines: [orange],
  defaultMachineId: 'orange',
};
const product = { id: 'p1', name: 'Chips', vendPriceCents: 175 };
const mkDeal = (over: Partial<DealInput> = {}): DealInput => ({
  id: 'd1', productId: 'p1', productName: 'Chips', store: 'Sams Club', salePriceCents: 1898, regularPriceCents: 2198, unitsPerPack: 50,
  fulfillment: 'pickup', shippingCents: 0, membershipRequired: false, source: 'owner', status: 'confirmed', checkedAt: '2026-12-12T15:00:00Z', ...over,
});
const view = (over: Partial<DealInput> = {}, prod: Parameters<typeof dealView>[1] = product, m: MachineInput = orange, s: MoneySettings = settings): DealView =>
  dealView(mkDeal(over), prod, m, s, NOW);

test('the worked example vector: cost per unit $0.3796, profit $1.1531, margin 70.4% (shared with e2e)', () => {
  const w = WORKED_EXAMPLE;
  const v = dealView(w.deal, w.product, orange, settings, NOW);
  const e = w.expected;
  assert.equal(v.packPriceCents, e.packPriceCents);
  assert.equal(v.percentOffBps, e.percentOffBps);
  assert.equal(v.costPerUnitHc, e.costPerUnitHc);
  assert.equal(v.profit?.netHc, e.netHc);
  assert.equal(v.profit?.feeHc, e.feeHc);
  assert.equal(v.profitHc, e.profitHc);
  assert.equal(v.marginBps, e.marginBps);
  assert.equal(v.breakEvenVendCents, e.breakEvenVendCents);
  assert.equal(v.targetVendCents, e.targetVendCents);
  assert.equal(showHc(v.costPerUnitHc!), e.display.costPerUnit);
  assert.equal(showHc(v.profitHc!), e.display.profit);
  assert.equal(showPct(v.marginBps!), e.display.margin);
  assert.equal(showWholeCents(v.packPriceCents!), e.display.packPrice);
  assert.equal(showPct(v.percentOffBps!), e.display.percentOff);
  assert.equal(v.membership.required, true);                 // shown on its own line, not in the cost
  // the same numbers fall out of the primitives
  assert.deepEqual(landedCostPerUnit([{ priceCents: 1898, units: 50 }]), [3796]);
  assert.equal(profitPerItem({ vendCents: 175, divisor: '1.0686', costHc: 3796 }).profitHc, 11531);
});

test('dealView: the machine decides the divisor (Seminole 1.0726 gives $1.1469, not $1.1531)', () => {
  const seminole: MachineInput = { id: 'seminole', county: 'seminole', surtaxBps: 100, divisor: '1.0726', divisorConfirmed: false, cardFeeBps: 600 };
  const v = view({}, product, seminole);
  assert.equal(v.profitHc, 11469);
  assert.equal(v.marginBps, 7030);
  assert.equal(v.machineId, 'seminole');
  assert.ok(v.warnings.some((w) => w.code === 'divisor_unconfirmed'));
  // no divisor string: it comes from the county surtax table
  assert.equal(view({}, product, { id: 'x', surtaxBps: 100, cardFeeBps: 600 }).profitHc, 11469);
  // a product that is not food uses the "other" column (1/2% = 1.0707)
  const other = view({}, { ...product, taxKind: 'other' }, { id: 'x', surtaxBps: 50, cardFeeBps: 600 });
  assert.equal(other.profit?.netHc, profitPerItem({ vendCents: 175, divisor: '1.0707', costHc: 3796 }).netHc);
  // fees default to D3 when the machine gives none; a nested fees object is read too
  assert.equal(view({}, product, { id: 'x', surtaxBps: 50 }).profit?.feeHc, 1050);
  assert.equal(view({}, product, { id: 'x', surtaxBps: 50, fees: { cardFeeBps: 0 } }).profit?.feeHc, 0);
  assert.equal(view({}, product, { id: 'x', surtaxBps: 50, cardFeeBps: 100, fees: { cardFeeBps: 0 } }).profit?.feeHc, 175);
});

test('dealView: no sale price uses the regular price and shows no percent off; no vend price means no profit', () => {
  const noSale = view({ salePriceCents: null });
  assert.equal(noSale.packPriceCents, 2198);
  assert.equal(noSale.percentOffBps, null);
  assert.equal(noSale.costPerUnitHc, 4396);
  const noRegular = view({ regularPriceCents: null });
  assert.equal(noRegular.packPriceCents, 1898);
  assert.equal(noRegular.percentOffBps, null);
  for (const vend of [null, undefined, 0]) {
    const v = view({}, { ...product, vendPriceCents: vend });
    assert.equal(v.costPerUnitHc, 3796);
    assert.equal(v.profit, null);
    assert.equal(v.profitHc, null);
    assert.equal(v.breakEvenVendCents, null);
    assert.ok(!v.warnings.some((w) => ['loss', 'margin_red', 'margin_below_target', 'cogs_over_half'].includes(w.code)));
  }
  assert.equal(view({}, null).profit, null);
});

test('dealView: missing or bad pack count, no price, or bad numbers are blocked, not thrown, not divided', () => {
  for (const unitsPerPack of [0, null, undefined, -3, 2.5]) {
    const v = view({ unitsPerPack: wrong(unitsPerPack) });
    assert.equal(v.blocked, 'needs_pack_count', String(unitsPerPack));
    assert.equal(v.costPerUnitHc, null);
    assert.equal(v.profit, null);
    assert.deepEqual(v.warnings.map((w) => w.code), ['needs_pack_count']);
  }
  const noPrice = view({ salePriceCents: null, regularPriceCents: null });
  assert.equal(noPrice.blocked, 'needs_price');
  assert.equal(noPrice.costPerUnitHc, null);
  for (const over of [{ salePriceCents: 18.98 }, { salePriceCents: -1 }, { shippingCents: 1.5 }, { couponCents: 5000 }] as Partial<DealInput>[]) {
    const v = view(over);
    assert.equal(v.blocked, 'bad_data', JSON.stringify(over));
    assert.equal(v.costPerUnitHc, null);
    assert.equal(v.profit, null);
  }
});

test('dealView: unknown shipping is left out of cost per unit and says so; known shipping is shared into it', () => {
  const unknown = view({ fulfillment: 'shipping', shippingCents: null });
  assert.equal(unknown.costIncludesShipping, false);
  assert.equal(unknown.shippingCents, null);
  assert.equal(unknown.costPerUnitHc, 3796);
  assert.ok(unknown.warnings.some((w) => w.code === 'shipping_unknown'));
  const unknownFulfillment = view({ fulfillment: 'unknown', shippingCents: null });
  assert.equal(unknownFulfillment.costIncludesShipping, false);
  const known = view({ fulfillment: 'shipping', shippingCents: 600 });          // (1898 + 600) / 50 = 49.96c
  assert.equal(known.costIncludesShipping, true);
  assert.equal(known.costPerUnitHc, 4996);
  assert.ok(!known.warnings.some((w) => w.code === 'shipping_unknown'));
  // pickup with no shipping figure is a known zero
  assert.equal(view({ fulfillment: 'pickup', shippingCents: null }).costIncludesShipping, true);
  assert.equal(view({ fulfillment: 'in_store_only', shippingCents: null }).costPerUnitHc, 3796);
});

test('dealView: free shipping shows the cost alone and inside a qualifying order', () => {
  const alone = { fulfillment: 'shipping' as const, shippingCents: 899, freeShippingThresholdCents: 5000 };
  const v = view(alone);                                   // alone (1898 + 899) / 50 = 55.94c; in an order 37.96c
  assert.equal(v.costPerUnitHc, 5594);
  assert.equal(v.costPerUnitInOrderHc, 3796);
  assert.equal(v.freeShippingOnlyInOrder, true);
  assert.ok(v.warnings.some((w) => w.code === 'free_shipping_needs_order'));
  assert.equal(v.profitInOrder?.profitHc, 11531);
  assert.ok(v.profit!.profitHc < v.profitInOrder!.profitHc);
  // a pack that reaches the threshold by itself has no "only in an order" rule
  const big = view({ ...alone, salePriceCents: 5000 });
  assert.equal(big.freeShippingOnlyInOrder, false);
  assert.ok(!big.warnings.some((w) => w.code === 'free_shipping_needs_order'));
  // the stored flag works without a threshold
  const flagged = view({ fulfillment: 'shipping', shippingCents: 600, freeShippingOnlyInOrder: true });
  assert.equal(flagged.freeShippingOnlyInOrder, true);
  assert.equal(flagged.costPerUnitHc, 4996);
  assert.equal(flagged.costPerUnitInOrderHc, 3796);
  // the store setting is a default; the deal's own threshold overrides it
  const s2: MoneySettings = { ...settings, stores: settings.stores.map((st) => (st.id === 'Amazon' ? { ...st, freeShippingThresholdCents: 3500 } : st)) };
  assert.equal(view({ store: 'Amazon', fulfillment: 'shipping', shippingCents: 599 }, product, orange, s2).freeShippingThresholdCents, 3500);
  assert.equal(view({ store: 'Amazon', fulfillment: 'shipping', shippingCents: 599, freeShippingThresholdCents: 1500 }, product, orange, s2).freeShippingOnlyInOrder, false);
  // picked up in the store: no free-shipping view at all
  assert.equal(view({ freeShippingThresholdCents: 5000 }).costPerUnitInOrderHc, null);
});

test('dealView: the membership is its own line and never changes cost per unit (D9)', () => {
  const none = view({ membershipRequired: false });
  const sams = view({ membershipRequired: true, membershipName: "Sam's Club" });
  const costco = view({ store: 'Costco', membershipRequired: true, membershipName: 'Costco' });
  assert.equal(sams.costPerUnitHc, none.costPerUnitHc);
  assert.equal(costco.costPerUnitHc, none.costPerUnitHc);
  assert.deepEqual(sams.membership, { required: true, name: "Sam's Club", annualFeeCents: 5000, held: true });
  assert.deepEqual(costco.membership, { required: true, name: 'Costco', annualFeeCents: 6500, held: false });
  assert.deepEqual(none.membership.required, false);
  assert.ok(sams.warnings.some((w) => w.code === 'membership_required'));
  // an unknown store never counts as a held membership
  assert.equal(view({ store: 'Corner Shop', membershipRequired: true }).membership.held, false);
  // store names match with case and punctuation ignored
  assert.equal(view({ store: "SAM'S CLUB" }).membership.held, true);
});

test('dealView: coupons and purchase tax count; the resale certificate zeroes tax; store run is shared by units', () => {
  assert.equal(view({ couponCents: 200 }).costPerUnitHc, 3396);                         // (1898 - 200) / 50
  assert.equal(view({ store: 'Walmart', purchaseTaxCents: 133 }).costPerUnitHc, 4062);   // (1898 + 133) / 50 = 40.62c, no certificate
  assert.equal(view({ store: 'Sams Club', purchaseTaxCents: 133 }).costPerUnitHc, 3796); // certificate used: tax ignored
  const s2: MoneySettings = { ...settings, stores: settings.stores.map((st) => (st.id === 'Sams Club' ? { ...st, pickupTripCents: 600 } : st)) };
  assert.equal(view({}, product, orange, s2).costPerUnitHc, 4996);                       // (1898 + 600) / 50
  assert.equal(view({ pickupTripCents: 100 }, product, orange, s2).costPerUnitHc, 3996); // the deal's own figure wins
  assert.equal(view({ fulfillment: 'shipping', shippingCents: 0 }, product, orange, s2).costPerUnitHc, 3796); // a shipped order has no store run
});

test('dealView: margin band and warnings follow the thresholds in settings', () => {
  assert.equal(view().profit?.band, 'ok');
  const dear = view({ salePriceCents: 4000 });                     // $0.80 per unit
  assert.equal(dear.costPerUnitHc, 8000);
  assert.equal(dear.profit?.band, 'ok');                          // net $1.6377 - fee $0.105 - cost $0.80 = $0.7327, 44.7%
  assert.equal(dear.marginBps, 4474);
  const strict: MoneySettings = { ...settings, thresholds: { ...DEFAULT_THRESHOLDS, targetMarginBps: 6000 } };
  assert.equal(view({ salePriceCents: 4000 }, product, orange, strict).profit?.band, 'below_target');
  assert.ok(view({ salePriceCents: 4000 }, product, orange, strict).warnings.some((w) => w.code === 'margin_below_target'));
  const loss = view({ salePriceCents: 9000 });                     // $1.80 per unit at a $1.75 price
  assert.equal(loss.profit?.band, 'loss');
  assert.ok(loss.warnings.some((w) => w.code === 'loss'));
  assert.ok(loss.profitHc! < 0);
});

test('dealView: leads and stale prices warn; sample and source pass through', () => {
  const lead = view({ source: 'agent_lead', status: 'unconfirmed', sample: true, checkedAt: '2026-11-01T15:00:00Z' });
  const codesOf = lead.warnings.map((w) => w.code);
  assert.ok(codesOf.includes('unconfirmed_lead') && codesOf.includes('stale_price'));
  assert.equal(lead.sample, true);
  assert.equal(lead.source, 'agent_lead');
  assert.equal(view({ source: 'agent_lead', status: 'confirmed' }).warnings.some((w) => w.code === 'unconfirmed_lead'), false);
});

test('dealView: works with the app default settings (settings.ts moneySettings), Seminole and Orange', async () => {
  const { defaultSettings, moneySettings, pickMachineId } = await import('../../netlify/functions/_lib/settings.ts');
  const { findMachine } = await import('../../netlify/functions/_lib/money.ts');
  const app = defaultSettings();
  const s = moneySettings(app);
  const w = WORKED_EXAMPLE;
  const o = dealView(w.deal, w.product, findMachine(s, 'orange'), s, NOW);
  assert.equal(o.profitHc, 11531);
  const sem = dealView(w.deal, w.product, findMachine(s, pickMachineId(app)), s, NOW);   // default machine = Seminole
  assert.equal(sem.profitHc, 11469);
  assert.equal(sem.machineId, 'seminole');
  assert.ok(sem.warnings.some((x) => x.code === 'divisor_unconfirmed'));
  assert.equal(sem.membership.held, true);                                  // D1: Sam's Club only
  // the deal's store can be the settings slug or the deal-format name
  assert.equal(dealView({ ...w.deal, store: 'sams-club' }, w.product, findMachine(s), s, NOW).membership.held, true);
  assert.equal(dealView({ ...w.deal, store: 'Costco' }, w.product, findMachine(s), s, NOW).membership.held, false);
});

test('dealView: a machine with no divisor and no county rate is blocked as bad data, never thrown', () => {
  const v = view({}, product, { id: 'x', county: 'nowhere' });
  assert.equal(v.blocked, 'bad_data');
  assert.equal(v.costPerUnitHc, null);
});

test('warnings() skips the margin checks when there is no machine price (and still checks the rest)', () => {
  const noVend: WarnMachine = { vendCents: null, divisor: '1.0686', divisorConfirmed: true };
  assert.deepEqual(warnings({ ...good(), costPerUnitHc: 99999 }, noVend, DEFAULT_THRESHOLDS, NOW).map((x) => x.code), []);
  assert.deepEqual(warnings({ ...good(), membershipRequired: true }, noVend, DEFAULT_THRESHOLDS, NOW).map((x) => x.code), ['membership_required']);
});

test('display helpers: percent with one decimal (half up), whole cents as dollars', () => {
  assert.equal(showPct(7041), '70.4%');
  assert.equal(showPct(1365), '13.7%');   // 13.65 ties up
  assert.equal(showPct(0), '0.0%');
  assert.equal(showPct(4000), '40.0%');
  assert.equal(showPct(-50), '-0.5%');
  assert.equal(showWholeCents(1598), '$15.98');
  assert.equal(showWholeCents(0), '$0.00');
  assert.equal(showWholeCents(100000), '$1,000.00');
});

// ---------------------------------------------------------------------------
// rankDeals
// ---------------------------------------------------------------------------

test('rankDeals: cheapest cost per unit first, unknown shipping after known, no cost last; input untouched', () => {
  const mk = (id: string, store: string, over: Partial<DealInput>) => view({ id, store, ...over });
  const cheapUnknown = mk('a', 'Amazon', { fulfillment: 'shipping', shippingCents: null, salePriceCents: 1000 });   // 20.00c, shipping left out
  const dearKnown = mk('b', 'Walmart', { salePriceCents: 2500 });                                                  // 50.00c
  const midKnown = mk('c', 'Sams Club', { salePriceCents: 1898 });                                                 // 37.96c
  const noCost = mk('d', 'Costco', { unitsPerPack: 0 });
  const cheapKnown = mk('e', 'Costco', { salePriceCents: 1500 });                                                  // 30.00c
  const input = [noCost, dearKnown, cheapUnknown, midKnown, cheapKnown];
  const snapshot = input.map((v) => v.id);
  const ranked = rankDeals(input);
  assert.deepEqual(ranked.map((v) => v.id), ['e', 'c', 'b', 'a', 'd']);
  assert.deepEqual(input.map((v) => v.id), snapshot);
  assert.notEqual(ranked, input);
  assert.deepEqual(rankDeals([]), []);
});

test('rankDeals: ties break by store name, then id, so the order is stable', () => {
  const a = view({ id: 'z', store: 'Walmart' }), b = view({ id: 'y', store: 'Walmart' }), c = view({ id: 'x', store: 'Amazon' });
  assert.deepEqual(rankDeals([a, b, c]).map((v) => v.id), ['x', 'y', 'z']);
  assert.deepEqual(rankDeals([c, b, a]).map((v) => v.id), ['x', 'y', 'z']);
});

// ---------------------------------------------------------------------------
// Parity with the reference copy in the knowledge folder (so the two can't drift apart)
// ---------------------------------------------------------------------------

test('money.ts gives the same numbers as knowledge/pricing-margin-analyst/examples/money.mjs', async () => {
  const ref = await import('../../knowledge/pricing-margin-analyst/examples/money.mjs');
  assert.deepEqual(JSON.parse(JSON.stringify(FLORIDA_VENDING_DIVISORS)), JSON.parse(JSON.stringify(ref.FLORIDA_VENDING_DIVISORS)));
  assert.deepEqual({ ...DEFAULT_THRESHOLDS }, { ...ref.DEFAULT_THRESHOLDS });
  assert.deepEqual({ ...DEFAULT_COUNTY_SURTAX_BPS }, { ...ref.DEFAULT_COUNTY_SURTAX_BPS });
  assert.equal(DEFAULT_CARD_FEE_BPS, ref.DEFAULT_CARD_FEE_BPS);
  let checked = 0;
  for (const units of [1, 7, 24, 48, 50, 72, 200]) {
    for (const priceCents of [0, 1, 99, 949, 1699, 1898, 99999]) {
      for (const [ship, pickup] of [[0, 0], [250, 0], [599, 600], [1, 1]] as const) {
        const line = [{ priceCents, units, couponCents: priceCents > 100 ? 100 : 0, taxCents: 7 }, { priceCents: 949, units: 24 }];
        assert.deepEqual(landedCostPerUnit(line, ship, pickup), ref.landedCostPerUnit(line, ship, pickup));
        checked += 1;
      }
    }
  }
  for (const vendCents of [1, 3, 99, 175, 225, 250, 300, 1000]) {
    for (const divisor of ['1.0645', '1.0686', '1.0726', '1.0808', '8']) {
      for (const costHc of [0, 49, 50, 3796, 8750, 100000]) {
        const fees = { cardFeeBps: 600, cardFixedCents: 10, cashlessShareBps: 8000, commissionBps: 1000, shrinkBps: 200 };
        assert.deepEqual(profitPerItem({ vendCents, divisor, costHc, ...fees }), ref.profitPerItem({ vendCents, divisor, costHc, ...fees }));
        assert.deepEqual(profitPerItem({ vendCents, divisor, costHc }), ref.profitPerItem({ vendCents, divisor, costHc }));
        checked += 2;
      }
      assert.equal(breakEvenVendCents({ divisor, costHc: 3796, targetMarginBps: 4000 }), ref.breakEvenVendCents({ divisor, costHc: 3796, targetMarginBps: 4000 }));
      assert.equal(maxCostHcForMargin({ vendCents, divisor, targetMarginBps: 4000 }), ref.maxCostHcForMargin({ vendCents, divisor, targetMarginBps: 4000 }));
    }
  }
  for (const hc of [-150, -50, -49, 0, 49, 50, 150, 250, 3796, 11531]) assert.equal(showCents(hc), ref.showCents(hc));
  assert.ok(checked > 400);
});
