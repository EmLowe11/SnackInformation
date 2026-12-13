// Seeds a LOCAL dev server with sample products, prices and favorites through the real API,
// logged in as the Supabase mock's owner. Refuses any non-loopback target (never production).
//   node scripts/seed-dev.mjs [--port-base N]
// Prices come from Penny's SAMPLE leads (tests/fixtures/sample-deals.json). They were not
// re-checked, so every seeded product name ends in "(sample)". The API never writes the
// `sample` flag itself, so the name is the label here.
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const baseArg = args.indexOf('--port-base');
const port = baseArg >= 0 ? Number(args[baseArg + 1]) : 8888;
const APP = process.env.SEED_APP_URL || `http://localhost:${port}`;
const host = new URL(APP).hostname;
if (!['localhost', '127.0.0.1', '::1'].includes(host) || process.env.CONTEXT === 'production') {
  console.error('seed-dev: refusing to seed anything but a local dev server');
  process.exit(1);
}
const { SEED_USERS } = await import(join(ROOT, 'tests', 'mocks', 'supabase-mock.mjs'));

function totp(secret, at = Date.now()) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0, value = 0; const out = [];
  for (const ch of secret.replace(/[\s=]/g, '').toUpperCase()) { value = (value << 5) | A.indexOf(ch); bits += 5; if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; } }
  const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(Math.floor(at / 30000)));
  const h = createHmac('sha1', Buffer.from(out)).update(c).digest();
  const o = h[h.length - 1] & 15;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1e6)).padStart(6, '0');
}

const jar = new Map();
async function call(path, method = 'GET', body) {
  const headers = { Accept: 'application/json', Origin: APP };
  if (jar.size) headers.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(APP + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
  for (const sc of r.headers.getSetCookie?.() ?? []) {
    const [pair] = sc.split(';'); const i = pair.indexOf('=');
    const k = pair.slice(0, i); const v = pair.slice(i + 1);
    if (v === '' || /max-age=0/i.test(sc)) jar.delete(k); else jar.set(k, v);
  }
  let data = null; try { data = await r.json(); } catch { /* empty */ }
  if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(data)}`);
  return data;
}

// Products: [name, size, category, machine price (cents), fixture indexes with a price]
const PRODUCTS = [
  ['Doritos Nacho Cheese (sample)', '1 oz to 1.75 oz', 'snack', 175, [0, 1]],
  ['Cheez-It Original (sample)', '1.5 oz', 'snack', 150, [2]],
  ['Takis Fuego (sample)', '1 oz', 'snack', 150, [3]],
  ['Slim Jim Giant (sample)', '0.97 oz', 'snack', 200, [5]],
  ['Coca-Cola Classic 12 oz (sample)', '12 fl oz', 'drink', 150, [10, 11]],
  ['Monster Energy Original (sample)', '16 fl oz', 'drink', 325, [14]],
];

async function main() {
  const { deals } = JSON.parse(readFileSync(join(ROOT, 'tests', 'fixtures', 'sample-deals.json'), 'utf8'));
  const owner = SEED_USERS.owner;
  const login = await call('/api/auth/login', 'POST', { email: owner.email, password: owner.password });
  if (login.mfa === 'required') await call('/api/auth/mfa/verify', 'POST', { code: totp(owner.totpSecret) });
  const existing = (await call('/api/products')).products;
  if (existing.some((p) => p.name.endsWith('(sample)'))) { console.log('seed-dev: sample data already there'); return; }
  let n = 0;
  for (const [name, size, category, vend, idx] of PRODUCTS) {
    const { product } = await call('/api/products', 'POST', { name, size, category, vendPriceCents: vend });
    for (const i of idx) {
      const d = deals[i];
      const body = {
        productId: product.id, store: d.store, salePriceCents: d.sale_price_cents, regularPriceCents: d.regular_price_cents,
        unitsPerPack: d.units_per_pack, unitSize: d.unit_size, fulfillment: d.store === 'Sams Club' || d.store === 'BJs' ? 'pickup' : 'shipping',
        shippingCents: d.store === 'Sams Club' || d.store === 'BJs' ? 0 : null, membershipRequired: d.membership_required === true, source: 'owner',
        note: 'Sample from an agent lead; not checked',
      };
      if (typeof d.url === 'string' && d.url.startsWith('https://')) body.url = d.url;
      await call('/api/prices', 'POST', body);
      n++;
    }
    await call(`/api/favorites/${product.id}`, 'PUT', { restockQty: category === 'drink' ? 2 : 1 });
  }
  console.log(`seed-dev: ${PRODUCTS.length} sample products, ${n} prices, ${PRODUCTS.length} favorites at ${APP}`);
}
main().catch((e) => { console.error('seed-dev:', e.message); process.exit(1); });
