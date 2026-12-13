// Quick pre-send check for commercial email against the FTC CAN-SPAM list.
// It can't judge honesty; it only catches missing parts.
import { readFile } from 'node:fs/promises';

export function checkEmail(text) {
  const missing = [];
  if (!/^\*\*Subject:\*\*\s*\S/m.test(text)) missing.push('subject');
  if (!/^\*\*From:\*\*.*Royal Replenish/m.test(text)) missing.push('From names the business');
  if (!/(postal address|PO box|P\.O\. Box|\d+ .+(Street|St|Ave|Road|Rd|Blvd))/i.test(text)) missing.push('physical postal address');
  if (!/(opt.?out|unsubscribe|rather not hear|no thanks)/i.test(text)) missing.push('opt-out');
  if (!/(business offer|advertisement|\bad\b)/i.test(text)) missing.push('identified as an ad');
  return missing;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const assert = (await import('node:assert/strict')).default;
  const good = (await readFile(new URL('./host-outreach-email.md', import.meta.url), 'utf8')).split('\n---\n')[0];
  assert.deepEqual(checkEmail(good), []);
  const bad = '**From:** Royal Replenish <x>\n**Subject:** Quick question\n\nHi, want a free machine?';
  assert.deepEqual(checkEmail(bad), ['physical postal address', 'opt-out', 'identified as an ad']);
  console.log('PASS check-outreach-email');
}
