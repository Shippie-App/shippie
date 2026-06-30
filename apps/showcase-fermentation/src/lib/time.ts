// Time formatting — pure, no Date.now().

const MINUS = '−'; // − minus sign

/**
 * Signed relative-hours label (port of the prototype `fmtH`).
 * <0.08h → 'now'; <1h → '±Nm'; <48h → '±N.Nh'; else '±Nd Nh'.
 * Negative uses the '−' minus sign, positive uses '+'.
 */
export function formatRelativeHours(h: number): string {
  const a = Math.abs(h);
  const s = h < 0 ? MINUS : '+';
  if (a < 0.08) return 'now';
  if (a < 1) return `${s}${Math.round(a * 60)}m`;
  if (a < 48) return `${s}${+a.toFixed(1)}h`;
  const d = Math.floor(a / 24);
  const r = Math.round(a % 24);
  return r ? `${s}${d}d ${r}h` : `${s}${d}d`;
}

/**
 * Unsigned duration label (port of the prototype `fmtDur`).
 * <1h → 'Nm'; <48h → 'N.Nh'; else 'Nd Nh'.
 */
export function formatDurationHours(h: number): string {
  if (h < 1) return `${Math.round(h * 60)}m`;
  if (h < 48) return `${+h.toFixed(1)}h`;
  const d = Math.floor(h / 24);
  const r = Math.round(h % 24);
  return r ? `${d}d ${r}h` : `${d}d`;
}
