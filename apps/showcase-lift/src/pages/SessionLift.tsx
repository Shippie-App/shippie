/**
 * SessionLift — Phase 3a.
 *
 * The between-sets critical path for lift sessions. Matches dc screen 02 exactly:
 * back chevron + crumb + set dots / serif exercise name / hero numeral card /
 * coach cue / weight adjuster pills / "Save set | rest m:ss" bar.
 *
 * Preserves all existing logic: logSet, PR detection + burst, wake-lock,
 * haptics, defaults pre-fill, edit-set, session summary on finish.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLift } from '../state/lift-state.tsx';
import { PRBurst, type PRBurstEvent } from '../components/PRBurst.tsx';
import { EditSetSheet } from '../components/EditSetSheet.tsx';
import { SessionSummaryModal } from '../components/SessionSummary.tsx';
import { BackChevron } from '../components/icons.tsx';
import { buildSessionSummary, prsForWorkout, type SessionSummary } from '../lib/session-summary.ts';
import {
  completeWorkout,
  deleteSet,
  insertPr,
  lastSessionWorkingSets,
  lastWorkingSetForExercise,
  listPrsBySetIds,
  listSetsForWorkout,
  logSet,
  setStepSuperset,
  swapStepVariant,
  updateSet,
  workingSetsForLineage,
  workingSetsForVariant,
} from '../db/queries.ts';
import { detectPrCandidates } from '../utils/pr-detect.ts';
import { evaluateStrain } from '../utils/strain.ts';
import { computeTrainingLoad } from '../utils/training-load.ts';
import { recommendProgression, type ProgressionRecommendation } from '../utils/progression.ts';
import { buildSetCoachAdvice, type SetCoachAdvice } from '../lib/coach-voice.ts';
import {
  assembleSetCoachInput,
  nextSetSeed,
  summariseSetHistory,
  summariseSessionProgress,
} from '../lib/session-coach.ts';
import { applyWeekLoad } from '../utils/program.ts';
import {
  getActiveProgram,
  incrementCompleted,
  setActiveProgram,
} from '../lib/program-progress.ts';
import { newId } from '../utils/ids.ts';
import { createWakeLock } from '../utils/wake-lock.ts';
import { recomputePrsForExercise } from '../lib/recompute-prs.ts';
import {
  emitDeloadRecommended,
  emitPrBroken,
  emitSetLogged,
  emitTrainingLoadUpdated,
  emitWorkoutCompleted,
} from '../lib/intent-bus.ts';
import type { SetRow, SetType, Unit } from '../db/schema.ts';
import {
  exercisePattern,
  findSubstituteExercise,
  getBenchmarkSeedWeight,
  MOVEMENT_PATTERN_LABELS,
} from '../lib/training-profile.ts';
import { buildDaySplit } from '../lib/split-rationale.ts';
import { ExerciseDemo } from '../components/ExerciseDemo.tsx';
import { backupController } from '../backup/controller.ts';

// ─── Rest timer (inline for session lift screen) ─────────────────────────────

function useRestTimer(defaultSeconds = 120) {
  const [remaining, setRemaining] = useState(defaultSeconds);
  const [running, setRunning] = useState(false);
  const [trigger, setTrigger] = useState(0);

  useEffect(() => {
    if (!running) return undefined;
    const id = window.setInterval(() => {
      setRemaining((r) => {
        if (r <= 1) {
          try { navigator.vibrate?.([60, 40, 60]); } catch { /* ignore */ }
          setRunning(false);
          return 0;
        }
        return r - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [running, trigger]);

  function startRest() {
    setRemaining(defaultSeconds);
    setRunning(true);
    setTrigger((t) => t + 1);
  }

  const display = `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`;
  return { display, running, startRest, remaining };
}

// ─── Weight format ────────────────────────────────────────────────────────────

function fmtWeight(w: number): string {
  if (Number.isInteger(w)) return String(w);
  return w.toFixed(2).replace(/\.?0+$/, '');
}

// ─── Set dots ─────────────────────────────────────────────────────────────────

function SetDots({ total, done }: { total: number; done: number }) {
  return (
    <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
      {Array.from({ length: total }, (_, i) => {
        const isDone = i < done;
        const isActive = i === done;
        const size = isActive ? 9 : 7;
        const color = isDone ? 'var(--lift-good)' : isActive ? 'var(--lift-accent)' : 'var(--lift-line-soft)';
        return (
          <div
            key={i}
            style={{ width: size, height: size, borderRadius: '50%', background: color }}
            aria-hidden="true"
          />
        );
      })}
    </div>
  );
}

// ─── Hold-to-repeat stepper button ─────────────────────────────────────────────
// A single −/+ control that steps once on tap and accelerates while held, so a
// quick press nudges the value and a long press ramps the bar fast. Replaces the
// old four-pill weight adjuster — one clean control beside each number.

function StepButton({
  dir,
  glyph,
  ariaLabel,
  onStep,
}: {
  dir: 1 | -1;
  glyph: string;
  ariaLabel: string;
  onStep: (dir: 1 | -1) => void;
}) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);

  function stop() {
    held.current = false;
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }

  function start(e: React.PointerEvent) {
    e.preventDefault();
    held.current = true;
    onStep(dir);
    let count = 0;
    const tick = () => {
      if (!held.current) return;
      count++;
      onStep(dir);
      // accelerate: slower at first, faster the longer you hold
      const interval = count > 10 ? 45 : count > 5 ? 80 : 130;
      timer.current = setTimeout(tick, interval);
    };
    timer.current = setTimeout(tick, 380);
  }

  useEffect(() => () => stop(), []);

  return (
    <button
      type="button"
      aria-label={ariaLabel}
      className="lift-step-btn"
      onPointerDown={start}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
    >
      {glyph}
    </button>
  );
}

// ─── SessionLift page ─────────────────────────────────────────────────────────

export function SessionLiftPage({ onBack, onComplete }: { onBack?: () => void; onComplete?: (summary: SessionSummary, lastExerciseName?: string) => void }) {
  const lift = useLift();
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const [weight, setWeight] = useState(0);
  const [reps, setReps] = useState(5);
  const [saving, setSaving] = useState(false);
  const [prBurst, setPrBurst] = useState<PRBurstEvent | null>(null);
  const [coachNote, setCoachNote] = useState<string | null>(null);
  const coachNoteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [editingSet, setEditingSet] = useState<SetRow | null>(null);
  const [sessionSummary, setSessionSummary] = useState<SessionSummary | null>(null);
  const [suggestion, setSuggestion] = useState<ProgressionRecommendation | null>(null);
  const [prevSessionSets, setPrevSessionSets] = useState<{ weight: number; reps: number }[]>([]);
  // Per-set coach advice computed from the just-saved set (C2). Null before the
  // first save of an exercise — the deterministic coachCue shows until then.
  const [setAdvice, setSetAdvice] = useState<SetCoachAdvice | null>(null);
  const { display: restDisplay, running: restRunning, startRest } = useRestTimer(120);

  const activeStep = lift.openWorkoutSteps[activeStepIndex] ?? null;
  const exercise = useMemo(
    () => (activeStep ? lift.exercises.find((e) => e.id === activeStep.exercise_id) : null),
    [activeStep, lift.exercises],
  );
  const variant = useMemo(
    () => activeStep?.variant_id ? lift.variants.find((v) => v.id === activeStep.variant_id) : null,
    [activeStep, lift.variants],
  );
  const stepSets = useMemo(
    () => lift.openWorkoutSets.filter((s) => s.step_id === activeStep?.id) ?? [],
    [lift.openWorkoutSets, activeStep],
  );
  const sessionActivities = useMemo(() => (
    lift.openWorkoutSteps.map((step, index) => {
      const stepExercise = lift.exercises.find((candidate) => candidate.id === step.exercise_id) ?? null;
      const stepVariant = step.variant_id ? lift.variants.find((candidate) => candidate.id === step.variant_id) : null;
      const done = lift.openWorkoutSets.filter((set) => set.step_id === step.id).length;
      const targetSets = step.target_sets ?? 0;
      const targetReps = step.target_reps ?? 0;
      const pattern = stepExercise ? exercisePattern(stepExercise) : null;
      return {
        index,
        name: stepExercise?.name ?? 'Exercise',
        detail: stepVariant?.equipment ?? stepVariant?.name ?? stepExercise?.equipment ?? '',
        patternLabel: pattern ? MOVEMENT_PATTERN_LABELS[pattern] : null,
        target: targetSets > 0 && targetReps > 0 ? `${targetSets}x${targetReps}` : 'open',
        done,
        complete: targetSets > 0 && done >= targetSets,
      };
    })
  ), [lift.openWorkoutSteps, lift.exercises, lift.variants, lift.openWorkoutSets]);
  const inventory = lift.inventories[0] ?? null;

  const unit: Unit = useMemo(
    () => (exercise?.default_unit as Unit | undefined) ?? lift.defaultUnit,
    [exercise, lift.defaultUnit],
  );

  // Wake lock while session is open
  useEffect(() => {
    if (!lift.openWorkout) return undefined;
    const lock = createWakeLock();
    void lock.acquire();
    const onVis = () => { if (document.visibilityState === 'visible') void lock.acquire(); };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      void lock.release();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [lift.openWorkout?.id]);

  // Seed defaults when step changes
  useEffect(() => {
    let cancelled = false;
    if (!exercise) return;
    // New exercise → drop any stale per-set advice; the deterministic cue leads
    // again until the first set of this exercise is saved.
    setSetAdvice(null);
    (async () => {
      const targetReps = activeStep?.target_reps ?? 5;
      const targetSets = activeStep?.target_sets ?? 3;
      const increment = unit === 'lb' ? 5 : 2.5;

      const [last, lastSession] = await Promise.all([
        lastWorkingSetForExercise(lift.db, exercise.id),
        lastSessionWorkingSets(lift.db, exercise.id),
      ]);
      if (cancelled) return;

      setPrevSessionSets(
        lastSession ? lastSession.sets.map((s) => ({ weight: s.weight, reps: s.reps })) : [],
      );

      let rec: ProgressionRecommendation | null = null;
      if (lastSession) {
        const daysSince = Math.max(0, Math.floor((Date.now() - Date.parse(lastSession.startedAt)) / 86_400_000));
        rec = recommendProgression({
          targetReps,
          targetSets,
          increment,
          lastSessionSets: lastSession.sets.map((s) => ({ weight: s.weight, reps: s.reps })),
          daysSinceLast: daysSince,
        });
      }
      setSuggestion(rec);

      if (!last) {
        const profileSeed = lift.profile ? getBenchmarkSeedWeight(exercise, lift.profile) : null;
        // No history and no profile benchmark → seed the empty bar rather than
        // 0, so a first-run quick lift never saves an accidental 0 kg set.
        // (Bodyweight moves can still be set to 0 explicitly by the user.)
        const barDefault = inventory?.bar_weight ?? (unit === 'lb' ? 45 : 20);
        setWeight(profileSeed ?? rec?.nextWeight ?? barDefault);
        setReps(targetReps);
        return;
      }
      const prog = getActiveProgram();
      let seed = rec && rec.nextWeight > 0 ? rec.nextWeight : last.weight;
      if (prog && prog.loadPct < 1 && seed > 0) {
        seed = applyWeekLoad(seed, prog.loadPct, increment);
      }
      setWeight(seed);
      setReps(last.reps);
    })();
    return () => { cancelled = true; };
  }, [exercise?.id, lift.db, lift.profile, activeStep?.target_reps, activeStep?.target_sets, unit]);

  const movementPattern = useMemo(
    () => exercise ? exercisePattern(exercise) : null,
    [exercise],
  );

  // Today's deterministic split — gives the session a focus + "why" line and
  // lets the coach cue name the movement's role in today's work.
  const todayIndex = useMemo(() => {
    const js = new Date().getDay();
    return js === 0 ? 6 : js - 1;
  }, []);
  const todaySplit = useMemo(
    () => buildDaySplit({
      dayIndex: todayIndex,
      todayIndex,
      sessions: lift.activePlanSessions,
      readiness: { band: lift.readiness.band, honest: lift.readiness.honest },
    }),
    [todayIndex, lift.activePlanSessions, lift.readiness.band, lift.readiness.honest],
  );

  // Coach cue text
  const coachCue = useMemo(() => {
    if (exercise?.cues) return exercise.cues;
    if (suggestion?.action === 'advance' && suggestion.nextWeight > 0) {
      return `This weight is up from last session. Stay tight, controlled descent, drive hard.`;
    }
    if (suggestion?.action === 'hold') {
      return suggestion.reason ?? 'Hit the prescribed reps before adding weight.';
    }
    if (movementPattern) {
      return `${MOVEMENT_PATTERN_LABELS[movementPattern]} — part of today's ${todaySplit.focusLabel.toLowerCase()} work. Brace, move through the full range, and keep the reps repeatable.`;
    }
    return 'Brace before you unrack and stay tight through the full range of motion.';
  }, [exercise?.cues, suggestion, movementPattern, todaySplit.focusLabel]);

  const substituteExercise = useMemo(
    () => exercise && lift.profile ? findSubstituteExercise(lift.exercises, exercise, lift.profile) : null,
    [exercise, lift.exercises, lift.profile],
  );

  async function swapToSubstitute(reason: 'dislike' | 'pain' | 'equipment' = 'dislike') {
    if (!activeStep || !exercise || !substituteExercise) return;
    const swapName = substituteExercise.name;
    lift.recordExercisePreference({
      exercise,
      action: reason === 'equipment' ? 'swap' : 'avoid',
      reason,
    });
    await swapStepVariant(
      lift.db,
      activeStep.id,
      substituteExercise.id,
      substituteExercise.variant_id ?? null,
    );
    backupController.notifyChange();
    await lift.refresh();
    flashCoachNote(`Switched you to ${swapName}. Same job, kinder on you.`);
  }

  async function rememberPreference(reason: 'dislike' | 'pain') {
    if (!exercise) return;
    const swapName = substituteExercise?.name;
    lift.recordExercisePreference({
      exercise,
      action: 'avoid',
      reason,
    });
    if (substituteExercise && activeStep) {
      await swapStepVariant(
        lift.db,
        activeStep.id,
        substituteExercise.id,
        substituteExercise.variant_id ?? null,
      );
      backupController.notifyChange();
      await lift.refresh();
      flashCoachNote(
        reason === 'pain'
          ? `Noted — never push through pain. Switched you to ${swapName ?? 'a safer move'}.`
          : `Got it. Swapped to ${swapName ?? 'something that suits you better'}.`,
      );
    } else {
      // No substitute available — still acknowledge so the tap clearly registers.
      flashCoachNote(
        reason === 'pain'
          ? "Noted — stop if it hurts. No swap here, so skip this one or drop the weight right down."
          : "Logged — I'll steer you away from this one in future sessions.",
      );
    }
  }

  function bump(delta: number) {
    setWeight((w) => Math.max(0, +(w + delta).toFixed(2)));
  }

  // Smallest natural plate step; press-and-hold ramps from here.
  const weightStep = unit === 'lb' ? 5 : 2.5;

  function flashCoachNote(msg: string) {
    setCoachNote(msg);
    if (coachNoteTimer.current) clearTimeout(coachNoteTimer.current);
    coachNoteTimer.current = setTimeout(() => setCoachNote(null), 4500);
  }
  useEffect(() => () => { if (coachNoteTimer.current) clearTimeout(coachNoteTimer.current); }, []);

  async function handleSave() {
    if (!lift.openWorkout || !activeStep || !exercise || saving) return;
    setSaving(true);
    try {
      try { navigator.vibrate?.(30); } catch { /* ignore */ }
      const set: SetRow = {
        id: newId('s'),
        step_id: activeStep.id,
        set_index: stepSets.length,
        weight,
        reps,
        unit,
        set_type: 'working',
        rpe: null,
        rir: null,
        bar_weight: inventory?.bar_weight ?? null,
        plate_inventory_id: inventory?.id ?? null,
        completed_at: new Date().toISOString(),
        source: 'manual',
      };
      await logSet(lift.db, set);
      backupController.notifyChange();
      emitSetLogged(set, exercise.name);

      // PR detection
      const variantId = exercise.variant_id ?? null;
      const lineageId = exercise.lineage_id ?? null;
      const [variantHist, lineageHist] = await Promise.all([
        variantId ? workingSetsForVariant(lift.db, variantId) : Promise.resolve([]),
        lineageId ? workingSetsForLineage(lift.db, lineageId) : Promise.resolve([]),
      ]);
      const candidates = detectPrCandidates({ set, variantId, lineageId, variantHistory: variantHist, lineageHistory: lineageHist });
      const ordered = ['variant', 'lineage', 'rep-range'] as const;
      const sorted = [...candidates].sort((a, b) => ordered.indexOf(a.pr.kind) - ordered.indexOf(b.pr.kind));
      for (const c of candidates) {
        await insertPr(lift.db, c.pr);
        emitPrBroken(c.pr, exercise.name);
      }
      const top = sorted[0];
      if (top) {
        const summary = top.previousBest
          ? `Beat ${top.previousBest.weight}${set.unit} × ${top.previousBest.reps}`
          : 'First time on the board';
        setPrBurst({ id: top.pr.id, kind: top.pr.kind, weight: top.pr.weight, reps: top.pr.reps, unit: set.unit, summary });
        try { navigator.vibrate?.([40, 30, 80]); } catch { /* ignore */ }
      }

      await lift.refresh();
      startRest();

      // ── Per-set coach advice (C2) — react to the set just saved, then seed
      // the next set's controls. Reuses the seed-effect's progression rec +
      // the readiness BAND WORD (never a raw score). Deterministic; no AI.
      const advTargetSets = activeStep.target_sets ?? 0;
      const advTargetReps = activeStep.target_reps ?? reps;
      const increment = unit === 'lb' ? 5 : 2.5;
      // priorSets = this exercise's WORKING sets from before this save (warmups
      // excluded so they can't skew the advance/hold reasoning).
      const priorSets = stepSets
        .filter((s) => s.set_type === 'working')
        .map((s) => ({ weight: s.weight, reps: s.reps }));
      const advice = buildSetCoachAdvice(assembleSetCoachInput({
        exerciseName: exercise.name,
        increment,
        unit,
        targetSets: advTargetSets,
        targetReps: advTargetReps,
        priorSets,
        justLoggedSet: { weight, reps },
        progression: suggestion,
        readinessBand: lift.readiness.band,
        previousSessionSets: prevSessionSets,
      }));
      setSetAdvice(advice);

      // Auto-advance to next set or next step when target reached. Keep the
      // gate on the all-sets count (unchanged from before) so it stays in lockstep
      // with the set-dots / nav, which also count all sets.
      const targetSets = advTargetSets;
      const newDone = stepSets.length + 1;
      const willAdvance = targetSets > 0 && newDone >= targetSets && activeStepIndex < lift.openWorkoutSteps.length - 1;
      if (willAdvance) {
        // Next exercise re-seeds itself via the step-change effect — don't fight it.
        setActiveStepIndex((i) => i + 1);
      } else {
        // Same exercise (exercise.id unchanged → seed effect won't re-run), so
        // pre-fill the steppers from the advice for the next set.
        const seed = nextSetSeed(advice, { weight, reps });
        setWeight(seed.weight);
        setReps(seed.reps);
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleEditSave(patch: { weight: number; reps: number; setType: SetType; note: string | null; durationSeconds: number | null }) {
    if (!editingSet) return;
    await updateSet(lift.db, editingSet.id, { weight: patch.weight, reps: patch.reps, set_type: patch.setType, note: patch.note, duration_seconds: patch.durationSeconds });
    if (exercise) await recomputePrsForExercise(lift.db, exercise.variant_id ?? null, exercise.lineage_id ?? null);
    setEditingSet(null);
    await lift.refresh();
  }

  async function handleEditDelete() {
    if (!editingSet) return;
    await deleteSet(lift.db, editingSet.id);
    if (exercise) await recomputePrsForExercise(lift.db, exercise.variant_id ?? null, exercise.lineage_id ?? null);
    setEditingSet(null);
    await lift.refresh();
  }

  async function handleFinish() {
    if (!lift.openWorkout) return;
    const w = lift.openWorkout;
    // Capture the workout's steps + exercise library before refresh clears
    // the open-workout state — needed to name the PRs on the completion card.
    const workoutSteps = lift.openWorkoutSteps.map((s) => ({ id: s.id, exercise_id: s.exercise_id }));
    const exercises = lift.exercises;
    const sets = await listSetsForWorkout(lift.db, w.id);
    await completeWorkout(lift.db, w.id);
    backupController.notifyChange();

    const workingSets = sets.filter((s) => s.set_type === 'working');
    const tonnage = workingSets.reduce((acc, s) => acc + s.weight * s.reps, 0);
    const startedAt = w.started_at;
    const completedAt = new Date().toISOString();
    const durationMinutes = Math.max(1, Math.round((Date.parse(completedAt) - Date.parse(startedAt)) / 60_000));
    emitWorkoutCompleted({
      exerciseCount: lift.openWorkoutSteps.length,
      setCount: workingSets.length,
      totalTonnage: Math.round(tonnage),
      durationMinutes,
      startedAt,
      completedAt,
    });

    try {
      const allSets: SetRow[] = [];
      for (const recent of lift.recentWorkouts) {
        if (!recent.completed_at) continue;
        const rs = await listSetsForWorkout(lift.db, recent.id);
        for (const s of rs) if (s.set_type === 'working') allSets.push(s);
      }
      for (const s of workingSets) allSets.push(s);
      const strain = evaluateStrain({ workingSets: allSets });
      if (strain.recommendDeload) emitDeloadRecommended(strain.reason);
      const load = computeTrainingLoad({ workingSets: allSets, sessionSets: workingSets });
      emitTrainingLoadUpdated(load);
    } catch { /* advisory only */ }

    const prog = getActiveProgram();
    if (prog) {
      incrementCompleted(prog.programId);
      setActiveProgram(null);
    }
    // PRs achieved this session — read from the persisted PR rows (source of
    // truth, robust to mid-session edits) and named via the captured steps.
    let sessionPrs: ReturnType<typeof prsForWorkout> = [];
    try {
      const workoutPrs = await listPrsBySetIds(lift.db, workingSets.map((s) => s.id));
      sessionPrs = prsForWorkout({
        prs: workoutPrs,
        sets: workingSets.map((s) => ({ id: s.id, step_id: s.step_id, unit: s.unit })),
        steps: workoutSteps,
        exerciseName: (id) => exercises.find((e) => e.id === id)?.name,
      });
    } catch { /* PR display is advisory — never block the finish */ }

    await lift.refresh();

    const summaryData = buildSessionSummary({
      workingSets: workingSets.map((s) => ({ weight: s.weight, reps: s.reps, unit: s.unit })),
      durationMinutes,
      exerciseCount: workoutSteps.length,
      prs: sessionPrs,
      startedAt,
      completedAt,
    });

    // If parent provides onComplete, delegate to SessionComplete (P3b screen 09).
    // Otherwise fall back to the old SessionSummaryModal (backwards compat).
    if (onComplete) {
      onComplete(summaryData, exercise?.name);
      return;
    }
    setSessionSummary(summaryData);
  }

  async function handleCloseEmptyWorkout() {
    if (!lift.openWorkout) return;
    await completeWorkout(lift.db, lift.openWorkout.id);
    backupController.notifyChange();
    await lift.refresh();
    onBack?.();
  }

  // ── Session summary overlay (legacy fallback — only shown when no onComplete) ──
  if (sessionSummary) {
    return (
      <SessionSummaryModal
        summary={sessionSummary}
        onDone={() => setSessionSummary(null)}
        onViewHistory={() => { setSessionSummary(null); lift.setMainTab('train'); }}
      />
    );
  }

  if (!lift.openWorkout || !activeStep || !exercise) {
    return (
      <div className="lift-page lift-page--empty" style={{ display: 'grid', alignContent: 'center', gap: 14, minHeight: '100%' }}>
        <div style={{ textAlign: 'center', padding: '0 18px' }}>
          <p style={{ font: '600 25px/1.15 var(--lift-serif)', color: 'var(--lift-text)', margin: '0 0 10px' }}>
            Let's pick a real session.
          </p>
          <p className="lift-empty" style={{ padding: 0, margin: 0 }}>
            This empty workout had no exercises attached, so I can't coach it properly.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleCloseEmptyWorkout()}
          style={{
            justifySelf: 'center',
            minHeight: 48,
            padding: '0 18px',
            border: 'none',
            borderRadius: 14,
            background: 'var(--lift-accent)',
            color: 'var(--lift-accent-ink, #fff)',
            font: '600 14px/1 var(--lift-sans)',
            cursor: 'pointer',
          }}
        >
          Back to today's plan
        </button>
      </div>
    );
  }

  // exerciseLabel: the primary name shown in the crumb/header — exercise name only.
  // variantSub: shown below the serif title as "Back squat · barbell".
  const exerciseLabel = exercise.name;
  const variantSub = variant
    ? `${exercise.name} · ${variant.equipment ?? variant.name}`
    : exercise.name;
  const targetSets = activeStep.target_sets ?? 0;
  const targetReps = activeStep.target_reps ?? 0;
  const completedThisStep = stepSets.length;
  const crumbText = `${exerciseLabel.split(' ')[0] ?? exerciseLabel} · set ${completedThisStep + 1}${targetSets > 0 ? ` of ${targetSets}` : ''}`;

  // ── Sets-done zone (C4): compact history for this exercise + session progress.
  const workingStepSets = stepSets.filter((s) => s.set_type === 'working');
  const setHistory = summariseSetHistory({
    sets: workingStepSets.map((s) => ({ weight: s.weight, reps: s.reps })),
    targetSets,
    unit,
  });
  const sessionProgressLine = summariseSessionProgress({
    exerciseIndex: activeStepIndex,
    exerciseCount: lift.openWorkoutSteps.length,
    setsDoneThisExercise: workingStepSets.length,
    targetSetsThisExercise: targetSets,
    totalSetsLogged: lift.openWorkoutSets.filter((s) => s.set_type === 'working').length,
  });

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      minHeight: 0,
      paddingBottom: 8,
    }}>

      {/* ── Back + crumb + set dots ── */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '14px 0 0',
        flexShrink: 0,
      }}>
        <button
          type="button"
          aria-label={activeStepIndex > 0 ? 'Previous exercise' : 'Back to today'}
          onClick={activeStepIndex > 0
            ? () => setActiveStepIndex((i) => Math.max(0, i - 1))
            : (onBack ?? (() => lift.setMainTab('today')))}
          className="lift-session-back-btn"
          style={{ background: 'none', border: 'none', minWidth: 44, minHeight: 44, margin: '0 -8px 0 -10px', padding: '4px 12px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'flex-start', WebkitTapHighlightColor: 'transparent' }}
        >
          <BackChevron size={12} color="var(--lift-text-soft)" />
        </button>
        <span style={{ font: '500 13px/1 var(--lift-sans)', color: 'var(--lift-text-soft)' }}>
          {exerciseLabel.split(' · ')[0] ?? exerciseLabel}
        </span>
        <span style={{ font: '400 13px/1 var(--lift-sans)', color: 'var(--lift-line-soft)' }}>·</span>
        <span style={{ font: '400 13px/1 var(--lift-sans)', color: 'var(--lift-text-muted)' }}>
          {crumbText.includes('·') ? crumbText.split('·').slice(1).join('·').trim() : crumbText}
        </span>
        <div style={{ marginLeft: 'auto' }}>
          <SetDots total={Math.max(targetSets, completedThisStep + 1)} done={completedThisStep} />
        </div>
      </div>

      <div className="lift-session-plan" aria-label="Session activities">
        <div className="lift-session-plan__head">
          <span>Session plan</span>
          <span>{sessionActivities.length} activities</span>
        </div>
        {!todaySplit.isRest ? (
          <p className="lift-session-plan__why">
            {todaySplit.focusLabel}{todaySplit.patternSummary ? ` · ${todaySplit.patternSummary}` : ''}
          </p>
        ) : null}
        <div className="lift-session-plan__list">
          {sessionActivities.map((item) => (
            <button
              key={`${item.index}-${item.name}`}
              type="button"
              className={`lift-session-plan__item ${item.index === activeStepIndex ? 'lift-session-plan__item--active' : ''}`}
              onClick={() => setActiveStepIndex(item.index)}
            >
              <span className="lift-session-plan__status">{item.complete ? 'Done' : item.target}</span>
              <span className="lift-session-plan__main">
                <span className="lift-session-plan__name">{item.name}</span>
                <span className="lift-session-plan__meta">
                  {[item.patternLabel, item.detail, item.done > 0 ? `${item.done} logged` : null].filter(Boolean).join(' · ')}
                </span>
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* ── Exercise name ── */}
      <div style={{ padding: '16px 0 0', flexShrink: 0 }}>
        <div style={{ font: '600 30px/1.1 var(--lift-serif)', color: 'var(--lift-text)' }}>
          {exercise.name}
        </div>
        <div style={{ font: '400 13px/1 var(--lift-sans)', color: 'var(--lift-text-muted)', marginTop: 5 }}>
          {variantSub}
        </div>
      </div>

      <div className="lift-session-move">
        <div className="lift-session-move__visual" aria-hidden="true">
          {exercise.media_src ? (
            <img src={exercise.media_src} alt="" />
          ) : (
            <ExerciseDemo pattern={movementPattern} size={52} />
          )}
        </div>
        <div className="lift-session-move__body">
          {movementPattern ? (
            <p className="lift-session-move__pattern">{MOVEMENT_PATTERN_LABELS[movementPattern]}</p>
          ) : null}
          <p className="lift-session-move__description">
            {exercise.description ?? 'Move with control, keep the reps repeatable, and stop if pain changes the pattern.'}
          </p>
          <div className="lift-session-move__actions">
            <button type="button" onClick={() => swapToSubstitute('equipment')} disabled={!substituteExercise}>
              Swap
            </button>
            <button type="button" onClick={() => rememberPreference('dislike')}>
              Avoid
            </button>
            <button type="button" onClick={() => rememberPreference('pain')}>
              This hurts
            </button>
          </div>
          {coachNote && (
            <p className="lift-session-coachnote" role="status" aria-live="polite">
              {coachNote}
            </p>
          )}
        </div>
      </div>

      {/* ── Hero numeral card — −/+ beside each number, hold to ramp ── */}
      <div className="lift-session-hero">
        <div className="lift-session-hero__row">
          <StepButton dir={-1} glyph="−" ariaLabel="Decrease weight" onStep={(d) => bump(d * weightStep)} />
          <div className="lift-session-hero__readout">
            <div className="lift-session-hero__big">
              <span className="lift-session-hero__num">{fmtWeight(weight)}</span>
              <span className="lift-session-hero__unit">{unit}</span>
            </div>
            <span className="lift-session-hero__cap">weight</span>
          </div>
          <StepButton dir={1} glyph="+" ariaLabel="Increase weight" onStep={(d) => bump(d * weightStep)} />
        </div>

        <div className="lift-session-hero__rule" aria-hidden="true" />

        <div className="lift-session-hero__row lift-session-hero__row--reps">
          <StepButton dir={-1} glyph="−" ariaLabel="Decrease reps" onStep={(d) => setReps((r) => Math.max(0, r + d))} />
          <div className="lift-session-hero__readout">
            <div className="lift-session-hero__big lift-session-hero__big--reps">
              <span className="lift-session-hero__num">{reps}</span>
              <span className="lift-session-hero__unit">reps</span>
            </div>
            <span className="lift-session-hero__cap">{targetReps > 0 ? `target ${targetReps}` : 'this set'}</span>
          </div>
          <StepButton dir={1} glyph="+" ariaLabel="Increase reps" onStep={(d) => setReps((r) => Math.max(0, r + d))} />
        </div>
      </div>

      {/* ── Coach says ── after a save this reacts to the set just logged
           (headline + explanation from buildSetCoachAdvice); before the first
           save it falls back to the deterministic movement cue. */}
      <div className="lift-session-advice" aria-live="polite">
        <span className="lift-session-advice__label">Coach says</span>
        {setAdvice ? (
          <>
            <p className="lift-session-advice__headline">{setAdvice.headline}</p>
            <p className="lift-session-advice__text">{setAdvice.explanation}</p>
          </>
        ) : (
          <p className="lift-session-advice__text">{coachCue}</p>
        )}
      </div>

      {/* ── Sets done ── compact per-exercise set history + session progress (C4). */}
      <div className="lift-session-history">
        <div className="lift-session-history__head">
          <span>Sets done</span>
          <span>{sessionProgressLine}</span>
        </div>
        <div className="lift-session-history__rows">
          {setHistory.map((entry) => (
            <span
              key={entry.label}
              className={`lift-session-history__chip ${entry.done ? '' : 'lift-session-history__chip--pending'}`}
            >
              <span className="lift-session-history__set">{entry.label}</span>
              <span className="lift-session-history__detail">{entry.detail}</span>
            </span>
          ))}
        </div>
      </div>

      {/* ── PR burst — floats as a fixed toast so it never covers the controls ── */}
      <PRBurst event={prBurst} onDismiss={() => setPrBurst(null)} />

      {/* ── Save set + rest timer bar ── */}
      <div style={{ margin: '16px 0 0', flexShrink: 0 }}>
        <button
          type="button"
          className="lift-session-save-btn"
          onClick={handleSave}
          disabled={saving}
          style={{
            width: '100%',
            height: 58,
            background: saving ? 'rgba(216,98,58,.6)' : 'var(--lift-accent)',
            border: 'none',
            borderRadius: 14,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 14,
            cursor: saving ? 'not-allowed' : 'pointer',
            WebkitTapHighlightColor: 'transparent',
          }}
        >
          <span style={{ font: '600 15px/1 var(--lift-sans)', color: '#fff' }}>
            {saving ? 'Saving…' : 'Save set'}
          </span>
          {!saving ? (
            <>
              <div style={{ width: 1, height: 20, background: 'var(--lift-border)' }} />
              <span style={{ font: `600 15px/1 var(--lift-mono)`, color: `rgba(255,255,255,${restRunning ? 1 : .8})` }}>
                rest {restDisplay}
              </span>
            </>
          ) : null}
        </button>
      </div>

      {/* ── Navigation: subtle next/finish only when sets complete ── */}
      {targetSets > 0 && completedThisStep >= targetSets ? (
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14, flexShrink: 0 }}>
          {activeStepIndex < lift.openWorkoutSteps.length - 1 ? (
            <button
              type="button"
              onClick={() => setActiveStepIndex((i) => i + 1)}
              style={{
                background: 'none',
                border: 'none',
                padding: '6px 2px',
                font: '500 13px/1 var(--lift-sans)',
                color: 'var(--lift-text-muted)',
                cursor: 'pointer',
                WebkitTapHighlightColor: 'transparent',
              }}
            >
              Next exercise →
            </button>
          ) : (
            <button
              type="button"
              className="lift-primary-btn"
              onClick={handleFinish}
              style={{ width: '100%' }}
            >
              Finish workout
            </button>
          )}
        </div>
      ) : activeStepIndex === lift.openWorkoutSteps.length - 1 && targetSets === 0 ? (
        /* No target sets — show Finish as primary action */
        <div style={{ marginTop: 14, flexShrink: 0 }}>
          <button
            type="button"
            className="lift-primary-btn"
            onClick={handleFinish}
            style={{ width: '100%' }}
          >
            Finish workout
          </button>
        </div>
      ) : null}

      {/* ── Edit set sheet ── */}
      <EditSetSheet
        set={editingSet}
        exerciseName={exerciseLabel}
        onSave={handleEditSave}
        onDelete={handleEditDelete}
        onClose={() => setEditingSet(null)}
      />
    </div>
  );
}
