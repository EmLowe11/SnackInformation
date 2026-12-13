// TOTP (RFC 6238: HMAC-SHA1, 30 s steps, 6 digits) for tests and the Supabase
// mock. Test-only: the real app never computes codes, Supabase checks them.
// Secrets are base32 (RFC 4648, no padding), the format authenticator apps use.
import { createHmac, randomBytes } from 'node:crypto';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf) {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text) {
  const clean = String(text).toUpperCase().replace(/=+$/, '').replace(/\s+/g, '');
  let bits = 0, value = 0;
  const out = [];
  for (const ch of clean) {
    const idx = ALPHABET.indexOf(ch);
    if (idx < 0) throw new Error('not base32');
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** A new random secret (20 bytes, as Google Authenticator expects). */
export function newSecret() {
  return base32Encode(randomBytes(20));
}

/** The code for `secret` at `timeMs` (default now). */
export function totp(secret, { timeMs = Date.now(), step = 30, digits = 6 } = {}) {
  const counter = Math.floor(timeMs / 1000 / step);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac('sha1', base32Decode(secret)).update(msg).digest();
  const offset = mac[mac.length - 1] & 15;
  const bin = ((mac[offset] & 0x7f) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3];
  return String(bin % 10 ** digits).padStart(digits, '0');
}

/** True if `code` matches `secret` within ±`window` steps of `timeMs`. */
export function verifyTotp(secret, code, { timeMs = Date.now(), step = 30, digits = 6, window = 1 } = {}) {
  if (typeof code !== 'string' || !new RegExp(`^\\d{${digits}}$`).test(code)) return false;
  for (let w = -window; w <= window; w += 1) {
    if (totp(secret, { timeMs: timeMs + w * step * 1000, step, digits }) === code) return true;
  }
  return false;
}

/** otpauth:// URI as Supabase returns it in `totp.uri`. */
export function otpauthUri(secret, { issuer = 'Snack Deal Finder', account = 'user' } = {}) {
  const label = encodeURIComponent(`${issuer}:${account}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

// Self-check against RFC 6238 Appendix B (SHA1, 8 digits, secret "12345678901234567890").
if (import.meta.url === `file://${process.argv[1]}`) {
  const rfcSecret = base32Encode(Buffer.from('12345678901234567890'));
  const vectors = [[59, '94287082'], [1111111109, '07081804'], [1111111111, '14050471'], [1234567890, '89005924'], [2000000000, '69279037']];
  for (const [t, want] of vectors) {
    const got = totp(rfcSecret, { timeMs: t * 1000, digits: 8 });
    if (got !== want) throw new Error(`RFC 6238 vector t=${t}: got ${got}, want ${want}`);
  }
  console.log('PASS totp: RFC 6238 vectors');
}
