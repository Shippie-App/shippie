// Ferment — home/empty-state helpers. Pure logic only (no React, no Date.now()),
// so the "lead with the next action" home and the "what are you fermenting?"
// empty state stay testable. The Q10 engine is untouched; this only orders and
// selects existing batches/templates.

import type { FermentationBatch } from './types.ts';
import { nowOffsetHours } from './types.ts';
import { urgencyForBatch, nextIntervention, type Urgency } from './engine.ts';
import { TEMPLATES, type FermentationTemplate } from './templates.ts';

const URGENCY_RANK: Record<Urgency, number> = { urgent: 0, due: 1, ok: 2 };

/** Relative hours until a batch's next pending intervention, or +Infinity if none. */
function nextActionRelativeH(batch: FermentationBatch, now: number): number {
  const next = nextIntervention(batch, now);
  if (!next) return Number.POSITIVE_INFINITY;
  return next.atH - nowOffsetHours(batch, now);
}

/**
 * The single batch that most needs attention next, used by the home hero card.
 * Ranks most-urgent first, then — within the same urgency — the batch whose next
 * pending action lands soonest. Returns null for an empty list. Input untouched.
 */
export function nextActionBatch(
  batches: FermentationBatch[],
  now: number,
): FermentationBatch | null {
  if (batches.length === 0) return null;
  return [...batches].sort((a, b) => {
    const ua = URGENCY_RANK[urgencyForBatch(a, now)];
    const ub = URGENCY_RANK[urgencyForBatch(b, now)];
    if (ua !== ub) return ua - ub;
    return nextActionRelativeH(a, now) - nextActionRelativeH(b, now);
  })[0]!;
}

export interface QuickStart {
  /** Id of a real entry in TEMPLATES — one tap builds a live batch from it. */
  templateId: string;
  label: string;
  blurb: string;
  icon: string;
}

/**
 * The "What are you fermenting?" empty-state choices. Each maps to a real
 * template so a single tap → buildBatchFromTemplate → an active batch on the
 * home, no wizard required. Kept to 4–6 for a calm first-run.
 */
export const QUICK_STARTS: QuickStart[] = [
  { templateId: 'country-sourdough', label: 'Sourdough loaf', blurb: 'Levain bread, overnight cold proof', icon: 'grain' },
  { templateId: '24h-same-day', label: 'Pizza dough', blurb: 'Same-day, ready by dinner', icon: 'flame' },
  { templateId: 'kimchi', label: 'Kimchi', blurb: 'Napa cabbage, tangy in days', icon: 'jar' },
  { templateId: 'sauerkraut', label: 'Sauerkraut', blurb: 'Just cabbage and salt', icon: 'jar' },
  { templateId: 'kombucha-first-ferment', label: 'Kombucha', blurb: 'First ferment, about a week', icon: 'flask' },
  { templateId: 'milk-yoghurt', label: 'Yogurt', blurb: 'Warm incubate, then chill', icon: 'droplet' },
];

/** Resolve a quick-start template id to its full template, or null if unknown. */
export function quickStartTemplate(id: string): FermentationTemplate | null {
  return TEMPLATES.find((t) => t.id === id) ?? null;
}
