// Server-side check of a submit_deals tool input (schema in docs/02-deal-finder-agent.md).
// Strict tools make the shape valid, but we still check meaning:
// - the URL must be https and must appear in this run's search results
// - dollars from the model become integer cents here, on the server
// - deals with no units are dropped; checked_at is set by the server
const STORES = new Set(['Sams Club', 'Costco', 'BJs', 'Walmart', 'Amazon', 'Target', 'Publix', 'Vistar', 'Other']);

const toCents = (d) => (d === null ? null : Math.round(d * 100));

export function validateDeals(input, searchResultUrls, now = new Date().toISOString()) {
  const seen = new Set(searchResultUrls.map(normalize));
  const kept = [], dropped = [];
  for (const d of input.deals ?? []) {
    const why = reject(d, seen);
    if (why) { dropped.push({ product_name: String(d.product_name ?? ''), why }); continue; }
    kept.push({
      productName: d.product_name, brand: d.brand, store: d.store, url: d.url,
      salePriceCents: toCents(d.sale_price), regularPriceCents: toCents(d.regular_price),
      unitsPerPack: d.units_per_pack, unitSize: d.unit_size, fulfillment: d.fulfillment,
      shippingCents: toCents(d.shipping_cost), membershipRequired: d.membership_required,
      membershipName: d.membership_name, dealEnds: d.deal_ends, evidence: d.evidence,
      checkedAt: now, status: 'unconfirmed' // a lead, not a price, until the owner confirms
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
  if (!Number.isInteger(d.units_per_pack) || d.units_per_pack <= 0) return 'no units';
  if (d.sale_price !== null && !(d.sale_price > 0 && d.sale_price < 10000)) return 'bad price';
  return null;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const assert = (await import('node:assert/strict')).default;
  const base = { brand: 'Example', unit_size: '1 oz', fulfillment: 'pickup', shipping_cost: null, membership_required: true, membership_name: "Sam's Club", deal_ends: '2026-12-24', evidence: 'page shows $15.98' };
  const input = { notes: '', deals: [
    { ...base, product_name: 'Variety Pack 50 ct', store: 'Sams Club', url: 'https://www.samsclub.com/example-variety-pack', sale_price: 15.98, regular_price: 18.98, units_per_pack: 50 },
    { ...base, product_name: 'Made-up link', store: 'Costco', url: 'https://www.costco.com/not-in-results', sale_price: 9.99, regular_price: null, units_per_pack: 30 },
    { ...base, product_name: 'No count', store: 'Walmart', url: 'https://www.walmart.com/ip/1', sale_price: 5, regular_price: null, units_per_pack: null },
    { ...base, product_name: 'Plain http', store: 'Target', url: 'http://www.target.com/p/2', sale_price: 5, regular_price: null, units_per_pack: 12 }
  ] };
  const results = ['https://samsclub.com/example-variety-pack/', 'https://www.walmart.com/ip/1', 'http://www.target.com/p/2'];
  const out = validateDeals(input, results, '2026-12-13T15:00:00Z');
  assert.equal(out.kept.length, 1);
  assert.equal(out.kept[0].salePriceCents, 1598);
  assert.equal(out.kept[0].status, 'unconfirmed');
  assert.deepEqual(out.dropped.map((x) => x.why), ["url not in this run's search results", 'no units', 'url not https']);
  // cost per unit from the kept deal: 1598 / 50 = 31.96 cents
  assert.equal(out.kept[0].salePriceCents / out.kept[0].unitsPerPack, 31.96);
  console.log('PASS validate-deals', JSON.stringify(out.dropped));
}
