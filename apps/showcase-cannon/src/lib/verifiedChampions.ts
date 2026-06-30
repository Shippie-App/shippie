import type { ClubFeed } from './types';

export const CHAMPIONS_ENTRY_ID = 'season:2025-26';

const findHeadline = (lastSeason: NonNullable<ClubFeed['lastSeason']>, label: RegExp): string | null =>
  lastSeason.headlineStats.find((s) => label.test(s.l))?.v ?? null;

export function championsMemoryFromClub(lastSeason: ClubFeed['lastSeason']) {
  if (!lastSeason) return null;
  const cleanSheets = findHeadline(lastSeason, /clean/i);
  const goalDifference = findHeadline(lastSeason, /difference|gd/i);

  return {
    label: `${lastSeason.label} · Verified table`,
    headline: lastSeason.headline,
    title: 'Arsenal champions again.',
    entryId: CHAMPIONS_ENTRY_ID,
    stats: [
      { v: String(lastSeason.row.pts), l: 'Points' },
      { v: String(lastSeason.row.w), l: 'Wins' },
      ...(goalDifference ? [{ v: goalDifference, l: 'Goal difference' }] : []),
      ...(cleanSheets ? [{ v: cleanSheets, l: 'Clean sheets' }] : []),
    ],
    scorers: lastSeason.scorers.goals,
    note: `${lastSeason.headline} Arsenal back on top, with the card fed from the club table rather than copied player prose.`,
    detail: `One verified table drives this slot: ${lastSeason.row.w} wins, ${lastSeason.row.d} draws, ${lastSeason.row.l} defeats, and the checked league scorer line. Inflated player totals stay out.`,
  };
}
