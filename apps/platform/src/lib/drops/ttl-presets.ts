const ALL: { label: string; hours: number }[] = [
  { label: '1h', hours: 1 }, { label: '24h', hours: 24 }, { label: '7d', hours: 168 },
  { label: '30d', hours: 720 }, { label: '90d', hours: 2160 }, { label: '180d', hours: 4320 },
  { label: '365d', hours: 8760 },
];

/** Presets whose duration fits under the caller's cap (mirrors server clampTtl). */
export function ttlPresetsFor(maxTtlHours: number): { label: string; hours: number }[] {
  return ALL.filter((p) => p.hours <= maxTtlHours);
}

/** Clamp a custom day count to whole days in [1, cap] (caller multiplies by 24 for hours). */
export function clampCustomDays(days: number, maxTtlHours: number): number {
  const capDays = Math.floor(maxTtlHours / 24);
  return Math.min(Math.max(Math.floor(days || 0), 1), capDays);
}
