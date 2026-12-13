// Checks a manifest against the Chromium installability list on MDN
// (name/short_name, 192 and 512 icons, start_url, display, prefer_related_applications)
// plus our own rules (id set; display standalone because iOS only supports standalone).
import { readFile } from 'node:fs/promises';

export function checkManifest(m) {
  const p = [];
  if (!m.name && !m.short_name) p.push('name or short_name');
  const sizes = new Set((m.icons ?? []).flatMap((i) => String(i.sizes ?? '').split(/\s+/)));
  if (!sizes.has('192x192')) p.push('192x192 icon');
  if (!sizes.has('512x512')) p.push('512x512 icon');
  if (!m.start_url) p.push('start_url');
  if (!m.display && !m.display_override) p.push('display or display_override');
  if (m.prefer_related_applications === true) p.push('prefer_related_applications must be false or absent');
  if (!m.id) p.push('id (recommended)');
  if (m.display && m.display !== 'standalone') p.push('display standalone (iOS supports only standalone)');
  return p;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const assert = (await import('node:assert/strict')).default;
  const m = JSON.parse(await readFile(new URL('./app/manifest.webmanifest', import.meta.url), 'utf8'));
  assert.deepEqual(checkManifest(m), []);
  assert.deepEqual(checkManifest({ short_name: 'x', icons: [{ sizes: '192x192' }], start_url: '/', display: 'minimal-ui' }),
    ['512x512 icon', 'id (recommended)', 'display standalone (iOS supports only standalone)']);
  console.log('PASS check-manifest');
}
