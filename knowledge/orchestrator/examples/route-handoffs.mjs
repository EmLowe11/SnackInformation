// Pull "→ agent-name: request" lines out of specialist reports, check each
// target is a real agent, group by target and refuse loops back to the sender.
import { readdir } from 'node:fs/promises';

export function parseHandoffs(report, from, agents) {
  const out = [], problems = [];
  for (const line of report.split('\n')) {
    const m = line.match(/^\s*(?:→|->)\s*([a-z0-9-]+)\s*:\s*(.+)$/);
    if (!m) continue;
    const [, to, request] = m;
    if (!agents.has(to)) problems.push(`unknown agent ${to}`);
    else if (to === from) problems.push(`${from} handed work to itself`);
    else out.push({ from, to, request: request.trim() });
  }
  return { handoffs: out, problems };
}

export function groupByTarget(handoffs) {
  const g = new Map();
  for (const h of handoffs) g.set(h.to, [...(g.get(h.to) ?? []), h]);
  return g; // each target gets one combined brief; targets with no dependency run in parallel
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const assert = (await import('node:assert/strict')).default;
  const dir = new URL('../../../.claude/agents/', import.meta.url);
  const agents = new Set((await readdir(dir)).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3)));
  const wren = `Summary: alerts flow done.\n→ ui-designer-apple-liquid-glass: style the drop list\n→ jade-vending-marketing: write empty and permission text\n→ ux-designer-apple-hig: (self)`;
  const sec = `Summary: review needed.\n-> agent-console-engineer: add Sec-Fetch-Site check\n→ marketing-bot: post this`;
  const a = parseHandoffs(wren, 'ux-designer-apple-hig', agents);
  const b = parseHandoffs(sec, 'security-expert', agents);
  assert.equal(a.handoffs.length, 2);
  assert.deepEqual(a.problems, ['ux-designer-apple-hig handed work to itself']);
  assert.deepEqual(b.problems, ['unknown agent marketing-bot']);
  const g = groupByTarget([...a.handoffs, ...b.handoffs]);
  assert.deepEqual([...g.keys()].sort(), ['agent-console-engineer', 'jade-vending-marketing', 'ui-designer-apple-liquid-glass']);
  console.log('PASS route-handoffs:', [...g.keys()].join(', '));
}
