// The conditional-write rules from the Netlify Blobs docs, shown with an
// in-memory stand-in that behaves the same way (onlyIfNew / onlyIfMatch,
// returns { modified, etag }). In a function, use openStore() from _lib/blobs.ts (never getStore directly; Vera B21).
import { randomUUID } from 'node:crypto';

export function memoryStore() {
  const m = new Map();
  return {
    async setJSON(key, value, { onlyIfNew, onlyIfMatch } = {}) {
      if (!key || key.startsWith('/') || Buffer.byteLength(key) > 600) throw new Error('bad key');
      const cur = m.get(key);
      if (onlyIfNew && cur) return { modified: false };
      if (onlyIfMatch && (!cur || cur.etag !== onlyIfMatch)) return { modified: false };
      const etag = `"${randomUUID()}"`;
      m.set(key, { value: structuredClone(value), etag });
      return { modified: true, etag };
    },
    async getWithMetadata(key) { const c = m.get(key); return c ? { data: structuredClone(c.value), etag: c.etag } : null; },
    async list({ prefix = '' } = {}) { return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key })) }; }
  };
}

// Increment today's spend safely, even with two functions running at once.
export async function addSpend(store, day, cents, tries = 5) {
  const key = `day/${day}`;
  for (let i = 0; i < tries; i++) {
    const cur = await store.getWithMetadata(key);
    if (!cur) {
      const r = await store.setJSON(key, { cents }, { onlyIfNew: true });
      if (r.modified) return cents;
      continue; // someone created it first; read again
    }
    const next = cur.data.cents + cents;
    const r = await store.setJSON(key, { cents: next }, { onlyIfMatch: cur.etag });
    if (r.modified) return next;
  }
  throw new Error('too much contention');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const assert = (await import('node:assert/strict')).default;
  const budget = memoryStore();
  await Promise.all(Array.from({ length: 10 }, () => addSpend(budget, '2026-12-13', 7, 20)));
  assert.equal((await budget.getWithMetadata('day/2026-12-13')).data.cents, 70); // no lost updates
  const history = memoryStore();
  const k = 'obs/p1/2026-12-13T15:00:00Z-a1b2c3';
  assert.equal((await history.setJSON(k, { priceCents: 1598 }, { onlyIfNew: true })).modified, true);
  assert.equal((await history.setJSON(k, { priceCents: 1 }, { onlyIfNew: true })).modified, false); // append-only
  await history.setJSON('obs/p1/2026-12-01T15:00:00Z-zzzzzz', { priceCents: 1698 }, { onlyIfNew: true });
  await history.setJSON('obs/p2/2026-12-02T15:00:00Z-yyyyyy', { priceCents: 999 }, { onlyIfNew: true });
  const keys = (await history.list({ prefix: 'obs/p1/' })).blobs.map((b) => b.key);
  assert.deepEqual(keys, ['obs/p1/2026-12-01T15:00:00Z-zzzzzz', k]); // time order
  console.log('PASS conditional-writes');
}
