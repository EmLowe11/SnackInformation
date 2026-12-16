// Snack Deal Finder app: Deals, Favorites (+ history), Trip, Settings, Alerts.
// All money math is on the server (money.ts); this file only formats integers.
import { loadStrings, t } from './strings.js';
import { api, goLogin } from './api.js';
import { el, clear, announce, safeHref, svgIcon } from './ui.js';
import { money, unit, pct, when, parseCents } from './format.js';
import { renderHeader, renderFooter } from './shell.js';
import { initPwa } from './pwa.js';
import { publicBrowse, publicBoot } from './public.js';

const ICON = {
  deals: 'M21.4 11.6l-9-9A2 2 0 0 0 11 2H4a2 2 0 0 0-2 2v7a2 2 0 0 0 .6 1.4l9 9a2 2 0 0 0 2.8 0l7-7a2 2 0 0 0 0-2.8zM6.5 8A1.5 1.5 0 1 1 8 6.5 1.5 1.5 0 0 1 6.5 8z',
  favorites: 'M12 2l3 6.9 7.5.6-5.7 4.9 1.8 7.3L12 17.8 5.4 21.7l1.8-7.3L1.5 9.5 9 8.9z',
  trip: 'M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 14.5 9 2.5 2.5 0 0 1 12 11.5z',
  settings: 'M19.4 13a7.5 7.5 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.7 7.7 0 0 0-1.7-1L15 3h-4l-.4 2.9a7.7 7.7 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.5 7.5 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7.7 7.7 0 0 0 1.7 1L11 21h4l.4-2.9a7.7 7.7 0 0 0 1.7-1l2.5 1 2-3.5zM13 15.5A3.5 3.5 0 1 1 16.5 12 3.5 3.5 0 0 1 13 15.5z',
  plus: 'M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z',
};
const TABS = ['deals', 'favorites', 'trip', 'settings'];
const state = { me: null, settings: null, etag: null, stores: [] };
const main = () => document.getElementById('main');

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
async function boot() {
  await loadStrings();
  renderFooter();
  initPwa();
  // redirect:false so a visitor can fall back to public browsing (PUBLIC_BROWSE) instead of the log-in page.
  const me = await api('/api/me', {}, { redirect: false });
  if (!me.ok) {
    if (me.status === 0 || me.offline) return offlineBoot();
    if (me.status === 401) return (await publicBrowse()) ? publicBoot() : goLogin();
    if (me.status === 403 && me.data?.error === 'step_up_required') return goLogin('#mfa');
    return; // as before: other errors stay on the page
  }
  state.me = me.data;
  if (state.me.role !== 'super_admin') return (await publicBrowse()) ? publicBoot({ signedIn: true }) : noAccess();
  if (state.me.aal !== 'aal2') return goLogin('#mfa');
  renderHeader({ showAgents: true, showBell: true });
  renderTabs();
  window.addEventListener('hashchange', route);
  await loadSettings();
  route();
}

function offlineBoot() {
  renderHeader();
  renderTabs();
  window.addEventListener('hashchange', route);
  route();
}

function noAccess() {
  renderHeader();
  clear(main()).append(el('section', { class: 'empty-state stack' },
    el('h1', { class: 'empty-state__title', text: t('auth.no_access.title') }),
    el('p', { text: t('auth.no_access.body') }),
    el('button', { class: 'button button--secondary', type: 'button', onclick: logout, text: t('auth.logout.button') })));
}

async function logout() {
  await api('/api/auth/logout', { method: 'POST' }, { redirect: false });
  navigator.serviceWorker?.controller?.postMessage({ type: 'clear-data' });
  location.assign('/login.html');
}

async function loadSettings() {
  const r = await api('/api/settings');
  if (r.ok) { state.settings = r.data.settings; state.etag = r.data.etag; state.stores = r.data.settings.stores; }
}

function renderTabs() {
  const nav = clear(document.getElementById('tabs'));
  nav.hidden = false;
  nav.setAttribute('aria-label', t('nav.label'));
  for (const id of TABS) {
    nav.append(el('a', { class: 'tab-bar__item', href: `#${id}`, 'data-tab': id },
      svgIcon(ICON[id], 'tab-bar__icon'), el('span', { class: 'tab-bar__label', text: t(`nav.${id}`) })));
  }
}

function route() {
  const [name, arg] = (location.hash.replace(/^#/, '') || 'deals').split('/');
  const tab = name === 'history' ? 'favorites' : name === 'alerts' ? null : name;
  for (const a of document.querySelectorAll('.tab-bar__item')) {
    if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  const views = { deals: dealsView, favorites: favoritesView, history: historyView, trip: tripView, settings: settingsView, alerts: alertsView };
  (views[name] ?? dealsView)(arg ? decodeURIComponent(arg) : null);
}

function page(title, ...rest) {
  const m = clear(main());
  m.append(el('h1', { text: title }), ...rest);
  m.focus({ preventScroll: true });
  return m;
}
function errorBanner(r) {
  const key = r.status === 0 ? 'error.network' : r.status === 404 ? 'error.not_found' : r.status === 409 ? 'error.conflict' : r.status === 429 ? 'error.rate' : r.status === 400 ? 'error.validation' : 'error.load';
  return el('div', { class: 'banner banner--error', role: 'alert', text: t(key) });
}

// ---------------------------------------------------------------------------
// Deals
// ---------------------------------------------------------------------------
let searchTimer = null;
async function dealsView(productId) {
  const results = el('ul', { class: 'list', id: 'search-results', 'aria-label': t('search.label') });
  const input = el('input', { class: 'input search', type: 'search', id: 'q', autocomplete: 'off', placeholder: t('search.placeholder'), 'aria-controls': 'search-results' });
  input.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => search(input.value, results), 250); });
  const list = el('div', { class: 'stack', id: 'deal-list' }, el('p', { class: 'muted', text: t('loading.deals') }));
  const m = page(t('deals.title'),
    el('div', { class: 'field' }, el('label', { class: 'field__label', for: 'q', text: t('search.label') }), input),
    results,
    el('p', { class: 'small muted', text: t('deals.sort_note') }),
    list);
  m.append(el('button', { class: 'fab', type: 'button', onclick: () => priceSheet(productId) }, svgIcon(ICON.plus), el('span', { class: 'fab__label', text: t('action.add_price') })));

  const r = await api(productId ? `/api/deals?productId=${encodeURIComponent(productId)}` : '/api/deals');
  clear(list);
  if (!r.ok) { list.append(errorBanner(r)); return; }
  if (r.offline) list.append(el('div', { class: 'banner banner--offline', role: 'status', text: t('offline.banner', { time: when(r.data.generatedAt) }) }));
  const { deals, leads, machine, machines } = r.data;
  if (machines?.length > 1) {
    const sel = el('select', { class: 'select', id: 'machine' }, machines.map((x) => el('option', { value: x.id, selected: x.id === machine.id, text: x.name })));
    sel.addEventListener('change', () => machineDeals(productId, sel.value, list));
    list.append(el('div', { class: 'field' }, el('label', { class: 'field__label', for: 'machine', text: t('settings.default_machine') }), sel));
  }
  const body = el('div', { class: 'stack' });
  list.append(body);
  renderDealGroups(body, deals, leads, productId);
}

async function machineDeals(productId, machineId, list) {
  const qs = new URLSearchParams({ machineId });
  if (productId) qs.set('productId', productId);
  const r = await api(`/api/deals?${qs}`);
  const body = list.lastElementChild;
  clear(body);
  if (!r.ok) { body.append(errorBanner(r)); return; }
  renderDealGroups(body, r.data.deals, r.data.leads, productId);
}

function renderDealGroups(body, deals, leads, productId) {
  if (!deals.length && !leads.length) {
    body.append(el('div', { class: 'empty-state stack' }, el('h2', { class: 'empty-state__title', text: t('deals.empty_title') }), el('p', { text: productId ? t('deals.empty_this') : t('deals.empty') })));
    return;
  }
  if (productId && deals[0]?.product) body.append(el('p', { class: 'small', text: t('deals.count', { count: deals.length, product: deals[0].product.name }) }));
  // Best deal today: per product, the first deal in the server's ranking (cost per unit,
  // cheapest first) with a cost per unit that includes shipping. Leads are never "best".
  const best = new Set();
  const seen = new Set();
  for (const d of deals) {
    if (seen.has(d.productId) || d.status !== 'confirmed' || d.costPerUnitHc === null || !d.costIncludesShipping) continue;
    seen.add(d.productId);
    best.add(d);
  }
  const ul = el('ul', { class: 'stack', 'aria-label': t('deals.title') });
  for (const d of deals) ul.append(el('li', {}, dealCard(d, { best: best.has(d) })));
  body.append(ul);
  if (leads.length) {
    body.append(el('h2', { text: t('deals.filter_possible') }), el('p', { class: 'small muted', text: t('lead.explain') }));
    const ll = el('ul', { class: 'stack' });
    for (const d of leads) ll.append(el('li', {}, dealCard(d)));
    body.append(ll);
  }
}

function metric(label, value, cls = '') {
  return el('div', { class: `metric ${cls}` }, el('span', { class: 'metric__label', text: label }), el('span', { class: 'metric__value num', text: value }));
}

function shippingText(d) {
  if (d.fulfillment === 'pickup' || d.fulfillment === 'in_store_only') return t('deal.shipping_pickup');
  if (d.shippingCents === null || d.shippingCents === undefined) return t('deal.shipping_unknown');
  if (d.shippingCents === 0) return t('deal.shipping_free');
  return t('deal.shipping_amount', { amount: money(d.shippingCents) });
}

export function dealCard(d, { best = false, readOnly = false } = {}) {
  const isLead = d.status !== 'confirmed';
  if (readOnly) d = { ...d, membership: d.membershipRequired ? { required: true, name: d.membershipName || null, held: false, annualFeeCents: null } : null, profitHc: null, warnings: [] };
  const name = d.product?.name ?? d.productName ?? '';
  const card = el('article', { class: `deal-card${isLead ? ' deal-card--lead' : ''}${d.sample ? ' deal-card--sample' : ''}`, 'data-deal': d.id ?? '', 'data-ship-known': d.costIncludesShipping ? '1' : '0' });
  if (best) card.classList.add('deal-card--best');
  const badges = el('div', { class: 'row' },
    best ? el('span', { class: 'badge badge--best', 'data-field': 'best', text: t('deal.best_today') }) : null,
    isLead ? el('span', { class: 'badge badge--possible', text: t('lead.badge') }) : el('span', { class: 'badge badge--confirmed', text: readOnly ? t('public.confirmed') : t('deal.confirmed') }),
    d.sample ? el('span', { class: 'badge badge--sample', text: t('deal.sample') }) : null,
    d.membership?.required ? el('span', { class: 'badge badge--member', text: d.membership.held ? t('deal.membership_held') : t('deal.membership_needed') }) : null,
    ['loss', 'red', 'below_target'].includes(d.profit?.band) ? el('span', { class: 'badge badge--lowmargin', text: t('deals.low_margin') }) : null);
  card.append(el('div', { class: 'deal-card__head' },
    el('h3', { class: 'deal-card__name', text: name }),
    el('p', { class: 'deal-card__store', text: d.store })), badges);

  const priceRow = el('p', { class: 'price-row' });
  if (d.salePriceCents !== null && d.salePriceCents !== undefined) {
    priceRow.append(el('span', { class: 'price-row__now num', 'data-field': 'sale', text: `${t('deal.sale_price')} ${money(d.salePriceCents)}` }));
    if (d.regularPriceCents && d.regularPriceCents !== d.salePriceCents) priceRow.append(' ', el('span', { class: 'price-row__was num', 'data-field': 'regular' }, el('span', { class: 'sr-only', text: `${t('deal.regular_price')} ` }), money(d.regularPriceCents)));
  } else if (d.regularPriceCents) {
    priceRow.append(el('span', { class: 'price-row__now num', 'data-field': 'regular', text: `${t('deal.regular_price')} ${money(d.regularPriceCents)}` }));
  }
  if (d.percentOffBps) priceRow.append(' ', el('span', { class: 'delta delta--down', 'data-field': 'pct', text: t('deal.percent_off', { pct: pct(d.percentOffBps) }) }));
  card.append(priceRow);

  card.append(el('p', { class: 'deal-card__meta small' },
    el('span', { 'data-field': 'shipping', text: shippingText(d) }), ' · ',
    el('span', { 'data-field': 'units', text: t('deal.pack', { count: d.unitsPerPack ?? '?' }) })));

  const metrics = el('div', { class: 'row' });
  metrics.append(metric(t('deal.cost_per_unit'), d.costPerUnitHc === null ? '—' : unit(d.costPerUnitHc), 'metric--cpu'));
  if (readOnly) {
    // Public browsing: cost per unit only. Machine prices and profit are the owner's.
  } else if (d.profitHc !== null && d.profitHc !== undefined) {
    metrics.append(metric(`${t('deal.profit')} (${money(d.vendCents)})`, unit(d.profitHc), 'metric--profit'));
    metrics.append(metric(t('deal.margin'), `${pct(d.marginBps)}%`, `metric--secondary margin--${d.profit?.band === 'ok' ? 'good' : d.profit?.band === 'below_target' ? 'ok' : 'low'}`));
  } else {
    metrics.append(metric(t('deal.profit'), t('deal.machine_price'), 'metric--secondary'));
  }
  card.lastElementChild.after(metrics);
  for (const m of metrics.querySelectorAll('.metric__value')) m.setAttribute('data-field', m.parentElement.classList.contains('metric--cpu') ? 'cpu' : m.parentElement.classList.contains('metric--profit') ? 'profit' : 'margin');

  if (d.membership?.required) {
    card.append(el('p', { class: 'small', 'data-field': 'membership', text: `${d.membership.held ? t('deal.membership_held') : readOnly ? t('deal.membership_needed') : t('deal.membership_missing')}${d.membership.name && !d.membership.held ? ` (${d.membership.name})` : ''}${d.membership.annualFeeCents ? ` · ${t('deal.membership_fee', { fee: money(d.membership.annualFeeCents) })}` : ''}` }));
  }
  card.append(el('p', { class: 'deal-card__checked small muted', 'data-field': 'checked', text: d.checkedAt ? t('deal.checked', { time: when(d.checkedAt) }) : t('deal.checked_never') }));
  if (isLead) card.append(el('p', { class: 'deal-card__notconfirmed small', text: t('deals.not_confirmed') }));
  const warn = (d.warnings ?? []).filter((w) => !(isLead && w.code === 'unconfirmed_lead'));
  if (warn.length) card.append(el('ul', { class: 'small', 'aria-label': t('warning.group_title') }, warn.map((w) => el('li', { text: warningText(w) }))));

  const actions = el('div', { class: 'deal-card__actions stack' });
  if (!readOnly && isLead && d.id) actions.append(el('button', { class: 'button button--primary button--block', type: 'button', onclick: () => confirmLead(d), text: t('action.confirm_lead') }));
  const href = safeHref(d.url);
  if (href) actions.append(el('a', { class: 'button button--buy', href, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `${t('action.open_store')}: ${d.store} (${t('resources.opens_new_tab')})`, text: t('action.open_store') }));
  if (readOnly && d.productId) {
    actions.append(el('a', { class: 'button button--plain', href: `#product/${encodeURIComponent(d.productId)}`, text: t('public.product_link') }));
  } else if (d.productId) {
    actions.append(el('div', { class: 'row' },
      el('button', { class: 'button button--plain', type: 'button', onclick: () => favorite(d.productId), text: t('favorites.add_button') }),
      el('a', { class: 'button button--plain', href: `#history/${encodeURIComponent(d.productId)}`, text: t('deals.history_link') })));
  }
  card.append(actions);
  return card;
}

async function search(q, results) {
  clear(results);
  q = q.trim();
  if (!q) return;
  const r = await api(`/api/products?q=${encodeURIComponent(q)}`);
  if (!r.ok) { results.append(el('li', {}, errorBanner(r))); return; }
  for (const p of r.data.products.slice(0, 20)) {
    results.append(el('li', { class: 'list__row' }, el('a', { href: `#deals/${encodeURIComponent(p.id)}`, text: `${p.name}${p.size ? ` (${p.size})` : ''}` })));
  }
  if (!r.data.products.length) {
    results.append(el('li', { class: 'list__row stack' }, el('span', { text: t('search.none', { q }) }),
      el('button', { class: 'button button--secondary', type: 'button', onclick: () => productSheet(q), text: t('search.add_product') })));
  }
}

async function confirmLead(d) {
  const r = await api(`/api/prices/${encodeURIComponent(d.id)}/confirm`, { method: 'POST', body: {} });
  if (r.ok) { announce(t('lead.confirmed')); route(); } else announce(t('error.save'));
}

async function favorite(productId) {
  const r = await api(`/api/favorites/${encodeURIComponent(productId)}`, { method: 'PUT', body: {} });
  announce(r.ok ? t('favorites.added') : t('error.save'));
}

// ---------------------------------------------------------------------------
// Sheets: add price, add product
// ---------------------------------------------------------------------------
function sheet(title, form) {
  const layer = clear(document.getElementById('layer'));
  const close = () => { clear(layer); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  const box = el('div', { class: 'sheet stack', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sheet-title' },
    el('div', { class: 'sheet__grabber', 'aria-hidden': 'true' }),
    el('h2', { class: 'sheet__title', id: 'sheet-title', text: title }), form);
  layer.append(el('div', { class: 'sheet-backdrop', onclick: close }), box);
  box.querySelector('input,select,button')?.focus();
  return close;
}
function field(id, label, input, hint) {
  input.id = id;
  return el('div', { class: 'field' }, el('label', { class: 'field__label', for: id, text: label }), hint ? el('p', { class: 'field__hint small', text: hint }) : null, input,
    el('p', { class: 'field__error small', id: `${id}-err`, hidden: true }));
}
function showError(form, id, msg) {
  const e = form.querySelector(`#${id}-err`);
  const i = form.querySelector(`#${id}`);
  if (e) { e.textContent = msg; e.hidden = false; }
  if (i) { i.setAttribute('aria-invalid', 'true'); i.setAttribute('aria-describedby', `${id}-err`); i.focus(); }
}

async function priceSheet(productId) {
  if (!state.stores.length) await loadSettings();
  let products = [];
  if (!productId) { const r = await api('/api/products'); products = r.ok ? r.data.products : []; }
  const form = el('form', { class: 'stack', novalidate: true });
  if (!productId) form.append(field('p-product', t('price.field.product'), el('select', { class: 'select', required: true }, el('option', { value: '', text: '—' }), products.map((p) => el('option', { value: p.id, text: p.name })))));
  form.append(
    field('p-store', t('price.field.store'), el('select', { class: 'select' }, state.stores.map((s) => el('option', { value: s.id, text: s.label })))),
    field('p-sale', t('price.field.sale'), el('input', { class: 'input input--money', inputmode: 'decimal', autocomplete: 'off' })),
    field('p-regular', t('price.field.regular'), el('input', { class: 'input input--money', inputmode: 'decimal', autocomplete: 'off' })),
    field('p-pack', t('price.field.pack'), el('input', { class: 'input', inputmode: 'numeric', autocomplete: 'off' })),
    field('p-ful', t('price.field.shipping'), el('select', { class: 'select' },
      el('option', { value: 'pickup', text: t('price.field.shipping_none') }),
      el('option', { value: 'shipping-free', text: t('price.field.shipping_free') }),
      el('option', { value: 'shipping', text: t('price.field.shipping_paid') }),
      el('option', { value: 'unknown', text: t('price.field.shipping_unknown') }))),
    field('p-ship', t('deal.shipping'), el('input', { class: 'input input--money', inputmode: 'decimal', autocomplete: 'off' })),
    el('label', { class: 'row' }, el('input', { type: 'checkbox', id: 'p-member' }), el('span', { text: t('price.field.membership') })),
    field('p-url', t('price.field.url'), el('input', { class: 'input', type: 'url', inputmode: 'url', autocomplete: 'off' })),
    el('div', { class: 'sheet__footer row' },
      el('button', { class: 'button button--secondary', type: 'button', onclick: () => close(), text: t('action.cancel') }),
      el('button', { class: 'button button--primary', type: 'submit', text: t('action.save') })));
  const close = sheet(t('price.add_title'), form);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = (id) => form.querySelector(`#${id}`)?.value ?? '';
    const pid = productId ?? v('p-product');
    if (!pid) return showError(form, 'p-product', t('price.error.required'));
    const sale = parseCents(v('p-sale'));
    const regular = parseCents(v('p-regular'));
    if (Number.isNaN(sale)) return showError(form, 'p-sale', t('price.error.number'));
    if (Number.isNaN(regular)) return showError(form, 'p-regular', t('price.error.number'));
    if (sale === null && regular === null) return showError(form, 'p-sale', t('price.error.required'));
    const pack = Number(v('p-pack'));
    if (!/^\d{1,5}$/.test(v('p-pack')) || pack < 1) return showError(form, 'p-pack', t('price.error.pack'));
    const ful = v('p-ful');
    let shippingCents = null;
    let fulfillment = ful;
    if (ful === 'pickup') shippingCents = 0;
    else if (ful === 'shipping-free') { fulfillment = 'shipping'; shippingCents = 0; }
    else if (ful === 'shipping') {
      shippingCents = parseCents(v('p-ship'));
      if (shippingCents === null || Number.isNaN(shippingCents)) return showError(form, 'p-ship', t('price.error.number'));
    }
    const url = v('p-url').trim();
    if (url && !/^https:\/\//.test(url)) return showError(form, 'p-url', t('price.error.url'));
    const body = { productId: pid, store: v('p-store'), salePriceCents: sale, regularPriceCents: regular, unitsPerPack: pack, fulfillment, shippingCents, membershipRequired: form.querySelector('#p-member').checked, source: 'owner' };
    if (url) body.url = url;
    const r = await api('/api/prices', { method: 'POST', body });
    if (r.ok) { close(); announce(r.data?.alert ? t('toast.drop_saved') : t('price.saved')); route(); }
    else if (r.data?.field) showError(form, { salePriceCents: 'p-sale', regularPriceCents: 'p-regular', unitsPerPack: 'p-pack', shippingCents: 'p-ship', url: 'p-url', store: 'p-store' }[r.data.field] ?? 'p-sale', t('error.validation'));
    else announce(t('error.save'));
  });
}

function productSheet(name) {
  const form = el('form', { class: 'stack', novalidate: true },
    field('n-name', t('price.field.product'), el('input', { class: 'input', value: name, autocomplete: 'off' })),
    field('n-size', 'Size', el('input', { class: 'input', autocomplete: 'off', placeholder: '1 oz' })),
    field('n-vend', t('settings.vend_price'), el('input', { class: 'input input--money', inputmode: 'decimal', autocomplete: 'off' }), t('settings.vend_price_hint')),
    el('div', { class: 'sheet__footer row' },
      el('button', { class: 'button button--secondary', type: 'button', onclick: () => close(), text: t('action.cancel') }),
      el('button', { class: 'button button--primary', type: 'submit', text: t('action.save') })));
  const close = sheet(t('search.add_product'), form);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const nm = form.querySelector('#n-name').value.trim();
    if (!nm) return showError(form, 'n-name', t('price.error.required'));
    const vend = parseCents(form.querySelector('#n-vend').value);
    if (Number.isNaN(vend)) return showError(form, 'n-vend', t('price.error.number'));
    const body = { name: nm, size: form.querySelector('#n-size').value.trim() };
    if (vend !== null) body.vendPriceCents = vend;
    const r = await api('/api/products', { method: 'POST', body });
    if (r.ok) { close(); location.hash = `#deals/${encodeURIComponent(r.data.product?.id ?? r.data.id)}`; }
    else announce(t('error.save'));
  });
}

// ---------------------------------------------------------------------------
// Favorites, history, alerts
// ---------------------------------------------------------------------------
async function favoritesView() {
  const list = el('ul', { class: 'list' }, el('li', { class: 'muted', text: t('loading') }));
  page(t('favorites.title'), list);
  const r = await api('/api/favorites');
  clear(list);
  if (!r.ok) { list.append(el('li', {}, errorBanner(r))); return; }
  if (!r.data.favorites.length) { list.append(el('li', { class: 'empty-state', text: t('favorites.empty') })); return; }
  for (const f of r.data.favorites) {
    const qty = el('span', { class: 'stepper__value num', 'aria-live': 'polite', text: String(f.restockQty) });
    const set = async (n) => {
      n = Math.max(0, Math.min(999, n));
      const rr = await api(`/api/favorites/${encodeURIComponent(f.productId)}`, { method: 'PUT', body: { restockQty: n } });
      if (rr.ok) { f.restockQty = n; qty.textContent = String(n); } else announce(t('error.save'));
    };
    const alertInput = el('input', { class: 'input input--money', inputmode: 'decimal', id: `al-${f.productId}`, value: f.alertBelowHc ? (f.alertBelowHc / 100).toFixed(2) : '', autocomplete: 'off' });
    alertInput.addEventListener('change', async () => {
      const s = alertInput.value.trim();
      const hc = s === '' ? null : Math.round(Number(s) * 100);
      if (hc !== null && (!Number.isFinite(hc) || hc <= 0)) { announce(t('price.error.number')); return; }
      const rr = await api(`/api/favorites/${encodeURIComponent(f.productId)}`, { method: 'PUT', body: { alertBelowHc: hc } });
      announce(rr.ok ? t('toast.saved') : t('error.save'));
    });
    const name = f.product?.name ?? f.productId;
    list.append(el('li', { class: 'list__row stack card' },
      el('div', { class: 'row row--between' }, el('h2', { text: name }), f.product?.sample ? el('span', { class: 'badge badge--sample', text: t('deal.sample') }) : null),
      f.best ? el('p', { class: 'small', text: `${t('favorites.best_now', { unitCost: unit(f.best.costPerUnitHc), store: f.best.store })} · ${when(f.best.checkedAt)}` }) : null,
      el('div', { class: 'row' }, el('span', { class: 'small', text: t('favorites.qty_label') }),
        el('div', { class: 'stepper' },
          el('button', { class: 'stepper__btn', type: 'button', 'aria-label': t('favorites.fewer', { product: name }), onclick: () => set(f.restockQty - 1), text: '−' }), qty,
          el('button', { class: 'stepper__btn', type: 'button', 'aria-label': t('favorites.more', { product: name }), onclick: () => set(f.restockQty + 1), text: '+' }))),
      el('div', { class: 'field' }, el('label', { class: 'field__label', for: `al-${f.productId}`, text: t('alerts.target_label') }), alertInput),
      el('div', { class: 'row' },
        el('a', { class: 'button button--secondary', href: `#history/${encodeURIComponent(f.productId)}`, text: t('deals.history_link') }),
        el('a', { class: 'button button--plain', href: `#deals/${encodeURIComponent(f.productId)}`, text: t('deals.title') }),
        el('button', { class: 'button button--plain', type: 'button', text: t('favorites.remove'), onclick: async () => {
          const rr = await api(`/api/favorites/${encodeURIComponent(f.productId)}`, { method: 'DELETE' });
          if (rr.ok) { announce(t('favorites.removed')); favoritesView(); }
        } }))));
  }
}

function chart(points, productName = '') {
  const ns = 'http://www.w3.org/2000/svg';
  const pts = points.filter((p) => typeof p.costPerUnitHc === 'number');
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'chart'); svg.setAttribute('viewBox', '0 0 320 140'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', t('history.chart_label', { product: productName }));
  if (pts.length < 2) return svg;
  const ys = pts.map((p) => p.costPerUnitHc);
  const lo = Math.min(...ys); const hi = Math.max(...ys);
  const x = (i) => 20 + (i * 280) / (pts.length - 1);
  const y = (v) => 120 - (hi === lo ? 50 : ((v - lo) * 100) / (hi - lo));
  const line = document.createElementNS(ns, 'polyline');
  line.setAttribute('class', 'chart__line'); line.setAttribute('fill', 'none');
  line.setAttribute('points', pts.map((p, i) => `${x(i)},${y(p.costPerUnitHc)}`).join(' '));
  svg.append(line);
  pts.forEach((p, i) => {
    const c = document.createElementNS(ns, 'circle');
    c.setAttribute('class', p.costPerUnitHc === lo ? 'chart__dot chart__low' : 'chart__dot'); c.setAttribute('cx', x(i)); c.setAttribute('cy', y(p.costPerUnitHc)); c.setAttribute('r', '4');
    svg.append(c);
  });
  const txt = document.createElementNS(ns, 'text');
  txt.setAttribute('class', 'chart__text'); txt.setAttribute('x', '20'); txt.setAttribute('y', '136');
  txt.textContent = t('history.chart_low', { unitCost: unit(lo) });
  svg.append(txt);
  return svg;
}

async function historyView(productId) {
  const m = page(t('history.title'), el('p', { class: 'muted', text: t('loading') }));
  const r = await api(`/api/history/${encodeURIComponent(productId ?? '')}`);
  m.lastElementChild.remove();
  if (!r.ok) { m.append(errorBanner(r)); return; }
  const d = r.data;
  m.querySelector('h1').textContent = `${t('history.title')}: ${d.productName}`;
  if (!d.points.length) { m.append(el('p', { class: 'empty-state', text: t('history.empty') })); return; }
  m.append(el('div', { class: 'chart-facts row' },
    metric(t('history.low_label'), `${unit(d.lowestCostPerUnitHc)}${d.lowestStore ? ` · ${d.lowestStore}` : ''}`),
    metric(t('history.now_label'), unit(d.latestCostPerUnitHc))), chart(d.points, d.productName));
  const tbody = el('tbody');
  for (const p of [...d.points].reverse()) {
    tbody.append(el('tr', {}, el('td', { text: new Date(p.checkedAt).toLocaleDateString('en-US') }), el('td', { text: p.store }),
      el('td', { class: 'num', text: money(p.salePriceCents ?? p.regularPriceCents) }), el('td', { class: 'num', text: unit(p.costPerUnitHc) })));
  }
  m.append(el('div', { class: 'table-wrap', tabindex: '0' }, el('table', { class: 'table' },
    el('caption', { class: 'sr-only', text: t('history.title') }),
    el('thead', {}, el('tr', {}, ['Date', t('deal.store'), 'Price', t('deal.cost_per_unit')].map((h) => el('th', { scope: 'col', text: h })))), tbody)));
}

async function alertsView() {
  const list = el('ul', { class: 'list' });
  page(t('alerts.title'), list);
  const pushBtn = document.createElement('div');
  main().insertBefore(pushBtn, list);
  const r = await api('/api/alerts');
  if (!r.ok) { list.append(el('li', {}, errorBanner(r))); return; }
  if (!r.data.alerts.length) { list.append(el('li', { class: 'empty-state', text: t('alerts.empty') })); return; }
  for (const a of r.data.alerts) {
    const drop = a.previousBestHc ? Math.round(((a.previousBestHc - a.newCostHc) * 100) / a.previousBestHc) : null;
    list.append(el('li', { class: 'alert-row list__row' },
      el('p', { class: 'alert-row__text', text: t(a.profitHc !== null ? 'alerts.row_profit' : 'alerts.row', { product: a.productName, store: a.store, unitCost: unit(a.newCostHc), profit: unit(a.profitHc), pct: drop ?? '?' }) }),
      el('p', { class: 'alert-row__time small muted', text: when(a.createdAt) })));
  }
}

// ---------------------------------------------------------------------------
// Trip
// ---------------------------------------------------------------------------
async function tripView() {
  const out = el('div', { class: 'stack', 'aria-live': 'polite' });
  page(t('trip.title'), el('p', { text: t('trip.intro') }),
    el('button', { class: 'button button--primary button--block', type: 'button', onclick: () => plan(out), text: t('trip.plan_button') }), out);
  plan(out);
}

/** A warning's words: the app's wording when it needs no numbers, else the server's text (numbers filled in). */
function warningText(w) {
  const key = `warning.${w.code}`;
  const s = t(key);
  return s === key || /\{\w+\}/.test(s) ? w.text : s;
}

function stopCard(s, title) {
  const total = t('trip.total', { amount: money(s.totalCents) });
  const ship = s.shippingUnknown ? t('deal.shipping_unknown') : s.shippingCents ? t('deal.shipping_amount', { amount: money(s.shippingCents) }) : '';
  return el('section', { class: 'trip-stop card stack', 'aria-label': title },
    el('h3', { text: title }),
    el('p', { class: 'small', text: t('trip.covers', { count: s.covered, total: s.listSize }) }),
    el('ul', { class: 'small' }, s.lines.map((l) => el('li', { 'data-field': 'trip-line', text: t(l.leftoverUnits ? 'trip.line_extra' : 'trip.line', { qty: l.packs, product: l.productName ?? l.productId, amount: money(l.lineCents), extra: l.leftoverUnits }) }))),
    el('p', { class: 'num', 'data-field': 'trip-total', text: ship ? `${total} · ${ship}` : total }),
    s.membership?.required ? el('p', { class: 'small', text: s.membership.name ? t('trip.membership_named', { name: s.membership.name }) : t('deal.membership_needed') }) : null);
}

async function plan(out) {
  clear(out).append(el('p', { class: 'muted', text: t('loading') }));
  const r = await api('/api/trip', { method: 'POST', body: {} });
  clear(out);
  if (!r.ok) { out.append(errorBanner(r)); return; }
  const { trip } = r.data;
  if (!trip.listSize) { out.append(el('div', { class: 'empty-state stack' }, el('p', { text: t('trip.empty') }), el('a', { class: 'button button--secondary', href: '#favorites', text: t('trip.go_favorites') }))); return; }
  if (!trip.best) { out.append(el('p', { text: t('trip.add_prices_first') })); return; }
  out.append(el('h2', { text: t('trip.result_title') }), stopCard(trip.best, t('trip.suggested', { store: trip.best.store })), el('p', { class: 'small muted', text: t('trip.whole_packs') }));
  const others = trip.stops.filter((s) => s !== trip.best && s.store !== trip.best.store);
  if (others.length) out.append(el('h2', { text: t('trip.other_options') }), ...others.map((s) => stopCard(s, s.store)));
  if (trip.excluded.length) out.append(el('h2', { text: t('trip.excluded_title') }), ...trip.excluded.map((s) => stopCard(s, t('trip.excluded', { store: s.store }))));
  if (trip.uncoveredProductIds.length) out.append(el('p', { class: 'small', text: t('trip.not_covered_count', { count: trip.uncoveredProductIds.length }) }));
}

// ---------------------------------------------------------------------------
// Settings: machine prices per product, memberships, machines
// ---------------------------------------------------------------------------
async function settingsView() {
  const m = page(t('settings.title'), el('p', { class: 'muted', text: t('loading') }));
  await loadSettings();
  const pr = await api('/api/products');
  m.lastElementChild.remove();
  if (!state.settings) { m.append(errorBanner({ status: 500 })); return; }
  const s = structuredClone(state.settings);

  // Machine prices (one per product).
  const prices = el('section', { class: 'card stack', 'aria-labelledby': 'h-vend' }, el('h2', { id: 'h-vend', text: t('settings.vend_price') }), el('p', { class: 'small muted', text: t('settings.vend_price_hint') }));
  for (const p of pr.ok ? pr.data.products : []) {
    const id = `vend-${p.id}`;
    const inp = el('input', { class: 'input input--money', id, inputmode: 'decimal', autocomplete: 'off', value: p.vendPriceCents ? (p.vendPriceCents / 100).toFixed(2) : '' });
    inp.addEventListener('change', async () => {
      const c = parseCents(inp.value);
      if (Number.isNaN(c) || c === 0) { inp.setAttribute('aria-invalid', 'true'); announce(t('price.error.number')); return; }
      inp.removeAttribute('aria-invalid');
      const r = await api(`/api/products/${encodeURIComponent(p.id)}`, { method: 'PUT', body: { vendPriceCents: c } });
      announce(r.ok ? t('settings.saved') : t('error.save'));
    });
    prices.append(el('div', { class: 'field row row--between' }, el('label', { class: 'field__label grow', for: id, text: p.name }), inp));
  }

  // Memberships.
  const mem = el('section', { class: 'card stack', 'aria-labelledby': 'h-mem' }, el('h2', { id: 'h-mem', text: t('settings.memberships') }), el('p', { class: 'small muted', text: t('settings.memberships_hint') }));
  s.stores.forEach((st, i) => {
    if (!st.membershipName) return;
    const cb = el('input', { type: 'checkbox', id: `mem-${i}`, checked: st.membershipHeld });
    cb.addEventListener('change', () => { st.membershipHeld = cb.checked; });
    const fee = el('input', { class: 'input input--money', id: `fee-${i}`, inputmode: 'decimal', autocomplete: 'off', value: st.membershipAnnualFeeCents ? (st.membershipAnnualFeeCents / 100).toFixed(2) : '' });
    fee.addEventListener('change', () => { const c = parseCents(fee.value); st.membershipAnnualFeeCents = Number.isNaN(c) ? st.membershipAnnualFeeCents : c; });
    mem.append(el('div', { class: 'stack' },
      el('label', { class: 'row', for: `mem-${i}` }, cb, el('span', { text: `${st.label} (${st.membershipName})` })),
      el('div', { class: 'field' }, el('label', { class: 'field__label small', for: `fee-${i}`, text: t('settings.membership_fee_label') }), fee)));
  });

  // Machines.
  const mac = el('section', { class: 'card stack', 'aria-labelledby': 'h-mac' }, el('h2', { id: 'h-mac', text: t('settings.machines') }));
  const def = el('select', { class: 'select', id: 'def-machine' }, s.machines.map((x) => el('option', { value: x.id, selected: x.id === s.defaultMachineId, text: x.name })));
  def.addEventListener('change', () => { s.defaultMachineId = def.value; });
  mac.append(el('div', { class: 'field' }, el('label', { class: 'field__label', for: 'def-machine', text: t('settings.default_machine') }), el('p', { class: 'field__hint small', text: t('settings.default_machine_hint') }), def));
  s.machines.forEach((x, i) => {
    const county = el('select', { class: 'select', id: `county-${i}` },
      el('option', { value: 'seminole', selected: x.county === 'seminole', text: t('settings.county_seminole') }),
      el('option', { value: 'orange', selected: x.county === 'orange', text: t('settings.county_orange') }));
    county.addEventListener('change', () => { x.county = county.value; });
    const fee = el('input', { class: 'input', id: `card-${i}`, inputmode: 'decimal', value: pct(x.cardFeeBps), autocomplete: 'off' });
    fee.addEventListener('change', () => { const v = Math.round(Number(fee.value) * 100); if (Number.isFinite(v) && v >= 0 && v <= 3000) x.cardFeeBps = v; });
    mac.append(el('fieldset', { class: 'stack' }, el('legend', { text: x.name }),
      el('div', { class: 'field' }, el('label', { class: 'field__label', for: `county-${i}`, text: t('settings.county') }), county),
      el('div', { class: 'field' }, el('label', { class: 'field__label', for: `card-${i}`, text: `${t('settings.card_fee')} (%)` }), fee),
      x.divisorConfirmed ? null : el('p', { class: 'small muted', text: t('settings.divisor_note') })));
  });

  const save = el('button', { class: 'button button--primary button--block', type: 'button', text: t('action.save'), onclick: async () => {
    const body = { settings: { version: s.version, stores: s.stores, machines: s.machines, defaultMachineId: s.defaultMachineId, thresholds: s.thresholds }, etag: state.etag };
    const r = await api('/api/settings', { method: 'PUT', body });
    if (r.ok) { state.settings = r.data.settings ?? s; state.etag = r.data.etag ?? state.etag; announce(t('settings.saved')); }
    else announce(r.status === 409 ? t('settings.conflict') : t('error.save'));
  } });

  const acct = el('section', { class: 'card stack', 'aria-labelledby': 'h-acct' }, el('h2', { id: 'h-acct', text: t('settings.account') }),
    el('p', { class: 'small', text: t('settings.signed_in_as', { email: state.me?.email ?? '' }) }),
    el('button', { class: 'button button--secondary', type: 'button', onclick: logout, text: t('auth.logout.button') }));
  m.append(prices, mem, mac, save, acct);
}

boot();
