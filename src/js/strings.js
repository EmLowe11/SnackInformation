// Jade's strings (src/strings/en.json). t('key', { name }) fills {name}. Text only, never HTML.
let table = {};
export async function loadStrings(url = '/strings/en.json') {
  try {
    const r = await fetch(url, { credentials: 'same-origin' });
    if (r.ok) table = await r.json();
  } catch { /* offline: the service worker serves the cached copy; keys show as a last resort */ }
  return table;
}
export function t(key, vars = {}) {
  const s = typeof table[key] === 'string' ? table[key] : key;
  return s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined || vars[k] === null ? m : String(vars[k])));
}
