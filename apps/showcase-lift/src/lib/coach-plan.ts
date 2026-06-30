import { generatePlan, planToProgramRows } from '../engine/plan-generate.ts';
import type { LiftSessionFocus, TrainingPlan } from '../engine/types.ts';
import type { Exercise, Template, TemplateStep } from '../db/schema.ts';
import type { LiftUserProfile, MovementPattern } from './training-profile.ts';
import {
  buildProfileCoachLine,
  exercisePattern,
  isEquipmentAvailable,
  isExerciseAvoided,
  normalizeProfile,
  profileToPlanRequest,
} from './training-profile.ts';
import { newId } from '../utils/ids.ts';

export interface GeneratedTemplate {
  template: Template;
  steps: TemplateStep[];
}

export interface PersonalizedPlanBuild {
  plan: TrainingPlan;
  templates: GeneratedTemplate[];
  rows: ReturnType<typeof planToProgramRows>;
  coachLine: string;
}

const LIFT_PATTERNS: MovementPattern[] = [
  'squat',
  'hinge',
  'horizontal-push',
  'vertical-push',
  'horizontal-pull',
  'vertical-pull',
  'single-leg',
  'core',
];

const FOCUS_PATTERNS: Record<LiftSessionFocus, MovementPattern[]> = {
  upper: ['horizontal-push', 'horizontal-pull', 'vertical-pull', 'vertical-push'],
  lower: ['squat', 'hinge', 'single-leg', 'core'],
  full: ['squat', 'horizontal-push', 'horizontal-pull', 'hinge'],
  'squat-bench-row': ['squat', 'horizontal-push', 'horizontal-pull'],
  'deadlift-press-pull': ['hinge', 'vertical-push', 'vertical-pull'],
};

export function buildPersonalizedPlan(input: {
  profile: LiftUserProfile;
  exercises: Exercise[];
  now: Date;
  planId?: string;
}): PersonalizedPlanBuild {
  const profile = normalizeProfile(input.profile);
  const nowIso = input.now.toISOString();
  const plan = generatePlan(
    profileToPlanRequest(profile, nowIso, nowIso.slice(0, 10)),
    input.now,
    input.planId,
  );

  const templates = buildTemplatesForPlan({
    plan,
    profile,
    exercises: input.exercises,
    nowIso,
  });

  const templateByDayIndex = new Map<number, string>();
  for (const bundle of templates) {
    const dayToken = bundle.template.id.split('_day_')[1];
    if (!dayToken) continue;
    const dayIndex = Number(dayToken.split('_')[0]);
    if (Number.isFinite(dayIndex)) {
      templateByDayIndex.set(dayIndex, bundle.template.id);
    }
  }

  for (const week of plan.weeks) {
    for (const day of week.days) {
      if (day.prescription?.modality !== 'lift') continue;
      const templateId = templateByDayIndex.get(day.dayIndex);
      if (templateId) {
        day.prescription.templateId = templateId;
      }
    }
  }

  return {
    plan,
    templates,
    rows: planToProgramRows(plan),
    coachLine: buildProfileCoachLine(profile),
  };
}

function buildTemplatesForPlan(input: {
  plan: TrainingPlan;
  profile: LiftUserProfile;
  exercises: Exercise[];
  nowIso: string;
}): GeneratedTemplate[] {
  const weekZero = input.plan.weeks[0];
  if (!weekZero) return [];

  const templates: GeneratedTemplate[] = [];
  for (const day of weekZero.days) {
    const prescription = day.prescription;
    if (!prescription || prescription.modality !== 'lift') continue;
    const focus = prescription.liftFocus ?? 'full';
    const selected = selectSessionExercises(input.exercises, input.profile, focus);
    if (selected.length === 0) continue;

    const template: Template = {
      id: `tpl_${input.plan.id}_day_${day.dayIndex}_${templates.length}`,
      name: prescription.title,
      scheme: schemeForGoal(input.profile.goal),
      source: 'custom',
      created_at: input.nowIso,
    };
    const steps: TemplateStep[] = selected.map((exercise, index) => {
      const target = targetForGoal(input.profile.goal, index);
      return {
        id: newId('ts'),
        template_id: template.id,
        exercise_id: exercise.id,
        variant_id: exercise.variant_id ?? null,
        order_index: index,
        target_sets: target.sets,
        target_reps: target.reps,
        target_load_pct: null,
        superset_group: null,
      };
    });
    templates.push({ template, steps });
  }
  return templates;
}

export function selectSessionExercises(
  exercises: Exercise[],
  profileInput: LiftUserProfile,
  focus: LiftSessionFocus,
): Exercise[] {
  const profile = normalizeProfile(profileInput);
  const preferred = orderedPatternsForFocus(focus, profile);
  const targetCount = (profile.sessionLengthMinutes ?? 45) >= 60 ? 4 : 3;
  const used = new Set<string>();
  const selected: Exercise[] = [];

  for (const pattern of preferred) {
    const pick = pickExerciseForPattern(exercises, profile, pattern, used);
    if (!pick) continue;
    selected.push(pick);
    used.add(pick.id);
    if (selected.length >= targetCount) break;
  }

  if (selected.length >= targetCount) return selected;

  for (const pattern of LIFT_PATTERNS) {
    if (preferred.includes(pattern)) continue;
    const pick = pickExerciseForPattern(exercises, profile, pattern, used);
    if (!pick) continue;
    selected.push(pick);
    used.add(pick.id);
    if (selected.length >= targetCount) break;
  }

  return selected;
}

function orderedPatternsForFocus(
  focus: LiftSessionFocus,
  profile: LiftUserProfile,
): MovementPattern[] {
  const weak = (profile.strengthProfile?.weakestPatterns ?? [])
    .filter((pattern) => LIFT_PATTERNS.includes(pattern));
  const base = FOCUS_PATTERNS[focus] ?? FOCUS_PATTERNS.full;
  return uniquePatterns([...weak, ...base]);
}

function pickExerciseForPattern(
  exercises: Exercise[],
  profile: LiftUserProfile,
  pattern: MovementPattern,
  used: Set<string>,
): Exercise | null {
  const candidates = exercises
    .filter((exercise) => !used.has(exercise.id))
    .filter((exercise) => exercisePattern(exercise) === pattern)
    .filter((exercise) => isEquipmentAvailable(exercise, profile))
    .filter((exercise) => !isExerciseAvoided(exercise, profile));
  return candidates[0] ?? null;
}

function uniquePatterns(patterns: MovementPattern[]): MovementPattern[] {
  const seen = new Set<MovementPattern>();
  const out: MovementPattern[] = [];
  for (const pattern of patterns) {
    if (seen.has(pattern)) continue;
    seen.add(pattern);
    out.push(pattern);
  }
  return out;
}

function schemeForGoal(goal: LiftUserProfile['goal']): string {
  if (goal === 'strength') return '5x5';
  if (goal === 'muscle') return '3x8-10';
  if (goal === 'endurance') return '2x8';
  return '3x8';
}

function targetForGoal(goal: LiftUserProfile['goal'], index: number): { sets: number; reps: number } {
  if (goal === 'strength') return index === 0 ? { sets: 5, reps: 5 } : { sets: 3, reps: 6 };
  if (goal === 'muscle') return { sets: 3, reps: 10 };
  if (goal === 'endurance') return { sets: 2, reps: 8 };
  return { sets: 3, reps: 8 };
}
