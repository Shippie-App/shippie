import { useState, useEffect } from 'react';
import type { ShippieLocalDb } from '@shippie/local-runtime-contract';
import { getRateCached, convert, inverse } from '../lib/rates.ts';
import type { RateResult } from '../lib/rates.ts';

interface CurrencyConverterProps {
  db: ShippieLocalDb;
  homeCurrency: string;
  localCurrency: string;
  initialAmount?: number;
  /** For testing: inject a pre-resolved rate result (skips async fetch) */
  _initialRateResult?: RateResult;
}

function timeAgo(fetchedAt: string): string {
  const diffMs = Date.now() - new Date(fetchedAt).getTime();
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} minute${diffMin === 1 ? '' : 's'} ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} hour${diffHr === 1 ? '' : 's'} ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay} day${diffDay === 1 ? '' : 's'} ago`;
}

export function CurrencyConverter({ db, homeCurrency, localCurrency, initialAmount, _initialRateResult }: CurrencyConverterProps) {
  const [rateResult, setRateResult] = useState<RateResult | null>(_initialRateResult ?? null);
  const [localValue, setLocalValue] = useState<string>(initialAmount != null ? String(initialAmount) : '');
  const [homeValue, setHomeValue] = useState<string>('');

  useEffect(() => {
    if (_initialRateResult) return; // skip fetch when test injects a rate
    getRateCached(db, localCurrency, homeCurrency).then((result) => {
      setRateResult(result);
      if (!result.stale && localValue !== '') {
        const parsed = parseFloat(localValue);
        if (!isNaN(parsed)) {
          setHomeValue(convert(parsed, result.rate).toFixed(2));
        }
      }
    });
  }, [db, localCurrency, homeCurrency]);

  function handleLocalChange(e: React.ChangeEvent<HTMLInputElement>) {
    const val = e.target.value;
    setLocalValue(val);
    if (rateResult && !rateResult.stale) {
      const parsed = parseFloat(val);
      if (!isNaN(parsed) && val !== '') {
        setHomeValue(convert(parsed, rateResult.rate).toFixed(2));
      } else {
        setHomeValue('');
      }
    }
  }

  function handleHomeChange(e: React.ChangeEvent<HTMLInputElement>) {
    const val = e.target.value;
    setHomeValue(val);
    if (rateResult && !rateResult.stale) {
      const parsed = parseFloat(val);
      if (!isNaN(parsed) && val !== '') {
        setLocalValue(inverse(parsed, rateResult.rate).toFixed(2));
      } else {
        setLocalValue('');
      }
    }
  }

  const footnote =
    rateResult === null
      ? 'Loading rate...'
      : rateResult.stale
        ? 'Rate unavailable offline'
        : `1 ${localCurrency} = ${rateResult.rate.toFixed(4)} ${homeCurrency} · Rate from ${timeAgo(rateResult.fetched_at)}`;

  const inputStyle: React.CSSProperties = {
    fontFamily: "'DM Serif Display', serif",
    fontStyle: 'italic',
    fontSize: 36,
    width: '100%',
    background: '#ffffff',
    border: '1px solid #e2ddd8',
    borderRadius: 13,
    padding: '12px 14px',
    outline: 'none',
    color: '#1a1714',
    boxSizing: 'border-box',
  };

  const labelStyle: React.CSSProperties = {
    fontFamily: "'DM Sans', sans-serif",
    fontSize: 12,
    color: '#9a9590',
    marginTop: 6,
    textAlign: 'center' as const,
    letterSpacing: '0.05em',
    textTransform: 'uppercase' as const,
  };

  return (
    <div style={{ fontFamily: "'DM Sans', sans-serif" }}>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: 12,
          alignItems: 'start',
        }}
      >
        {/* Local currency input */}
        <div>
          <input
            data-testid="converter-local-input"
            type="text"
            inputMode="decimal"
            placeholder="0"
            value={localValue}
            onChange={handleLocalChange}
            style={inputStyle}
          />
          <div style={labelStyle}>{localCurrency}</div>
        </div>

        {/* Home currency input */}
        <div>
          <input
            data-testid="converter-home-input"
            type="text"
            inputMode="decimal"
            placeholder="0"
            value={homeValue}
            onChange={handleHomeChange}
            style={inputStyle}
          />
          <div style={labelStyle}>{homeCurrency}</div>
        </div>
      </div>

      {/* Footnote */}
      <p
        data-testid="converter-footnote"
        style={{
          fontFamily: "'DM Sans', sans-serif",
          fontSize: 11,
          color: '#9a9590',
          margin: '10px 0 0',
          lineHeight: 1.4,
        }}
      >
        {footnote}
      </p>
    </div>
  );
}
