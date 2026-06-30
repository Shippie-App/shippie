/**
 * sparkPoints — pure helper for Sparkline.svelte.
 * Converts an array of numeric values into an SVG points attribute string.
 *
 * Geometry:
 * - x=0 for the first point, x=w for the last (evenly spaced).
 * - y is inverted: max value → top (y=0), min value → bottom (y=h).
 * - Returns '' when values has fewer than 2 elements.
 */
export function sparkPoints(values: number[], w: number, h: number): string {
  if (values.length < 2) return '';
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1; // guard against /0 when all values are equal
  return values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * w;
      const y = h - ((v - min) / range) * h;
      return `${x},${y}`;
    })
    .join(' ');
}
