const status = document.getElementById('status');
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js');
try {
  const res = await fetch('/api/prices');
  const data = await res.json();
  const from = res.headers.get('x-from-cache') ? ` (offline copy from ${data.checkedAt})` : '';
  status.textContent = `${data.count} prices${from}`; // textContent, never innerHTML
} catch {
  status.textContent = 'Offline and no saved prices yet.';
}
