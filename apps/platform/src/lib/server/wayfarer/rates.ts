export interface FrankfurterResponse {
  base: string;
  date: string;
  rates: Record<string, number>;
}

/**
 * Parse and validate a raw Frankfurter API response.
 * Throws a descriptive Error if any field is invalid.
 * Does NOT make any fetch calls — pure validation.
 */
export function parseFrankfurter(json: unknown): FrankfurterResponse {
  if (json === null || typeof json !== 'object' || Array.isArray(json)) {
    throw new Error('Response must be a plain object');
  }

  const obj = json as Record<string, unknown>;

  if (typeof obj.base !== 'string' || !obj.base) {
    throw new Error('Missing or empty base currency');
  }

  if (typeof obj.date !== 'string' || !obj.date) {
    throw new Error('Missing or empty date');
  }

  if (obj.rates === null || typeof obj.rates !== 'object' || Array.isArray(obj.rates)) {
    throw new Error('rates must be a plain object');
  }

  const rates = obj.rates as Record<string, unknown>;
  for (const [key, value] of Object.entries(rates)) {
    if (typeof value !== 'number' || !isFinite(value)) {
      throw new Error(`rates.${key} must be a finite number, got ${value}`);
    }
  }

  return {
    base: obj.base,
    date: obj.date,
    rates: rates as Record<string, number>,
  };
}
