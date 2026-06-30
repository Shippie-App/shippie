// Ferment — pure fermentation engine. All functions take an injected `now`
// (epoch ms); none call Date.now(). Positions are relative-hours (see types.ts).

import type {
  FermentationBatch,
  FermentationIntervention,
  FermentationStage,
} from './types.ts';
import { nowOffsetHours } from './types.ts';
import { formatRelativeHours } from './time.ts';

export type Urgency = 'urgent' | 'due' | 'ok';

/** The stage containing the current now-offset, or null. */
export function currentStage(batch: FermentationBatch, now: number): FermentationStage | null {
  const off = nowOffsetHours(batch, now);
  return (
    batch.stages.find((s) => s.startH <= off && off < s.startH + s.durationH) ?? null
  );
}

/** The earliest not-done intervention by atH, or null. */
export function nextIntervention(
  batch: FermentationBatch,
  _now: number,
): FermentationIntervention | null {
  const pending = batch.interventions.filter((iv) => !iv.done);
  if (pending.length === 0) return null;
  return [...pending].sort((a, b) => a.atH - b.atH)[0]!;
}

/**
 * Fermentation-rate multiplier from the Q10 rule.
 * rate = q10 ^ ((tempC - referenceC) / 10). Reference 24°C, Q10 2 by default.
 */
export function q10Rate(tempC: number, referenceC = 24, q10 = 2): number {
  return q10 ** ((tempC - referenceC) / 10);
}

/**
 * Urgency for a batch at `now`. Matches the prototype:
 * - urgent: an undone intervention is flagged urgent, OR its relative time is
 *   overdue (relativeH < -0.25).
 * - due: the next undone intervention's relative time is within [-1, 2].
 * - ok: otherwise.
 */
export function urgencyForBatch(batch: FermentationBatch, now: number): Urgency {
  const off = nowOffsetHours(batch, now);
  const pending = batch.interventions.filter((iv) => !iv.done);
  if (pending.length === 0) return 'ok';

  const anyUrgent = pending.some((iv) => {
    const relativeH = iv.atH - off;
    return Boolean(iv.urgent) || relativeH < -0.25;
  });
  if (anyUrgent) return 'urgent';

  const next = [...pending].sort((a, b) => a.atH - b.atH)[0]!;
  const relativeH = next.atH - off;
  if (relativeH >= -1 && relativeH <= 2) return 'due';
  return 'ok';
}

/** A short label for the next action, e.g. "Bake in 12h" / "Burp overdue — 30m ago". */
export function nextActionLabel(batch: FermentationBatch, now: number): string {
  const off = nowOffsetHours(batch, now);
  const next = nextIntervention(batch, now);
  if (!next) return 'Tracking — no pending actions';
  const relativeH = next.atH - off;
  if (relativeH < -0.25) {
    return `${next.name} overdue — ${formatRelativeHours(relativeH).replace('−', '')} ago`;
  }
  if (Math.abs(relativeH) < 0.08) return `${next.name} now`;
  return `${next.name} in ${formatRelativeHours(relativeH).replace('+', '')}`;
}

/**
 * A one-line "why" note for the next action. Prefers the most recent note text,
 * falls back to a generic stage-aware sentence.
 */
export function whyNote(batch: FermentationBatch, now: number): string {
  const stage = currentStage(batch, now);
  const next = nextIntervention(batch, now);
  if (next && (next.urgent || next.atH - nowOffsetHours(batch, now) < -0.25)) {
    return `${next.name} is overdue — attend to it to keep the ferment healthy.`;
  }
  if (stage) {
    if (stage.type === 'cold') {
      return `In ${stage.name} — cold, so fermentation is nearly paused.`;
    }
    if (stage.type === 'rest') {
      return `Resting in ${stage.name} — leave it undisturbed.`;
    }
    return `Active in ${stage.name} — keep an eye on temperature and progress.`;
  }
  return 'Tracking this batch on the live timeline.';
}

const PRESERVE: ReadonlySet<FermentationStage['type']> = new Set(['cold']);

/**
 * Re-project a single batch's relative timeline for the given room temp at `now`
 * (port of the prototype `adjustBatches`). Future `active`/`rest` stages
 * compress/expand by the Q10 rate; `cold` stages and fully-past stages
 * (startH + durationH < nowOffset) are NOT accelerated. The cumulative time
 * shift cascades into later stages, and undone future interventions shift by it.
 *
 * Returns a NEW batch; the input is untouched.
 */
export function adjustBatchTimeline(
  batch: FermentationBatch,
  roomTempC: number,
  now: number,
): FermentationBatch {
  const off = nowOffsetHours(batch, now);
  const rate = q10Rate(roomTempC);
  let cs = 0; // cumulative shift, in hours

  const stages = batch.stages.map((s) => {
    // Shift the start by the accumulated cascade, expressed relative to now.
    const st = s.startH - off + cs;
    const en = st + s.durationH;

    // Cold stages and fully-past stages: position shifts, duration untouched.
    if (PRESERVE.has(s.type) || en < 0) {
      return { ...s, startH: st + off };
    }
    // Wholly-future stage: compress/expand the whole duration.
    if (st >= 0) {
      const sd = s.durationH / rate;
      cs += sd - s.durationH;
      return { ...s, startH: st + off, durationH: sd };
    }
    // Straddling now: the elapsed part is fixed, the remainder scales.
    const elapsed = -st;
    const rem = s.durationH - elapsed;
    const sr = rem / rate;
    cs += sr - rem;
    return { ...s, startH: st + off, durationH: elapsed + sr };
  });

  const interventions = batch.interventions.map((iv) => {
    const relativeH = iv.atH - off;
    if (iv.done || relativeH <= 0) return iv;
    return { ...iv, atH: iv.atH + cs };
  });

  return { ...batch, stages, interventions };
}

/** Re-project every batch's timeline for the given room temp at `now`. */
export function adjustBatchesTimeline(
  batches: FermentationBatch[],
  roomTempC: number,
  now: number,
): FermentationBatch[] {
  return batches.map((b) => adjustBatchTimeline(b, roomTempC, now));
}
