// Public browsing (PUBLIC_BROWSE): env strictness, allow-list mappers, ranking.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { publicBrowseEnabled, publicProduct, publicDeal, publicCost, rankPublic } from '../../netlify/functions/_lib/browse.ts';
import type { Deal, Product } from '../../netlify/functions/_lib/types.ts';

const env = (v: string | undefined) => publicBrowseEnabled((n) => (n === 'PUBLIC_BROWSE' ? v : undefined));

test('only the exact string "true" turns public browsing on', () => {
  assert.equal(env('true'), true);
  for (const v of ['TRUE', 'True', ' true', 'true ', '1', 'yes', 'on', 'false', '', 'truee', undefined]) {
    assert.equal(env(v), false, JSON.stringify(v));
  }
});

const SECRET_KEYS = ['vendPriceCents', 'targetCostHc', 'evidence', 'enteredBy', 'confirmedBy', 'jobId', 'couponCents', 'purchaseTaxCents', 'source', 'upc', 'taxKind', 'profit', 'profitHc', 'marginBps', 'pageAge', 'confirmedAt'];
const hasNone = (o: object) => {
  const text = JSON.stringify(o);
  for (const k of SECRET_KEYS) assert.ok(!(k in o) && !text.includes(`"${k}"`), `leaked ${k}`);
};

const product = (over: Partial<Product> = {}): Product => ({
  id: 'p1', name: 'Chips', brand: 'B', upc: '012345678905', size: '1 oz', category: 'snack', taxKind: 'food',
  vendPriceCents: 175, targetCostHc: 3000, imageUrl: 'https://images.openfoodfacts.org/x.jpg', fromOpenFoodFacts: true,
  createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', sample: false, ...over,
});

const deal = (over: Partial<Deal> = {}): Deal => ({
  id: 'd1', productId: 'p1', productName: 'Chips', brand: 'B', store: 'Sams Club', url: 'https://www.samsclub.com/x', unitSize: '1 oz',
  dealEnds: null, evidence: 'owner note: secret supplier', salePriceCents: 1898, regularPriceCents: 2198, unitsPerPack: 50,
  fulfillment: 'pickup', shippingCents: 0, membershipRequired: true, membershipName: "Sam's Club", freeShippingOnlyInOrder: false,
  couponCents: 100, purchaseTaxCents: 50, costPerUnitHc: 3796, costIncludesShipping: true, source: 'owner', status: 'confirmed',
  checkedAt: '2026-12-01T00:00:00Z', pageAge: null, confirmedAt: '2026-12-01T00:00:00Z', confirmedBy: 'u-1', jobId: 'job-1',
  enteredBy: 'u-1', sample: false, ...over,
} as Deal);

test('publicProduct drops every owner-only field', () => {
  const out = publicProduct(product());
  hasNone(out);
  assert.deepEqual(Object.keys(out).sort(), ['brand', 'category', 'id', 'imageUrl', 'name', 'sample', 'size']);
});

test('publicProduct keeps only Open Food Facts images', () => {
  assert.equal(publicProduct(product({ imageUrl: 'https://evil.example/x.png' })).imageUrl, null);
  assert.equal(publicProduct(product({ imageUrl: 'http://images.openfoodfacts.org/x.png' })).imageUrl, null);
  assert.equal(publicProduct(product({ imageUrl: null })).imageUrl, null);
});

test('publicDeal never contains owner-only fields, even with a hostile extra field', () => {
  const hostile = { ...deal(), vendPriceCents: 175, profitHc: 11531, marginBps: 7040, extra: 'x' } as unknown as Deal;
  const out = publicDeal(hostile)!;
  assert.ok(out);
  hasNone(out);
  assert.ok(!('extra' in out));
  assert.equal(out.costPerUnitHc, 3796);
  assert.equal(out.url, 'https://www.samsclub.com/x');
});

test('unconfirmed deals (agent leads) are not public', () => {
  assert.equal(publicDeal(deal({ status: 'agent_lead' as Deal['status'] })), null);
  assert.equal(publicDeal(deal({ status: 'pending' as Deal['status'] })), null);
});

test('a stored cost per unit is not needed: price and units are enough', () => {
  const out = publicDeal(deal({ costPerUnitHc: null as unknown as number }))!;
  assert.ok(out);
  assert.equal(out.costPerUnitHc, 3796);
});

test('no price, or bad units, is not public', () => {
  assert.equal(publicDeal(deal({ salePriceCents: null, regularPriceCents: null })), null);
  assert.equal(publicDeal(deal({ unitsPerPack: 0 })), null);
  assert.equal(publicDeal(deal({ unitsPerPack: 0.5 })), null);
  assert.equal(publicDeal(deal({ unitsPerPack: null as unknown as number })), null);
  assert.equal(publicCost({ salePriceCents: 100, regularPriceCents: null, unitsPerPack: -1, fulfillment: 'pickup', shippingCents: 0 }), null);
});

test('public cost ignores the owner coupon, purchase tax and the stored cost (cannot be worked back out)', () => {
  const plain = publicDeal(deal({ couponCents: null, purchaseTaxCents: null, costPerUnitHc: 3796 }))!;
  const owner = publicDeal(deal({ couponCents: 500, purchaseTaxCents: 120, costPerUnitHc: 2501 }))!;
  assert.equal(owner.costPerUnitHc, plain.costPerUnitHc);
  assert.equal(owner.costPerUnitHc, 3796); // $18.98 / 50
  assert.deepEqual(owner, plain);
});

test('publicCost: pack = sale ?? regular; pickup and in-store count as shipping known', () => {
  const base = { salePriceCents: null, regularPriceCents: 2000, unitsPerPack: 40, fulfillment: 'pickup', shippingCents: null } as const;
  assert.deepEqual(publicCost(base), { costPerUnitHc: 5000, costIncludesShipping: true });
  assert.deepEqual(publicCost({ ...base, fulfillment: 'in_store_only' }), { costPerUnitHc: 5000, costIncludesShipping: true });
  assert.deepEqual(publicCost({ ...base, salePriceCents: 1000 }), { costPerUnitHc: 2500, costIncludesShipping: true });
});

test('publicCost: shipped deals add shipping when known, and say so when it is not', () => {
  const ship = { salePriceCents: 1800, regularPriceCents: null, unitsPerPack: 50, fulfillment: 'shipping' } as const;
  assert.deepEqual(publicCost({ ...ship, shippingCents: 200 }), { costPerUnitHc: 4000, costIncludesShipping: true });
  assert.deepEqual(publicCost({ ...ship, shippingCents: 0 }), { costPerUnitHc: 3600, costIncludesShipping: true });
  assert.deepEqual(publicCost({ ...ship, shippingCents: null }), { costPerUnitHc: 3600, costIncludesShipping: false });
});

test('a url that is not https becomes null', () => {
  for (const url of ['http://www.samsclub.com/x', 'javascript:alert(1)', 'data:text/html,hi', '//evil.example', 'https://a b.example', '', null]) {
    assert.equal(publicDeal(deal({ url: url as string | null }))!.url, null, String(url));
  }
});

test('negative or fractional cents become null, not a number', () => {
  const out = publicDeal(deal({ salePriceCents: -5, shippingCents: 1.5, regularPriceCents: 2198, fulfillment: 'shipping' }))!;
  assert.equal(out.salePriceCents, null);
  assert.equal(out.costIncludesShipping, false);
  assert.equal(publicDeal(deal({ salePriceCents: -5, regularPriceCents: null })), null);
  assert.equal(out.shippingCents, null);
  assert.equal(out.percentOffBps, null);
});

test('rankPublic: shipping known first, then cost per unit, then id; input not mutated', () => {
  // cost per unit now comes from price / units: pack price in cents over 100 units = Hc * 1
  const mk = (id: string, cents: number, known: boolean) =>
    publicDeal(deal({ id, salePriceCents: cents, regularPriceCents: null, unitsPerPack: 100, fulfillment: 'shipping', shippingCents: known ? 0 : null }))!;
  const input = [mk('a', 1000, false), mk('b', 5000, true), mk('c', 3000, true), mk('d', 500, false), mk('e', 3000, true)];
  const before = input.map((d) => d.id);
  const out = rankPublic(input).map((d) => d.id);
  assert.deepEqual(out, ['c', 'e', 'b', 'd', 'a']);
  assert.deepEqual(input.map((d) => d.id), before);
});
