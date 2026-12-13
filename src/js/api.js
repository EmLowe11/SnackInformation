// The one way the app calls its Functions: api(path, { method, body }) → { ok, status, data }.
// 401 → one refresh, retry; still 401 → log-in page. 403 step_up_required → authenticator step.
let refreshing = null;
function here() { return location.pathname + location.search + location.hash; }
export function goLogin(hash = '') {
  location.assign(`/login.html?next=${encodeURIComponent(here())}${hash}`);
}
async function raw(path, { method = 'GET', body } = {}) {
  const init = { method, credentials: 'same-origin', headers: { Accept: 'application/json' } };
  if (body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
  const r = await fetch(path, init);
  let data = null;
  const type = r.headers.get('content-type') || '';
  if (type.includes('application/json')) { try { data = await r.json(); } catch { data = null; } }
  return { ok: r.ok, status: r.status, data, offline: r.headers.get('x-sdf-offline') === '1' };
}
export async function api(path, opts = {}, { redirect = true } = {}) {
  let res;
  try { res = await raw(path, opts); } catch { return { ok: false, status: 0, data: { error: 'network' } }; }
  if (res.status === 401 && !path.startsWith('/api/auth/')) {
    refreshing ??= raw('/api/auth/refresh', { method: 'POST' }).finally(() => { refreshing = null; });
    const rr = await refreshing.catch(() => ({ ok: false }));
    if (rr.ok) {
      try { res = await raw(path, opts); } catch { return { ok: false, status: 0, data: { error: 'network' } }; }
    }
    if (res.status === 401 && redirect) {
      navigator.serviceWorker?.controller?.postMessage({ type: 'clear-data' });
      goLogin();
    }
  }
  if (res.status === 403 && res.data?.error === 'step_up_required' && redirect) goLogin('#mfa');
  return res;
}
