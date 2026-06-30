/**
 * Local-DB schema for Lift.
 *
 * Tables and types follow the plan's data model:
 * exercises (lineage_id + variant_id), workouts, workout_steps, sets,
 * templates, template_steps, prs, plate_inventories.
 *
 * Phase 1 additions (schema v2): modality on workouts + program_sessions,
 * session_segments, session_metrics, readiness_log.
 *
 * Phase 5 tables (voice_memos, progress_photos) are declared as types but
 * not created at the schema level until that phase lands.
 */
import type { LocalDbSchema } from '@shippie/local-runtime-contract';
import type { Modality } from '../engine/types.ts';

// Re-export so consumers can import Modality from the schema barrel.
export type { Modality };

export const EXERCISES_TABLE = 'exercises';
export const LINEAGES_TABLE = 'exercise_lineages';
export const VARIANTS_TABLE = 'exercise_variants';
export const WORKOUTS_TABLE = 'workouts';
export const STEPS_TABLE = 'workout_steps';
export const SETS_TABLE = 'sets';
export const TEMPLATES_TABLE = 'templates';
export const TEMPLATE_STEPS_TABLE = 'template_steps';
export const PRS_TABLE = 'prs';
export const PLATE_INVENTORIES_TABLE = 'plate_inventories';
export const PROGRAMS_TABLE = 'programs';
export const PROGRAM_WEEKS_TABLE = 'program_weeks';
export const PROGRAM_SESSIONS_TABLE = 'program_sessions';
// Phase 1 (schema v2) — new tables.
export const SESSION_SEGMENTS_TABLE = 'session_segments';
export const SESSION_METRICS_TABLE = 'session_metrics';
export const READINESS_LOG_TABLE = 'readiness_log';

export type Unit = 'kg' | 'lb';
export type SetType = 'warmup' | 'working' | 'drop' | 'failure' | 'backoff';
export type WorkoutSource = 'manual' | 'template' | 'partner-sync' | 'import';
export type PrKind = 'variant' | 'lineage' | 'rep-range';
export type RepRange = '1-3' | '4-6' | '7-10' | '11-15' | '16+';
export type TemplateSource = 'builtin' | 'custom';
export type SegmentKind = 'interval' | 'lap' | 'rep' | 'free';
export type MuscleGroup =
  | 'chest'
  | 'back'
  | 'shoulders'
  | 'arms'
  | 'legs'
  | 'glutes'
  | 'core'
  | 'full-body';

export const exercisesSchema: LocalDbSchema = {
  id: 'text primary key',
  name: 'text not null',
  muscle_group: 'text not null',
  lineage_id: 'text',
  variant_id: 'text',
  default_unit: 'text not null',
  notes: 'text',
  // Additive (schema v2): coaching cues, equipment, bodyweight flag, custom marker.
  cues: 'text',
  equipment: 'text',
  is_bodyweight: 'integer',
  source: 'text',
  // Additive (schema v3): PT coach metadata for substitution + movement help.
  movement_pattern: 'text',
  description: 'text',
  media_kind: 'text',
  media_src: 'text',
  media_alt: 'text',
};

export const lineagesSchema: LocalDbSchema = {
  id: 'text primary key',
  name: 'text not null',
};

export const variantsSchema: LocalDbSchema = {
  id: 'text primary key',
  lineage_id: 'text not null',
  name: 'text not null',
  equipment: 'text',
};

export const workoutsSchema: LocalDbSchema = {
  id: 'text primary key',
  started_at: 'text not null',
  completed_at: 'text',
  template_id: 'text',
  source: 'text not null',
  notes: 'text',
  // Additive (schema v2): activity modality — defaults to 'lift' at read.
  modality: 'text',
};

export const stepsSchema: LocalDbSchema = {
  id: 'text primary key',
  workout_id: 'text not null',
  exercise_id: 'text not null',
  variant_id: 'text',
  order_index: 'integer not null',
  template_step_id: 'text',
  target_sets: 'integer',
  target_reps: 'integer',
  // Additive (schema v2): steps sharing a group id are a superset.
  superset_group: 'text',
};

export const setsSchema: LocalDbSchema = {
  id: 'text primary key',
  step_id: 'text not null',
  set_index: 'integer not null',
  weight: 'real not null',
  reps: 'integer not null',
  unit: 'text not null',
  set_type: 'text not null',
  rpe: 'real',
  rir: 'integer',
  bar_weight: 'real',
  plate_inventory_id: 'text',
  completed_at: 'text not null',
  source: 'text not null',
  // Additive (schema v2): free-text note + timed-set duration.
  note: 'text',
  duration_seconds: 'integer',
};

export const templatesSchema: LocalDbSchema = {
  id: 'text primary key',
  name: 'text not null',
  scheme: 'text',
  source: 'text not null',
  created_at: 'text not null',
};

export const templateStepsSchema: LocalDbSchema = {
  id: 'text primary key',
  template_id: 'text not null',
  exercise_id: 'text not null',
  variant_id: 'text',
  order_index: 'integer not null',
  target_sets: 'integer not null',
  target_reps: 'integer not null',
  target_load_pct: 'real',
  // Additive (schema v2): steps sharing a group id are a superset.
  superset_group: 'text',
};

export const prsSchema: LocalDbSchema = {
  id: 'text primary key',
  kind: 'text not null',
  variant_id: 'text',
  lineage_id: 'text',
  rep_range: 'text',
  weight: 'real not null',
  reps: 'integer not null',
  set_id: 'text not null',
  achieved_at: 'text not null',
};

export const plateInventoriesSchema: LocalDbSchema = {
  id: 'text primary key',
  name: 'text not null',
  plates_json: 'text not null',
  bar_weight: 'real not null',
};

// ── Programs (blocks → weeks → sessions) ─────────────────────────────────

export const programsSchema: LocalDbSchema = {
  id: 'text primary key',
  name: 'text not null',
  /** Number of weeks in the block. */
  weeks: 'integer not null',
  source: 'text not null',
  created_at: 'text not null',
  notes: 'text',
};

/** Per-week load/volume modifiers — this is how a block periodises + deloads. */
export const programWeeksSchema: LocalDbSchema = {
  id: 'text primary key',
  program_id: 'text not null',
  week_index: 'integer not null',
  label: 'text',
  /** Fraction of prescribed load to use this week (1 = as written, 0.6 = deload). */
  load_pct: 'real not null',
  is_deload: 'integer not null',
};

/** The rotation of sessions inside a week (Day A / B / C → template ids). */
export const programSessionsSchema: LocalDbSchema = {
  id: 'text primary key',
  program_id: 'text not null',
  day_index: 'integer not null',
  label: 'text not null',
  template_id: 'text not null',
  // Additive (schema v2): modality so a plan day can be run/swim/etc.
  modality: 'text',
  // Optional JSON blob for cardio targets (distance_m, duration_s, zone).
  target_meta_json: 'text',
};

// ── Phase 1 (schema v2) new tables ───────────────────────────────────────

/** Splits/laps/intervals within a cardio or mobility session. */
export const sessionSegmentsSchema: LocalDbSchema = {
  id: 'text primary key',
  workout_id: 'text not null',
  segment_index: 'integer not null',
  /** 'interval'|'lap'|'rep'|'free' */
  kind: 'text not null',
  distance_m: 'real',
  duration_s: 'real',
  pace_s: 'real',
  /** Cardio intensity zone 1–5. */
  zone: 'integer',
  note: 'text',
};

/** Aggregate cardio/mobility metrics — one row per session. */
export const sessionMetricsSchema: LocalDbSchema = {
  id: 'text primary key',
  workout_id: 'text not null',
  distance_m: 'real',
  duration_s: 'real',
  avg_pace_s: 'real',
  avg_hr: 'real',
  rpe: 'real',
  load: 'real',
  /** JSON-encoded zone distribution e.g. {"1":300,"2":900,...} */
  zones_json: 'text',
};

/** Daily readiness log — one row per date. */
export const readinessLogSchema: LocalDbSchema = {
  id: 'text primary key',
  /** ISO date string "YYYY-MM-DD". */
  date: 'text not null',
  /** Computed readiness score 0–100. */
  score: 'real',
  /** Human band: 'poor'|'low'|'moderate'|'good'|'peak'. */
  band: 'text',
  /** JSON-encoded signal snapshot. */
  factors_json: 'text',
};

export interface Lineage {
  id: string;
  name: string;
}

export interface Variant {
  id: string;
  lineage_id: string;
  name: string;
  equipment?: string | null;
}

export interface Exercise {
  id: string;
  name: string;
  muscle_group: MuscleGroup;
  lineage_id?: string | null;
  variant_id?: string | null;
  default_unit: Unit;
  notes?: string | null;
  /** Coaching cues — short, imperative ("brace, knees out, drive the floor away"). */
  cues?: string | null;
  /** Equipment label ("barbell", "dumbbell", "cable", "bodyweight"). */
  equipment?: string | null;
  /** 1 when the lift is bodyweight-based (weight = added load). */
  is_bodyweight?: number | null;
  /** 'builtin' | 'custom' — distinguishes user-added exercises. */
  source?: string | null;
  /** Movement pattern used for substitutions and strength profiling. */
  movement_pattern?: string | null;
  /** Short "how to do it" text shown when no movement image is available. */
  description?: string | null;
  /** Optional curated movement media. */
  media_kind?: 'image' | 'video' | 'diagram' | null;
  media_src?: string | null;
  media_alt?: string | null;
}

export interface Workout {
  id: string;
  started_at: string;
  completed_at?: string | null;
  template_id?: string | null;
  source: WorkoutSource;
  notes?: string | null;
  /**
   * Activity modality — always present at read (defaulted to 'lift').
   * Stored as text; existing rows without this field read as 'lift'.
   */
  modality: Modality;
}

export interface WorkoutStep {
  id: string;
  workout_id: string;
  exercise_id: string;
  variant_id?: string | null;
  order_index: number;
  template_step_id?: string | null;
  /** Copied from template_steps.target_sets at workout creation; undefined for blank workouts. */
  target_sets?: number | null;
  /** Copied from template_steps.target_reps at workout creation; undefined for blank workouts. */
  target_reps?: number | null;
  /** Steps sharing a group id are performed as a superset (alternating). */
  superset_group?: string | null;
}

export interface SetRow {
  id: string;
  step_id: string;
  set_index: number;
  weight: number;
  reps: number;
  unit: Unit;
  set_type: SetType;
  rpe?: number | null;
  rir?: number | null;
  bar_weight?: number | null;
  plate_inventory_id?: string | null;
  completed_at: string;
  source: WorkoutSource;
  /** Optional free-text note on the set ("left elbow tweaky", "paused"). */
  note?: string | null;
  /** Duration for timed sets (planks, carries); null for rep-based sets. */
  duration_seconds?: number | null;
}

export interface Template {
  id: string;
  name: string;
  scheme?: string | null;
  source: TemplateSource;
  created_at: string;
}

export interface TemplateStep {
  id: string;
  template_id: string;
  exercise_id: string;
  variant_id?: string | null;
  order_index: number;
  target_sets: number;
  target_reps: number;
  target_load_pct?: number | null;
  /** Steps sharing a group id are performed as a superset. */
  superset_group?: string | null;
}

export interface Program {
  id: string;
  name: string;
  weeks: number;
  source: TemplateSource;
  created_at: string;
  notes?: string | null;
}

export interface ProgramWeek {
  id: string;
  program_id: string;
  week_index: number;
  label?: string | null;
  load_pct: number;
  is_deload: number;
}

export interface ProgramSession {
  id: string;
  program_id: string;
  day_index: number;
  label: string;
  template_id: string;
  /**
   * Activity modality for the plan day — always present at read (defaulted to 'lift').
   * Allows non-lift days (run/swim/ride/mobility/walk) in a block.
   */
  modality: Modality;
  /** Optional JSON blob for cardio targets (distance_m, duration_s, zone). */
  target_meta_json?: string | null;
}

export interface Pr {
  id: string;
  kind: PrKind;
  variant_id?: string | null;
  lineage_id?: string | null;
  rep_range?: RepRange | null;
  weight: number;
  reps: number;
  set_id: string;
  achieved_at: string;
}

export interface PlateInventory {
  id: string;
  name: string;
  /** JSON-encoded number[] of plate weights, e.g. [25, 20, 15, 10, 5, 2.5, 1.25] */
  plates_json: string;
  bar_weight: number;
}

// ── Phase 1 (schema v2) new interfaces ───────────────────────────────────

export interface SessionSegment {
  id: string;
  workout_id: string;
  segment_index: number;
  kind: SegmentKind;
  distance_m?: number | null;
  duration_s?: number | null;
  pace_s?: number | null;
  /** Cardio intensity zone 1–5. */
  zone?: number | null;
  note?: string | null;
}

export interface SessionMetrics {
  id: string;
  workout_id: string;
  distance_m?: number | null;
  duration_s?: number | null;
  avg_pace_s?: number | null;
  avg_hr?: number | null;
  rpe?: number | null;
  load?: number | null;
  /** JSON-encoded zone distribution e.g. {"1":300,"2":900,...} */
  zones_json?: string | null;
}

export interface ReadinessLog {
  id: string;
  /** ISO date string "YYYY-MM-DD". */
  date: string;
  /** Computed readiness score 0–100. */
  score?: number | null;
  /** Human band: 'poor'|'low'|'moderate'|'good'|'peak'. */
  band?: string | null;
  /** JSON-encoded signal snapshot. */
  factors_json?: string | null;
}
