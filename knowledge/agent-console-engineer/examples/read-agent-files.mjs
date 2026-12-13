// Build step for the Agent Console: read .claude/agents/*.md and pull out the
// fields the Console uses (name, description, personality, console_tools, body).
// Our agent files use a small YAML subset: `key: value`, JSON-quoted strings,
// `[a, b]` inline lists and `  - item` block lists. A real build should use a
// YAML library; this parser refuses anything outside that subset.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

export function parseAgent(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!m) throw new Error('no frontmatter');
  const fm = {}; let listKey = null;
  for (const line of m[1].split('\n')) {
    if (/^\s+- /.test(line) && listKey) { fm[listKey].push(line.replace(/^\s+- /, '').trim()); continue; }
    const kv = line.match(/^([a-zA-Z_]+):\s*(.*)$/);
    if (!kv) throw new Error(`unsupported line: ${line}`);
    const [, k, v] = kv; listKey = null;
    if (v === '') { fm[k] = []; listKey = k; }
    else if (v.startsWith('"')) fm[k] = JSON.parse(v);
    else if (v.startsWith('[')) fm[k] = v.slice(1, -1).split(',').map((s) => s.trim()).filter(Boolean);
    else fm[k] = v;
  }
  return { ...fm, body: m[2].trim() };
}

const ALLOWED_TOOLS = new Set(['web_search', 'propose_change']);

export function checkAgent(a) {
  const problems = [];
  if (!a.name || !a.description) problems.push('name and description are required');
  for (const t of a.console_tools ?? []) if (!ALLOWED_TOOLS.has(t)) problems.push(`unknown console tool ${t}`);
  if ((a.console_tools ?? []).includes('web_search') && a.console_tools.includes('propose_change')) problems.push('web_search and propose_change together');
  return problems;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const assert = (await import('node:assert/strict')).default;
  const dir = new URL('../../../.claude/agents/', import.meta.url).pathname;
  const files = (await readdir(dir)).filter((f) => f.endsWith('.md'));
  const agents = [];
  for (const f of files) {
    const a = parseAgent(await readFile(join(dir, f), 'utf8'));
    assert.deepEqual(checkAgent(a), [], `${f}: ${checkAgent(a)}`);
    assert.equal(a.name + '.md', f);
    agents.push({ name: a.name, console_tools: a.console_tools, personality: a.personality });
  }
  assert.equal(agents.length, 15);
  console.table(agents.map((a) => ({ name: a.name, tools: a.console_tools.join(',') || '(chat only)' })));
  console.log('PASS read-agent-files', agents.length, 'agents');
}
