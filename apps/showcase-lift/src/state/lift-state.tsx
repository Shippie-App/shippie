/**
 * Top-level state context. Loads the local DB, seeds first-run data,
 * exposes the current workout, and emits intents to the platform host
 * via the iframe SDK (Phase 4 wires this fully — Phase 1 just stubs).
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createLocalNavigation, migrateLocalDbTablesToDocument } from '@shippie/sdk/wrapper';
import type { ShippieLocalDb } from '@shippie/local-runtime-contract';
import { resolveLocalDb } from '../db/runtime.ts';
import {
  ensureSchema,
  getOpenWorkout,
  listExercises,
  listLineages,
  listPlateInventories,
  listPrograms,
  listRecentWorkouts,
  listSetsForWorkout,
  listTemplates,
  listVariants,
  listWorkoutSteps,
  insertTemplate,
  startQuickLiftWorkout,
} from '../db/queries.ts';
import { seedIfEmpty } from '../data/seed.ts';
import type {
  Exercise,
  Lineage,
  Modality,
  PlateInventory,
  Program,
  SetRow,
  Template,
  Unit,
  Variant,
  Workout,
  WorkoutStep,
} from '../db/schema.ts';
import {
  EXERCISES_TABLE,
  LINEAGES_TABLE,
  PLATE_INVENTORIES_TABLE,
  PRS_TABLE,
  SETS_TABLE,
  STEPS_TABLE,
  TEMPLATES_TABLE,
  TEMPLATE_STEPS_TABLE,
  VARIANTS_TABLE,
  WORKOUTS_TABLE,
  PROGRAMS_TABLE,
  PROGRAM_WEEKS_TABLE,
  PROGRAM_SESSIONS_TABLE,
  SESSION_SEGMENTS_TABLE,
  SESSION_METRICS_TABLE,
  READINESS_LOG_TABLE,
  exercisesSchema,
  lineagesSchema,
  plateInventoriesSchema,
  prsSchema,
  setsSchema,
  stepsSchema,
  templatesSchema,
  templateStepsSchema,
  variantsSchema,
  workoutsSchema,
  programsSchema,
  programWeeksSchema,
  programSessionsSchema,
  sessionSegmentsSchema,
  sessionMetricsSchema,
  readinessLogSchema,
} from '../db/schema.ts';
import { scoreReadiness, type ReadinessResult } from '../utils/readiness.ts';
import { deriveSignals } from '../lib/readiness-store.ts';
import type { PlanDayPrescription, TrainingPlan, AdaptationResult } from '../engine/types.ts';
import { getProgramWeeks, getProgramSessions, insertProgram } from '../db/queries.ts';
import { computeTodaysAdaptation } from '../lib/plan-adaptation.ts';
import type { ProgramWeek, ProgramSession } from '../db/schema.ts';
import { runDailyBatch, batchShouldRun, markBatchRan } from '../lib/daily-batch.ts';
import type { DailyBatchOutput } from '../lib/daily-batch.ts';
import { shouldRestoreLegacyOnboarding } from '../lib/onboarding-migration.ts';
import {
  normalizeProfile,
  recordExercisePreference as applyExercisePreference,
  type LiftUserProfile,
  type PreferenceAction,
  type PreferenceReason,
} from '../lib/training-profile.ts';
import { buildPersonalizedPlan } from '../lib/coach-plan.ts';
import { DEFAULT_QUICK_PROFILE, pickQuickStartExercise } from '../lib/quick-start.ts';
import {
  emitCoachMemoryUpdated,
  emitExercisePreferenceUpdated,
  emitTrainingPlanGenerated,
  emitWorkoutStarted,
} from '../lib/intent-bus.ts';
import { backupController } from '../backup/controller.ts';

// ─── UserProfile + onboarding types ─────────────────────────────────────────

export type UserProfile = LiftUserProfile;

export const PROFILE_KEY = 'shippie:lift:profile';
export const ONBOARDED_KEY = 'shippie:lift:onboarded';

/**
 * Result passed from a cardio session logger to SessionComplete.
 * Lives here (not in SessionComplete) so App.tsx can hold it in state
 * without a circular import.
 */
export interface CardioSessionResult {
  modality: Modality;
  distanceM: number;
  durationS: number;
  avgPaceSecsPerKm: number;
  laps: number;
}

const READINESS_STORE_KEY = 'shippie:lift:readiness';

export type ThemeName = 'iron' | 'chalk' | 'clay' | 'signal';

/** The three bottom-nav pages (Today / Train / You).
 *  Train is the merged Plan + Progress tab (nav 4→3 simplification). */
export type MainTab = 'today' | 'train' | 'you';

/** Discriminated union for modal-like overlays (settings / print / template editor / sport-chooser / adaptation). */
export type OverlayKind =
  | { kind: 'settings' }
  | { kind: 'print' }
  | { kind: 'template-edit'; forkOf: string | null }
  | { kind: 'sport-chooser' }
  | {
      kind: 'adaptation';
      result: AdaptationResult;
      adaptedPlan: TrainingPlan;
      originalPlan: TrainingPlan;
    };

/** Adaptation state — computed from today's signals, or null when not yet run / action=none. */
export interface AdaptationState {
  result: AdaptationResult;
  adaptedPlan: TrainingPlan;
  originalPlan: TrainingPlan;
}

export type Overlay = null | OverlayKind;

/** One cell in the 7-day week strip. */
export interface WeekDay {
  /** 0 = Mon … 6 = Sun. */
  dayIndex: number;
  /** Single letter for the strip header (M/T/W/T/F/S/S). */
  letter: string;
  modality: Modality | 'rest';
  isToday: boolean;
  isDone: boolean;
  /** future days that are neither today nor done. */
  isFuture: boolean;
}

interface LiftStateValue {
  db: ShippieLocalDb;
  ready: boolean;
  exercises: Exercise[];
  lineages: Lineage[];
  variants: Variant[];
  templates: Template[];
  programs: Program[];
  inventories: PlateInventory[];
  openWorkout: Workout | null;
  openWorkoutSteps: WorkoutStep[];
  openWorkoutSets: SetRow[];
  recentWorkouts: Workout[];
  theme: ThemeName;
  setTheme: (t: ThemeName) => void;
  defaultUnit: Unit;
  setDefaultUnit: (u: Unit) => void;
  /** Current bottom-nav page — crossfade-animated via createLocalNavigation. */
  mainTab: MainTab;
  setMainTab: (t: MainTab) => void;
  /** Currently open overlay (settings / print / template-edit), or null. */
  overlay: Overlay;
  openOverlay: (o: OverlayKind) => void;
  closeOverlay: () => void;
  selectedExerciseId: string | null;
  setSelectedExerciseId: (id: string | null) => void;
  aiCoaching: boolean;
  setAiCoaching: (v: boolean) => void;
  refresh: () => Promise<void>;
  /** Readiness verdict — honest: false when no signals received yet. */
  readiness: ReadinessResult;
  /** The 7-day strip for the week containing today. */
  weekDays: WeekDay[];
  /** Today's prescribed session (or null when no plan). */
  todaysPrescription: PlanDayPrescription | null;
  /** True when an active lift session is running (openWorkout is set with modality 'lift'). */
  isLiftSessionActive: boolean;
  /** True when a workout has been completed today. Resets naturally at local midnight. */
  todaySessionCompleted: boolean;
  /** True when an open session has been backed out of (paused) — Today home shows
   *  a "Continue session" affordance instead of the in-session screen. */
  sessionMinimized: boolean;
  setSessionMinimized: (minimized: boolean) => void;
  /** True when an active non-lift cardio/mobility session is running. */
  isCardioSessionActive: boolean;
  /** The modality of the currently open workout (null when none). */
  activeSessionModality: Modality | null;
  /** Active program's weeks (loaded on demand from the first program). */
  activePlanWeeks: ProgramWeek[];
  /** Active program's sessions (canonical rotation). */
  activePlanSessions: ProgramSession[];
  /**
   * Today's adaptation state — non-null when the daily adaptation pass found
   * a non-'none' change. Null until computeAdaptation() is called, or when
   * all signals are within normal bounds.
   */
  adaptation: AdaptationState | null;
  /** Trigger the daily adaptation pass manually (for P4 testing + future daily batch). */
  computeAdaptation: () => Promise<void>;
  /** Accept the adapted plan: persist it + clear adaptation state. */
  acceptAdaptation: () => Promise<void>;
  /** Revert the adaptation: discard adapted plan + clear state. */
  revertAdaptation: () => void;
  /**
   * Daily batch output — null until the first batch run completes.
   * Populated async on app open (once per day) and on-demand.
   */
  dailyBatch: DailyBatchOutput | null;
  /** Run the daily batch on demand (also called automatically on app ready). */
  runBatch: () => Promise<void>;
  /**
   * Force-recompute the batch immediately, bypassing the once-per-day guard.
   * Call this after a session completes or when opening the Progress tab so
   * the latest completed session is reflected without waiting for next calendar day.
   * Does NOT update the last-batch-ran timestamp, so the daily auto-trigger
   * still fires on the next calendar day as expected.
   */
  recomputeBatch: () => Promise<void>;
  /** User's onboarding profile (null until onboarding is complete). */
  profile: UserProfile | null;
  /** Persist an updated coach profile without regenerating the block. */
  updateProfile: (profile: UserProfile) => void;
  /** Remember a live-session movement preference and broadcast the metadata event. */
  recordExercisePreference: (input: {
    exercise: Exercise;
    action: PreferenceAction;
    reason: PreferenceReason;
    notes?: string | null;
  }) => UserProfile | null;
  /** Whether the user has completed onboarding. */
  onboarded: boolean;
  /** Complete onboarding: save profile + generate plan + mark onboarded. */
  completeOnboarding: (profile: UserProfile) => Promise<void>;
  /**
   * Value-first first run: skip the coach questions, set up the default plan,
   * and open a live lift session on a sensible default movement so the user
   * lands straight in the set logger. Marks onboarded last so there's no flash
   * of the Today home before the session appears. Fully reversible via Rebuild.
   */
  startQuickLift: () => Promise<void>;
  /** Reset onboarding state (keeps profile for prefill). */
  resetOnboarding: () => void;
}

const Ctx = createContext<LiftStateValue | null>(null);

const THEME_KEY = 'shippie:lift:theme';
const UNIT_KEY = 'shippie:lift:default-unit';
const AI_COACHING_KEY = 'shippie:lift:ai-coaching';
const SCHEMA_VERSION = 2;

function pickActiveProgram(programs: Program[]): Program | null {
  return programs.find((program) => program.source !== 'builtin') ?? programs[0] ?? null;
}

const DAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/**
 * Build the 7-day strip anchored to the ISO week containing `now`.
 * Mon = dayIndex 0, Sun = dayIndex 6.
 */
function buildWeekDays(recentWorkouts: Workout[]): WeekDay[] {
  const now = new Date();
  // JS getDay(): 0=Sun,1=Mon…6=Sat → convert to Mon-based (0–6)
  const jsDay = now.getDay();
  const todayIndex = jsDay === 0 ? 6 : jsDay - 1; // 0=Mon

  // Monday of this week
  const monday = new Date(now);
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() - todayIndex);

  // Set of ISO date strings of completed workouts this week
  const completedDates = new Set<string>();
  for (const w of recentWorkouts) {
    if (!w.completed_at) continue;
    const d = new Date(w.completed_at);
    const iso = d.toISOString().slice(0, 10);
    // Check it's within this week
    const dt = new Date(iso);
    const diffDays = Math.round((dt.getTime() - monday.getTime()) / 86400000);
    if (diffDays >= 0 && diffDays <= 6) {
      completedDates.add(iso);
    }
  }

  // Modality guesses: fallback to 'lift' for filled days, 'rest' for S/S
  const MODALITY_PATTERN: Array<Modality | 'rest'> = [
    'lift', 'lift', 'lift', 'lift', 'swim', 'mobility', 'rest',
  ];

  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const iso = d.toISOString().slice(0, 10);
    return {
      dayIndex: i,
      letter: DAY_LETTERS[i] ?? '?',
      modality: MODALITY_PATTERN[i] ?? 'rest',
      isToday: i === todayIndex,
      isDone: completedDates.has(iso),
      isFuture: i > todayIndex,
    };
  });
}

function localDateKey(value: string | Date): string {
  const d = typeof value === 'string' ? new Date(value) : value;
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Compute a static readiness result from the persisted store (no subscription). */
function computeReadiness(): ReadinessResult {
  try {
    const raw = localStorage.getItem(READINESS_STORE_KEY);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const store = raw ? (JSON.parse(raw) as any) : {};
    const signals = deriveSignals(store, Date.now());
    return scoreReadiness(signals);
  } catch {
    return scoreReadiness({});
  }
}

async function installPersonalizedProgram(input: {
  db: ShippieLocalDb;
  profile: UserProfile;
  exercises: Exercise[];
  now: Date;
}): Promise<void> {
  const normalized = normalizeProfile(input.profile);
  const built = buildPersonalizedPlan({
    profile: normalized,
    exercises: input.exercises,
    now: input.now,
  });
  for (const bundle of built.templates) {
    await insertTemplate(input.db, bundle.template, bundle.steps);
  }
  await insertProgram(input.db, built.rows.program, built.rows.weeks, built.rows.sessions);
  emitTrainingPlanGenerated({
    planId: built.plan.id,
    goal: normalized.goal,
    daysPerWeek: normalized.daysPerWeek,
    blockLengthWeeks: built.plan.blockLengthWeeks,
    constraintCount: normalized.constraints?.length ?? 0,
    preferenceCount: normalized.exercisePreferences?.length ?? 0,
    generatedAt: input.now.toISOString(),
  });
  emitCoachMemoryUpdated({
    strongestCount: normalized.strengthProfile?.strongestPatterns.length ?? 0,
    weakestCount: normalized.strengthProfile?.weakestPatterns.length ?? 0,
    targetCount: normalized.strengthProfile?.targets.length ?? 0,
    coachingStyle: normalized.coachingStyle ?? 'direct',
    updatedAt: input.now.toISOString(),
  });
  backupController.notifyChange();
}

export function LiftStateProvider({ children }: { children: ReactNode }) {
  const dbRef = useRef<ShippieLocalDb | null>(null);
  const [ready, setReady] = useState(false);
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [lineages, setLineages] = useState<Lineage[]>([]);
  const [variants, setVariants] = useState<Variant[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [programs, setPrograms] = useState<Program[]>([]);
  const [inventories, setInventories] = useState<PlateInventory[]>([]);
  const [openWorkout, setOpenWorkout] = useState<Workout | null>(null);
  const [sessionMinimized, setSessionMinimized] = useState(false);
  const [openWorkoutSteps, setOpenWorkoutSteps] = useState<WorkoutStep[]>([]);
  const [openWorkoutSets, setOpenWorkoutSets] = useState<SetRow[]>([]);
  const [recentWorkouts, setRecentWorkouts] = useState<Workout[]>([]);
  const [readiness, setReadiness] = useState<ReadinessResult>(() => computeReadiness());
  const [theme, setThemeInner] = useState<ThemeName>('iron');
  const [defaultUnit, setDefaultUnitInner] = useState<Unit>('kg');
  const [mainTab, setMainTabState] = useState<MainTab>('today');
  const localNavigation = useMemo(
    () => createLocalNavigation<MainTab>('today', setMainTabState as (v: MainTab) => void),
    [],
  );
  const [selectedExerciseId, setSelectedExerciseId] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [aiCoaching, setAiCoachingInner] = useState(false);
  const [activePlanWeeks, setActivePlanWeeks] = useState<ProgramWeek[]>([]);
  const [activePlanSessions, setActivePlanSessions] = useState<ProgramSession[]>([]);
  const [adaptation, setAdaptation] = useState<AdaptationState | null>(null);
  const [dailyBatch, setDailyBatch] = useState<DailyBatchOutput | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(() => {
    try {
      const raw = localStorage.getItem(PROFILE_KEY);
      return raw ? normalizeProfile(JSON.parse(raw) as UserProfile) : null;
    } catch {
      return null;
    }
  });
  const [onboarded, setOnboarded] = useState<boolean>(() => {
    try {
      return localStorage.getItem(ONBOARDED_KEY) === 'true';
    } catch {
      return false;
    }
  });

  if (!dbRef.current) dbRef.current = resolveLocalDb();
  const db = dbRef.current;

  useEffect(() => () => localNavigation.destroy(), [localNavigation]);

  const setTheme = useCallback((next: ThemeName) => {
    setThemeInner(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // ignore — private mode
    }
  }, []);

  const setDefaultUnit = useCallback((next: Unit) => {
    setDefaultUnitInner(next);
    try {
      localStorage.setItem(UNIT_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const setMainTab = useCallback(
    (next: MainTab) => {
      setOverlay(null);
      void localNavigation.navigate(next, { kind: 'crossfade' });
    },
    [localNavigation],
  );

  const openOverlay = useCallback((o: OverlayKind) => setOverlay(o), []);
  const closeOverlay = useCallback(() => setOverlay(null), []);

  const setAiCoaching = useCallback((v: boolean) => {
    setAiCoachingInner(v);
    try {
      localStorage.setItem(AI_COACHING_KEY, v ? 'true' : 'false');
    } catch {
      // ignore — private mode
    }
  }, []);

  const updateProfile = useCallback((next: UserProfile) => {
    const normalized = normalizeProfile(next);
    setProfile(normalized);
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(normalized));
    } catch {
      // ignore — private mode
    }
    emitCoachMemoryUpdated({
      strongestCount: normalized.strengthProfile?.strongestPatterns.length ?? 0,
      weakestCount: normalized.strengthProfile?.weakestPatterns.length ?? 0,
      targetCount: normalized.strengthProfile?.targets.length ?? 0,
      coachingStyle: normalized.coachingStyle ?? 'direct',
      updatedAt: new Date().toISOString(),
    });
    backupController.notifyChange();
  }, []);

  const recordExercisePreference = useCallback<LiftStateValue['recordExercisePreference']>((input) => {
    if (!profile) return null;
    const next = applyExercisePreference(profile, {
      exercise: input.exercise,
      action: input.action,
      reason: input.reason,
      notes: input.notes ?? null,
      now: new Date().toISOString(),
    });
    updateProfile(next);
    const latest = next.exercisePreferences?.[0];
    emitExercisePreferenceUpdated({
      exercise: input.exercise.name,
      action: input.action,
      reason: input.reason,
      pattern: latest?.pattern ?? null,
      updatedAt: latest?.createdAt ?? new Date().toISOString(),
    });
    return next;
  }, [profile, updateProfile]);

  const refresh = useCallback(async () => {
    const [
      exs,
      lins,
      vars,
      tpls,
      progs,
      invs,
      open,
      recents,
    ] = await Promise.all([
      listExercises(db),
      listLineages(db),
      listVariants(db),
      listTemplates(db),
      listPrograms(db),
      listPlateInventories(db),
      getOpenWorkout(db),
      listRecentWorkouts(db, 30),
    ]);
    setExercises(exs);
    setLineages(lins);
    setVariants(vars);
    setTemplates(tpls);
    setPrograms(progs);
    setInventories(invs);
    setOpenWorkout(open);
    if (open) {
      const [steps, sets] = await Promise.all([
        listWorkoutSteps(db, open.id),
        listSetsForWorkout(db, open.id),
      ]);
      setOpenWorkoutSteps(steps);
      setOpenWorkoutSets(sets);
    } else {
      setOpenWorkoutSteps([]);
      setOpenWorkoutSets([]);
    }
    setRecentWorkouts(recents);
  }, [db]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      await ensureSchema(db);
      await seedIfEmpty(db);
      await migrateLocalDbTablesToDocument(db, {
        appSlug: 'lift',
        tables: [
          { name: LINEAGES_TABLE, schema: lineagesSchema },
          { name: VARIANTS_TABLE, schema: variantsSchema },
          { name: EXERCISES_TABLE, schema: exercisesSchema },
          { name: WORKOUTS_TABLE, schema: workoutsSchema },
          { name: STEPS_TABLE, schema: stepsSchema },
          { name: SETS_TABLE, schema: setsSchema },
          { name: TEMPLATES_TABLE, schema: templatesSchema },
          { name: TEMPLATE_STEPS_TABLE, schema: templateStepsSchema },
          { name: PRS_TABLE, schema: prsSchema },
          { name: PLATE_INVENTORIES_TABLE, schema: plateInventoriesSchema },
          { name: PROGRAMS_TABLE, schema: programsSchema },
          { name: PROGRAM_WEEKS_TABLE, schema: programWeeksSchema },
          { name: PROGRAM_SESSIONS_TABLE, schema: programSessionsSchema },
          // Phase 1 (schema v2) — new tables wired for document migration.
          { name: SESSION_SEGMENTS_TABLE, schema: sessionSegmentsSchema },
          { name: SESSION_METRICS_TABLE, schema: sessionMetricsSchema },
          { name: READINESS_LOG_TABLE, schema: readinessLogSchema },
        ],
      });
      // Bound the vault init: the essential DB setup above is already done, so a
      // slow/hanging vault status call must not block the app from becoming
      // usable. If the restore lands after the timeout, refresh once more so the
      // restored workouts surface without a manual reload. (A transient hosted
      // 503 once trapped init-gated apps on a permanent loading screen.)
      const vaultInit = backupController.init(db).then(() => true).catch(() => false);
      const restoredInTime = await Promise.race([
        vaultInit,
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 1500)),
      ]);
      if (cancelled) return;
      if (!restoredInTime) {
        // init still in flight — refresh again when it settles to surface a
        // late restore. cancelled guard keeps this safe across unmount.
        void vaultInit.then(() => { if (!cancelled) void refresh(); });
      }
      await refresh();
      try {
        const onboardingFlag = localStorage.getItem(ONBOARDED_KEY);
        const [legacyOpenWorkout, legacyRecentWorkouts, legacyTemplates, legacyPrograms] = await Promise.all([
          getOpenWorkout(db),
          listRecentWorkouts(db, 1),
          listTemplates(db),
          listPrograms(db),
        ]);
        if (
          shouldRestoreLegacyOnboarding({
            onboardingFlag,
            hasOpenWorkout: Boolean(legacyOpenWorkout),
            recentWorkoutCount: legacyRecentWorkouts.length,
            customTemplateCount: legacyTemplates.filter((template) => template.source !== 'builtin').length,
            customProgramCount: legacyPrograms.filter((program) => program.source !== 'builtin').length,
          })
        ) {
          const restoredProfile: UserProfile = normalizeProfile(profile ?? {
            name: 'Athlete',
            goal: 'strength',
            daysPerWeek: 3,
            sports: ['lift'],
          });
          localStorage.setItem(PROFILE_KEY, JSON.stringify(restoredProfile));
          localStorage.setItem(ONBOARDED_KEY, 'true');
          if (!cancelled) {
            setProfile(restoredProfile);
            setOnboarded(true);
          }
        }
      } catch {
        // ignore — private mode or a legacy runtime without localStorage
      }
      try {
        const storedOnboarded = localStorage.getItem(ONBOARDED_KEY) === 'true';
        const storedProfileRaw = localStorage.getItem(PROFILE_KEY);
        const storedProfile = storedProfileRaw ? normalizeProfile(JSON.parse(storedProfileRaw) as UserProfile) : null;
        if (storedOnboarded && storedProfile) {
          const existingPrograms = await listPrograms(db);
          const hasPersonalProgram = existingPrograms.some((program) => program.source !== 'builtin');
          if (!hasPersonalProgram) {
            const availableExercises = await listExercises(db);
            await installPersonalizedProgram({
              db,
              profile: storedProfile,
              exercises: availableExercises,
              now: new Date(),
            });
            if (!cancelled) {
              setProfile(storedProfile);
              setOnboarded(true);
              await refresh();
            }
          }
        }
      } catch {
        // Non-fatal: if repair fails, the seed plan remains usable.
      }
      try {
        const stored = localStorage.getItem(THEME_KEY) as ThemeName | null;
        if (stored && ['iron', 'chalk', 'clay', 'signal'].includes(stored)) {
          setThemeInner(stored);
        }
        const unit = localStorage.getItem(UNIT_KEY) as Unit | null;
        if (unit === 'kg' || unit === 'lb') {
          setDefaultUnitInner(unit);
        }
        const ai = localStorage.getItem(AI_COACHING_KEY);
        if (ai === 'true') setAiCoachingInner(true);
      } catch {
        // ignore
      }
      if (!cancelled) setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [db, refresh]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = theme;
      document.documentElement.dataset.schemaVersion = String(SCHEMA_VERSION);
    }
  }, [theme]);

  // Recompute readiness when recentWorkouts changes (signals may have arrived)
  useEffect(() => {
    setReadiness(computeReadiness());
  }, [recentWorkouts]);

  // Load plan weeks + sessions whenever the canonical active program changes.
  useEffect(() => {
    const firstProgram = pickActiveProgram(programs);
    if (!firstProgram) {
      setActivePlanWeeks([]);
      setActivePlanSessions([]);
      return;
    }
    let cancelled = false;
    (async () => {
      const [weeks, sess] = await Promise.all([
        getProgramWeeks(db, firstProgram.id),
        getProgramSessions(db, firstProgram.id),
      ]);
      if (!cancelled) {
        setActivePlanWeeks(weeks);
        setActivePlanSessions(sess);
      }
    })();
    return () => { cancelled = true; };
  }, [db, programs]);

  const weekDays = useMemo(() => buildWeekDays(recentWorkouts), [recentWorkouts]);
  const todaySessionCompleted = useMemo(() => {
    const today = localDateKey(new Date());
    return recentWorkouts.some((workout) => workout.completed_at && localDateKey(workout.completed_at) === today);
  }, [recentWorkouts]);

  // Today's prescription comes from the active program session rotation.
  const todaysPrescription = useMemo<PlanDayPrescription | null>(() => {
    const now = new Date();
    const jsDay = now.getDay();
    const todayIndex = jsDay === 0 ? 6 : jsDay - 1; // Mon=0
    const session = activePlanSessions.find((s) => s.day_index === todayIndex) ?? null;
    if (session) {
      let meta: { lift_focus?: PlanDayPrescription['liftFocus']; duration_s?: number; zone?: number } = {};
      try {
        meta = session.target_meta_json ? JSON.parse(session.target_meta_json) as typeof meta : {};
      } catch {
        meta = {};
      }
      return {
        modality: session.modality ?? 'lift',
        title: session.label,
        detail: meta.lift_focus ? meta.lift_focus.replace(/-/g, ' ') : '',
        hardDay: true,
        isDeload: false,
        loadPct: 1,
        templateId: session.template_id || null,
        liftFocus: meta.lift_focus ?? null,
        targetDurationS: typeof meta.duration_s === 'number' ? meta.duration_s : null,
        targetZone: meta.zone === 1 || meta.zone === 2 || meta.zone === 3 || meta.zone === 4 || meta.zone === 5 ? meta.zone : null,
      };
    }

    const firstTemplate = templates[0] ?? null;
    if (!firstTemplate) return null;
    return {
      modality: 'lift',
      title: firstTemplate.name ?? 'Strength session',
      detail: firstTemplate.scheme ?? '',
      hardDay: todayIndex !== 2, // mid-week is the heavy day in a classic PPL
      isDeload: false,
      loadPct: 1,
      templateId: firstTemplate.id,
    };
  }, [activePlanSessions, templates]);

  const isLiftSessionActive = Boolean(
    openWorkout && (!openWorkout.modality || openWorkout.modality === 'lift'),
  );

  // When a workout opens (or a different one opens), surface the in-session
  // screen — a previous "minimize" shouldn't hide a freshly started session.
  useEffect(() => {
    if (openWorkout) setSessionMinimized(false);
  }, [openWorkout?.id]);

  const isCardioSessionActive = Boolean(
    openWorkout && openWorkout.modality && openWorkout.modality !== 'lift',
  );

  const activeSessionModality: Modality | null = openWorkout?.modality ?? null;

  /** Run the daily batch and store the output in state. */
  const runBatch = useCallback(async () => {
    const now = new Date().toISOString();
    const today = now.slice(0, 10);
    let readinessStoreJson: string | null = null;
    try {
      readinessStoreJson = localStorage.getItem(READINESS_STORE_KEY);
    } catch {
      // ignore — private mode
    }

    // Determine planned sessions per sport from the active plan sessions.
    // Simple count per distinct modality for this week.
    const plannedPerSport: Partial<Record<import('../engine/types.ts').Modality, number>> = {};
    for (const s of activePlanSessions) {
      const mod = (s.modality ?? 'lift') as import('../engine/types.ts').Modality;
      plannedPerSport[mod] = (plannedPerSport[mod] ?? 0) + 1;
    }
    // Fallback: if no plan sessions, treat as 3 lift days planned
    if (Object.keys(plannedPerSport).length === 0) {
      plannedPerSport['lift'] = 3;
    }

    try {
      const output = await runDailyBatch({
        db,
        now,
        readinessStoreJson,
        todayModality: todaysPrescription?.modality ?? null,
        todayTitle: todaysPrescription?.title ?? null,
        plannedPerSport,
        sevenDayLoadDelta: null, // future: compute from real load data
        isDeloadWeek: false,   // future: derive from active plan week
      });
      setDailyBatch(output);
      markBatchRan(today);
    } catch {
      // Non-fatal: batch failure doesn't break the app
    }
  }, [db, activePlanSessions, todaysPrescription]);

  /**
   * Force-recompute the batch without marking the once-per-day guard.
   * Identical computation to runBatch but skips markBatchRan so the daily
   * auto-trigger still fires on the next calendar day.
   */
  const recomputeBatch = useCallback(async () => {
    const now = new Date().toISOString();
    let readinessStoreJson: string | null = null;
    try {
      readinessStoreJson = localStorage.getItem(READINESS_STORE_KEY);
    } catch {
      // ignore — private mode
    }

    const plannedPerSport: Partial<Record<import('../engine/types.ts').Modality, number>> = {};
    for (const s of activePlanSessions) {
      const mod = (s.modality ?? 'lift') as import('../engine/types.ts').Modality;
      plannedPerSport[mod] = (plannedPerSport[mod] ?? 0) + 1;
    }
    if (Object.keys(plannedPerSport).length === 0) {
      plannedPerSport['lift'] = 3;
    }

    try {
      const output = await runDailyBatch({
        db,
        now,
        readinessStoreJson,
        todayModality: todaysPrescription?.modality ?? null,
        todayTitle: todaysPrescription?.title ?? null,
        plannedPerSport,
        sevenDayLoadDelta: null,
        isDeloadWeek: false,
      });
      setDailyBatch(output);
      // Intentionally does NOT call markBatchRan — the once-per-day guard is preserved.
    } catch {
      // Non-fatal
    }
  }, [db, activePlanSessions, todaysPrescription]);

  // Trigger the daily batch once per day when the app is ready.
  // Runs async so it never blocks the UI. Placed after runBatch definition.
  useEffect(() => {
    if (!ready) return;
    const today = new Date().toISOString().slice(0, 10);
    if (!batchShouldRun(today)) return;
    void runBatch();
  }, [ready, runBatch]);

  // On first-run onboarding, the daily batch can run before the generated
  // program sessions hydrate. Recompute once the actual rotation is available
  // so Today/Progress reflect the personalized plan rather than the fallback.
  useEffect(() => {
    if (!ready || !onboarded || activePlanSessions.length === 0) return;
    void recomputeBatch();
  }, [ready, onboarded, activePlanSessions, recomputeBatch]);

  /**
   * Build an in-memory TrainingPlan snapshot from the active program's DB rows.
   * Used as input to computeTodaysAdaptation.
   */
  const buildPlanSnapshot = useCallback((): TrainingPlan | null => {
    const firstProgram = pickActiveProgram(programs);
    if (!firstProgram || activePlanWeeks.length === 0) return null;

    const weekMap = new Map<number, ProgramWeek>();
    for (const w of activePlanWeeks) weekMap.set(w.week_index, w);

    const weeks = activePlanWeeks.map((pw) => ({
      weekIndex: pw.week_index,
      label: `Week ${pw.week_index + 1}`,
      isDeload: pw.is_deload === 1,
      dateFrom: null as string | null,
      dateTo: null as string | null,
      days: activePlanSessions.map((s) => ({
        dayIndex: s.day_index,
        date: null as string | null,
        prescription: {
          modality: (s.modality ?? 'lift') as import('../engine/types.ts').Modality,
          title: s.label,
          detail: '',
          hardDay: pw.load_pct >= 1.0,
          isDeload: pw.is_deload === 1,
          loadPct: pw.load_pct,
          templateId: s.template_id || null,
        },
        completedSessionId: null as string | null,
      })),
    }));

    return {
      id: firstProgram.id,
      goal: profile?.goal ?? ('muscle' as import('../engine/types.ts').Goal),
      name: firstProgram.name,
      blockLengthWeeks: firstProgram.weeks,
      daysPerWeek: activePlanSessions.length,
      sports: profile?.sports ?? (['lift'] as import('../engine/types.ts').Modality[]),
      weeks,
      createdAt: firstProgram.created_at,
    };
  }, [programs, activePlanWeeks, activePlanSessions, profile?.goal, profile?.sports]);

  /** Run the daily adaptation pass and store results. */
  const computeAdaptation = useCallback(async () => {
    const plan = buildPlanSnapshot();
    if (!plan) return;

    const currentReadiness = computeReadiness();
    const now = new Date().toISOString();

    const { result, adaptedPlan, originalPlan } = computeTodaysAdaptation({
      plan,
      readiness: currentReadiness,
      sevenDayLoadDelta: 0.18, // P5 will compute this from real load data
      missedDayIndices: [],    // P5 will compute from real session history
      now,
    });

    if (result.action !== 'none') {
      setAdaptation({ result, adaptedPlan, originalPlan });
    }
  }, [buildPlanSnapshot]);

  /** Accept the adapted plan — persist it and clear adaptation state. */
  const acceptAdaptation = useCallback(async () => {
    // P5 will persist the adapted plan rows to the DB.
    // For P4, we just clear the state (demonstrating the flow).
    setAdaptation(null);
    await refresh();
  }, [refresh]);

  /** Revert — discard the adapted plan, restore original. */
  const revertAdaptation = useCallback(() => {
    setAdaptation(null);
  }, []);

  /** Complete onboarding: save profile + generate plan + mark onboarded. */
  const completeOnboarding = useCallback(async (p: UserProfile) => {
    const normalized = normalizeProfile(p);
    setProfile(normalized);
    setOnboarded(true);
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(normalized));
      localStorage.setItem(ONBOARDED_KEY, 'true');
    } catch {
      // ignore — private mode
    }
    const now = new Date();
    const availableExercises = exercises.length > 0 ? exercises : await listExercises(db);
    await installPersonalizedProgram({
      db,
      profile: normalized,
      exercises: availableExercises,
      now,
    });
    await refresh();
  }, [db, exercises, refresh]);

  /**
   * Value-first "Start a quick lift": apply the default profile + plan (same
   * post-state as Skip setup), open a live lift session on a default movement,
   * then flip `onboarded` LAST so the in-session logger shows immediately with
   * no Today flash. Honors "log a first set without answering the six questions".
   */
  const startQuickLift = useCallback(async () => {
    const normalized = normalizeProfile(DEFAULT_QUICK_PROFILE);
    setProfile(normalized);
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(normalized));
    } catch {
      // ignore — private mode
    }
    const now = new Date();
    const availableExercises = exercises.length > 0 ? exercises : await listExercises(db);
    // Default plan so Train/Today are coherent later (matches Skip setup).
    await installPersonalizedProgram({ db, profile: normalized, exercises: availableExercises, now });
    // Open a one-movement live session so "Save set" is one tap away.
    const starter = pickQuickStartExercise(availableExercises);
    if (starter) {
      const { workout, steps } = await startQuickLiftWorkout(db, starter);
      emitWorkoutStarted({
        workoutId: workout.id,
        source: 'manual',
        templateId: null,
        exerciseCount: steps.length,
        startedAt: now.toISOString(),
      });
    }
    await refresh();
    setMainTabState('today');
    // Flip the gate last — by now openWorkout is set, so App renders SessionLift.
    setOnboarded(true);
    try {
      localStorage.setItem(ONBOARDED_KEY, 'true');
    } catch {
      // ignore — private mode
    }
  }, [db, exercises, refresh]);

  /** Reset onboarding (does not clear profile so re-onboarding can prefill). */
  const resetOnboarding = useCallback(() => {
    setOnboarded(false);
    try {
      localStorage.setItem(ONBOARDED_KEY, 'false');
    } catch {
      // ignore
    }
  }, []);

  const value = useMemo<LiftStateValue>(
    () => ({
      db,
      ready,
      exercises,
      lineages,
      variants,
      templates,
      programs,
      inventories,
      openWorkout,
      openWorkoutSteps,
      openWorkoutSets,
      recentWorkouts,
      theme,
      setTheme,
      defaultUnit,
      setDefaultUnit,
      mainTab,
      setMainTab,
      overlay,
      openOverlay,
      closeOverlay,
      selectedExerciseId,
      setSelectedExerciseId,
      aiCoaching,
      setAiCoaching,
      refresh,
      readiness,
      weekDays,
      todaysPrescription,
      isLiftSessionActive,
      todaySessionCompleted,
      sessionMinimized,
      setSessionMinimized,
      isCardioSessionActive,
      activeSessionModality,
      activePlanWeeks,
      activePlanSessions,
      adaptation,
      computeAdaptation,
      acceptAdaptation,
      revertAdaptation,
      dailyBatch,
      runBatch,
      recomputeBatch,
      profile,
      updateProfile,
      recordExercisePreference,
      onboarded,
      completeOnboarding,
      startQuickLift,
      resetOnboarding,
    }),
    [
      db,
      ready,
      exercises,
      lineages,
      variants,
      templates,
      programs,
      inventories,
      openWorkout,
      openWorkoutSteps,
      openWorkoutSets,
      recentWorkouts,
      theme,
      setTheme,
      defaultUnit,
      setDefaultUnit,
      mainTab,
      setMainTab,
      overlay,
      openOverlay,
      closeOverlay,
      selectedExerciseId,
      setSelectedExerciseId,
      aiCoaching,
      setAiCoaching,
      refresh,
      readiness,
      weekDays,
      todaysPrescription,
      isLiftSessionActive,
      todaySessionCompleted,
      sessionMinimized,
      setSessionMinimized,
      isCardioSessionActive,
      activeSessionModality,
      activePlanWeeks,
      activePlanSessions,
      adaptation,
      computeAdaptation,
      acceptAdaptation,
      revertAdaptation,
      dailyBatch,
      runBatch,
      recomputeBatch,
      profile,
      updateProfile,
      recordExercisePreference,
      onboarded,
      completeOnboarding,
      startQuickLift,
      resetOnboarding,
    ],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLift(): LiftStateValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useLift outside LiftStateProvider');
  return v;
}
