import { describe, it, expect, beforeAll } from 'bun:test';
import { Window } from 'happy-dom';
beforeAll(() => {
  const win = new Window();
  Object.assign(globalThis, { window: win, document: win.document });
});

import React from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryLocalDb } from '../db/runtime.ts';
import {
  ensureSchema,
  createTrip,
  addExpense,
  listTripExpenses,
} from '../db/queries.ts';
import { Expenses, computeCategoryWidths, computeSplitBalance, computePersonBalances } from '../components/Expenses.tsx';
import { TripDetailScreen } from './TripDetail.tsx';
import type { ExpenseRow } from '../db/schema.ts';

// ── helpers ──────────────────────────────────────────────────────────────────

async function buildDb() {
  const db = new MemoryLocalDb();
  await ensureSchema(db);
  return db;
}

function makeExpense(overrides: Partial<ExpenseRow> = {}): ExpenseRow {
  return {
    id: 'exp_test',
    trip_id: 'trip_test',
    day_id: null,
    amount_local: 10,
    currency: 'GBP',
    amount_home: 10,
    exchange_rate: 1,
    rate_timestamp: null,
    description: null,
    category: 'Food',
    paid_by: 'Me',
    split: 0,
    created_at: '2026-06-23T10:00:00.000Z',
    updated_at: '2026-06-23T10:00:00.000Z',
    ...overrides,
  };
}

const MOCK_TRIP = {
  id: 'trip_test',
  name: 'Test Trip',
  date_from: '2026-06-23',
  date_to: '2026-06-30',
  share_code: null,
  traveller_count: 1,
  home_currency: 'GBP',
  created_at: '2026-06-23T00:00:00.000Z',
  updated_at: '2026-06-23T00:00:00.000Z',
};

// ─────────────────────────────────────────────────────────────────────────────

describe('Expenses component', () => {
  it('is a React function component', () => {
    expect(typeof Expenses).toBe('function');
  });

  it('computeCategoryWidths: largest category has width 100', () => {
    const expenses: ExpenseRow[] = [
      makeExpense({ id: 'e1', category: 'Food', amount_home: 50 }),
      makeExpense({ id: 'e2', category: 'Transport', amount_home: 100 }),
      makeExpense({ id: 'e3', category: 'Food', amount_home: 30 }),
    ];
    // Food total = 80, Transport total = 100 → Transport is largest
    const widths = computeCategoryWidths(expenses);
    expect(widths['Transport']).toBe(100);
    expect(widths['Food']).toBe(80); // (80 / 100) * 100 = 80
  });

  it('computeCategoryWidths: empty expenses → empty object', () => {
    const widths = computeCategoryWidths([]);
    expect(widths).toEqual({});
  });

  it('computeSplitBalance: Me paid £10 split → net +5 (they owe half)', () => {
    const expenses: ExpenseRow[] = [
      makeExpense({ id: 'e1', paid_by: 'Me', amount_home: 10, split: 1 }),
    ];
    const net = computeSplitBalance(expenses);
    expect(net).toBe(5);
  });

  it('computeSplitBalance: Them paid £20 split → net -10 (I owe half)', () => {
    const expenses: ExpenseRow[] = [
      makeExpense({ id: 'e1', paid_by: 'Them', amount_home: 20, split: 1 }),
    ];
    const net = computeSplitBalance(expenses);
    expect(net).toBe(-10);
  });

  it('computeSplitBalance: zero → 0', () => {
    const net = computeSplitBalance([]);
    expect(net).toBe(0);
  });

  it('addExpense saves with exchange_rate snapshot', async () => {
    const db = await buildDb();
    const trip = await createTrip(db, {
      name: 'Test Trip',
      date_from: '2026-06-23',
      date_to: '2026-06-30',
      share_code: null,
      traveller_count: 1,
      home_currency: 'GBP',
    });

    await addExpense(db, {
      trip_id: trip.id,
      day_id: null,
      amount_local: 1000,
      currency: 'JPY',
      amount_home: 5.4,
      exchange_rate: 0.0054,
      rate_timestamp: '2026-06-23T10:00:00.000Z',
      description: 'Ramen',
      category: 'Food',
      paid_by: null,
      split: null,
    });

    const rows = await listTripExpenses(db, trip.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.exchange_rate).toBe(0.0054);
    expect(rows[0]!.rate_timestamp).toBe('2026-06-23T10:00:00.000Z');
    expect(rows[0]!.amount_home).toBe(5.4);
    expect(rows[0]!.currency).toBe('JPY');
  });

  it('total recalculates: two expenses sum correctly', async () => {
    const db = await buildDb();
    const trip = await createTrip(db, {
      name: 'Test Trip',
      date_from: '2026-06-23',
      date_to: '2026-06-30',
      share_code: null,
      traveller_count: 1,
      home_currency: 'GBP',
    });

    await addExpense(db, {
      trip_id: trip.id,
      day_id: null,
      amount_local: 10,
      currency: 'GBP',
      amount_home: 10,
      exchange_rate: 1,
      rate_timestamp: null,
      description: 'Coffee',
      category: 'Food',
      paid_by: null,
      split: null,
    });

    await addExpense(db, {
      trip_id: trip.id,
      day_id: null,
      amount_local: 25,
      currency: 'GBP',
      amount_home: 25,
      exchange_rate: 1,
      rate_timestamp: null,
      description: 'Lunch',
      category: 'Food',
      paid_by: null,
      split: null,
    });

    const rows = await listTripExpenses(db, trip.id);
    const total = rows.reduce((sum, e) => sum + (e.amount_home ?? 0), 0);
    expect(total).toBe(35);
  });

  it('Expenses.toString() contains "expense-amount-input"', () => {
    expect(Expenses.toString()).toContain('expense-amount-input');
  });

  it('mounts CurrencyConverter in Expenses (converter-local-input present in SSR)', async () => {
    // In renderToString, useEffect does not run so currency stays 'USD'
    // while homeCurrency resolves to 'GBP' — converter is visible.
    const db = await buildDb();
    const html = renderToString(
      React.createElement(Expenses, {
        db,
        trip: MOCK_TRIP,
        days: [],
        onExpenseAdded: () => {},
      })
    );
    expect(html).toContain('data-testid="expenses-currency-converter"');
    expect(html).toContain('data-testid="converter-local-input"');
  });

  it('TripDetailScreen.toString() contains "expenses-fab"', () => {
    expect(TripDetailScreen.toString()).toContain('expenses-fab');
  });

  // ── Split UI visibility ────────────────────────────────────────────────────

  it('split UI hidden when trip is solo (no share_code, traveller_count=1)', async () => {
    const db = await buildDb();
    const soloTrip = { ...MOCK_TRIP, share_code: null, traveller_count: 1 };
    const html = renderToString(
      React.createElement(Expenses, {
        db,
        trip: soloTrip,
        days: [],
        onExpenseAdded: () => {},
      })
    );
    // split toggle must not be in the DOM for solo trips
    expect(html).not.toContain('data-testid="split-toggle"');
    expect(html).not.toContain('data-testid="paid-by-me"');
  });

  it('split UI shown when trip has share_code', async () => {
    const db = await buildDb();
    const sharedTrip = { ...MOCK_TRIP, share_code: 'ABC123', traveller_count: 1 };
    const html = renderToString(
      React.createElement(Expenses, {
        db,
        trip: sharedTrip,
        days: [],
        onExpenseAdded: () => {},
      })
    );
    expect(html).toContain('data-testid="split-toggle"');
    // Paid-by + split-between now read in named people (You / Them fallback).
    expect(html).toContain('data-testid="paid-by-you"');
    expect(html).toContain('data-testid="split-with-them"');
  });

  it('paid-by + split-between read in named travellers when present', async () => {
    const db = await buildDb();
    const html = renderToString(
      React.createElement(Expenses, {
        db,
        trip: { ...MOCK_TRIP, traveller_count: 3 },
        days: [],
        travellers: ['Sam', 'Alex'],
        onExpenseAdded: () => {},
      })
    );
    expect(html).toContain('data-testid="paid-by-sam"');
    expect(html).toContain('data-testid="paid-by-alex"');
    expect(html).toContain('data-testid="split-with-sam"');
    expect(html).toContain('data-testid="split-with-alex"');
  });

  it('split UI shown when traveller_count >= 2', async () => {
    const db = await buildDb();
    const sharedTrip = { ...MOCK_TRIP, share_code: null, traveller_count: 2 };
    const html = renderToString(
      React.createElement(Expenses, {
        db,
        trip: sharedTrip,
        days: [],
        onExpenseAdded: () => {},
      })
    );
    expect(html).toContain('data-testid="split-toggle"');
  });

  // ── computePersonBalances (named, N-way split) ────────────────────────────

  it('computePersonBalances: you paid, split 3 ways → each other owes their share', () => {
    const balances = computePersonBalances(
      [makeExpense({ paid_by: 'You', amount_home: 30, split: 1, split_among: JSON.stringify(['You', 'Sam', 'Alex']) })],
      ['Sam', 'Alex'],
    );
    expect(balances).toEqual([
      { name: 'Alex', net: 10 },
      { name: 'Sam', net: 10 },
    ]);
  });

  it('computePersonBalances: someone else paid and you share → you owe them', () => {
    const balances = computePersonBalances(
      [makeExpense({ paid_by: 'Sam', amount_home: 20, split: 1, split_among: JSON.stringify(['You', 'Sam']) })],
      ['Sam'],
    );
    expect(balances).toEqual([{ name: 'Sam', net: -10 }]);
  });

  it('computePersonBalances: a sharer left out of split_among owes nothing', () => {
    const balances = computePersonBalances(
      [makeExpense({ paid_by: 'You', amount_home: 20, split: 1, split_among: JSON.stringify(['You', 'Sam']) })],
      ['Sam', 'Alex'],
    );
    expect(balances).toEqual([{ name: 'Sam', net: 10 }]); // Alex excluded
  });

  it('computePersonBalances: nets across multiple expenses settle', () => {
    const balances = computePersonBalances(
      [
        makeExpense({ id: 'a', paid_by: 'You', amount_home: 20, split: 1, split_among: JSON.stringify(['You', 'Sam']) }),
        makeExpense({ id: 'b', paid_by: 'Sam', amount_home: 20, split: 1, split_among: JSON.stringify(['You', 'Sam']) }),
      ],
      ['Sam'],
    );
    expect(balances).toEqual([]); // all square
  });

  // ── computeSplitBalance re-export (kept for backward compat) ─────────────

  it('computeSplitBalance: "You\'re owed" when Me paid and split', () => {
    // The pure function still exports the same logic as before
    const bal = computeSplitBalance([
      makeExpense({ paid_by: 'Me', amount_home: 20, split: 1 }),
    ]);
    expect(bal).toBe(10); // Me paid £20 split → owed £10
  });

  it('computeSplitBalance: "You owe" when Them paid and split', () => {
    const bal = computeSplitBalance([
      makeExpense({ paid_by: 'Them', amount_home: 40, split: 1 }),
    ]);
    expect(bal).toBe(-20); // Them paid £40 split → I owe £20
  });

  it('computeSplitBalance: zero when balanced', () => {
    const bal = computeSplitBalance([
      makeExpense({ id: 'e1', paid_by: 'Me', amount_home: 10, split: 1 }),
      makeExpense({ id: 'e2', paid_by: 'Them', amount_home: 10, split: 1 }),
    ]);
    expect(bal).toBe(0);
  });
});
