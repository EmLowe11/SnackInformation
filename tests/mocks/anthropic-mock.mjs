// Local mock of the Claude Messages API for tests and `npm run dev` (docs/10 §1). Owner: Otto.
// No live API calls anywhere in tests or dev. Reachable only through the dev-only
// loopback override DEV_UPSTREAM_ANTHROPIC_URL (_lib/upstream.ts).
//
// POST /v1/messages replays a fixture from tests/fixtures/anthropic/<name>.json:
//   { "responses": [ step, step, ... ] }
// A step is one of:
//   - a Message (type "message"; id, model and usage are filled in if missing)
//   - { "httpError": { "status": 529, "type": "overloaded_error" } }
//   - { "streamError": { "type": "overloaded_error" }, "partialText": "Hel" }  (HTTP 200, then an SSE error event)
// Which fixture: the newest user text containing [[fixture:<name>]] (anywhere in the
// conversation, newest wins); else deal-default.json when the request has a
// submit_deals tool and that file exists; else console-default.json.
// Which step: the number of assistant messages after the last user TEXT message
// (pause_turn and tool_result continues advance through the list; the last step repeats).
// Streaming requests get real SSE in the documented event order, with pings.
//
// export async function start({ port, fixturesDir }) → { url, close, calls, reset }
// GET /__mock/calls returns the recorded requests (headers and body) for e2e checks.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_FIXTURES = join(HERE, '..', 'fixtures', 'anthropic');
const NAME = /\[\[fixture:([a-z0-9-]{1,60})\]\]/;

function textOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.filter((b) => b && b.type === 'text').map((b) => b.text).join('\n');
}
function isUserText(m) {
  return m.role === 'user' && (typeof m.content === 'string' || (Array.isArray(m.content) && m.content.some((b) => b?.type === 'text')));
}

export function pickFixture(body) {
  const msgs = Array.isArray(body.messages) ? body.messages : [];
  for (let i = msgs.length - 1; i >= 0; i--) {
    if (msgs[i].role !== 'user') continue;
    const m = textOf(msgs[i].content).match(NAME);
    if (m) return m[1];
  }
  if ((body.tools ?? []).some((t) => t?.name === 'submit_deals')) return 'deal-default';
  return 'console-default';
}

export function pickStep(body) {
  const msgs = Array.isArray(body.messages) ? body.messages : [];
  let lastUserText = -1;
  msgs.forEach((m, i) => { if (isUserText(m)) lastUserText = i; });
  return msgs.slice(lastUserText + 1).filter((m) => m.role === 'assistant').length;
}

let seq = 0;
function complete(msg, body) {
  seq++;
  return {
    id: msg.id ?? `msg_mock_${String(seq).padStart(6, '0')}`,
    type: 'message',
    role: 'assistant',
    model: msg.model ?? body.model,
    content: msg.content ?? [],
    stop_reason: msg.stop_reason ?? 'end_turn',
    stop_sequence: msg.stop_sequence ?? null,
    stop_details: msg.stop_details ?? null,
    usage: { input_tokens: 100, output_tokens: 20, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, ...(msg.usage ?? {}) },
  };
}

function chunks(s, n = 24) {
  const out = [];
  for (let i = 0; i < s.length; i += n) out.push(s.slice(i, i + n));
  return out.length ? out : [''];
}

/** The documented SSE order: message_start, blocks (start, deltas, stop), message_delta, message_stop. */
export function* sseEvents(msg) {
  const { content, stop_reason, stop_sequence, stop_details, usage, ...head } = msg;
  yield ['message_start', { type: 'message_start', message: { ...head, content: [], stop_reason: null, stop_sequence: null, usage: { ...usage, output_tokens: 1 } } }];
  yield ['ping', { type: 'ping' }];
  for (const [index, block] of content.entries()) {
    if (block.type === 'text') {
      yield ['content_block_start', { type: 'content_block_start', index, content_block: { type: 'text', text: '', ...(block.citations ? { citations: [] } : {}) } }];
      for (const c of chunks(block.text)) yield ['content_block_delta', { type: 'content_block_delta', index, delta: { type: 'text_delta', text: c } }];
      for (const cit of block.citations ?? []) yield ['content_block_delta', { type: 'content_block_delta', index, delta: { type: 'citations_delta', citation: cit } }];
    } else if (block.type === 'thinking') {
      yield ['content_block_start', { type: 'content_block_start', index, content_block: { type: 'thinking', thinking: '', signature: '' } }];
      for (const c of chunks(block.thinking)) yield ['content_block_delta', { type: 'content_block_delta', index, delta: { type: 'thinking_delta', thinking: c } }];
      yield ['content_block_delta', { type: 'content_block_delta', index, delta: { type: 'signature_delta', signature: block.signature ?? 'sig' } }];
    } else if (block.type === 'tool_use' || block.type === 'server_tool_use') {
      yield ['content_block_start', { type: 'content_block_start', index, content_block: { ...block, input: {} } }];
      for (const c of chunks(JSON.stringify(block.input ?? {}), 40)) yield ['content_block_delta', { type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: c } }];
    } else {
      yield ['content_block_start', { type: 'content_block_start', index, content_block: block }];
    }
    yield ['content_block_stop', { type: 'content_block_stop', index }];
  }
  yield ['message_delta', { type: 'message_delta', delta: { stop_reason, stop_sequence, stop_details }, usage }];
  yield ['message_stop', { type: 'message_stop' }];
}

const sse = (res, [event, data]) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

export async function start({ port = 54322, host = '127.0.0.1', fixturesDir = DEFAULT_FIXTURES } = {}) {
  const calls = [];
  const server = createServer(async (req, res) => {
    const send = (status, obj) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    try {
      const url = new URL(req.url, 'http://x');
      if (req.method === 'GET' && url.pathname === '/__mock/calls') return send(200, calls);
      if (req.method === 'POST' && url.pathname === '/__mock/reset') { calls.length = 0; return send(200, { ok: true }); }
      if (req.method !== 'POST' || url.pathname !== '/v1/messages') return send(404, { type: 'error', error: { type: 'not_found_error', message: 'Not found' } });
      let raw = '';
      for await (const c of req) raw += c;
      const body = JSON.parse(raw || '{}');
      calls.push({ headers: { 'anthropic-beta': req.headers['anthropic-beta'] ?? null, 'anthropic-version': req.headers['anthropic-version'] ?? null, hasKey: Boolean(req.headers['x-api-key'] || req.headers.authorization) }, body });
      if (!req.headers['x-api-key'] && !/^Bearer \S+/.test(req.headers.authorization ?? '')) return send(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } });
      if (body.tool_choice && (body.tool_choice.type === 'any' || body.tool_choice.type === 'tool'))
        return send(400, { type: 'error', error: { type: 'invalid_request_error', message: 'forced tool_choice is not supported on this model' } });
      if (body.thinking && (body.thinking.type === 'disabled' || body.thinking.budget_tokens))
        return send(400, { type: 'error', error: { type: 'invalid_request_error', message: 'thinking cannot be disabled' } });

      const name = pickFixture(body);
      let fixture;
      try { fixture = JSON.parse(await readFile(join(fixturesDir, `${name}.json`), 'utf8')); }
      catch { return send(500, { type: 'error', error: { type: 'api_error', message: `mock: no fixture ${name}` } }); }
      const steps = fixture.responses ?? [];
      const step = steps[Math.min(pickStep(body), steps.length - 1)];
      if (!step) return send(500, { type: 'error', error: { type: 'api_error', message: 'mock: empty fixture' } });

      if (step.httpError) return send(step.httpError.status, { type: 'error', error: { type: step.httpError.type ?? 'api_error', message: 'mock error' } });
      if (step.streamError) {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        const msg = complete({ content: [{ type: 'text', text: step.partialText ?? '' }], stop_reason: null }, body);
        const evs = [...sseEvents(msg)];
        for (const ev of evs.slice(0, 4)) sse(res, ev); // message_start, ping, block start, first delta
        sse(res, ['error', { type: 'error', error: { type: step.streamError.type ?? 'overloaded_error', message: 'Overloaded' } }]);
        return res.end();
      }
      const msg = complete(step, body);
      if (!body.stream) return send(200, msg);
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      for (const ev of sseEvents(msg)) sse(res, ev);
      res.end();
    } catch (e) {
      send(500, { type: 'error', error: { type: 'api_error', message: 'mock failure' } });
    }
  });
  await new Promise((resolve) => server.listen(port, host, resolve));
  const actual = server.address().port;
  return {
    url: `http://${host}:${actual}`,
    calls,
    reset: () => { calls.length = 0; },
    close: () => new Promise((resolve) => { server.closeAllConnections?.(); server.close(() => resolve()); }),
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const port = Number(process.env.PORT ?? 54322);
  const m = await start({ port });
  console.log(`anthropic-mock listening on ${m.url}`);
}
