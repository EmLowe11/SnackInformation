// Header and footer shared by every page (app, How it works, Resources).
import { el, clear, svgIcon } from './ui.js';
import { t } from './strings.js';

const CROWN = 'M3 18h18v2H3zM3 7l4.5 4L12 4l4.5 7L21 7l-1.5 9h-15z';
const BELL = 'M12 22a2 2 0 0 0 2-2h-4a2 2 0 0 0 2 2zm6-6V11a6 6 0 0 0-5-5.9V4a1 1 0 1 0-2 0v1.1A6 6 0 0 0 6 11v5l-2 2v1h16v-1z';

export function renderHeader({ showAgents = false, showBell = false, alertCount = 0, showLogin = false } = {}) {
  const h = clear(document.getElementById('header'));
  const brand = el('a', { class: 'app-header__brand', href: '/' },
    svgIcon(CROWN, 'app-header__crest'),
    el('span', { class: 'app-header__title', text: t('app.name') }));
  const nav = el('nav', { class: 'app-header__nav', 'aria-label': 'Site' },
    el('a', { class: 'app-header__link', href: '/how-it-works.html', text: t('header.how_it_works') }),
    el('a', { class: 'app-header__link', href: '/resources.html', text: t('header.resources') }),
    showAgents ? el('a', { class: 'app-header__link', href: '/agents.html', text: t('header.agents') }) : null,
    showLogin ? el('a', { class: 'app-header__link', href: '/login.html', text: t('auth.login.button') }) : null,
    showBell ? el('a', { class: 'app-header__bell', href: '/#alerts', 'aria-label': alertCount ? `${t('alerts.title')}, ${alertCount}` : t('alerts.title') }, svgIcon(BELL)) : null);
  h.append(brand, nav);
}

export function renderFooter({ showAgents = true } = {}) {
  const f = clear(document.getElementById('footer'));
  f.append(el('nav', { 'aria-label': 'Footer' },
    el('a', { href: '/how-it-works.html', text: t('header.how_it_works') }), ' · ',
    el('a', { href: '/resources.html', text: t('header.resources') }),
    showAgents ? ' · ' : null, showAgents ? el('a', { href: '/agents.html', text: t('header.agents') }) : null),
  el('p', { class: 'small muted', text: t('footer.copy', { year: new Date().getFullYear() }) }));
}
