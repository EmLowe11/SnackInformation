import { test } from 'node:test';
import assert from 'node:assert/strict';
import { landedCostPerUnit, profitPerItem } from './money.mjs';

test('shipping is shared by units across the order', () => {
  // 1699c/48 + 250c*(48/72)/48 = 35.3958c + 3.4722c = 38.8681c -> 3887 micro
  // 949c/24  + 250c*(24/72)/24 = 39.5417c + 3.4722c = 43.0139c -> 4301 micro
  assert.deepEqual(landedCostPerUnit([{ priceCents: 1699, units: 48 }, { priceCents: 949, units: 24 }], 250), [3887, 4301]);
});

test('no shipping: cost per unit is price / units', () => {
  assert.deepEqual(landedCostPerUnit([{ priceCents: 1000, units: 40 }]), [2500]); // $0.25
});

test('profit per item, $1.75 vend, 1/2% surtax county, 6% card fee', () => {
  const r = profitPerItem({ vendCents: 175, divisor: '1.0686', cardFeeBps: 600, costMicro: 3796 });
  assert.equal(r.netMicro, 16377);   // 1.75 / 1.0686 = $1.6377
  assert.equal(r.taxMicro, 1123);    // $0.1123 tax
  assert.equal(r.feeMicro, 1050);    // 6% of $1.75 = $0.105
  assert.equal(r.profitMicro, 11531); // $1.1531
  assert.equal(r.marginBps, 7041);   // 70.41% of taxable sales
});

test('Seminole divisor (1% surtax, to be confirmed) lowers profit', () => {
  const a = profitPerItem({ vendCents: 175, divisor: '1.0686', costMicro: 3796 });
  const b = profitPerItem({ vendCents: 175, divisor: '1.0726', costMicro: 3796 });
  assert.equal(b.netMicro, 16315);
  assert.ok(b.profitMicro < a.profitMicro);
});

test('bad input throws', () => {
  assert.throws(() => landedCostPerUnit([{ priceCents: 1.5, units: 2 }]), RangeError);
  assert.throws(() => landedCostPerUnit([], 0), RangeError);
});

// --- A16 (owner approved 2026-12-13): the missing fees, break-even and warnings ---
import { breakEvenVendCents, maxCostMicroForMargin, warnings, DEFAULT_THRESHOLDS } from './money.mjs';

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

test('all fees: 6% + 10c card fee on 80% of sales, 10% commission, 2% shrink', () => {
  const r = profitPerItem({ vendCents: 175, divisor: '1.0686', cardFeeBps: 600, cardFixedCents: 10,
    cashlessShareBps: 8000, commissionBps: 1000, shrinkBps: 200, costMicro: 3796 });
  assert.equal(r.netMicro, 16377);
  assert.equal(r.feeMicro, 1640);        // 0.8 x (6% x $1.75 + $0.10) = $0.1640
  assert.equal(r.commissionMicro, 1638); // 10% x $1.6377 = $0.16377 -> $0.1638
  assert.equal(r.shrinkMicro, 76);       // 2% x $0.3796 = $0.0076
  assert.equal(r.profitMicro, 9227);     // 1.6377 - 0.1640 - 0.1638 - 0.0076 - 0.3796
  assert.equal(r.marginBps, 5634);
});

test('defaults keep the original fixture: 100% cashless, no fixed fee', () => {
  const r = profitPerItem({ vendCents: 175, divisor: '1.0686', cardFeeBps: 600, costMicro: 3796 });
  assert.deepEqual([r.feeMicro, r.commissionMicro, r.shrinkMicro, r.profitMicro], [1050, 0, 0, 11531]);
});

test('break-even machine price', () => {
  const fees = { divisor: '1.0686', cardFeeBps: 600, costMicro: 3796 };
  assert.equal(breakEvenVendCents(fees), 44);                          // 43c loses 0.30c, 44c makes 0.58c
  assert.ok(profitPerItem({ ...fees, vendCents: 43 }).profitMicro < 0);
  assert.equal(breakEvenVendCents({ ...fees, targetMarginBps: 4000 }), 76); // 40% target
  assert.equal(breakEvenVendCents({ ...fees, costMicro: 10_000_000_000 }), null);
});

test('highest cost per unit that still makes 40% at $1.75', () => {
  const fees = { vendCents: 175, divisor: '1.0686', cardFeeBps: 600 };
  const max = maxCostMicroForMargin({ ...fees, targetMarginBps: 4000 });
  assert.equal(max, 8776);  // $0.8776: 1.6377 - 0.1050 - 0.4 x 1.6377 = 0.87762
  const at = profitPerItem({ ...fees, costMicro: max }), over = profitPerItem({ ...fees, costMicro: max + 1 });
  assert.ok(at.profitMicro * 10000 >= 4000 * at.netMicro);
  assert.ok(over.profitMicro * 10000 < 4000 * over.netMicro);
});

const machine = { vendCents: 175, divisor: '1.0686', divisorConfirmed: true, fees: { cardFeeBps: 600 } };
const good = { unitsPerPack: 50, salePriceCents: 1598, regularPriceCents: 1898, costPerUnitHc: 3196,
  costIncludesShipping: true, membershipRequired: false, source: 'owner', status: 'confirmed', checkedAt: '2026-12-12T15:00:00Z' };
const codes = (rec, m = machine) => warnings({ ...good, ...rec }, m, DEFAULT_THRESHOLDS, new Date('2026-12-13T15:00:00Z')).map((x) => x.code);

test('a healthy confirmed price has no warnings', () => {
  assert.deepEqual(codes({}), []);
});

test('each warning fires on its own', () => {
  assert.deepEqual(codes({ unitsPerPack: 0 }), ['needs_pack_count']);
  assert.deepEqual(codes({ salePriceCents: 1999 }), ['sale_above_regular']);
  assert.deepEqual(codes({ source: 'agent_lead', status: 'unconfirmed' }), ['unconfirmed_lead']);
  assert.deepEqual(codes({ costIncludesShipping: false }), ['shipping_unknown']);
  assert.deepEqual(codes({ membershipRequired: true }), ['membership_required']);
  assert.deepEqual(codes({}, { ...machine, divisorConfirmed: false }), ['divisor_unconfirmed']);
  assert.deepEqual(codes({ checkedAt: '2026-11-01T15:00:00Z' }), ['stale_price']);
  assert.deepEqual(codes({ costPerUnitHc: 16000 }), ['loss', 'cogs_over_half']);
  // At $1.75 (net $1.6377, fee $0.1050): cost $1.20 -> profit $0.3327, margin 20.3%
  assert.deepEqual(codes({ costPerUnitHc: 12000 }), ['margin_red', 'cogs_over_half']);
  // cost $1.00 -> profit $0.5327, margin 32.5%
  assert.deepEqual(codes({ costPerUnitHc: 10000 }), ['margin_below_target', 'cogs_over_half']);
  // cost $0.8760 -> margin 40.1%, but cost is over half of $1.75 ($0.8750)
  assert.deepEqual(codes({ costPerUnitHc: 8760 }), ['cogs_over_half']);
  assert.deepEqual(codes({ freeShippingOnlyInOrder: true }), ['free_shipping_needs_order']);
});
