// Look up a product by barcode with Open Food Facts v3, with a custom
// User-Agent and exponential backoff on 503/429. Fetch is injected so the
// example runs offline against a recorded fixture.
// Fixture note: the JSON fixture is a hand-made sample in the v3 shape,
// not a recorded live response.

const BASE = 'https://world.openfoodfacts.org/api/v3/product/';

export async function lookupBarcode(barcode, { fetchImpl = fetch, contact = process.env.OFF_CONTACT ?? 'contact-unset', maxTries = 4, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  if (!/^\d{8,14}$/.test(barcode)) throw new RangeError('barcode must be 8-14 digits');
  const url = BASE + barcode + '?fields=code,product_name,brands,quantity,image_front_url';
  for (let attempt = 0; attempt < maxTries; attempt++) {
    const res = await fetchImpl(url, { headers: { 'User-Agent': `SnackDealFinder/0.1 (${contact})` } });
    if (res.status === 503 || res.status === 429) {
      await sleep(500 * 2 ** attempt); // 0.5s, 1s, 2s, 4s
      continue;
    }
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`OFF error ${res.status}`);
    const body = await res.json();
    if (!String(body.status).startsWith('success') || !body.product) return null; // success or success_with_warnings
    const p = body.product;
    return { barcode: p.code, name: p.product_name ?? '', brand: p.brands ?? '', size: p.quantity ?? '', imageUrl: p.image_front_url ?? null, source: 'Open Food Facts (ODbL)' };
  }
  throw new Error('OFF busy after retries');
}

// --- self-test with a fake fetch: two 503s, then success ---
if (import.meta.url === `file://${process.argv[1]}`) {
  const { readFile } = await import('node:fs/promises');
  const assert = (await import('node:assert/strict')).default;
  const fixture = await readFile(new URL('./fixtures/off-product-v3.json', import.meta.url), 'utf8');
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, ua: init.headers['User-Agent'] });
    if (calls.length <= 2) return new Response('busy', { status: 503 });
    return new Response(fixture, { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const waits = [];
  const p = await lookupBarcode('0028400090858', { fetchImpl: fakeFetch, contact: 'ops@example.com', sleep: async (ms) => { waits.push(ms); } });
  assert.ok(calls.length === 3, 'three calls');
  assert.ok(waits.join() === '500,1000', 'backoff 500,1000');
  assert.ok(calls[0].ua === 'SnackDealFinder/0.1 (ops@example.com)', 'user agent');
  assert.ok(p.name === 'Example Cheese Crackers' && p.size === '1 oz', 'parsed');
  let threw = false; try { await lookupBarcode('abc', { fetchImpl: fakeFetch }); } catch { threw = true; }
  assert.ok(threw, 'rejects bad barcode');
  console.log('PASS off-lookup', JSON.stringify(p));
}
