// Builds a deal card from untrusted data without innerHTML.
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
export function formatCents(cents) {
  if (!Number.isInteger(cents)) throw new TypeError('cents must be an integer');
  return cents < 100 ? `${cents}¢` : usd.format(cents / 100);
}
export function safeHttpsUrl(raw) {
  try { const u = new URL(raw); return u.protocol === 'https:' ? u.href : null; } catch { return null; }
}
export function dealCard(doc, deal) {
  const card = doc.createElement('article');
  card.className = 'card';
  const h = doc.createElement('h2');
  h.textContent = deal.productName;                    // untrusted: text only
  const p = doc.createElement('p');
  const each = Math.round(deal.salePriceCents / deal.unitsPerPack);
  p.textContent = `${formatCents(deal.salePriceCents)} · ${formatCents(each)} each · ${deal.store}`;
  card.append(h, p);
  const href = safeHttpsUrl(deal.url);
  if (href) {
    const a = doc.createElement('a');
    a.href = href; a.rel = 'noopener noreferrer'; a.target = '_blank';
    a.textContent = 'Open store page';
    card.append(a);
  }
  return card;
}
