// REFERENCE ONLY since ADR 0003: Supabase issues our sessions (cookies __Host-sb-access, __Secure-sb-refresh).
// This file shows the OWASP id + verifier pattern; the app does not use it.
// Session token with the identifier + verifier split (OWASP Session Management):
// cookie = id.verifier; the server stores only SHA-256(verifier).
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';

export function newSession(now = Date.now()) {
  const id = randomBytes(16).toString('base64url');        // lookup key, 128 bits
  const verifier = randomBytes(24).toString('base64url');  // secret, 192 bits (>=160 preferred)
  const record = { hash: sha256(verifier), createdAt: now, lastSeen: now };
  const cookie = `__Host-sdf_session=${id}.${verifier}; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400`;
  return { id, record, cookie };
}

export function checkSession(cookieValue, store, now = Date.now(), { idleMs = 3600e3, absoluteMs = 86400e3 } = {}) {
  const [id, verifier] = String(cookieValue).split('.');
  const rec = id && verifier ? store.get(id) : undefined;
  if (!rec) return false;
  const a = Buffer.from(rec.hash, 'hex'), b = Buffer.from(sha256(verifier), 'hex');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  if (now - rec.lastSeen > idleMs || now - rec.createdAt > absoluteMs) { store.delete(id); return false; }
  rec.lastSeen = now;
  return true;
}

const sha256 = (s) => createHash('sha256').update(s).digest('hex');

if (import.meta.url === `file://${process.argv[1]}`) {
  const assert = (await import('node:assert/strict')).default;
  const store = new Map();
  const t0 = 1_800_000_000_000;
  const s = newSession(t0); store.set(s.id, s.record);
  const value = s.cookie.split(';')[0].split('=')[1];
  assert.match(s.cookie, /^__Host-.*; Secure; HttpOnly; SameSite=Strict; Path=\//);
  assert.ok(!JSON.stringify(store.get(s.id)).includes(value.split('.')[1]), 'raw verifier never stored');
  assert.equal(checkSession(value, store, t0 + 60e3), true);
  assert.equal(checkSession(value.slice(0, -1) + (value.endsWith('A') ? 'B' : 'A'), store, t0 + 61e3), false); // tampered
  assert.equal(checkSession(value, store, t0 + 60e3 + 3601e3), false);  // idle timeout
  assert.equal(store.size, 0);
  console.log('PASS session-token');
}
