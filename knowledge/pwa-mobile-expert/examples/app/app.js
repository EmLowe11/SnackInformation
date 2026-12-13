const status = document.getElementById('status');
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js');

// Ask the service worker to empty the saved-data cache, and wait for it (3 s at most).
// Call with 'logout' on log out and with 'login' after a successful log in.
async function clearOfflineData(type) {
  try {
    const sw = (await navigator.serviceWorker.ready).active;
    await new Promise((resolve) => {
      const ch = new MessageChannel();
      ch.port1.onmessage = () => resolve();
      sw.postMessage({ type }, [ch.port2]);
      setTimeout(resolve, 3000);
    });
  } catch {
    await caches.delete('data-v2');                          // no service worker: clear it from the page
  }
}

document.getElementById('logout').addEventListener('click', async () => {
  try {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
  } catch { /* offline: still forget saved data on this phone */ }
  await clearOfflineData('logout');
  location.assign('/');
});

try {
  const res = await fetch('/api/prices', { credentials: 'same-origin' });
  if (res.status === 401) {
    status.textContent = 'Signed out. Log in to see prices.'; // the service worker already cleared saved data
  } else if (!res.ok) {
    status.textContent = 'Could not load prices. Try again.';
  } else {
    const data = await res.json();
    const from = res.headers.get('x-from-cache') ? ` (offline copy from ${data.checkedAt})` : '';
    status.textContent = `${data.count} prices${from}`; // textContent, never innerHTML
  }
} catch {
  status.textContent = 'Offline and no saved prices yet.';
}
