// RFC 6238 TOTP (SHA-1, 6 digits, 30 s step) for the mocked Supabase authenticator app.
// Self-contained on purpose: tests need only the seeded secret, not Nora's helper.
import { createHmac } from 'node:crypto';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Decode(input: string): Buffer {
  const clean = input.replace(/[\s=-]/g, '').toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = ALPHABET.indexOf(ch);
    if (idx === -1) throw new Error('not a base32 string');
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export const TOTP_STEP_S = 30;

/** The step number (counter) that `atMs` falls in. */
export const totpStep = (atMs: number = Date.now()): number => Math.floor(atMs / 1000 / TOTP_STEP_S);

/** Milliseconds until the next step starts. */
export const msToNextStep = (atMs: number = Date.now()): number =>
  (totpStep(atMs) + 1) * TOTP_STEP_S * 1000 - atMs;

export function totpCode(
  secretBase32: string,
  opts: { atMs?: number; stepOffset?: number; digits?: number } = {},
): string {
  const digits = opts.digits ?? 6;
  const counter = totpStep(opts.atMs ?? Date.now()) + (opts.stepOffset ?? 0);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac('sha1', base32Decode(secretBase32)).update(msg).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const bin =
    ((hmac[offset]! & 0x7f) << 24) |
    (hmac[offset + 1]! << 16) |
    (hmac[offset + 2]! << 8) |
    hmac[offset + 3]!;
  return String(bin % 10 ** digits).padStart(digits, '0');
}
