// Log in, Continue with Google, sign up, check email, forgot, set new password, authenticator
// (set up and code), no access. Tokens never reach this page: the server sets HttpOnly cookies.
import { loadStrings, t } from '../strings.js';
import { el, clear } from '../ui.js';
import { renderHeader, renderFooter } from '../shell.js';

const main = () => document.getElementById('main');

/** Only same-site paths are allowed after log in (no open redirect). */
function nextPath() {
  const n = new URLSearchParams(location.search).get('next') || '/';
  return /^\/(?!\/)[^\\\s]*$/.test(n) && !n.startsWith('/login.html') && !n.startsWith('/api/') ? n : '/';
}
async function post(path, body) {
  try {
    const r = await fetch(path, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body ?? {}) });
    let data = null;
    try { data = await r.json(); } catch { /* empty */ }
    return { ok: r.ok, status: r.status, data };
  } catch { return { ok: false, status: 0, data: null }; }
}
async function me() {
  try {
    const r = await fetch('/api/me', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    return r.ok ? r.json() : null;
  } catch { return null; }
}
function card(title, ...body) {
  const m = clear(main());
  m.append(el('section', { class: 'auth-card stack', 'aria-labelledby': 'auth-title' },
    el('h1', { id: 'auth-title', text: title }), ...body));
  m.querySelector('input')?.focus();
  return m;
}
function field(id, label, attrs) {
  return el('div', { class: 'field' }, el('label', { class: 'field__label', for: id, text: label }), el('input', { class: 'input', id, name: id, ...attrs }));
}
function errorBox() { return el('p', { class: 'banner banner--error', role: 'alert', id: 'auth-error', hidden: true }); }
function showErr(text) { const e = document.getElementById('auth-error'); e.textContent = text; e.hidden = false; }
function busy(btn, on, label) { btn.disabled = on; btn.setAttribute('aria-busy', on ? 'true' : 'false'); if (label) btn.textContent = label; }
function passwordToggle(input) {
  const b = el('button', { class: 'button button--plain', type: 'button', 'aria-controls': input.id, text: t('action.show_password') });
  b.addEventListener('click', () => { const show = input.type === 'password'; input.type = show ? 'text' : 'password'; b.textContent = show ? t('action.hide_password') : t('action.show_password'); });
  return b;
}
function link(hash, text) { return el('a', { href: hash, text }); }

function errText(r, fallback) {
  if (r.status === 0) return t('auth.error.network');
  if (r.status === 429) return t('auth.error.too_many');
  if (r.data?.error === 'weak_password') return t('auth.error.weak_password');
  if (r.data?.error === 'email_invalid') return t('auth.error.email_invalid');
  return t(fallback);
}

async function afterLogin(mfa) {
  if (mfa === 'required') { location.hash = '#mfa'; return route(); }
  const who = await me();
  if (who && who.role === 'super_admin' && !who.mfaEnrolled) { location.hash = '#mfa'; return route(); }
  location.assign(nextPath());
}

function loginView() {
  const form = el('form', { class: 'stack', novalidate: true },
    errorBox(),
    field('email', t('auth.login.email'), { type: 'email', autocomplete: 'username', required: true, inputmode: 'email' }),
    field('password', t('auth.login.password'), { type: 'password', autocomplete: 'current-password', required: true }));
  const pw = form.querySelector('#password');
  pw.after(passwordToggle(pw));
  const btn = el('button', { class: 'button button--primary button--block', type: 'submit', text: t('auth.login.button') });
  form.append(btn);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = form.querySelector('#email').value.trim();
    const password = pw.value;
    if (!email || !password) return showErr(t('auth.error.login'));
    busy(btn, true, t('auth.login.working'));
    const r = await post('/api/auth/login', { email, password });
    busy(btn, false, t('auth.login.button'));
    if (!r.ok) return showErr(errText(r, 'auth.error.login'));
    afterLogin(r.data?.mfa);
  });
  card(t('auth.login.title'), form,
    el('a', { class: 'button button--secondary button--block', href: '/api/auth/google', text: t('auth.login.google') }),
    el('p', { class: 'row row--between small' }, link('#forgot', t('auth.login.forgot_link')), link('#signup', t('auth.login.to_signup'))));
  if (location.hash === '#google-failed') showErr(t('auth.error.google'));
}

function signupView() {
  const form = el('form', { class: 'stack', novalidate: true },
    errorBox(),
    field('email', t('auth.login.email'), { type: 'email', autocomplete: 'username', required: true, inputmode: 'email' }),
    field('password', t('auth.login.password'), { type: 'password', autocomplete: 'new-password', required: true, minlength: '12', 'aria-describedby': 'pw-hint' }),
    el('p', { class: 'field__hint small', id: 'pw-hint', text: t('auth.signup.password_hint') }));
  const pw = form.querySelector('#password');
  pw.after(passwordToggle(pw));
  const btn = el('button', { class: 'button button--primary button--block', type: 'submit', text: t('auth.signup.button') });
  form.append(btn);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = form.querySelector('#email').value.trim();
    if (!email.includes('@')) return showErr(t('auth.error.email_invalid'));
    if (pw.value.length < 12) return showErr(t('auth.error.weak_password'));
    busy(btn, true);
    const r = await post('/api/auth/signup', { email, password: pw.value });
    busy(btn, false);
    if (!r.ok) return showErr(errText(r, 'error.generic'));
    location.hash = '#check-email'; route();
  });
  card(t('auth.signup.title'), form,
    el('a', { class: 'button button--secondary button--block', href: '/api/auth/google', text: t('auth.login.google') }),
    el('p', { class: 'small' }, link('#login', t('auth.signup.to_login'))));
}

function checkEmailView() {
  card(t('auth.check_email.title'), el('p', { text: t('auth.check_email.body_generic') }), el('p', {}, link('#login', t('auth.signup.to_login'))));
}

function forgotView() {
  const form = el('form', { class: 'stack', novalidate: true }, errorBox(),
    field('email', t('auth.login.email'), { type: 'email', autocomplete: 'username', required: true, inputmode: 'email' }));
  const btn = el('button', { class: 'button button--primary button--block', type: 'submit', text: t('auth.forgot.button') });
  form.append(btn);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    busy(btn, true);
    const r = await post('/api/auth/forgot', { email: form.querySelector('#email').value.trim() });
    busy(btn, false);
    if (!r.ok && r.status !== 200) return showErr(errText(r, 'error.generic'));
    card(t('auth.forgot.title'), el('p', { role: 'status', text: t('auth.forgot.sent') }), el('p', {}, link('#login', t('auth.signup.to_login'))));
  });
  card(t('auth.forgot.title'), el('p', { text: t('auth.forgot.body') }), form, el('p', { class: 'small' }, link('#login', t('auth.signup.to_login'))));
}

function resetView() {
  const form = el('form', { class: 'stack', novalidate: true }, errorBox(),
    field('password', t('auth.login.password'), { type: 'password', autocomplete: 'new-password', required: true, minlength: '12', 'aria-describedby': 'pw-hint' }),
    el('p', { class: 'field__hint small', id: 'pw-hint', text: t('auth.signup.password_hint') }));
  const pw = form.querySelector('#password');
  pw.after(passwordToggle(pw));
  const btn = el('button', { class: 'button button--primary button--block', type: 'submit', text: t('auth.reset.button') });
  form.append(btn);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (pw.value.length < 12) return showErr(t('auth.error.weak_password'));
    busy(btn, true);
    const r = await post('/api/auth/reset', { password: pw.value });
    busy(btn, false);
    if (r.status === 403 && r.data?.error === 'step_up_required') { location.hash = '#mfa'; return route(); }
    if (!r.ok) return showErr(errText(r, r.status === 401 || r.status === 403 ? 'auth.error.link_expired' : 'error.generic'));
    card(t('auth.reset.title'), el('p', { role: 'status', text: t('auth.reset.done') }), el('p', {}, link('#login', t('auth.signup.to_login'))));
  });
  card(t('auth.reset.title'), form);
}

async function mfaView() {
  const who = await me();
  if (!who) { location.hash = '#login'; return route(); }
  const codeForm = (factorId) => {
    const form = el('form', { class: 'stack', novalidate: true }, errorBox(),
      field('code', t('auth.mfa.code_label'), { class: 'input input--code', inputmode: 'numeric', autocomplete: 'one-time-code', pattern: '[0-9]{6}', maxlength: '6', required: true }));
    const btn = el('button', { class: 'button button--primary button--block', type: 'submit', text: t('auth.mfa.verify') });
    form.append(btn);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const code = form.querySelector('#code').value.replace(/\s/g, '');
      if (!/^\d{6}$/.test(code)) return showErr(t('auth.mfa.wrong_code'));
      busy(btn, true);
      const r = await post('/api/auth/mfa/verify', factorId ? { code, factorId } : { code });
      busy(btn, false);
      if (!r.ok) return showErr(r.status === 429 ? t('auth.error.too_many') : t('auth.mfa.wrong_code'));
      location.assign(nextPath());
    });
    return form;
  };
  if (who.mfaEnrolled) {
    card(t('auth.mfa.stepup_title'), el('p', { text: t('auth.mfa.stepup_body') }), codeForm(null));
    return;
  }
  const start = el('button', { class: 'button button--primary button--block', type: 'button', text: t('auth.mfa.setup_button') });
  card(t('auth.mfa.setup_title'), el('p', { text: t('auth.mfa.setup_body') }), errorBox(), start);
  start.addEventListener('click', async () => {
    busy(start, true);
    const r = await post('/api/auth/mfa/enroll', {});
    busy(start, false);
    if (!r.ok) return showErr(r.status === 409 ? t('auth.mfa.stepup_body') : t('error.generic'));
    const qr = typeof r.data.qrCode === 'string' && r.data.qrCode.startsWith('data:image/svg+xml') ? el('img', { src: r.data.qrCode, alt: 'QR code for your authenticator app', width: '200', height: '200' }) : null;
    card(t('auth.mfa.setup_title'), el('p', { text: t('auth.mfa.setup_body') }), qr,
      el('p', { class: 'small' }, el('span', { text: `${t('auth.mfa.secret_label')}: ` }), el('code', { class: 'input--code', text: r.data.secret })),
      codeForm(r.data.factorId));
  });
}

async function noAccessView() {
  let browse = false;
  try { browse = (await (await fetch('/api/public/status', { credentials: 'omit' })).json()).enabled === true; } catch { /* off */ }
  card(t('auth.no_access.title'), el('p', { text: t('auth.no_access.body') }),
    browse ? el('a', { class: 'button button--primary button--block', href: '/#deals', text: t('deals.title') }) : null,
    el('button', { class: 'button button--secondary', type: 'button', text: t('auth.logout.button'), onclick: async () => { await post('/api/auth/logout'); location.hash = '#login'; route(); } }));
}

const VIEWS = { login: loginView, 'google-failed': loginView, signup: signupView, 'check-email': checkEmailView, forgot: forgotView, reset: resetView, mfa: mfaView, 'no-access': noAccessView };
function route() { (VIEWS[location.hash.replace(/^#/, '')] ?? loginView)(); }

(async () => {
  await loadStrings();
  renderHeader();
  renderFooter();
  // A new log-in clears the last person's saved deals from this phone.
  navigator.serviceWorker?.controller?.postMessage({ type: 'clear-data' });
  window.addEventListener('hashchange', route);
  route();
})();
