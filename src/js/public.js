// Public, read-only browsing (PUBLIC_BROWSE="true" on the server). Deals and product details only.
// Calls only /api/public/*: never the owner's routes, Settings, Favorites, history, alerts, Trip or
// Agents. The server decides whether this mode is on; this file only asks.
import { t } from './strings.js';
import { el, clear } from './ui.js';
import { unit } from './format.js';
import { renderHeader, renderFooter } from './shell.js';
import { dealCard } from './app.js';

let enabled = null;
async function get(path) {
  try {
    const r = await fetch(path, { credentials: 'omit', headers: { Accept: 'application/json' } });
    let data = null;
    try { data = await r.json(); } catch { /* not json */ }
    return { ok: r.ok, status: r.status, data };
  } catch { return { ok: false, status: 0, data: null }; }
}

/** True only when the server says public browsing is on. */
export async function publicBrowse() {
  if (enabled === null) {
    const r = await get('/api/public/status');
    enabled = r.ok && r.data?.enabled === true;
  }
  return enabled;
}

const main = () => document.getElementById('main');
function page(title, ...rest) {
  const m = clear(main());
  m.append(el('h1', { text: title }), ...rest);
  m.focus({ preventScroll: true });
  return m;
}
const errorBox = (r) => el('div', { class: 'banner banner--error', role: 'alert', text: r.status === 404 ? t('public.not_found') : t('error.load') });

function bestIds(deals) {
  const best = new Set(); const seen = new Set();
  for (const d of deals) {
    if (seen.has(d.productId) || !d.costIncludesShipping) continue;
    seen.add(d.productId); best.add(d.id);
  }
  return best;
}
function cards(deals) {
  const best = bestIds(deals);
  const ul = el('ul', { class: 'stack', 'aria-label': t('deals.title') });
  for (const d of deals) ul.append(el('li', {}, dealCard(d, { readOnly: true, best: best.has(d.id) })));
  return ul;
}

let timer = null;
async function dealsView() {
  const results = el('ul', { class: 'list', id: 'search-results', 'aria-label': t('search.label') });
  const input = el('input', { class: 'input search', type: 'search', id: 'q', autocomplete: 'off', placeholder: t('search.placeholder'), 'aria-controls': 'search-results' });
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      clear(results);
      const q = input.value.trim();
      if (!q) return;
      const r = await get(`/api/public/products?q=${encodeURIComponent(q)}`);
      if (!r.ok) return results.append(el('li', {}, errorBox(r)));
      for (const p of r.data.products.slice(0, 20)) results.append(el('li', { class: 'list__row' }, el('a', { href: `#product/${encodeURIComponent(p.id)}`, text: `${p.name}${p.size ? ` (${p.size})` : ''}` })));
      if (!r.data.products.length) results.append(el('li', { class: 'list__row', text: t('search.none', { q }) }));
    }, 250);
  });
  const list = el('div', { class: 'stack' }, el('p', { class: 'muted', text: t('loading.deals') }));
  page(t('deals.title'),
    el('div', { class: 'field' }, el('label', { class: 'field__label', for: 'q', text: t('search.label') }), input),
    results, el('p', { class: 'small muted', text: t('deals.sort_note') }), list);
  const r = await get('/api/public/deals');
  clear(list);
  if (!r.ok) return list.append(errorBox(r));
  if (!r.data.deals.length) return list.append(el('div', { class: 'empty-state' }, el('p', { text: t('deals.empty') })));
  list.append(cards(r.data.deals));
}

async function productView(id) {
  const m = page(t('public.product_title'), el('p', {}, el('a', { href: '#deals', text: t('header.back') })));
  const r = await get(`/api/public/products/${encodeURIComponent(id)}`);
  if (!r.ok) return m.append(errorBox(r));
  const p = r.data.product;
  m.querySelector('h1').textContent = p.name;
  m.append(el('p', { class: 'small muted', text: [p.brand, p.size].filter(Boolean).join(' · ') }));
  if (r.data.deals.length) {
    m.append(el('p', { class: 'small', text: t('public.lowest', { unitCost: unit(r.data.deals[0].costPerUnitHc), store: r.data.deals[0].store }) }), cards(r.data.deals));
  } else m.append(el('p', { class: 'empty-state', text: t('deals.empty_this') }));
}

function route() {
  const [name, arg] = location.hash.replace(/^#/, '').split('/');
  if (name === 'product' && arg) {
    let id = null;
    try { id = decodeURIComponent(arg); } catch { id = null; }
    if (id) return productView(id);
  }
  if (location.hash && name !== 'deals') history.replaceState(null, '', '/#deals'); // owner-only screens are not here
  return dealsView();
}

export function publicBoot({ signedIn = false } = {}) {
  // Clear any owner data this phone saved for offline use (Vera must-fix 1).
  navigator.serviceWorker?.controller?.postMessage({ type: 'clear-data' });
  if (typeof caches !== 'undefined') caches.delete('data-v1').catch(() => {}); // also when no worker controls the page yet
  document.getElementById('app')?.classList.add('app--no-tabs');
  const tabs = document.getElementById('tabs');
  if (tabs) { clear(tabs); tabs.hidden = true; }
  renderHeader({ showLogin: !signedIn });
  renderFooter({ showAgents: false });
  const banner = clear(document.getElementById('banner'));
  banner.append(el('div', { class: 'banner banner--info', role: 'status', 'data-field': 'public-banner', text: signedIn ? `${t('public.banner')} ${t('public.signed_in_note')}` : t('public.banner') }));
  window.addEventListener('hashchange', route);
  route();
}
