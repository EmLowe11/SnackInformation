// Display formatting only. Every number comes from the server as an integer (cents, Hc, bps).
export function money(cents) {
  if (cents === null || cents === undefined) return '';
  const neg = cents < 0;
  const v = Math.abs(cents);
  return `${neg ? '−' : ''}$${Math.floor(v / 100).toLocaleString('en-US')}.${String(v % 100).padStart(2, '0')}`;
}
/** Hundredths of a cent as dollars to 4 places ("$0.3796"): Morgan's display (money.ts WORKED_EXAMPLE). */
export function unit(hc) {
  if (hc === null || hc === undefined) return '';
  const v = Math.abs(hc);
  return `${hc < 0 ? '−' : ''}$${Math.floor(v / 10000)}.${String(v % 10000).padStart(4, '0')}`;
}
/** Basis points as a percent with one decimal ("13.7"), rounded half up. */
export function pct(bps) {
  if (bps === null || bps === undefined) return '';
  const tenths = Math.round(Math.abs(bps) / 10);
  return `${bps < 0 ? '-' : ''}${Math.floor(tenths / 10)}.${tenths % 10}`;
}
export function when(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 30) return `${days} days ago`;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
/** Dollars typed by the owner → integer cents, or null. Rejects anything but plain numbers. */
export function parseCents(text) {
  const s = String(text ?? '').trim().replace(/^\$/, '');
  if (s === '') return null;
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(s)) return NaN;
  const [d, c = ''] = s.split('.');
  return Number(d) * 100 + Number((c + '00').slice(0, 2));
}
