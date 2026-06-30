/**
 * Glow — gentle, honest "what's working" observations.
 *
 * Correlates the check-in trend with when products were added. Fires ONLY on a
 * strong, simple signal and always hedges ("may be related") — never claims a
 * product caused anything, never medical. Pure + unit-tested. At most 2.
 */
import { summariseTrend } from './progress.ts';
import { detectFlags } from './ingredients.ts';
import { productActives, productIngredients } from '../db/queries.ts';
import type { Checkin, Product } from '../db/schema.ts';

export interface Insight {
  id: string;
  tone: 'positive' | 'watch';
  text: string;
}

/** Composite must move at least this much (0–100) before we say anything. */
const SIGNAL_THRESHOLD = 10;

function isoDay(value: string | null | undefined): string | null {
  return value ? value.slice(0, 10) : null;
}

export function deriveInsights(checkins: Checkin[], products: Product[]): Insight[] {
  if (checkins.length < 2) return [];
  const s = summariseTrend(checkins);
  // compositeDelta + biggestDrop are week-over-week (latest vs the previous
  // check-in). So "around when you added it" is only honest for products added
  // within THAT window — on/after the previous check-in's date.
  const windowStart = checkins[checkins.length - 2]!.date;

  // Products added inside the measured window, newest first, that carry actives.
  const recent = products
    .filter((p) => p.status !== 'archived')
    .filter((p) => {
      const day = isoDay(p.created_at);
      return day !== null && day >= windowStart && productActives(p).length > 0;
    })
    .sort((a, b) => (isoDay(b.created_at) ?? '').localeCompare(isoDay(a.created_at) ?? ''));

  const out: Insight[] = [];

  // 1. Overall comfort moved strongly, around when a product was added.
  if (recent[0]) {
    if (s.compositeDelta >= SIGNAL_THRESHOLD) {
      out.push({
        id: `up-${recent[0].id}`,
        tone: 'positive',
        text: `Your overall comfort is up ${s.compositeDelta} pts recently — around when you added ${recent[0].name}. May be related; keep going.`,
      });
    } else if (s.compositeDelta <= -SIGNAL_THRESHOLD) {
      out.push({
        id: `down-${recent[0].id}`,
        tone: 'watch',
        text: `Overall comfort dipped ${Math.abs(s.compositeDelta)} pts recently — you added ${recent[0].name} around then. Worth watching; consider easing it in.`,
      });
    }
  }

  // 2. A metric dropped and a recently-added product carries an irritant flag.
  if (s.biggestDrop) {
    const flagged = recent.find((p) => detectFlags([p.name, ...productIngredients(p)]).length > 0);
    if (flagged && !out.some((i) => i.id.includes(flagged.id))) {
      out.push({
        id: `flag-${flagged.id}`,
        tone: 'watch',
        text: `${s.biggestDrop.label} slipped this week. ${flagged.name} contains a potential irritant — it may be worth a short pause to see.`,
      });
    }
  }

  return out.slice(0, 2);
}
