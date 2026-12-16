// Agent Console (super_admin at aal2 only; every route checks again on the server).
// Self-contained: loads nothing outside /console/, so a proposed change to the app's
// own scripts or styles can't change this page (S23). Text only, never HTML.
const S = {};
const t = (k, v = {}) => (typeof S[k] === 'string' ? S[k] : k).replace(/\{(\w+)\}/g, (m, x) => (v[x] === undefined || v[x] === null ? m : String(v[x])));

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return n;
}
const clear = (n) => { while (n.firstChild) n.removeChild(n.firstChild); return n; };
const main = () => document.getElementById('main');
const cents = (c) => (c === null || c === undefined ? '—' : `$${Math.floor(c / 100)}.${String(c % 100).padStart(2, '0')}`);
function toast(text) {
  const live = clear(document.getElementById('toast'));
  live.append(el('div', { class: 'toast', text }));
  setTimeout(() => clear(live), 5000);
}

async function call(path, { method = 'GET', body } = {}) {
  const init = { method, credentials: 'same-origin', headers: { Accept: 'application/json' } };
  if (body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
  let r;
  try { r = await fetch(path, init); } catch { return { ok: false, status: 0, data: { error: 'network' } }; }
  if (r.status === 401 && !path.startsWith('/api/auth/')) {
    const rr = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'same-origin' }).catch(() => null);
    if (rr && rr.ok) return call(path, { method, body });
    location.assign(`/login.html?next=${encodeURIComponent('/agents.html' + location.hash)}`);
  }
  let data = null;
  try { data = await r.json(); } catch { /* not json */ }
  return { ok: r.ok, status: r.status, data };
}

function header() {
  const h = clear(document.getElementById('header'));
  h.append(el('a', { class: 'app-header__brand', href: '/' }, el('span', { class: 'app-header__title', text: t('app.name') })),
    el('nav', { class: 'app-header__nav', 'aria-label': 'Site' },
      el('a', { class: 'app-header__link', href: '/', text: t('header.back') }),
      el('a', { class: 'app-header__link', href: '/how-it-works.html', text: t('header.how_it_works') }),
      el('a', { class: 'app-header__link', href: '/resources.html', text: t('header.resources') }),
      el('a', { class: 'app-header__link', href: '/agents.html', 'aria-current': 'page', text: t('header.agents') })));
  clear(document.getElementById('footer')).append(el('nav', { 'aria-label': 'Footer' },
    el('a', { href: '/how-it-works.html', text: t('header.how_it_works') }), ' · ', el('a', { href: '/resources.html', text: t('header.resources') })),
  el('p', { class: 'small muted', text: t('footer.copy', { year: new Date().getFullYear() }) }));
}

function page(title, ...kids) {
  const m = clear(main());
  m.append(el('h1', { text: title }), ...kids);
  m.focus({ preventScroll: true });
  return m;
}
const errBox = (text) => el('div', { class: 'banner banner--error', role: 'alert', text });

// ---------------------------------------------------------------------------
// List: spend, proposals waiting, agents
// ---------------------------------------------------------------------------
async function listView() {
  const m = page(t('console.title'), el('p', { text: t('console.intro') }));
  const [agents, usage, props] = await Promise.all([call('/api/agents'), call('/api/usage'), call('/api/proposals')]);
  if (!agents.ok) {
    m.append(errBox(agents.status === 403 ? t('auth.agents.no_access') : agents.status === 503 ? t('console.disabled') : t('error.load')));
    return;
  }
  if (!agents.data.enabled) m.append(el('div', { class: 'banner banner--info', role: 'status', text: t('console.disabled') }));
  if (usage.ok) {
    const u = usage.data;
    const lim = (x) => (x.limitCents ? t('console.usage.of', { spent: cents(x.spentCents), limit: cents(x.limitCents) }) : cents(x.spentCents));
    m.append(el('section', { class: 'spend card', 'aria-labelledby': 'h-spend' }, el('h2', { id: 'h-spend', text: t('console.usage.title') }),
      el('p', { 'data-field': 'spend', text: t('console.spend_strip', { today: lim(u.today), month: lim(u.thisMonth) }) })));
  } else m.append(el('p', { class: 'small muted', text: t('console.usage.unavailable') }));

  if (props.ok && props.data.proposals.length) {
    const ul = el('ul', { class: 'list' });
    for (const p of props.data.proposals) {
      ul.append(el('li', { class: 'list__row' }, el('a', { href: `#proposal/${encodeURIComponent(p.id)}`, text: t('console.proposal_card', { title: p.title, count: p.files.length }) }),
        el('span', { class: 'small muted', text: ` · ${p.agent} · ${statusText(p.status)}` })));
    }
    m.append(el('section', { class: 'card stack', 'aria-labelledby': 'h-props' }, el('h2', { id: 'h-props', text: t('console.proposal.list_title') }), ul));
  }

  const ul = el('ul', { class: 'stack', 'aria-label': t('console.title') });
  for (const a of agents.data.agents) {
    ul.append(el('li', {}, el('article', { class: 'agent-card card stack', 'data-agent': a.name },
      el('h2', { class: 'agent-card__name', text: a.displayName }),
      el('p', { class: 'small muted', text: a.description }),
      el('dl', { class: 'agent-card__meta small' },
        el('dt', { text: t('console.agent.model') }), el('dd', { 'data-field': 'model', text: `${a.model}${a.effort ? ` · ${a.effort}` : ''}` }),
        el('dt', { text: t('console.agent.personality') }), el('dd', { 'data-field': 'personality', text: a.personality }),
        el('dt', { text: t('console.agent.knowledge') }), el('dd', { 'data-field': 'knowledge', text: `${a.knowledge ?? '—'} (${a.knowledgeFiles} files)` })),
      el('a', { class: 'button button--primary', href: `#chat/${encodeURIComponent(a.name)}`, text: t('console.agent.open', { name: a.displayName }) }))));
  }
  m.append(ul);
}

function statusText(s) {
  return { pending: t('console.proposal.status_pending'), committed: t('console.proposal.status_approved'), rejected: t('console.proposal.status_rejected'), stale: t('console.proposal.status_stale') }[s] ?? s;
}

// ---------------------------------------------------------------------------
// Chat (server-sent events over a POST)
// ---------------------------------------------------------------------------
const convo = {};
async function chatView(name) {
  const log = el('ol', { class: 'chat stack', 'aria-live': 'polite', 'aria-label': t('console.chat.label', { name }) });
  const input = el('textarea', { class: 'textarea', id: 'msg', rows: '3', maxlength: '8000', placeholder: t('console.chat.placeholder', { name }) });
  const send = el('button', { class: 'button button--primary', type: 'submit', text: t('console.chat.send') });
  const form = el('form', { class: 'chat-composer stack' }, el('label', { class: 'sr-only', for: 'msg', text: t('console.chat.label', { name }) }), input,
    el('div', { class: 'row row--between' },
      el('button', { class: 'button button--plain', type: 'button', text: t('console.chat.new'), onclick: () => { delete convo[name]; chatView(name); } }), send));
  page(t('console.chat.title', { name }), el('p', {}, el('a', { href: '#', text: t('header.back') })), el('p', { class: 'small muted', text: t('console.chat.text_only') }), log, form);
  input.focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    log.append(el('li', { class: 'chat-msg chat-msg--user' }, el('span', { class: 'chat-msg__who', text: `${t('console.chat.you')}: ` }), text));
    await stream(name, { message: text }, log, send);
  });
}

async function stream(name, body, log, send) {
  send.disabled = true;
  const reply = el('span', { class: 'chat-msg__text' });
  const item = el('li', { class: 'chat-msg', 'aria-busy': 'true' }, el('span', { class: 'chat-msg__who', text: `${name}: ` }), reply);
  const status = el('p', { class: 'small muted', role: 'status', text: t('console.chat.working', { name }) });
  log.append(item, status);
  let res;
  try {
    res = await fetch(`/api/agents/${encodeURIComponent(name)}/chat`, {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify(convo[name] ? { conversationId: convo[name], ...body } : body),
    });
  } catch { status.textContent = t('console.needs_connection'); send.disabled = false; return; }
  if (!res.ok || !res.body) {
    let code = '';
    try { code = (await res.json()).error; } catch { /* */ }
    if (res.status === 401) location.assign(`/login.html?next=${encodeURIComponent('/agents.html' + location.hash)}`);
    if (res.status === 403 && code === 'step_up_required') location.assign(`/login.html?next=${encodeURIComponent('/agents.html' + location.hash)}#mfa`);
    status.textContent = res.status === 429 ? t('console.chat.budget_day') : res.status === 503 ? t('console.disabled') : t('console.chat.error');
    item.removeAttribute('aria-busy'); send.disabled = false;
    return;
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let needsContinue = false;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
      const ev = /^event: (.*)$/m.exec(chunk)?.[1];
      const raw = /^data: (.*)$/m.exec(chunk)?.[1];
      let data = {};
      try { data = raw ? JSON.parse(raw) : {}; } catch { continue; }
      if (ev === 'meta') convo[name] = data.conversationId;
      else if (ev === 'text') reply.textContent += data.text;
      else if (ev === 'status') status.textContent = t('console.chat.working', { name });
      else if (ev === 'proposal') {
        log.append(el('li', { class: 'chat-msg' }, el('a', { class: 'button button--secondary', href: `#proposal/${encodeURIComponent(data.id)}`, text: t('console.proposal_card', { title: data.title, count: Array.isArray(data.files) ? data.files.length : data.files }) })));
      } else if (ev === 'error') status.textContent = data.code === 'budget_exceeded' ? t('console.chat.budget_day') : t('console.chat.error');
      else if (ev === 'done') {
        needsContinue = data.needsContinue === true;
        status.textContent = data.stopReason === 'refusal' ? t('console.chat.refusal') : data.stopReason === 'max_tokens' ? t('console.chat.max_tokens') : needsContinue ? t('console.chat.paused') : '';
      }
    }
  }
  item.removeAttribute('aria-busy');
  send.disabled = false;
  if (needsContinue) {
    const b = el('button', { class: 'button button--secondary', type: 'button', text: t('action.continue') });
    b.addEventListener('click', () => { b.remove(); stream(name, { continue: true }, log, send); });
    status.after(b);
  }
}

// ---------------------------------------------------------------------------
// Proposal: full diff, Approve with authenticator code, Reject
// ---------------------------------------------------------------------------
function diffFile(f) {
  const pre = el('pre', { class: 'diff__code', tabindex: '0', 'aria-label': f.path });
  for (const h of f.hunks) {
    pre.append(el('span', { class: 'diff-line diff-line--ctx' }, el('span', { class: 'diff-line__gutter', 'aria-hidden': 'true', text: '@@' }), el('span', { class: 'diff-line__text', text: `-${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines}` })), '\n');
    for (const line of h.lines) {
      const sign = line[0];
      const kind = sign === '+' ? 'add' : sign === '-' ? 'del' : 'ctx';
      const lead = kind === 'add' ? `${t('console.diff.line_added')}: ` : kind === 'del' ? `${t('console.diff.line_removed')}: ` : '';
      pre.append(el('span', { class: `diff-line diff-line--${kind}` },
        el('span', { class: 'diff-line__gutter', 'aria-hidden': 'true', text: kind === 'add' ? '+' : kind === 'del' ? '−' : ' ' }),
        lead ? el('span', { class: 'sr-only', text: lead }) : null,
        el('span', { class: 'diff-line__text', text: line.slice(1) })), '\n');
    }
  }
  const label = f.action === 'create' ? t('console.diff.new_file') : f.action === 'delete' ? t('console.diff.deleted_file') : '';
  return el('section', { class: 'diff__file stack', 'data-path': f.path },
    el('h3', { text: `${f.path}${label ? ` (${label})` : ''}` }),
    el('p', { class: 'small', text: `${t('console.diff.added')} ${f.added} · ${t('console.diff.removed')} ${f.removed}` }), pre);
}

async function proposalView(id) {
  const m = page(t('console.proposal.title'), el('p', {}, el('a', { href: '#', text: t('header.back') })));
  const r = await call(`/api/proposals/${encodeURIComponent(id)}`);
  if (!r.ok) { m.append(errBox(r.status === 404 ? t('error.not_found') : t('error.load'))); return; }
  const p = r.data.proposal;
  m.append(el('h2', { text: p.title }),
    el('p', { class: 'small', text: `${t('console.proposal.from', { name: p.agent })} · ${statusText(p.status)}` }),
    p.summary ? el('p', { text: p.summary }) : null,
    el('p', { class: 'small muted', text: t('console.base', { sha: (p.baseSha ?? '').slice(0, 12) }) }));
  const diff = el('div', { class: 'diff stack', 'aria-label': t('console.diff.title') });
  for (const f of p.diff) diff.append(diffFile(f));
  if (!p.diff.length) diff.append(el('p', { text: t('console.diff.none') }));
  m.append(el('h2', { text: t('console.diff.title') }), diff);
  if (p.status === 'committed') {
    m.append(el('p', { class: 'banner banner--info', role: 'status', text: t('console.approved', { sha: (p.commitSha ?? '').slice(0, 12) }) }));
    return;
  }
  if (p.status === 'stale') m.append(el('p', { class: 'banner banner--info', text: t('console.stale') }));
  if (p.nonce && p.status === 'pending') {
    m.append(el('div', { class: 'row' },
      el('button', { class: 'button button--primary', type: 'button', text: t('action.approve'), onclick: () => approveDialog(p) }),
      el('button', { class: 'button button--danger', type: 'button', text: t('console.reject.button'), onclick: async () => {
        const rr = await call(`/api/proposals/${encodeURIComponent(p.id)}/reject`, { method: 'POST', body: { nonce: p.nonce } });
        toast(rr.ok ? t('console.reject.done') : t('error.generic'));
        if (rr.ok) proposalView(p.id);
      } })));
  }
}

function approveDialog(p) {
  const layer = clear(document.getElementById('layer'));
  const opener = document.activeElement;
  const code = el('input', { class: 'input input--code', id: 'totp', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '6', pattern: '[0-9]{6}' });
  const err = el('p', { class: 'field__error small', id: 'totp-err', role: 'alert', hidden: true });
  const ok = el('button', { class: 'button button--primary', type: 'submit', text: t('console.approve.confirm') });
  const cancel = el('button', { class: 'button button--secondary', type: 'button', text: t('action.cancel') });
  const form = el('form', { class: 'dialog stack', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'dlg-title' },
    el('h2', { id: 'dlg-title', text: t('console.approve.dialog_title') }),
    el('p', { text: t('console.approve.dialog_body', { count: p.files.length, branch: 'main' }) }),
    el('div', { class: 'field' }, el('label', { class: 'field__label', for: 'totp', text: t('console.approve.code_label') }), code, err),
    el('div', { class: 'dialog__actions row' }, cancel, ok));
  const close = () => { clear(layer); document.removeEventListener('keydown', onKey); opener?.focus?.(); };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
    if (e.key === 'Tab') { // focus trap
      const f = [...form.querySelectorAll('input,button')].filter((x) => !x.disabled);
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  };
  document.addEventListener('keydown', onKey);
  cancel.addEventListener('click', close);
  layer.append(el('div', { class: 'dialog-backdrop' }), form);
  code.focus();
  let sent = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (sent) return; // one click, one commit (the server also claims the proposal)
    const v = code.value.replace(/\s/g, '');
    if (!/^\d{6}$/.test(v)) { err.textContent = t('console.approve.wrong_code'); err.hidden = false; code.setAttribute('aria-invalid', 'true'); return; }
    sent = true; ok.disabled = true; ok.textContent = t('console.approve.working');
    const r = await call(`/api/proposals/${encodeURIComponent(p.id)}/approve`, { method: 'POST', body: { totp: v, nonce: p.nonce } });
    if (r.ok) { close(); toast(t('console.approved', { sha: (r.data.proposal.commitSha ?? '').slice(0, 12) })); proposalView(p.id); return; }
    sent = false; ok.disabled = false; ok.textContent = t('console.approve.confirm');
    const c = r.data?.error;
    err.textContent = c === 'code_invalid' || c === 'step_up_required' ? t('console.approve.wrong_code') : c === 'path_denied' ? t('console.approve.blocked') : c === 'proposal_stale' ? t('console.stale') : t('console.approve.failed');
    err.hidden = false;
  });
}

function route() {
  const [name, arg] = location.hash.replace(/^#/, '').split('/');
  if (name === 'chat' && arg) return chatView(decodeURIComponent(arg));
  if (name === 'proposal' && arg) return proposalView(decodeURIComponent(arg));
  return listView();
}

(async () => {
  try { Object.assign(S, await (await fetch('/console/strings.json', { credentials: 'same-origin' })).json()); } catch { /* keys show */ }
  header();
  const me = await call('/api/me');
  if (!me.ok) return;
  if (me.data.role !== 'super_admin') { page(t('auth.no_access.title'), el('p', { text: t('auth.agents.no_access') })); return; }
  if (me.data.aal !== 'aal2') { location.assign(`/login.html?next=${encodeURIComponent('/agents.html')}#mfa`); return; }
  window.addEventListener('hashchange', route);
  route();
})();
