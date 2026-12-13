// VITEST SYNTAX DEMO ONLY. It tests small helpers defined in this file, NOT the app's money code.
// The real money code and its tests are in knowledge/pricing-margin-analyst/examples/money.mjs
// (and money.test.mjs). Use this file only to see describe/it/expect in Vitest.
// Run from a folder OUTSIDE the repo that has vitest installed (copy this file there):
//   npx vitest run format-money.test.mjs
import { describe, it, expect } from 'vitest';

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
export const formatCents = (cents) => {
  if (!Number.isInteger(cents)) throw new TypeError('cents must be an integer');
  return usd.format(cents / 100);
};
export const percentOff = (regular, sale) => Math.round(((regular - sale) * 10000) / regular); // basis points

describe('formatCents', () => {
  it('shows dollars and cents', () => {
    expect(formatCents(1598)).toBe('$15.98');
    expect(formatCents(5)).toBe('$0.05');
    expect(formatCents(123456)).toBe('$1,234.56');
  });
  it('rejects non-integers', () => {
    expect(() => formatCents(15.98)).toThrow(TypeError);
  });
});

describe('percentOff', () => {
  it('works in basis points', () => {
    expect(percentOff(1898, 1598)).toBe(1581); // 15.81%
    expect(percentOff(1000, 1000)).toBe(0);
  });
});
