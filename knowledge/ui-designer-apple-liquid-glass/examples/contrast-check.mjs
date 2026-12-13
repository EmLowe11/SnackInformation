// WCAG 2 contrast ratio (relative luminance), used to check our token pairs
// against the HIG minimums: 4.5:1 for text up to 17 pt, 3:1 for 18 pt+ or bold.
import { readFile } from 'node:fs/promises';

const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const lum = (hex) => { const n = parseInt(hex.slice(1), 16); return 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255); };
export const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

if (import.meta.url === `file://${process.argv[1]}`) {
  const assert = (await import('node:assert/strict')).default;
  assert.equal(ratio('#000000', '#ffffff').toFixed(1), '21.0');
  assert.equal(ratio('#777777', '#ffffff').toFixed(2), '4.48'); // a classic near-miss
  const css = await readFile(new URL('./glass-tokens.css', import.meta.url), 'utf8');
  const [light, dark] = css.split('@media (prefers-color-scheme: dark)');
  const tok = (block) => Object.fromEntries([...block.matchAll(/--([a-z-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
  for (const [mode, t] of [['light', tok(light)], ['dark', tok(dark)]]) {
    for (const fg of ['text', 'text-secondary', 'accent', 'price-down']) {
      const r = ratio(t[fg], t.surface);
      assert.ok(r >= 4.5, `${mode} ${fg} on surface is ${r.toFixed(2)}:1`);
      console.log(`${mode.padEnd(5)} ${fg.padEnd(15)} ${t[fg]} on ${t.surface}: ${r.toFixed(2)}:1`);
    }
  }
  console.log('PASS contrast-check (all pairs >= 4.5:1)');
}
