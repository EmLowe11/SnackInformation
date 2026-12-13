// 1) Build a Messages API request that uses the web search tool for deals.
// 2) Turn a response into leads: every lead keeps its source URL and the
//    time checked, and is "unconfirmed" until the owner confirms it.
// Runs offline against a hand-made fixture in the documented response shape.

export function buildDealSearchRequest({ item, model = process.env.CLAUDE_MODEL, maxUses = 5 }) {
  if (!model) throw new Error('set CLAUDE_MODEL');
  return {
    model,
    max_tokens: 2048,
    tools: [{
      type: 'web_search_20260318',
      name: 'web_search',
      allowed_callers: ['direct'],          // no dynamic filtering; one billable call per search
      max_uses: maxUses,                    // failed searches count too
      user_location: { type: 'approximate', city: 'Sanford', region: 'Florida', country: 'US', timezone: 'America/New_York' },
      blocked_domains: ['pinterest.com']    // allowed_domains OR blocked_domains, never both
    }],
    messages: [{ role: 'user', content: `Find current deals on ${item} near Sanford, FL. Give price, pack size, store and a link for each.` }]
  };
}

export function leadsFromResponse(msg, checkedAt = new Date().toISOString()) {
  const errors = [];
  const leads = [];
  for (const block of msg.content) {
    if (block.type === 'web_search_tool_result' && !Array.isArray(block.content)) {
      // errors arrive with HTTP 200 inside the result block
      if (block.content?.type === 'web_search_tool_result_error') errors.push(block.content.error_code);
    }
    if (block.type === 'text' && Array.isArray(block.citations)) {
      for (const c of block.citations) {
        if (c.type !== 'web_search_result_location') continue;
        leads.push({ claim: block.text, url: c.url, title: c.title, quote: c.cited_text, checkedAt, status: 'unconfirmed' });
      }
    }
  }
  const searches = msg.usage?.server_tool_use?.web_search_requests ?? 0;
  return { leads, errors, searches, costCents: searches * 1 }; // $10 per 1,000 searches = 1 cent each (plus tokens)
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const assert = (await import('node:assert/strict')).default;
  const { readFile } = await import('node:fs/promises');
  const req = buildDealSearchRequest({ item: 'snack variety packs', model: 'model-id-from-env' });
  assert.equal(req.tools[0].allowed_callers[0], 'direct');
  assert.ok(!('allowed_domains' in req.tools[0] && 'blocked_domains' in req.tools[0]), 'never both domain lists');
  const msg = JSON.parse(await readFile(new URL('./fixtures/web-search-response.json', import.meta.url), 'utf8'));
  const out = leadsFromResponse(msg, '2026-12-13T15:00:00Z');
  assert.equal(out.leads.length, 1);
  assert.equal(out.leads[0].status, 'unconfirmed');
  assert.equal(out.leads[0].url, 'https://www.samsclub.com/example-variety-pack');
  assert.equal(out.costCents, 1);
  const errMsg = { content: [{ type: 'web_search_tool_result', tool_use_id: 'x', content: { type: 'web_search_tool_result_error', error_code: 'max_uses_exceeded' } }], usage: {} };
  assert.deepEqual(leadsFromResponse(errMsg).errors, ['max_uses_exceeded']);
  console.log('PASS web-search-leads', JSON.stringify(out.leads[0]));
}
