import { describe, it, expect, beforeAll } from 'bun:test';
import { Window } from 'happy-dom';
beforeAll(() => {
  const win = new Window();
  Object.assign(globalThis, { window: win, document: win.document });
});

import React from 'react';
import { renderToString } from 'react-dom/server';
import { CurrencyConverter } from './CurrencyConverter.tsx';
import { convert, inverse } from '../lib/rates.ts';
import { MemoryLocalDb } from '../db/runtime.ts';
import { ensureSchema } from '../db/queries.ts';

async function makeDb() {
  const db = new MemoryLocalDb();
  await ensureSchema(db);
  return db;
}

const staleRate = { rate: null, stale: true as const, message: 'Rate unavailable offline' };

describe('CurrencyConverter', () => {
  it('is a function (component)', () => {
    expect(typeof CurrencyConverter).toBe('function');
  });

  it('renderToString with stale rate → footnote contains "unavailable offline"', async () => {
    const db = await makeDb();
    const html = renderToString(
      React.createElement(CurrencyConverter, {
        db,
        homeCurrency: 'GBP',
        localCurrency: 'JPY',
        _initialRateResult: staleRate,
      })
    );
    const footnoteMatch = html.match(/data-testid="converter-footnote"[^>]*>(.*?)<\/p>/s);
    expect(footnoteMatch).toBeTruthy();
    expect(footnoteMatch![1]).toContain('unavailable offline');
  });

  it('renders local currency code label', async () => {
    const db = await makeDb();
    const html = renderToString(
      React.createElement(CurrencyConverter, {
        db,
        homeCurrency: 'GBP',
        localCurrency: 'JPY',
        _initialRateResult: staleRate,
      })
    );
    expect(html).toContain('JPY');
  });

  it('renders home currency code label', async () => {
    const db = await makeDb();
    const html = renderToString(
      React.createElement(CurrencyConverter, {
        db,
        homeCurrency: 'GBP',
        localCurrency: 'JPY',
        _initialRateResult: staleRate,
      })
    );
    expect(html).toContain('GBP');
  });
});

describe('convert / inverse (pure logic)', () => {
  it('convert(1000, 0.0054) = 5.4', () => {
    expect(convert(1000, 0.0054)).toBeCloseTo(5.4, 5);
  });

  it('inverse(5.4, 0.0054) ≈ 1000 (within 0.01)', () => {
    expect(Math.abs(inverse(5.4, 0.0054) - 1000)).toBeLessThan(0.01);
  });
});
