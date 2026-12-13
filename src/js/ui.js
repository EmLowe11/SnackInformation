// Tiny DOM helpers. Text goes in with textContent only (CSP + safe rendering).
export function el(tag, attrs = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    n.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return n;
}
export function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); return n; }
export function announce(text) {
  const live = document.getElementById('toast');
  if (!live) return;
  clear(live).append(el('div', { class: 'toast', text }));
  setTimeout(() => clear(live), 4000);
}
/** Only http(s) links to other sites, opened safely in a new tab. */
export function safeHref(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch { return null; }
}
export function svgIcon(pathD, cls = 'icon') {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', cls); s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false');
  const p = document.createElementNS(ns, 'path'); p.setAttribute('d', pathD); p.setAttribute('fill', 'currentColor');
  s.append(p);
  return s;
}
