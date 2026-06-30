/**
 * Coach read — A1 deterministic training-assistance line.
 * Optionally enhanced by A2 AI rephrase (default OFF, controlled by Settings).
 * Always renders the deterministic note immediately; swaps in AI line if/when available.
 */
import { useEffect, useMemo, useState } from 'react';
import { useReadiness } from '../lib/readiness-store.ts';
import { buildCoachNote } from '../lib/coach-note.ts';
import { assembleCoachSignals } from '../lib/coach-signals.ts';
import { requestAiCoachLine } from '../lib/ai-coach.ts';
import { shippie } from '../lib/intent-bus.ts';
import type { AiCoachContext } from '../lib/ai-coach.ts';
import type { ProgressionRecommendation } from '../utils/progression.ts';
import type { LoadBand } from '../utils/training-load.ts';

interface CoachReadProps {
  /** Whether the A2 AI rephrase toggle is on. */
  aiEnabled: boolean;
  /** Current exercise name (for AI context); null on start screen. */
  exerciseName?: string | null;
  /** Progression recommendation, if available. */
  progression?: ProgressionRecommendation | null;
  /** Training load band, if available. */
  loadBand?: LoadBand | null;
  /** Whether deload is recommended. */
  recommendDeload?: boolean;
  /** Last logged scheme for this exercise. */
  lastScheme?: { sets: number; reps: number; weight: number; unit: string } | null;
}

export function CoachRead({
  aiEnabled,
  exerciseName,
  progression,
  loadBand,
  recommendDeload,
  lastScheme,
}: CoachReadProps) {
  const { readiness } = useReadiness();

  const readinessBand = readiness.honest ? readiness.band : null;

  const deterministicNote = useMemo(
    () => buildCoachNote(assembleCoachSignals({
      readinessBand,
      loadBand: loadBand ?? null,
      recommendDeload: recommendDeload ?? false,
      progression: progression ?? null,
      lastScheme: lastScheme ?? null,
    })),
    [readinessBand, loadBand, recommendDeload, progression, lastScheme],
  );

  const [aiLine, setAiLine] = useState<string | null>(null);

  // A2: if toggle is on, try AI line (never blocks render)
  useEffect(() => {
    if (!aiEnabled) {
      setAiLine(null);
      return;
    }
    let cancelled = false;
    const ctx: AiCoachContext = {
      readinessBand: readinessBand,
      loadBand: loadBand ?? null,
      lastScheme: lastScheme ?? null,
      targetReps: lastScheme?.reps ?? null,
      progressionAction: progression?.action ?? null,
      exerciseName: exerciseName ?? 'this exercise',
    };
    requestAiCoachLine(shippie, ctx).then((line) => {
      if (!cancelled) setAiLine(line);
    });
    return () => { cancelled = true; };
  }, [aiEnabled, readinessBand, loadBand, progression, lastScheme, exerciseName]);

  const displayRead = aiEnabled && aiLine ? aiLine : deterministicNote.read;
  const displayNextSet = aiEnabled && aiLine ? null : deterministicNote.nextSet;
  const tone = deterministicNote.tone;

  return (
    <section className={`lift-coach-read lift-coach-read--${tone}`} aria-label="Coach read">
      <p className="lift-coach-read__label">Coach read</p>
      <p className="lift-coach-read__text">{displayRead}</p>
      {displayNextSet ? (
        <p className="lift-coach-read__next">{displayNextSet}</p>
      ) : null}
    </section>
  );
}
