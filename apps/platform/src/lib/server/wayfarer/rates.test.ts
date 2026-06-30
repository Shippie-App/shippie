import { describe, it, expect } from 'vitest';
import { parseFrankfurter } from './rates.ts';

const VALID = {
  amount: 1,
  base: 'GBP',
  date: '2026-06-23',
  rates: { THB: 44.12, JPY: 185.5 }
};

describe('parseFrankfurter', () => {
  it('accepts a valid fixture', () => {
    expect(() => parseFrankfurter(VALID)).not.toThrow();
  });

  it('extracts base, date, rates correctly', () => {
    const result = parseFrankfurter(VALID);
    expect(result.base).toBe('GBP');
    expect(result.date).toBe('2026-06-23');
    expect(result.rates).toEqual({ THB: 44.12, JPY: 185.5 });
  });

  it('rejects null', () => {
    expect(() => parseFrankfurter(null)).toThrow();
  });

  it('rejects missing base', () => {
    const { base: _b, ...noBase } = VALID;
    expect(() => parseFrankfurter(noBase)).toThrow();
  });

  it('rejects missing date', () => {
    const { date: _d, ...noDate } = VALID;
    expect(() => parseFrankfurter(noDate)).toThrow();
  });

  it('rejects missing rates', () => {
    const { rates: _r, ...noRates } = VALID;
    expect(() => parseFrankfurter(noRates)).toThrow();
  });

  it('rejects rates where a value is a string', () => {
    const bad = { ...VALID, rates: { THB: 'forty-four' } };
    expect(() => parseFrankfurter(bad)).toThrow();
  });

  it('rejects rates where a value is NaN', () => {
    const bad = { ...VALID, rates: { THB: NaN } };
    expect(() => parseFrankfurter(bad)).toThrow();
  });

  it('rejects non-object', () => {
    expect(() => parseFrankfurter('foo')).toThrow();
  });
});
