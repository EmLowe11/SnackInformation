// Calls the function handler the way Netlify does: a Request and a context.
import assert from 'node:assert/strict';
import { makeHandler, config } from './netlify/functions/prices.mjs';

const mem = new Map();
const store = { get: async (k) => mem.get(k) ?? null, set: async (k, v) => { mem.set(k, v); } };
const handler = makeHandler(store);
const ctx = (params = {}) => ({ params, requestId: 'local', waitUntil: () => {} });

const post = await handler(new Request('http://localhost/api/prices', { method: 'POST', body: JSON.stringify({ priceCents: 1598 }) }), ctx());
assert.equal(post.status, 201);
const { id } = await post.json();
const get = await handler(new Request(`http://localhost/api/prices/${id}`), ctx({ id }));
assert.equal(get.status, 200);
assert.equal((await get.json()).priceCents, 1598);
assert.equal(get.headers.get('cache-control'), 'no-store');
assert.equal(get.headers.get('x-content-type-options'), 'nosniff');
assert.equal(get.headers.get('cross-origin-opener-policy'), 'same-origin');
const bad = await handler(new Request('http://localhost/api/prices', { method: 'POST', body: JSON.stringify({ priceCents: 15.98 }) }), ctx());
assert.equal(bad.status, 400);
assert.equal((await handler(new Request('http://localhost/api/prices', { method: 'DELETE' }), ctx())).status, 405);
assert.deepEqual(config.method, ['GET', 'POST']);
console.log('PASS invoke-locally');
