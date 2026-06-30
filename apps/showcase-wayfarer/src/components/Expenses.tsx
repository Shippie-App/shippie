import { useState, useEffect, useCallback, useRef } from 'react';
import type { ShippieLocalDb } from '@shippie/local-runtime-contract';
import type { TripRow, TripDayRow, ExpenseRow } from '../db/schema.ts';
import { addExpense, listTripExpenses } from '../db/queries.ts';
import { newId } from '../lib/id.ts';
import { getRateCached, convert } from '../lib/rates.ts';
import { useToast, Toast } from './Toast.tsx';
import { CurrencyConverter } from './CurrencyConverter.tsx';

/** The implicit first traveller — always you. */
export const ME = 'You';

interface ExpensesProps {
  db: ShippieLocalDb;
  trip: TripRow;
  days: TripDayRow[];
  onExpenseAdded: () => void;
  /**
   * When provided (shared trip), the new expense row is routed through this
   * instead of inserted directly — the projector becomes the single DB writer
   * and the expense propagates to peers. Solo trips leave this undefined.
   */
  onSharedExpense?: (row: ExpenseRow) => void;
  /**
   * ISO currency code for the trip's city (derived from city guide essentials.currency).
   * When provided, new expenses default to this currency rather than home currency.
   */
  tripCityCurrency?: string;
  /**
   * Fellow-traveller names on this trip (excludes the implicit "You"). When one
   * or more are present, an expense can be assigned to a payer and split between
   * any subset of the travellers.
   */
  travellers?: string[];
  /** Display label for the implicit first traveller; stored rows still use "You". */
  meLabel?: string;
}

const CATEGORIES = ['Food', 'Transport', 'Stay', 'Activity', 'Other'] as const;

// ─── Pure helper exports (testable) ──────────────────────────────────────────

/**
 * Compute per-category bar widths as percentages.
 * The largest category gets 100, others are proportional.
 * Returns e.g. { Food: 100, Transport: 60, ... }
 */
export function computeCategoryWidths(expenses: ExpenseRow[]): Record<string, number> {
  if (expenses.length === 0) return {};
  const totals: Record<string, number> = {};
  for (const e of expenses) {
    const cat = e.category ?? 'Other';
    totals[cat] = (totals[cat] ?? 0) + (e.amount_home ?? 0);
  }
  const max = Math.max(...Object.values(totals));
  if (max === 0) return {};
  const widths: Record<string, number> = {};
  for (const [cat, total] of Object.entries(totals)) {
    widths[cat] = (total / max) * 100;
  }
  return widths;
}

/**
 * Resolve who paid + who shares an expense, tolerant of legacy "Me"/"Them" rows
 * (which predate named travellers + split_among).
 */
export function expenseParticipants(
  e: Pick<ExpenseRow, 'paid_by' | 'split' | 'split_among'>,
  others: string[] = [],
): { payer: string; among: string[] } {
  const legacyOther = others[0] ?? 'Them';
  const payer =
    e.paid_by === 'Me' ? ME :
    e.paid_by === 'Them' ? legacyOther :
    (e.paid_by ?? ME);
  let among: string[] = [];
  if (e.split_among) {
    try {
      const parsed = JSON.parse(e.split_among) as unknown;
      if (Array.isArray(parsed)) among = parsed.filter((x): x is string => typeof x === 'string');
    } catch { /* malformed — treat as none */ }
  }
  if (among.length === 0 && e.split === 1) among = [ME, legacyOther];
  return { payer, among };
}

export interface PersonBalance {
  /** The other traveller. */
  name: string;
  /** Net relative to you: > 0 they owe you, < 0 you owe them. */
  net: number;
}

/**
 * Per-person net balances, you-centric. For every expense split between two or
 * more people: if you paid, each other sharer owes you their equal share; if
 * someone else paid and you're a sharer, you owe them your share.
 */
export function computePersonBalances(expenses: ExpenseRow[], others: string[] = []): PersonBalance[] {
  const net: Record<string, number> = {};
  for (const e of expenses) {
    const amount = e.amount_home ?? 0;
    if (!amount) continue;
    const { payer, among } = expenseParticipants(e, others);
    if (among.length < 2) continue;
    const share = amount / among.length;
    if (payer === ME) {
      for (const p of among) if (p !== ME) net[p] = (net[p] ?? 0) + share;
    } else if (among.includes(ME)) {
      net[payer] = (net[payer] ?? 0) - share;
    }
  }
  return Object.entries(net)
    .map(([name, value]) => ({ name, net: value }))
    .filter((b) => Math.abs(b.net) >= 0.005)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Backward-compatible single net balance (positive = you're owed overall).
 * Kept for callers/tests that want one number.
 */
export function computeSplitBalance(expenses: ExpenseRow[], others: string[] = []): number {
  return computePersonBalances(expenses, others).reduce((sum, b) => sum + b.net, 0);
}

// ─── Component ────────────────────────────────────────────────────────────────

export function Expenses({ db, trip, days, onExpenseAdded, onSharedExpense, tripCityCurrency, travellers = [], meLabel = ME }: ExpensesProps) {
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<string>('Food');
  // The people on this trip: you + named fellow travellers. A trip is "shared"
  // when it has named travellers, a share_code, or traveller_count >= 2 (synced
  // trips with an unnamed partner fall back to a single "Them").
  const named = travellers.filter(Boolean);
  const isShared = named.length > 0 || !!trip.share_code || (trip.traveller_count ?? 1) >= 2;
  const participants = [ME, ...(named.length > 0 ? named : (isShared ? ['Them'] : []))];
  const [payer, setPayer] = useState<string>(ME);
  // Who shares the cost — default everyone on the trip.
  const [sharers, setSharers] = useState<Set<string>>(() => new Set(participants));
  const [saving, setSaving] = useState(false);
  const { toast, showToast, dismissToast } = useToast();

  // Keep payer/sharers valid as the traveller list changes. A person you just
  // added defaults into the split (you'd have to deliberately exclude them),
  // which matches "I added Sam, now split with Sam" without extra taps.
  const participantsKey = participants.join('|');
  const prevParticipantsRef = useRef<string[]>(participants);
  useEffect(() => {
    setSharers((prev) => {
      const next = new Set([...prev].filter((p) => participants.includes(p)));
      for (const p of participants) {
        if (!prevParticipantsRef.current.includes(p)) next.add(p); // newly added → include
      }
      if (next.size === 0) for (const p of participants) next.add(p);
      return next;
    });
    setPayer((prev) => (participants.includes(prev) ? prev : ME));
    prevParticipantsRef.current = participants;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [participantsKey]);

  const toggleSharer = (name: string) => {
    setSharers((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name); else next.add(name);
      return next;
    });
  };

  const displayPerson = (name: string) => (name === ME ? meLabel : name);

  const homeCurrency = trip.home_currency ?? 'GBP';
  const homeSymbol =
    homeCurrency === 'GBP' ? '£' :
    homeCurrency === 'USD' ? '$' :
    homeCurrency === 'EUR' ? '€' :
    homeCurrency;

  const loadExpenses = useCallback(async () => {
    const rows = await listTripExpenses(db, trip.id);
    setExpenses(rows);
  }, [db, trip.id]);

  useEffect(() => {
    loadExpenses().catch(console.error);
  }, [loadExpenses]);

  // Pre-fill currency: use the trip city's currency (from guide essentials) as PRIMARY,
  // fall back to home currency.
  useEffect(() => {
    if (tripCityCurrency) {
      setCurrency(tripCityCurrency);
    } else if (trip.home_currency) {
      setCurrency(trip.home_currency);
    }
  }, [tripCityCurrency, trip.home_currency]);

  const handleSave = async () => {
    const amountNum = parseFloat(amount);
    if (!amountNum || amountNum <= 0) return;
    setSaving(true);
    try {
      const rateResult = await getRateCached(db, currency, homeCurrency);
      const rate = rateResult.stale ? null : rateResult.rate;
      const amountHome = rate !== null ? convert(amountNum, rate) : null;
      const rateTimestamp = rateResult.stale ? null : (rateResult as { fetched_at: string }).fetched_at;

      // Order the sharers consistently (participant order) and only treat it as
      // split when two or more people actually share it.
      const selectedSharers = participants.filter((p) => sharers.has(p));
      const isSplit = isShared && selectedSharers.length >= 2;

      const expenseData = {
        trip_id: trip.id,
        day_id: null,
        amount_local: amountNum,
        currency,
        amount_home: amountHome,
        exchange_rate: rate ?? null,
        rate_timestamp: rateTimestamp ?? null,
        description: description.trim() || null,
        category,
        paid_by: isShared ? payer : null,
        split: isSplit ? 1 : 0,
        split_among: isSplit ? JSON.stringify(selectedSharers) : null,
      };

      if (onSharedExpense) {
        // Shared trip: route through the Y.Doc; the projector inserts into db
        // and relays to peers (single-writer, no double-insert).
        const now = new Date().toISOString();
        onSharedExpense({ id: newId('exp'), ...expenseData, created_at: now, updated_at: now });
      } else {
        await addExpense(db, expenseData);
      }

      // Reset form
      setAmount('');
      setDescription('');
      setCategory('Food');
      setPayer(ME);
      setSharers(new Set(participants));

      showToast('Expense added');
      await loadExpenses();
      onExpenseAdded();
    } catch (err) {
      console.error('Failed to save expense', err);
      showToast('Failed to save');
    } finally {
      setSaving(false);
    }
  };

  // ── Summary calculations ────────────────────────────────────────────────────
  const totalHome = expenses.reduce((sum, e) => sum + (e.amount_home ?? 0), 0);
  const categoryWidths = computeCategoryWidths(expenses);
  const otherNames = participants.filter((p) => p !== ME);
  const personBalances = isShared ? computePersonBalances(expenses, otherNames) : [];

  // ── Category totals for labels ──────────────────────────────────────────────
  const categoryTotals: Record<string, number> = {};
  for (const e of expenses) {
    const cat = e.category ?? 'Other';
    categoryTotals[cat] = (categoryTotals[cat] ?? 0) + (e.amount_home ?? 0);
  }

  return (
    <div style={{ fontFamily: "'DM Sans', sans-serif" }}>
      {/* ── Heading ── */}
      <div
        style={{
          fontFamily: "'DM Serif Display', serif",
          fontStyle: 'italic',
          fontSize: 26,
          color: '#0e0e0e',
          marginBottom: 18,
        }}
      >
        Log expense
      </div>

      {/* ── Amount row ── */}
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 14 }}>
        <input
          data-testid="expense-amount-input"
          type="number"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="0.00"
          style={{
            flex: 2,
            fontFamily: "'DM Serif Display', serif",
            fontStyle: 'italic',
            fontSize: 40,
            background: '#fff',
            border: '1px solid #e2ddd8',
            borderRadius: 13,
            padding: '10px 14px',
            color: '#0e0e0e',
            outline: 'none',
            minWidth: 0,
          }}
        />
        <input
          data-testid="expense-currency-input"
          type="text"
          value={currency}
          onChange={(e) => setCurrency(e.target.value.toUpperCase().slice(0, 3))}
          placeholder="USD"
          maxLength={3}
          style={{
            flex: 1,
            background: '#fff',
            border: '1px solid #e2ddd8',
            borderRadius: 13,
            padding: '12px 14px',
            fontFamily: 'inherit',
            fontSize: 16,
            fontWeight: 600,
            color: '#0e0e0e',
            outline: 'none',
            textAlign: 'center',
            minWidth: 0,
          }}
        />
      </div>

      {/* ── Description ── */}
      <input
        data-testid="expense-description-input"
        type="text"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="What was it for?"
        style={{
          width: '100%',
          background: '#fff',
          border: '1px solid #e2ddd8',
          borderRadius: 13,
          padding: '12px 14px',
          fontFamily: 'inherit',
          fontSize: 14,
          color: '#0e0e0e',
          outline: 'none',
          boxSizing: 'border-box',
          marginBottom: 14,
        }}
      />

      {/* ── Category chips ── */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            onClick={() => setCategory(cat)}
            style={{
              background: category === cat ? '#c47a0a' : '#fff',
              color: category === cat ? '#fff' : '#6b6661',
              border: category === cat ? 'none' : '1px solid #e2ddd8',
              borderRadius: 999,
              padding: '7px 14px',
              fontSize: 13,
              fontWeight: category === cat ? 600 : 500,
              cursor: 'pointer',
              fontFamily: 'inherit',
            }}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* ── Paid by / Split between (shared trips only) ── */}
      {isShared && (
        <div data-testid="split-toggle" style={{ marginBottom: 16 }}>
          {/* Paid by — pick the person who paid */}
          <div
            style={{
              fontSize: 11,
              letterSpacing: '.12em',
              textTransform: 'uppercase',
              color: '#9a9590',
              fontWeight: 600,
              marginBottom: 8,
            }}
          >
            Paid by
          </div>
          <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', marginBottom: 16 }}>
            {participants.map((who) => (
              <button
                key={who}
                data-testid={`paid-by-${who.toLowerCase()}`}
                onClick={() => setPayer(who)}
                style={{
                  background: payer === who ? '#0e0e0e' : '#fff',
                  color: payer === who ? '#fff' : '#6b6661',
                  border: payer === who ? 'none' : '1px solid #e2ddd8',
                  borderRadius: 999,
                  padding: '9px 16px',
                  fontSize: 13,
                  fontWeight: payer === who ? 700 : 500,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  minHeight: 44,
                }}
              >
                {displayPerson(who)}
              </button>
            ))}
          </div>

          {/* Split between — tap people to include them in the split */}
          <div
            style={{
              fontSize: 11,
              letterSpacing: '.12em',
              textTransform: 'uppercase',
              color: '#9a9590',
              fontWeight: 600,
              marginBottom: 8,
            }}
          >
            Split between
          </div>
          <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
            {participants.map((who) => {
              const on = sharers.has(who);
              return (
                <button
                  key={who}
                  data-testid={`split-with-${who.toLowerCase()}`}
                  aria-pressed={on}
                  onClick={() => toggleSharer(who)}
                  style={{
                    background: on ? '#c47a0a' : '#fff',
                    color: on ? '#fff' : '#6b6661',
                    border: on ? 'none' : '1px solid #e2ddd8',
                    borderRadius: 999,
                    padding: '9px 16px',
                    fontSize: 13,
                    fontWeight: on ? 700 : 500,
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                    minHeight: 44,
                  }}
                >
                  {on ? `✓ ${displayPerson(who)}` : displayPerson(who)}
                </button>
              );
            })}
          </div>
          <div style={{ fontSize: 12, color: '#9a9590', marginTop: 8 }}>
            {sharers.size >= 2
              ? `Split ${sharers.size} ways — everyone pays an equal share.`
              : 'Pick at least two people to split this.'}
          </div>
        </div>
      )}

      {/* ── Save button ── */}
      <button
        data-testid="expense-save-btn"
        onClick={() => handleSave().catch(console.error)}
        disabled={saving || !amount || parseFloat(amount) <= 0}
        style={{
          width: '100%',
          background: '#c47a0a',
          color: '#fff',
          border: 'none',
          borderRadius: 13,
          padding: 14,
          fontFamily: 'inherit',
          fontSize: 15,
          fontWeight: 700,
          cursor: saving ? 'not-allowed' : 'pointer',
          opacity: saving || !amount || parseFloat(amount) <= 0 ? 0.5 : 1,
          marginBottom: 24,
        }}
      >
        {saving ? 'Saving…' : 'Add expense'}
      </button>

      {/* ── Quick converter ── */}
      {currency !== homeCurrency && (
        <div
          data-testid="expenses-currency-converter"
          style={{
            background: '#fff',
            border: '1px solid #e2ddd8',
            borderRadius: 16,
            padding: '18px 18px 14px',
            marginBottom: 24,
          }}
        >
          <div
            style={{
              fontFamily: "'DM Serif Display', serif",
              fontStyle: 'italic',
              fontSize: 18,
              color: '#0e0e0e',
              marginBottom: 14,
            }}
          >
            Quick convert
          </div>
          <CurrencyConverter
            db={db}
            localCurrency={currency}
            homeCurrency={homeCurrency}
          />
        </div>
      )}

      {/* ── Summary section (only when there are expenses) ── */}
      {expenses.length > 0 && (
        <div
          style={{
            background: '#fff',
            border: '1px solid #e2ddd8',
            borderRadius: 16,
            padding: '18px 18px 16px',
          }}
        >
          {/* Heading */}
          <div
            style={{
              fontFamily: "'DM Serif Display', serif",
              fontStyle: 'italic',
              fontSize: 22,
              color: '#0e0e0e',
              marginBottom: 4,
            }}
          >
            Trip spend
          </div>

          {/* Total */}
          <div
            data-testid="expense-total"
            style={{
              fontFamily: "'DM Serif Display', serif",
              fontStyle: 'italic',
              fontSize: 38,
              color: '#0e0e0e',
              lineHeight: 1,
              marginBottom: 20,
            }}
          >
            {homeSymbol}{totalHome.toFixed(2)}
          </div>

          {/* Category bars */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 18 }}>
            {Object.entries(categoryWidths)
              .sort(([, a], [, b]) => b - a)
              .map(([cat, width]) => (
                <div key={cat}>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'baseline',
                      marginBottom: 4,
                    }}
                  >
                    <div style={{ fontSize: 12, color: '#6b6661', fontWeight: 500 }}>{cat}</div>
                    <div style={{ fontSize: 12, color: '#0e0e0e', fontWeight: 600 }}>
                      {homeSymbol}{(categoryTotals[cat] ?? 0).toFixed(2)}
                    </div>
                  </div>
                  <div
                    style={{
                      height: 6,
                      borderRadius: 999,
                      background: '#f0ede8',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      data-testid={`category-bar-${cat}`}
                      style={{
                        height: '100%',
                        width: `${width}%`,
                        borderRadius: 999,
                        background: '#c47a0a',
                        transition: 'width .3s ease',
                      }}
                    />
                  </div>
                </div>
              ))}
          </div>

          {/* Split balance — one line per person (shared trips only) */}
          {isShared && (
            <div
              data-testid="split-balance"
              style={{ paddingTop: 14, borderTop: '1px solid #e2ddd8', display: 'flex', flexDirection: 'column', gap: 6 }}
            >
              {personBalances.length === 0 ? (
                <div style={{ fontSize: 14, fontWeight: 600, color: '#9a9590' }}>All square</div>
              ) : (
                personBalances.map((b) => (
                  <div
                    key={b.name}
                    data-testid={`balance-${b.name.toLowerCase()}`}
                    style={{ fontSize: 14, fontWeight: 600, color: b.net > 0 ? '#c47a0a' : '#0e0e0e' }}
                  >
                    {b.net > 0
                      ? `${b.name} owes ${meLabel} ${homeSymbol}${Math.abs(b.net).toFixed(2)}`
                      : `${meLabel} owes ${b.name} ${homeSymbol}${Math.abs(b.net).toFixed(2)}`}
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {toast && <Toast message={toast} onDismiss={dismissToast} />}
    </div>
  );
}
