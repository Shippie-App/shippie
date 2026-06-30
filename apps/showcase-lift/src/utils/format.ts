/**
 * Small shared display formatters.
 *
 * Centralised so tonnage abbreviation and pluralisation are consistent
 * (and correct) everywhere — previously each call site inlined `/1000`
 * math, which produced "0k kg" for small tonnage like 38 kg.
 */

/**
 * Format a tonnage (or any large count) for a compact stat.
 * - Below 1000: the rounded integer, no "k" suffix (38 → "38").
 * - 1000+: abbreviated to "k" with up to one decimal, trailing ".0" dropped
 *   (1000 → "1k", 1500 → "1.5k", 12345 → "12.3k").
 *
 * Returns the number portion only; callers append the unit (e.g. " kg").
 */
export function formatTonnage(value: number): string {
  if (!Number.isFinite(value)) return '0';
  if (value < 1000) return String(Math.round(value));
  const thousands = value / 1000;
  // One decimal, then strip a trailing ".0" so 2000 reads "2k" not "2.0k".
  const rounded = (Math.round(thousands * 10) / 10).toFixed(1).replace(/\.0$/, '');
  return `${rounded}k`;
}

/**
 * "1 exercise" / "3 exercises". Returns the count plus the correctly
 * inflected noun. Defaults the plural to `${singular}s`; pass an explicit
 * plural for irregular nouns.
 */
export function pluralize(n: number, singular: string, plural = `${singular}s`): string {
  return `${n} ${n === 1 ? singular : plural}`;
}
