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
