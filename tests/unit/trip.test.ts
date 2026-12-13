// bestTrip: which store to go to for the restock list. Whole packs, cash cost kept apart from the store run
// and from the membership (D9), unheld memberships excluded but shown. All money in integer cents.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { bestTrip, type DealInput, type MoneySettings, type RestockItem } from '../../netlify/functions/_lib/money.ts';

const settings: MoneySettings = {
  thresholds: { targetMarginBps: 4000, redMarginBps: 2500, maxCogsBps: 5000, staleDays: 14 },
  stores: [
    { id: 'Sams Club', label: "Sam's Club", membershipName: "Sam's Club", membershipHeld: true, membershipAnnualFeeCents: 5000, usesResaleCertificate: true, pickupTripCents: 500 },
    { id: 'Costco', label: 'Costco', membershipName: 'Costco', membershipHeld: false, membershipAnnualFeeCents: 6500, usesResaleCertificate: true, pickupTripCents: 700 },
    { id: 'Walmart', label: 'Walmart', membershipName: null, membershipHeld: false, membershipAnnualFeeCents: null, usesResaleCertificate: true, pickupTripCents: 300 },
    { id: 'Amazon', label: 'Amazon', membershipName: null, membershipHeld: false, membershipAnnualFeeCents: null, usesResaleCertificate: true },
  ],
};

let n = 0;
const deal = (productId: string, store: string, units: number, priceCents: number, over: Partial<DealInput> = {}): DealInput => ({
  id: `d${(n += 1)}`, productId, productName: productId, store, salePriceCents: priceCents, regularPriceCents: null, unitsPerPack: units,
  fulfillment: 'pickup', shippingCents: 0, membershipRequired: false, source: 'owner', status: 'confirmed', sample: false, ...over,
});
const sams = (p: string, u: number, c: number, o: Partial<DealInput> = {}) => deal(p, 'Sams Club', u, c, { membershipRequired: true, membershipName: "Sam's Club", ...o });
const costco = (p: string, u: number, c: number, o: Partial<DealInput> = {}) => deal(p, 'Costco', u, c, { membershipRequired: true, membershipName: 'Costco', ...o });
const amazon = (p: string, u: number, c: number, ship: number | null, o: Partial<DealInput> = {}) => deal(p, 'Amazon', u, c, { fulfillment: 'shipping', shippingCents: ship, ...o });

const list: RestockItem[] = [
  { productId: 'chips', restockQty: 100 },
  { productId: 'soda', restockQty: 24 },
  { productId: 'pretzels', restockQty: 30 },
];
const latest = (): Record<string, DealInput[]> => ({
  chips: [sams('chips', 50, 1898), costco('chips', 72, 2499), deal('chips', 'Walmart', 40, 1500), amazon('chips', 50, 1700, 599)],
  soda: [sams('soda', 24, 949), costco('soda', 36, 1099), deal('soda', 'Walmart', 24, 1050)],
  pretzels: [costco('pretzels', 20, 899), amazon('pretzels', 30, 1200, 599)],
});
const byStore = (r: ReturnType<typeof bestTrip>) => Object.fromEntries(r.stops.map((s) => [s.store, s]));

test('whole packs and exact cents per store; best = least total at equal coverage', () => {
  const r = bestTrip(list, latest(), settings);
  const s = byStore(r);
  // Sams: 2 x 1898 + 1 x 949 = 4745, store run 500, covers chips and soda (not pretzels)
  assert.equal(s['Sams Club']!.itemsCents, 4745);
  assert.equal(s['Sams Club']!.tripCents, 500);
  assert.equal(s['Sams Club']!.cashCents, 4745);
  assert.equal(s['Sams Club']!.totalCents, 5245);
  assert.equal(s['Sams Club']!.covered, 2);
  assert.deepEqual(s['Sams Club']!.missingProductIds, ['pretzels']);
  // Walmart: chips 3 packs of 40 = 4500, soda 1050, run 300
  assert.equal(s['Walmart']!.itemsCents, 5550);
  assert.equal(s['Walmart']!.totalCents, 5850);
  // Amazon: chips 2 x 1700, pretzels 1 x 1200, shipping once (the highest single-item shipping), no store run
  assert.equal(s['Amazon']!.itemsCents, 4600);
  assert.equal(s['Amazon']!.shippingCents, 599);
  assert.equal(s['Amazon']!.tripCents, 0);
  assert.equal(s['Amazon']!.totalCents, 5199);
  assert.deepEqual(r.stops.map((x) => x.store), ['Amazon', 'Sams Club', 'Walmart']);
  assert.equal(r.best?.store, 'Amazon');
  assert.equal(r.listSize, 3);
  assert.deepEqual(r.uncoveredProductIds, []);
});

test('buying whole packs: packs, units bought and leftover units are shown per line', () => {
  const walmart = byStore(bestTrip(list, latest(), settings))['Walmart']!;
  const chips = walmart.lines.find((l) => l.productId === 'chips')!;
  assert.deepEqual([chips.qtyUnits, chips.unitsPerPack, chips.packs, chips.unitsBought, chips.leftoverUnits, chips.lineCents], [100, 40, 3, 120, 20, 4500]);
  const one = bestTrip([{ productId: 'chips', restockQty: 1 }], { chips: [deal('chips', 'Walmart', 40, 1500)] }, settings).best!.lines[0]!;
  assert.deepEqual([one.packs, one.leftoverUnits, one.lineCents], [1, 39, 1500]);
  const edge = (qty: number) => bestTrip([{ productId: 'chips', restockQty: qty }], { chips: [deal('chips', 'Walmart', 50, 1000)] }, settings).best!.lines[0]!.packs;
  assert.deepEqual([edge(50), edge(51), edge(100), edge(101)], [1, 2, 2, 3]);
});

test('most list items covered beats a lower total', () => {
  const l = latest();
  l.pretzels!.push(deal('pretzels', 'Walmart', 30, 1100));
  const r = bestTrip(list, l, settings);
  const w = byStore(r)['Walmart']!;
  assert.equal(w.covered, 3);
  assert.equal(w.totalCents, 4500 + 1050 + 1100 + 300);   // 6950, more than Amazon's 5199
  assert.equal(r.best?.store, 'Walmart');
  assert.ok(w.totalCents > byStore(r)['Amazon']!.totalCents);
});

test('a membership the owner does not hold is excluded from the ranking but shown, with its fee kept out of the total', () => {
  const r = bestTrip(list, latest(), settings);
  assert.ok(!r.stops.some((x) => x.store === 'Costco'));
  assert.equal(r.excluded.length, 1);
  const c = r.excluded[0]!;
  assert.equal(c.store, 'Costco');
  assert.equal(c.excludedReason, 'membership_not_held');
  assert.equal(c.covered, 3);                                  // it would cover everything
  assert.equal(c.itemsCents, 2 * 2499 + 1099 + 2 * 899);       // 4998 + 1099 + 1798 = 7895
  assert.equal(c.totalCents, 7895 + 700);                      // plus the store run, and nothing for the $65 fee
  assert.deepEqual(c.membership, { required: true, name: 'Costco', annualFeeCents: 6500, held: false });
  // the held membership is a separate line too, never inside the total
  assert.deepEqual(byStore(r)['Sams Club']!.membership, { required: true, name: "Sam's Club", annualFeeCents: 5000, held: true });
  // an excluded store never wins, even when it would cover more
  assert.notEqual(r.best?.store, 'Costco');
});

test('a store with a held membership is used; the same store is excluded when the membership is not held', () => {
  const notHeld: MoneySettings = { ...settings, stores: settings.stores.map((s) => (s.id === 'Sams Club' ? { ...s, membershipHeld: false } : s)) };
  const r = bestTrip(list, latest(), notHeld);
  assert.ok(!r.stops.some((x) => x.store === 'Sams Club'));
  assert.deepEqual(r.excluded.map((x) => x.store).sort(), ['Costco', 'Sams Club']);
});

test('at one store the eligible line is used when the cheapest line needs a membership that is not held', () => {
  const l: Record<string, DealInput[]> = { chips: [costco('chips', 50, 1000), deal('chips', 'Costco', 50, 1200, { membershipRequired: false })] };
  const r = bestTrip([{ productId: 'chips', restockQty: 50 }], l, settings);
  assert.equal(r.best?.store, 'Costco');
  assert.equal(r.best?.itemsCents, 1200);                       // the no-membership line
  assert.equal(r.excluded[0]?.itemsCents, 1000);                // what the membership would buy
  assert.equal(r.best?.excludedReason, null);
});

test('an unknown store that needs a membership is excluded; one that does not is usable', () => {
  const l: Record<string, DealInput[]> = { chips: [deal('chips', 'Corner Club', 50, 900, { membershipRequired: true, membershipName: 'Corner Club card' })] };
  const r = bestTrip([{ productId: 'chips', restockQty: 50 }], l, settings);
  assert.equal(r.best, null);
  assert.equal(r.excluded[0]?.membership.name, 'Corner Club card');
  assert.deepEqual(r.uncoveredProductIds, ['chips']);
  const l2: Record<string, DealInput[]> = { chips: [deal('chips', 'Corner Shop', 50, 900)] };
  assert.equal(bestTrip([{ productId: 'chips', restockQty: 50 }], l2, settings).best?.store, 'Corner Shop');
});

test('free shipping at a threshold: the order reaches it, shipping drops to 0; below it, shipping is charged', () => {
  const withThreshold: MoneySettings = { ...settings, stores: settings.stores.map((s) => (s.id === 'Amazon' ? { ...s, freeShippingThresholdCents: 4500 } : s)) };
  const a = byStore(bestTrip(list, latest(), withThreshold))['Amazon']!;
  assert.equal(a.freeShippingApplied, true);
  assert.equal(a.shippingCents, 0);
  assert.equal(a.totalCents, 4600);
  const high: MoneySettings = { ...settings, stores: settings.stores.map((s) => (s.id === 'Amazon' ? { ...s, freeShippingThresholdCents: 4601 } : s)) };
  const b = byStore(bestTrip(list, latest(), high))['Amazon']!;
  assert.equal(b.freeShippingApplied, false);
  assert.equal(b.shippingCents, 599);
  assert.equal(b.totalCents, 5199);
  // exactly at the threshold qualifies
  const exact: MoneySettings = { ...settings, stores: settings.stores.map((s) => (s.id === 'Amazon' ? { ...s, freeShippingThresholdCents: 4600 } : s)) };
  assert.equal(byStore(bestTrip(list, latest(), exact))['Amazon']!.freeShippingApplied, true);
});

test('unknown shipping is flagged, left out of the total, and ranks after a known-shipping store with the same coverage', () => {
  const l = latest();
  l.chips = l.chips!.map((d) => (d.store === 'Amazon' ? { ...d, shippingCents: null } : d));
  l.pretzels = l.pretzels!.map((d) => (d.store === 'Amazon' ? { ...d, shippingCents: null } : d));
  const r = bestTrip(list, l, settings);
  const a = byStore(r)['Amazon']!;
  assert.equal(a.shippingUnknown, true);
  assert.equal(a.shippingCents, 0);
  assert.equal(a.totalCents, 4600);                       // looks cheapest, but shipping is missing from it
  assert.deepEqual(r.stops.map((x) => x.store), ['Sams Club', 'Walmart', 'Amazon']);
  assert.equal(r.best?.store, 'Sams Club');
});

test('cash cost, store run and membership stay separate: total = items + shipping + store run', () => {
  for (const s of bestTrip(list, latest(), settings).stops) {
    assert.equal(s.cashCents, s.itemsCents + s.shippingCents, s.store);
    assert.equal(s.totalCents, s.cashCents + s.tripCents, s.store);
    assert.equal(s.itemsCents, s.lines.reduce((sum, l) => sum + l.lineCents, 0), s.store);
  }
  // the store-run cost is charged once per store, not per line
  const sams = byStore(bestTrip(list, latest(), settings))['Sams Club']!;
  assert.equal(sams.lines.length, 2);
  assert.equal(sams.tripCents, 500);
  // a deal's own run cost overrides the store's
  const l = latest();
  l.chips = l.chips!.map((d) => (d.store === 'Sams Club' ? { ...d, pickupTripCents: 900 } : d));
  assert.equal(byStore(bestTrip(list, l, settings))['Sams Club']!.tripCents, 900);
});

test('purchase tax and coupons count unless the resale certificate is used', () => {
  const l: Record<string, DealInput[]> = { chips: [deal('chips', 'Walmart', 50, 1000, { purchaseTaxCents: 70, couponCents: 100 })] };
  const taxed: MoneySettings = { ...settings, stores: settings.stores.map((s) => (s.id === 'Walmart' ? { ...s, usesResaleCertificate: false } : s)) };
  assert.equal(bestTrip([{ productId: 'chips', restockQty: 100 }], l, taxed).best!.itemsCents, 2 * (1000 - 100 + 70));
  assert.equal(bestTrip([{ productId: 'chips', restockQty: 100 }], l, settings).best!.itemsCents, 2 * (1000 - 100));   // certificate: tax 0
});

test('the cheapest line wins when a store has two prices for one product', () => {
  const l: Record<string, DealInput[]> = { chips: [deal('chips', 'Walmart', 50, 1300), deal('chips', 'Walmart', 100, 2000)] };
  const r = bestTrip([{ productId: 'chips', restockQty: 100 }], l, settings);
  assert.equal(r.best!.lines.length, 1);
  assert.equal(r.best!.itemsCents, 2000);                  // 1 pack of 100 beats 2 packs of 50 (2600)
});

test('leads and sample prices count but are counted so the screen can say so', () => {
  const l = latest();
  l.chips = l.chips!.map((d) => (d.store === 'Walmart' ? { ...d, source: 'agent_lead', status: 'unconfirmed', sample: true } : d));
  const w = byStore(bestTrip(list, l, settings))['Walmart']!;
  assert.equal(w.unconfirmedLines, 1);
  assert.equal(w.sampleLines, 1);
  assert.equal(byStore(bestTrip(list, l, settings))['Sams Club']!.unconfirmedLines, 0);
});

test('unusable prices are skipped: no units, no price, bad money', () => {
  const l: Record<string, DealInput[]> = {
    chips: [deal('chips', 'Walmart', 0, 1000), deal('chips', 'Amazon', 50, 1000, { salePriceCents: null, regularPriceCents: null }),
      deal('chips', 'Target', 50, 1000, { couponCents: 5000 }), deal('chips', 'Publix', 50, 1.5)],
  };
  const r = bestTrip([{ productId: 'chips', restockQty: 50 }], l, settings);
  assert.equal(r.best, null);
  assert.deepEqual(r.stops, []);
  assert.deepEqual(r.uncoveredProductIds, ['chips']);
});

test('an empty list, quantity 0, or no deals gives no best trip and does not throw', () => {
  const none = bestTrip([], latest(), settings);
  assert.deepEqual([none.best, none.stops, none.excluded, none.listSize, none.uncoveredProductIds], [null, [], [], 0, []]);
  const zero = bestTrip([{ productId: 'chips', restockQty: 0 }], latest(), settings);     // a favorite, not on the list
  assert.equal(zero.listSize, 0);
  assert.equal(zero.best, null);
  const missing = bestTrip([{ productId: 'ghost', restockQty: 10 }], latest(), settings);
  assert.equal(missing.best, null);
  assert.deepEqual(missing.uncoveredProductIds, ['ghost']);
});

test('bad quantities are refused', () => {
  for (const q of [-1, 1.5, NaN, Infinity]) {
    assert.throws(() => bestTrip([{ productId: 'chips', restockQty: q }], latest(), settings), RangeError, String(q));
  }
  assert.throws(() => bestTrip([{ productId: 'chips' }], latest(), settings), RangeError);
  assert.throws(() => bestTrip([{ productId: '', restockQty: 5 }], latest(), settings), RangeError);
});

test('qty is an alias for restockQty; the same product listed twice adds up', () => {
  const a = bestTrip([{ productId: 'chips', qty: 100 }], latest(), settings);
  const b = bestTrip([{ productId: 'chips', restockQty: 60 }, { productId: 'chips', restockQty: 40 }], latest(), settings);
  assert.deepEqual(a.stops.map((s) => [s.store, s.totalCents]), b.stops.map((s) => [s.store, s.totalCents]));
  assert.equal(b.listSize, 1);
});

test('store names match with case and punctuation ignored, and one store is one stop', () => {
  const l: Record<string, DealInput[]> = {
    chips: [deal('chips', "WALMART", 50, 1000)], soda: [deal('soda', 'Walmart', 24, 500)],
  };
  const r = bestTrip([{ productId: 'chips', restockQty: 50 }, { productId: 'soda', restockQty: 24 }], l, settings);
  assert.equal(r.stops.length, 1);
  assert.equal(r.best!.covered, 2);
  assert.equal(r.best!.tripCents, 300);                        // Walmart's store run, once
});

test('ties on coverage and total go to the store name, so the answer is stable', () => {
  const l: Record<string, DealInput[]> = { chips: [deal('chips', 'Walmart', 50, 1000, { pickupTripCents: 0 }), deal('chips', 'Amazon', 50, 1000, { pickupTripCents: 0, fulfillment: 'pickup' })] };
  const r1 = bestTrip([{ productId: 'chips', restockQty: 50 }], l, settings);
  const r2 = bestTrip([{ productId: 'chips', restockQty: 50 }], { chips: [...l.chips!].reverse() }, settings);
  assert.deepEqual(r1.stops.map((s) => s.store), ['Amazon', 'Walmart']);
  assert.deepEqual(r2.stops.map((s) => s.store), ['Amazon', 'Walmart']);
});

test('the inputs are not changed', () => {
  const l = latest();
  const before = JSON.stringify([list, l, settings]);
  bestTrip(list, l, settings);
  assert.equal(JSON.stringify([list, l, settings]), before);
});
