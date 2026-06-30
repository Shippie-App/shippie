/**
 * Pure builders for the session-complete keepsake card (N1).
 *
 * No I/O, no Date.now — all temporal context is passed in.
 * Tonnage matches the existing handleFinishWorkout math:
 *   sum(weight * reps) over working sets, then Math.round.
 */

export interface SessionPrSummary {
  kind: string;
  weight: number;
  reps: number;
  unit: string;
  exerciseName: string;
}

export interface SessionSummaryInput {
  workingSets: { weight: number; reps: number; unit: string }[];
  durationMinutes: number;
  exerciseCount: number;
  prs: SessionPrSummary[];
  startedAt: string;
  completedAt: string;
}

export interface SessionSummary {
  setCount: number;
  totalTonnage: number;       // rounded, in the dominant unit
  unit: string;               // dominant unit among working sets (default 'kg')
  durationMinutes: number;
  exerciseCount: number;
  prCount: number;
  prs: SessionPrSummary[];
  headline: string;           // honest, quiet — no confetti, no macho
}

/** Pick the unit that appears most often; falls back to 'kg'. */
function dominantUnit(sets: { unit: string }[]): string {
  if (sets.length === 0) return 'kg';
  const counts: Record<string, number> = {};
  for (const s of sets) {
    counts[s.unit] = (counts[s.unit] ?? 0) + 1;
  }
  const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  return sorted[0]?.[0] ?? 'kg';
}

/** Build a quiet, honest headline for the session-complete card. */
function buildHeadline(prCount: number, setCount: number, exerciseCount: number): string {
  if (setCount === 0) return 'Session logged.';
  if (prCount > 1) return `${prCount} new PRs.`;
  if (prCount === 1) return 'New PR session.';
  if (exerciseCount >= 5) return 'Solid session.';
  if (exerciseCount >= 2) return 'Work done.';
  return 'Session complete.';
}

/**
 * Resolve the PRs actually achieved in a finished workout, for the
 * completion card. Reads from the persisted PR rows (the source of truth —
 * robust to mid-session edits/deletes which recompute PRs) rather than a
 * fragile in-component accumulator.
 *
 * A single set can produce up to three PR rows (variant / lineage /
 * rep-range); we keep the single best per exercise so the card shows one
 * clean line each. Sorted by weight desc, then reps desc.
 */
export interface PrForWorkoutInput {
  /** Persisted PR rows that may belong to this workout. */
  prs: { set_id: string; kind: string; weight: number; reps: number }[];
  /** Working sets logged in this workout. */
  sets: { id: string; step_id: string; unit: string }[];
  /** Steps in this workout (step_id → exercise_id). */
  steps: { id: string; exercise_id: string }[];
  /** Resolve an exercise id to a display name (undefined if unknown). */
  exerciseName: (exerciseId: string) => string | undefined;
}

export function prsForWorkout(input: PrForWorkoutInput): SessionPrSummary[] {
  const setById = new Map(input.sets.map((s) => [s.id, s]));
  const stepById = new Map(input.steps.map((s) => [s.id, s]));
  const bestByExercise = new Map<string, SessionPrSummary>();

  for (const pr of input.prs) {
    const set = setById.get(pr.set_id);
    if (!set) continue; // PR belongs to a different (earlier) workout
    const step = stepById.get(set.step_id);
    const name = step ? input.exerciseName(step.exercise_id) : undefined;
    if (!name) continue;
    const candidate: SessionPrSummary = {
      kind: pr.kind,
      weight: pr.weight,
      reps: pr.reps,
      unit: set.unit,
      exerciseName: name,
    };
    const existing = bestByExercise.get(name);
    const better =
      !existing ||
      candidate.weight > existing.weight ||
      (candidate.weight === existing.weight && candidate.reps > existing.reps);
    if (better) bestByExercise.set(name, candidate);
  }

  return [...bestByExercise.values()].sort(
    (a, b) => b.weight - a.weight || b.reps - a.reps,
  );
}

export function buildSessionSummary(input: SessionSummaryInput): SessionSummary {
  const { workingSets, durationMinutes, exerciseCount, prs, startedAt: _s, completedAt: _c } = input;
  const unit = dominantUnit(workingSets);
  const totalTonnage = Math.round(
    workingSets.reduce((acc, s) => acc + s.weight * s.reps, 0),
  );
  const setCount = workingSets.length;
  const prCount = prs.length;

  return {
    setCount,
    totalTonnage,
    unit,
    durationMinutes,
    exerciseCount,
    prCount,
    prs,
    headline: buildHeadline(prCount, setCount, exerciseCount),
  };
}

/**
 * Multiline plain-text block for navigator.share({ text }) or clipboard fallback.
 * Honest and utilitarian — includes Lift attribution line.
 */
export function buildShareText(summary: SessionSummary): string {
  const { exerciseCount, setCount, totalTonnage, unit, durationMinutes, prs } = summary;

  const lines: string[] = [
    `Lift session · ${exerciseCount} exercise${exerciseCount !== 1 ? 's' : ''} · ${setCount} set${setCount !== 1 ? 's' : ''} · ${totalTonnage.toLocaleString()} ${unit} moved · ${durationMinutes} min`,
  ];

  if (prs.length > 0) {
    for (const pr of prs) {
      lines.push(`PR: ${pr.exerciseName} — ${pr.weight} ${pr.unit} × ${pr.reps}`);
    }
  }

  lines.push('— logged in Lift');

  return lines.join('\n');
}
