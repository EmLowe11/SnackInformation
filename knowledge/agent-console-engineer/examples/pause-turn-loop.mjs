// Call Claude, continue on pause_turn, and stop safely on every other stop reason.
// `create` is injected (in the app it is client.messages.create from @anthropic-ai/sdk).
export async function runTurn({ create, request, maxContinues = 3 }) {
  const messages = [...request.messages];
  for (let i = 0; i <= maxContinues; i++) {
    const res = await create({ ...request, messages });
    switch (res.stop_reason) {
      case 'pause_turn':
        // send the assistant content back unchanged, same tools, no new user message
        messages.push({ role: 'assistant', content: res.content });
        continue;
      case 'end_turn':
      case 'stop_sequence':
      case 'tool_use':
        return { ok: true, res, messages };
      case 'refusal':
        return { ok: false, reason: 'refusal', details: res.stop_details ?? null };
      case 'max_tokens':
      case 'model_context_window_exceeded':
        return { ok: false, reason: 'truncated' }; // never store a cut-off tool input
      default:
        return { ok: false, reason: `unknown stop_reason ${res.stop_reason}` };
    }
  }
  return { ok: false, reason: 'still paused after retries' };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const assert = (await import('node:assert/strict')).default;
  const seen = [];
  const replies = [
    { stop_reason: 'pause_turn', content: [{ type: 'server_tool_use', id: 's1', name: 'web_search', input: { query: 'q' } }] },
    { stop_reason: 'end_turn', content: [{ type: 'text', text: 'done' }] }
  ];
  const create = async (req) => { seen.push(structuredClone(req.messages)); return replies.shift(); };
  const out = await runTurn({ create, request: { model: 'from-env', max_tokens: 1024, tools: [], messages: [{ role: 'user', content: 'find deals' }] } });
  assert.equal(out.ok, true);
  assert.equal(seen.length, 2);
  assert.equal(seen[1].length, 2);                 // user + assistant, no new user message
  assert.equal(seen[1][1].role, 'assistant');
  assert.deepEqual(seen[1][1].content, [{ type: 'server_tool_use', id: 's1', name: 'web_search', input: { query: 'q' } }]);
  const r = await runTurn({ create: async () => ({ stop_reason: 'refusal', stop_details: { category: 'example' }, content: [] }), request: { messages: [] } });
  assert.deepEqual(r, { ok: false, reason: 'refusal', details: { category: 'example' } });
  const t = await runTurn({ create: async () => ({ stop_reason: 'max_tokens', content: [] }), request: { messages: [] } });
  assert.equal(t.reason, 'truncated');
  const p = await runTurn({ create: async () => ({ stop_reason: 'pause_turn', content: [] }), request: { messages: [] }, maxContinues: 2 });
  assert.equal(p.reason, 'still paused after retries');
  console.log('PASS pause-turn-loop');
}
