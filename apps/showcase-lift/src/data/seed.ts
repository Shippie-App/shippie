/**
 * First-run seed: minimal exercise library + canonical 5×5 starter
 * templates + default plate inventory. Idempotent — checks for existing
 * rows before inserting.
 *
 * Two flat data tables drive everything:
 *   - RAW_EXERCISES: [exerciseName, lineageName, variantName, muscleGroup]
 *   - BUILTIN_TEMPLATES: { name, scheme, exercises: [{ lineage, sets, reps }] }
 *
 * IDs are derived from name slugs so adding an exercise / template is a
 * one-line change. Lineage IDs are deduped automatically.
 */
import type { ShippieLocalDb } from '@shippie/local-runtime-contract';
import {
  insertExercise,
  insertLineage,
  insertPlateInventory,
  insertProgram,
  insertTemplate,
  insertVariant,
  listExercises,
  listPlateInventories,
} from '../db/queries.ts';
import { DEFAULT_BAR_KG, DEFAULT_PLATES_KG } from '../utils/plate-calc.ts';
import type {
  Exercise,
  Lineage,
  MuscleGroup,
  PlateInventory,
  Program,
  ProgramSession,
  ProgramWeek,
  Template,
  TemplateStep,
  Variant,
} from '../db/schema.ts';
import { newId } from '../utils/ids.ts';
import type { MovementPattern } from '../lib/training-profile.ts';

// ── Exercise library ───────────────────────────────────────────────────

type RawExercise = readonly [
  exerciseName: string,
  lineageName: string,
  variantName: string,
  muscleGroup: MuscleGroup,
  movementPattern: MovementPattern,
  equipment: string,
  description: string,
  cues: string,
];

const RAW_EXERCISES: readonly RawExercise[] = [
  ['Back squat', 'Squat', 'Barbell', 'legs', 'squat', 'barbell', 'Bar across upper back, brace, sit between the hips, then drive the floor away.', 'Brace hard, knees out, drive the floor away.'],
  ['Bodyweight squat', 'Squat', 'Bodyweight', 'legs', 'squat', 'bodyweight', 'Feet planted, arms forward if needed, sit down under control and stand tall.', 'Stay balanced, knees track over toes, stand tall.'],
  ['Goblet squat', 'Squat', 'Dumbbell', 'legs', 'squat', 'dumbbell', 'Hold one dumbbell high against the chest, keep ribs down, and squat with control.', 'Stay tall, elbows down, push through the whole foot.'],
  ['Leg press', 'Squat', 'Machine', 'legs', 'squat', 'machine', 'Feet stable on the platform, lower under control, and press without locking the knees aggressively.', 'Control the bottom, press evenly through both feet.'],
  ['Bench press', 'Bench press', 'Barbell', 'chest', 'horizontal-push', 'barbell', 'Shoulders pinned to the bench, bar tracks to mid-chest, then presses back over the shoulders.', 'Shoulder blades pinched, bar to mid-chest, leg drive.'],
  ['Dumbbell bench press', 'Bench press', 'Dumbbell', 'chest', 'horizontal-push', 'dumbbell', 'Control the dumbbells to the outside of the chest, then press them up without bouncing.', 'Control the stretch, press to lockout over the eyes.'],
  ['Push-up', 'Push-up', 'Bodyweight', 'chest', 'horizontal-push', 'bodyweight', 'Body in one line, hands under shoulders, lower with control and press the floor away.', 'Ribs down, body long, press the floor away.'],
  ['Deadlift', 'Deadlift', 'Conventional', 'back', 'hinge', 'barbell', 'Bar over mid-foot, wedge the hips in, keep lats tight, then stand tall without yanking.', 'Wedge in, lats tight, push - do not yank.'],
  ['Glute bridge', 'Hip thrust', 'Bodyweight', 'glutes', 'hinge', 'bodyweight', 'Lie on your back, feet planted, ribs down, and drive the hips up with the glutes.', 'Ribs down, heels heavy, squeeze at the top.'],
  ['Romanian deadlift', 'Deadlift', 'Romanian', 'glutes', 'hinge', 'barbell', 'Soft knees, hips travel back, lower until hamstrings load, then drive hips through.', 'Hips back, shins quiet, finish tall.'],
  ['Hip thrust', 'Hip thrust', 'Barbell', 'glutes', 'hinge', 'barbell', 'Upper back on bench, ribs down, drive hips up until glutes lock out the rep.', 'Tuck ribs, drive through heels, squeeze at the top.'],
  ['Barbell row', 'Row', 'Barbell', 'back', 'horizontal-pull', 'barbell', 'Hinge, keep torso still, and pull the bar toward the lower ribs without jerking.', 'Hinge to about 45 degrees, pull to the navel, no jerking.'],
  ['Chest-supported row', 'Row', 'Machine', 'back', 'horizontal-pull', 'machine', 'Chest stays on the pad, reach forward, then pull elbows back without shrugging.', 'Chest heavy on the pad, elbows drive back.'],
  ['Overhead press', 'Overhead press', 'Barbell', 'shoulders', 'vertical-push', 'barbell', 'Bar starts at the shoulders, body braced, press straight up until stacked overhead.', 'Squeeze glutes, bar over mid-foot at lockout.'],
  ['Landmine press', 'Overhead press', 'Landmine', 'shoulders', 'vertical-push', 'barbell', 'Press the angled bar forward and up, keeping ribs down and shoulder motion smooth.', 'Reach up and forward, keep ribs stacked.'],
  ['Pull-up', 'Pull-up', 'Bodyweight', 'back', 'vertical-pull', 'bodyweight', 'Start from a dead hang, pull elbows toward the ribs, and lower under control.', 'Start from a dead hang, drive elbows to the pockets.'],
  ['Lat pulldown', 'Pull-up', 'Machine', 'back', 'vertical-pull', 'machine', 'Pull the bar toward the upper chest, keep ribs controlled, and let shoulders rise on the way up.', 'Pull elbows down, pause, then reach long.'],
  ['Dip', 'Dip', 'Bodyweight', 'chest', 'horizontal-push', 'bodyweight', 'Lean slightly forward, lower until shoulders are comfortable, then press back up.', 'Slight forward lean, descend only as far as clean.'],
  ['Split squat', 'Split squat', 'Dumbbell', 'legs', 'single-leg', 'dumbbell', 'One foot forward, one back, lower straight down and drive through the front foot.', 'Front foot heavy, torso tall, control the descent.'],
  ['Plank', 'Plank', 'Bodyweight', 'core', 'core', 'bodyweight', 'Elbows under shoulders, ribs down, glutes tight, and hold a straight line.', 'Ribs down, squeeze glutes, breathe behind the brace.'],
];

// ── Builtin templates ──────────────────────────────────────────────────

interface TemplateSpec {
  readonly id: string;
  readonly name: string;
  readonly scheme: string;
  readonly exercises: readonly { lineage: string; sets: number; reps: number }[];
}

const BUILTIN_TEMPLATES: readonly TemplateSpec[] = [
  {
    id: 'tpl_5x5_a',
    name: '5×5 — Workout A',
    scheme: '5×5',
    exercises: [
      { lineage: 'Squat',       sets: 5, reps: 5 },
      { lineage: 'Bench press', sets: 5, reps: 5 },
      { lineage: 'Row',         sets: 5, reps: 5 },
    ],
  },
  {
    id: 'tpl_5x5_b',
    name: '5×5 — Workout B',
    scheme: '5×5',
    exercises: [
      { lineage: 'Squat',          sets: 5, reps: 5 },
      { lineage: 'Overhead press', sets: 5, reps: 5 },
      { lineage: 'Deadlift',       sets: 1, reps: 5 },
    ],
  },
];

// ── Slug helpers ───────────────────────────────────────────────────────

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

function lineageId(lineageName: string): string {
  return `ln_${slug(lineageName)}`;
}

function variantId(lineageName: string, variantName: string): string {
  return `va_${slug(lineageName)}_${slug(variantName)}`;
}

function exerciseId(lineageName: string, variantName: string): string {
  return `ex_${slug(lineageName)}_${slug(variantName)}`;
}

/** Pick the canonical (first-listed) variant for a lineage — used by templates. */
function canonicalVariantForLineage(lineageName: string): { exerciseId: string; variantId: string } {
  const row = RAW_EXERCISES.find((r) => r[1] === lineageName);
  if (!row) throw new Error(`No exercise registered for lineage '${lineageName}'`);
  return {
    exerciseId: exerciseId(row[1], row[2]),
    variantId: variantId(row[1], row[2]),
  };
}

// ── Seed runner ────────────────────────────────────────────────────────

export async function seedIfEmpty(db: ShippieLocalDb): Promise<void> {
  const existing = await listExercises(db);
  if (existing.length > 0) return;

  // Lineages — insert one row per distinct lineage name.
  const seenLineages = new Set<string>();
  for (const [, lineageName] of RAW_EXERCISES) {
    if (seenLineages.has(lineageName)) continue;
    seenLineages.add(lineageName);
    const lineage: Lineage = { id: lineageId(lineageName), name: lineageName };
    await insertLineage(db, lineage);
  }

  // Variants + exercises.
  for (const [exerciseName, lineageName, variantName, muscleGroup, movementPattern, equipment, description, cues] of RAW_EXERCISES) {
    const variant: Variant = {
      id: variantId(lineageName, variantName),
      lineage_id: lineageId(lineageName),
      name: variantName,
      equipment,
    };
    await insertVariant(db, variant);

    const exercise: Exercise = {
      id: exerciseId(lineageName, variantName),
      name: exerciseName,
      muscle_group: muscleGroup,
      lineage_id: lineageId(lineageName),
      variant_id: variantId(lineageName, variantName),
      default_unit: 'kg',
      notes: null,
      cues,
      equipment,
      is_bodyweight: equipment === 'bodyweight' ? 1 : 0,
      source: 'builtin',
      movement_pattern: movementPattern,
      description,
      media_kind: null,
      media_src: null,
      media_alt: null,
    };
    await insertExercise(db, exercise);
  }

  // Templates.
  for (const spec of BUILTIN_TEMPLATES) {
    await seedTemplate(db, spec);
  }

  // Builtin program: a 4-week 5×5 block, Day A / Day B alternating, with a
  // deload in week 4 (60% loads). Demonstrates blocks → weeks → deload.
  await seedStartingStrengthBlock(db);

  // Default plate inventory.
  const inventories = await listPlateInventories(db);
  if (inventories.length === 0) {
    const inv: PlateInventory = {
      id: 'pi_default_kg',
      name: 'Standard kg',
      plates_json: JSON.stringify(DEFAULT_PLATES_KG),
      bar_weight: DEFAULT_BAR_KG,
    };
    await insertPlateInventory(db, inv);
  }
}

async function seedStartingStrengthBlock(db: ShippieLocalDb): Promise<void> {
  const programId = 'prog_5x5_block';
  const now = new Date().toISOString();
  const program: Program = {
    id: programId,
    name: '5×5 Strength Block',
    weeks: 4,
    source: 'builtin',
    created_at: now,
    notes: 'Linear 5×5, two alternating sessions, deload in week 4.',
  };
  const weeks: ProgramWeek[] = [
    { id: newId('pw'), program_id: programId, week_index: 0, label: 'Build', load_pct: 1, is_deload: 0 },
    { id: newId('pw'), program_id: programId, week_index: 1, label: 'Build', load_pct: 1, is_deload: 0 },
    { id: newId('pw'), program_id: programId, week_index: 2, label: 'Peak', load_pct: 1, is_deload: 0 },
    { id: newId('pw'), program_id: programId, week_index: 3, label: 'Deload', load_pct: 0.6, is_deload: 1 },
  ];
  const sessions: ProgramSession[] = [
    { id: newId('ps'), program_id: programId, day_index: 0, label: 'Day A', template_id: 'tpl_5x5_a', modality: 'lift' },
    { id: newId('ps'), program_id: programId, day_index: 1, label: 'Day B', template_id: 'tpl_5x5_b', modality: 'lift' },
  ];
  await insertProgram(db, program, weeks, sessions);
}

async function seedTemplate(db: ShippieLocalDb, spec: TemplateSpec): Promise<void> {
  const tpl: Template = {
    id: spec.id,
    name: spec.name,
    scheme: spec.scheme,
    source: 'builtin',
    created_at: new Date().toISOString(),
  };
  const steps: TemplateStep[] = spec.exercises.map((row, index) => {
    const canonical = canonicalVariantForLineage(row.lineage);
    return {
      id: newId('ts'),
      template_id: spec.id,
      exercise_id: canonical.exerciseId,
      variant_id: canonical.variantId,
      order_index: index,
      target_sets: row.sets,
      target_reps: row.reps,
      target_load_pct: null,
    };
  });
  await insertTemplate(db, tpl, steps);
}
