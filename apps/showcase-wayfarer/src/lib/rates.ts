import type { ShippieLocalDb } from '@shippie/local-runtime-contract';
import { getRate, putRate } from '../db/queries.ts';

// ─── City → currency code ─────────────────────────────────────────────────────

/**
 * Fallback seed city-name map (case-insensitive) for cities not covered by guide data.
 * The PRIMARY signal is the guide's essentials.currency string.
 */
const CITY_CURRENCY_MAP: Record<string, string> = {
  tokyo: 'JPY',
  bangkok: 'THB',
  lisbon: 'EUR',
  amsterdam: 'EUR',
  reykjavik: 'ISK',
  'mexico city': 'MXN',
  hanoi: 'VND',
  porto: 'EUR',
  oaxaca: 'MXN',
  paris: 'EUR',
  barcelona: 'EUR',
  'new york': 'USD',
};

/**
 * Comprehensive currency-name → ISO map.
 * Covers the ~40 most common travel currencies. Looked up by lower-case word match.
 */
const CURRENCY_NAME_MAP: Record<string, string> = {
  // Multi-word names first (longest match wins due to sort in cityCurrencyCode)
  'icelandic króna': 'ISK',
  'icelandic krona': 'ISK',
  'norwegian krone': 'NOK',
  'swedish krona': 'SEK',
  'danish krone': 'DKK',
  'swiss franc': 'CHF',
  'new zealand dollar': 'NZD',
  'australian dollar': 'AUD',
  'canadian dollar': 'CAD',
  'hong kong dollar': 'HKD',
  'singapore dollar': 'SGD',
  'us dollar': 'USD',
  'colombian peso': 'COP',
  'argentine peso': 'ARS',
  'chilean peso': 'CLP',
  'philippine peso': 'PHP',
  'south african rand': 'ZAR',
  'chinese yuan': 'CNY',
  'turkish lira': 'TRY',
  'egyptian pound': 'EGP',
  'moroccan dirham': 'MAD',
  'uae dirham': 'AED',
  'thai baht': 'THB',
  'japanese yen': 'JPY',
  'south korean won': 'KRW',
  'korean won': 'KRW',
  'indian rupee': 'INR',
  'indonesian rupiah': 'IDR',
  'vietnamese dong': 'VND',
  'polish zloty': 'PLN',
  'czech koruna': 'CZK',
  'hungarian forint': 'HUF',
  'mexican peso': 'MXN',
  // Single-word names (matched after multi-word)
  dollar: 'USD',
  peso: 'MXN',
  real: 'BRL',
  euro: 'EUR',
  pound: 'GBP',
  franc: 'CHF',
  zloty: 'PLN',
  koruna: 'CZK',
  forint: 'HUF',
  // 'krona'/'krone' are ambiguous — kept as SEK/DKK defaults;
  // multi-word forms above override for Norwegian/Danish/Swedish/Icelandic
  krona: 'SEK',
  krone: 'DKK',
  króna: 'ISK',
  lira: 'TRY',
  yen: 'JPY',
  yuan: 'CNY',
  renminbi: 'CNY',
  baht: 'THB',
  won: 'KRW',
  dong: 'VND',
  rupee: 'INR',
  rupiah: 'IDR',
  ringgit: 'MYR',
  dirham: 'AED',
  riyal: 'SAR',
  dinar: 'KWD',
  shekel: 'ILS',
  rand: 'ZAR',
  birr: 'ETB',
  naira: 'NGN',
  shilling: 'KES',
};

/**
 * Currency symbol → ISO map. ¥ is ambiguous (JPY/CNY); default to JPY since
 * CNY is seldom used outside China. Context-word "chinese" overrides below.
 */
const SYMBOL_CURRENCY_MAP: Record<string, string> = {
  '฿': 'THB',
  '€': 'EUR',
  '£': 'GBP',
  '$': 'USD',
  '¥': 'JPY',  // ambiguous — JPY is the safer default; ¥ also used for CNY
  '₩': 'KRW',
  '₫': 'VND',
  '₹': 'INR',
  '₺': 'TRY',
  '₴': 'UAH',
  '₦': 'NGN',
  '₱': 'PHP',
  '₲': 'PYG',
  '₡': 'CRC',
  '₸': 'KZT',
  '﷼': 'SAR',
  '֏': 'AMD',
  '৳': 'BDT',
  '₾': 'GEL',
  'kr': 'SEK',   // Scandinavian / Icelandic — overridden by name below
};

/**
 * Resolve the ISO currency code for a city.
 *
 * Resolution order:
 *   1. Parse `guideEssentialsCurrency` string (PRIMARY signal):
 *      a. Full multi-word currency name → ISO via CURRENCY_NAME_MAP (longest match first)
 *      b. ISO code in parens if present, e.g. "(MXN)" or "(kr)"
 *      c. Currency symbol via SYMBOL_CURRENCY_MAP
 *   2. Fallback seed city-name map (case-insensitive)
 *   3. Default → 'USD'
 *
 * Examples:
 *   "Thai Baht (฿)"          → THB
 *   "Japanese Yen (¥)"       → JPY
 *   "Euro (€)"               → EUR
 *   "Icelandic Króna (kr)"   → ISK
 *   "Mexican Peso (MXN / $)" → MXN
 *   "Vietnamese Dong (₫)"   → VND
 *   "US Dollar ($)"          → USD
 */
export function cityCurrencyCode(cityName: string, guideEssentialsCurrency?: string): string {
  if (guideEssentialsCurrency) {
    const raw = guideEssentialsCurrency;
    const lower = raw.toLowerCase();

    // 1a. Full multi-word name match (longest first for greedy coverage)
    const sortedNames = Object.keys(CURRENCY_NAME_MAP).sort((a, b) => b.length - a.length);
    for (const name of sortedNames) {
      if (lower.includes(name)) {
        return CURRENCY_NAME_MAP[name]!;
      }
    }

    // 1b. Explicit ISO code in parens: "(MXN)", "(MXN / $)", "(kr)" etc.
    // Only grab 2-3 uppercase letters that look like an ISO code.
    const isoInParens = raw.match(/\(([A-Z]{2,3})\b/);
    if (isoInParens) {
      return isoInParens[1]!;
    }

    // 1c. Symbol match
    for (const [sym, code] of Object.entries(SYMBOL_CURRENCY_MAP)) {
      if (raw.includes(sym)) return code;
    }
  }

  // 2. Fallback city-name map
  const fromMap = CITY_CURRENCY_MAP[cityName.toLowerCase()];
  if (fromMap) return fromMap;

  // 3. Default
  return 'USD';
}

/**
 * Exported alias kept for backward compat with existing tests that use
 * `splitBalance` directly on the pure function.
 * Positive = you are owed, negative = you owe, 0 = square.
 * Assumes 50/50 split: if split=1 each party owes half.
 */
export function splitBalance(
  expenses: ReadonlyArray<{ amount_home?: number | null; paid_by?: string | null; split?: number | null }>,
  perspective: 'me' = 'me',
): number {
  void perspective; // currently always "me" perspective
  let net = 0;
  for (const e of expenses) {
    const amount = e.amount_home ?? 0;
    const share = e.split ? 0.5 : 1;
    if (e.paid_by === 'Me') {
      net += amount * share;
    } else if (e.paid_by === 'Them') {
      net -= amount * share;
    }
  }
  return net;
}

const FOUR_HOURS_MS = 4 * 60 * 60 * 1000;

export type RateResult =
  | { rate: number; stale: false; fetched_at: string }
  | { rate: null; stale: true; message: string };

/**
 * getRateCached(db, from, to) returns "how many `to` per 1 `from`".
 * e.g. getRateCached(db, 'JPY', 'GBP') → 0.0054  (1 JPY = £0.0054)
 *
 * Cache is valid for 4 hours. On miss or stale, fetches from platform API
 * and updates local cache. On network failure with no cache, returns stale:true.
 */
export async function getRateCached(
  db: ShippieLocalDb,
  from: string,
  to: string,
): Promise<RateResult> {
  // 1. Check local cache
  const cached = await getRate(db, from, to);
  if (cached) {
    const age = Date.now() - new Date(cached.fetched_at).getTime();
    if (age < FOUR_HOURS_MS) {
      return { rate: cached.rate, stale: false, fetched_at: cached.fetched_at };
    }
  }

  // 2. Cache miss or stale → fetch from platform
  try {
    const res = await fetch(`/api/apps/wayfarer/rates?from=${from}&to=${to}`);
    if (!res.ok) throw new Error('fetch failed');
    const data = (await res.json()) as { rates: Record<string, number>; date: string };
    const rate = data.rates[to];
    if (typeof rate !== 'number' || !isFinite(rate)) throw new Error('no rate in response');
    const updated = await putRate(db, from, to, rate);
    return { rate: updated.rate, stale: false, fetched_at: updated.fetched_at };
  } catch {
    // 3. Offline or error — return null + stale
    return { rate: null, stale: true, message: 'Rate unavailable offline' };
  }
}

/**
 * Convert amount in "from" currency to "to" currency.
 * rate = how many `to` per 1 `from`.
 * e.g. convert(1000, 0.0054) = 5.4  (1000 JPY → £5.40)
 */
export function convert(amount: number, rate: number): number {
  return amount * rate;
}

/**
 * Inverse conversion: amount in "to" currency back to "from" currency.
 * e.g. inverse(5.4, 0.0054) ≈ 1000  (£5.40 → 1000 JPY)
 */
export function inverse(amount: number, rate: number): number {
  if (rate === 0) return 0;
  return amount / rate;
}
