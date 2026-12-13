// Registers the service worker and shows an offline banner. Push opt-in is a later step (open item).
import { t } from './strings.js';
import { el, clear } from './ui.js';

function banner() {
  const b = document.getElementById('banner');
  if (!b) return;
  clear(b);
  if (!navigator.onLine) b.append(el('div', { class: 'banner banner--offline', role: 'status', text: t('offline.title') }));
}

export function initPwa() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
  window.addEventListener('online', banner);
  window.addEventListener('offline', banner);
  banner();
}
