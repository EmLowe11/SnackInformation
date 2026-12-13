// How it works and Resources: rendered from Jade's JSON. Public pages, no business data.
import { loadStrings, t } from './strings.js';
import { el, clear, safeHref } from './ui.js';
import { renderHeader, renderFooter } from './shell.js';

async function getJson(url) {
  const r = await fetch(url, { credentials: 'same-origin' });
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}

async function howItWorks(main) {
  const d = await getJson('/content/how-it-works.json');
  main.append(el('h1', { text: d.title }), el('p', { text: d.intro }));
  for (const s of d.sections ?? []) {
    const sec = el('section', { class: 'card stack', id: s.id, 'aria-labelledby': `h-${s.id}` },
      el('h2', { id: `h-${s.id}`, text: s.heading }), el('p', { text: s.body }));
    if (Array.isArray(s.steps) && s.steps.length) sec.append(el('ol', {}, s.steps.map((x) => el('li', { text: x }))));
    main.append(sec);
  }
}

async function resources(main) {
  const d = await getJson('/data/resources.json');
  main.append(el('h1', { text: d.title }), el('p', { text: d.intro }));
  for (const g of d.groups ?? []) {
    const list = el('ul', { class: 'list' });
    for (const it of g.items ?? []) {
      const href = safeHref(it.url);
      list.append(el('li', { class: 'list__row stack' },
        href ? el('a', { href, target: '_blank', rel: 'noopener noreferrer', text: it.name, 'aria-label': `${it.name} (${t('resources.opens_new_tab')})` }) : el('span', { text: it.name }),
        it.note ? el('span', { class: 'small muted', text: it.note }) : null));
    }
    main.append(el('section', { class: 'card stack', 'aria-labelledby': `g-${g.id}` }, el('h2', { id: `g-${g.id}`, text: g.heading }), list));
  }
  const attr = safeHref(d.attribution_url);
  main.append(el('p', { class: 'small' }, attr ? el('a', { href: attr, target: '_blank', rel: 'noopener noreferrer', text: d.attribution }) : d.attribution));
}

async function start() {
  await loadStrings();
  renderHeader();
  renderFooter();
  const main = clear(document.getElementById('main'));
  const which = document.body.dataset.page;
  try {
    if (which === 'how') await howItWorks(main);
    else await resources(main);
  } catch {
    main.append(el('div', { class: 'banner banner--error', role: 'alert', text: t('error.load') }));
  }
}
start();
