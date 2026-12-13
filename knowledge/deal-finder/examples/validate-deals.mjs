// Server-side check of a submit_deals tool input (schema in docs/02-deal-finder-agent.md).
// One deal format (owner approved A15, 2026-12-13):
// - the model reports integer cents (or null); the server checks them
// - fulfillment may be "unknown"; then shipping is unknown and cost per unit says so
// - the server adds source, status, checkedAt and costPerUnitHc (1/100 cent, i.e. $0.0001)
// - the URL must be https and must appear in this run's search results
// - deals with no units are dropped; a membership fee is never in cost per unit (D9)
const STORES = new Set(['Sams Club', 'Costco', 'BJs', 'Walmart', 'Amazon', 'Target', 'Publix', 'Vistar', 'Other']);
const FULFILLMENT = new Set(['pickup', 'shipping', 'delivery', 'in_store_only', 'unknown']);
const MAX_CENTS = 1_000_000; // $10,000: anything above is a parsing mistake

/** Round half up for positive a/b (same rule as money.mjs). */
const roundDiv = (a, b) => Math.floor((2 * a + b) / (2 * b));
const okCents = (c) => c === null || (Number.isInteger(c) && c > 0 && c < MAX_CENTS);

export function validateDeals(input, searchResultUrls, now = new Date().toISOString()) {
  const seen = new Set(searchResultUrls.map(normalize));
  const kept = [], dropped = [];
  for (const d of input.deals ?? []) {
    const why = reject(d, seen);
    if (why) { dropped.push({ product_name: String(d.product_name ?? ''), why }); continue; }
    const packCents = d.sale_price_cents ?? d.regular_price_cents;
    const shippingCents = ['pickup', 'in_store_only'].includes(d.fulfillment) ? 0
      : d.fulfillment === 'unknown' ? null : d.shipping_cost_cents;
    const costIncludesShipping = shippingCents !== null;
    kept.push({
      productName: d.product_name, brand: d.brand, store: d.store, url: d.url,
      salePriceCents: d.sale_price_cents, regularPriceCents: d.regular_price_cents,
      unitsPerPack: d.units_per_pack, unitSize: d.unit_size, fulfillment: d.fulfillment,
      shippingCents, membershipRequired: d.membership_required, membershipName: d.membership_name,
      // hundredths of a cent per unit; shipping for this pack alone, split by units (D8)
      costPerUnitHc: roundDiv((packCents + (shippingCents ?? 0)) * 100, d.units_per_pack),
      costIncludesShipping,
      dealEnds: d.deal_ends, evidence: d.evidence,
      source: 'agent_lead', status: 'unconfirmed', // a lead, not a price, until the owner confirms
      checkedAt: now,
    });
  }
  return { kept, dropped };
}

function normalize(u) { try { const x = new URL(u); return x.host.replace(/^www\./, '') + x.pathname.replace(/\/$/, ''); } catch { return ''; } }

function reject(d, seen) {
  let url; try { url = new URL(d.url); } catch { return 'bad url'; }
  if (url.protocol !== 'https:') return 'url not https';
  if (!seen.has(normalize(d.url))) return 'url not in this run\'s search results';
  if (!STORES.has(d.store)) return 'unknown store';
  if (!FULFILLMENT.has(d.fulfillment)) return 'unknown fulfillment value';
  if (!Number.isInteger(d.units_per_pack) || d.units_per_pack <= 0) return 'no units';
  if (!okCents(d.sale_price_cents) || !okCents(d.regular_price_cents)) return 'bad price';
  if (d.sale_price_cents === null && d.regular_price_cents === null) return 'no price';
  if (d.shipping_cost_cents !== null && !(Number.isInteger(d.shipping_cost_cents) && d.shipping_cost_cents >= 0 && d.shipping_cost_cents < MAX_CENTS)) return 'bad shipping';
  // shipping or delivery with no shipping price is kept: costIncludesShipping is false
  return null;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const assert = (await import('node:assert/strict')).default;
  const base = { brand: 'Example', unit_size: '1 oz', fulfillment: 'pickup', shipping_cost_cents: null, membership_required: true, membership_name: "Sam's Club", deal_ends: '2026-12-24', evidence: 'page shows $15.98' };
  const input = { notes: '', deals: [
    { ...base, product_name: 'Variety Pack 50 ct', store: 'Sams Club', url: 'https://www.samsclub.com/example-variety-pack', sale_price_cents: 1598, regular_price_cents: 1898, units_per_pack: 50 },
    { ...base, product_name: 'Made-up link', store: 'Costco', url: 'https://www.costco.com/not-in-results', sale_price_cents: 999, regular_price_cents: null, units_per_pack: 30 },
    { ...base, product_name: 'No count', store: 'Walmart', url: 'https://www.walmart.com/ip/1', sale_price_cents: 500, regular_price_cents: null, units_per_pack: null },
    { ...base, product_name: 'Plain http', store: 'Target', url: 'http://www.target.com/p/2', sale_price_cents: 500, regular_price_cents: null, units_per_pack: 12 },
    { ...base, product_name: 'Dollars not cents', store: 'Walmart', url: 'https://www.walmart.com/ip/3', sale_price_cents: 15.98, regular_price_cents: null, units_per_pack: 50 },
    { ...base, product_name: 'Water 24 ct shipped', store: 'Walmart', url: 'https://www.walmart.com/ip/4', fulfillment: 'shipping', shipping_cost_cents: 599, membership_required: false, membership_name: '', sale_price_cents: 499, regular_price_cents: 549, units_per_pack: 24 },
    { ...base, product_name: 'Chips 40 ct, fulfillment unclear', store: 'Other', url: 'https://example-store.com/chips-40', fulfillment: 'unknown', shipping_cost_cents: null, membership_required: false, membership_name: '', sale_price_cents: 1299, regular_price_cents: null, units_per_pack: 40 },
  ] };
  const results = ['https://samsclub.com/example-variety-pack/', 'https://www.walmart.com/ip/1', 'http://www.target.com/p/2',
    'https://www.walmart.com/ip/3', 'https://www.walmart.com/ip/4', 'https://example-store.com/chips-40'];
  const out = validateDeals(input, results, '2026-12-13T15:00:00Z');
  assert.deepEqual(out.dropped.map((x) => x.why), ["url not in this run's search results", 'no units', 'url not https', 'bad price']);
  assert.equal(out.kept.length, 3);
  const [club, water, chips] = out.kept;
  // pickup: 1598c / 50 = 31.96c = 3196 hundredths of a cent; membership fee NOT included (D9)
  assert.deepEqual([club.salePriceCents, club.shippingCents, club.costPerUnitHc, club.costIncludesShipping], [1598, 0, 3196, true]);
  assert.equal(club.source, 'agent_lead'); assert.equal(club.status, 'unconfirmed'); assert.equal(club.checkedAt, '2026-12-13T15:00:00Z');
  // shipped: (499c + 599c) / 24 = 45.75c = 4575
  assert.deepEqual([water.shippingCents, water.costPerUnitHc], [599, 4575]);
  // unknown fulfillment: shipping unknown, cost per unit is the pack price only and says so
  assert.deepEqual([chips.fulfillment, chips.shippingCents, chips.costPerUnitHc, chips.costIncludesShipping], ['unknown', null, 3248, false]);
  console.log('PASS validate-deals: kept', out.kept.length, 'dropped', JSON.stringify(out.dropped.map((d) => d.why)));
}
