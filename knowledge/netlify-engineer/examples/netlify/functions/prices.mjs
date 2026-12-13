// GET /api/prices/:id  and  POST /api/prices  (Netlify Functions v2 style).
// Store is injected for the local test; in Netlify it would be openStore("prices", context) from _lib/blobs.ts.
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'cross-origin-opener-policy': 'same-origin' } // _headers don't apply to functions
});

export function makeHandler(store) {
  return async (req, context) => {
    if (req.method === 'GET') {
      const item = await store.get(context.params.id);
      return item ? json(item) : json({ error: 'not found' }, 404);
    }
    if (req.method === 'POST') {
      let body; try { body = await req.json(); } catch { return json({ error: 'body must be JSON' }, 400); }
      if (!Number.isInteger(body.priceCents) || body.priceCents <= 0) return json({ error: 'priceCents must be a positive integer' }, 400);
      const id = crypto.randomUUID();
      await store.set(id, { id, priceCents: body.priceCents, checkedAt: new Date().toISOString() });
      return json({ id }, 201);
    }
    return json({ error: 'method not allowed' }, 405);
  };
}

export const config = {
  path: ['/api/prices', '/api/prices/:id'],
  method: ['GET', 'POST'],
  rateLimit: { action: 'rate_limit', aggregateBy: ['ip', 'domain'], windowSize: 60, windowLimit: 30 }
};
