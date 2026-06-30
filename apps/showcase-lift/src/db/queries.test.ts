/**
 * Phase 1 (schema v2) round-trip tests for:
 *   - modality default-at-read on workouts and program_sessions
 *   - session_segments insert + list
 *   - session_metrics insert + get
 *   - readiness_log upsert + get
 *   - program_sessions modality field
 */
import { describe, expect, it, beforeEach } from 'bun:test';
import { MemoryLocalDb } from './runtime.ts';
import {
  ensureSchema,
  startBlankWorkout,
  startQuickLiftWorkout,
  listWorkoutSteps,
  insertExercise,
  listRecentWorkouts,
  getOpenWorkout,
  insertSessionSegment,
  listSessionSegments,
  insertSessionMetrics,
  getSessionMetrics,
  upsertReadinessLog,
  getReadinessLog,
  listReadinessLog,
  insertProgram,
  listPrograms,
  getProgramSessions,
} from './queries.ts';
import type { SessionSegment, SessionMetrics, ReadinessLog, Program, ProgramWeek, ProgramSession, Exercise } from './schema.ts';
import { newId } from '../utils/ids.ts';

function makeDb() {
  return new MemoryLocalDb();
}

// ── Modality default on workouts ─────────────────────────────────────────

describe('modality default-at-read (workouts)', () => {
  it('new blank workouts have modality lift', async () => {
    const db = makeDb();
    await ensureSchema(db);
    const w = await startBlankWorkout(db);
    expect(w.modality).toBe('lift');
  });

  it('startBlankWorkout accepts a custom modality', async () => {
    const db = makeDb();
    await ensureSchema(db);
    const w = await startBlankWorkout(db, 'run');
    expect(w.modality).toBe('run');
    // listRecentWorkouts should also return it correctly.
    const list = await listRecentWorkouts(db, 10);
    expect(list[0]?.modality).toBe('run');
  });

  it('getOpenWorkout defaults modality when field is absent', async () => {
    const db = makeDb();
    await ensureSchema(db);
    // Insert a raw row WITHOUT modality (simulating a pre-v2 row).
    await (db as MemoryLocalDb).insert('workouts', {
      id: 'w_legacy',
      started_at: new Date().toISOString(),
      completed_at: null,
      template_id: null,
      source: 'manual',
      notes: null,
      // intentionally omit modality — simulates legacy data
    } as Record<string, unknown> as never);
    const open = await getOpenWorkout(db);
    expect(open).not.toBeNull();
    expect(open!.modality).toBe('lift');
  });

  it('listRecentWorkouts defaults modality for legacy rows', async () => {
    const db = makeDb();
    await ensureSchema(db);
    // Insert a legacy row without modality.
    await (db as MemoryLocalDb).insert('workouts', {
      id: 'w_old',
      started_at: '2025-01-01T10:00:00.000Z',
      completed_at: '2025-01-01T11:00:00.000Z',
      template_id: null,
      source: 'manual',
      notes: null,
    } as Record<string, unknown> as never);
    const list = await listRecentWorkouts(db, 10);
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((w) => w.modality === 'lift')).toBe(true);
  });
});

// ── session_segments ─────────────────────────────────────────────────────

describe('session_segments insert + list', () => {
  it('round-trips a segment', async () => {
    const db = makeDb();
    await ensureSchema(db);
    const seg: SessionSegment = {
      id: 'seg_1',
      workout_id: 'w_run_1',
      segment_index: 0,
      kind: 'interval',
      distance_m: 400,
      duration_s: 90,
      pace_s: 225,
      zone: 4,
      note: 'first rep',
    };
    await insertSessionSegment(db, seg);
    const list = await listSessionSegments(db, 'w_run_1');
    expect(list).toHaveLength(1);
    expect(list[0]?.kind).toBe('interval');
    expect(list[0]?.distance_m).toBe(400);
    expect(list[0]?.zone).toBe(4);
  });

  it('orders segments by segment_index', async () => {
    const db = makeDb();
    await ensureSchema(db);
    const base: Omit<SessionSegment, 'id' | 'segment_index' | 'note'> = {
      workout_id: 'w_swim',
      kind: 'lap',
      distance_m: 50,
      duration_s: 60,
    };
    await insertSessionSegment(db, { ...base, id: 'seg_c', segment_index: 2 });
    await insertSessionSegment(db, { ...base, id: 'seg_a', segment_index: 0 });
    await insertSessionSegment(db, { ...base, id: 'seg_b', segment_index: 1 });
    const list = await listSessionSegments(db, 'w_swim');
    expect(list.map((s) => s.segment_index)).toEqual([0, 1, 2]);
  });

  it('returns empty list for unknown workout', async () => {
    const db = makeDb();
    await ensureSchema(db);
    expect(await listSessionSegments(db, 'w_nope')).toEqual([]);
  });
});

// ── session_metrics ──────────────────────────────────────────────────────

describe('session_metrics insert + get', () => {
  it('round-trips metrics', async () => {
    const db = makeDb();
    await ensureSchema(db);
    const metrics: SessionMetrics = {
      id: 'sm_1',
      workout_id: 'w_run_2',
      distance_m: 5000,
      duration_s: 1500,
      avg_pace_s: 300,
      avg_hr: 155,
      rpe: 7,
      load: 120,
      zones_json: '{"2":900,"3":600}',
    };
    await insertSessionMetrics(db, metrics);
    const got = await getSessionMetrics(db, 'w_run_2');
    expect(got).not.toBeNull();
    expect(got!.distance_m).toBe(5000);
    expect(got!.avg_hr).toBe(155);
    expect(got!.zones_json).toBe('{"2":900,"3":600}');
  });

  it('returns null for a workout with no metrics', async () => {
    const db = makeDb();
    await ensureSchema(db);
    expect(await getSessionMetrics(db, 'w_none')).toBeNull();
  });
});

// ── readiness_log ────────────────────────────────────────────────────────

describe('readiness_log upsert + get', () => {
  it('inserts and retrieves a readiness entry', async () => {
    const db = makeDb();
    await ensureSchema(db);
    const entry: ReadinessLog = {
      id: 'rl_1',
      date: '2026-05-29',
      score: 78,
      band: 'good',
      factors_json: '{"sleepHours":7.5}',
    };
    await upsertReadinessLog(db, entry);
    const got = await getReadinessLog(db, '2026-05-29');
    expect(got).not.toBeNull();
    expect(got!.score).toBe(78);
    expect(got!.band).toBe('good');
  });

  it('upsert replaces the previous row for the same date', async () => {
    const db = makeDb();
    await ensureSchema(db);
    const first: ReadinessLog = { id: 'rl_2', date: '2026-05-30', score: 60, band: 'low' };
    await upsertReadinessLog(db, first);
    const updated: ReadinessLog = { id: 'rl_upd', date: '2026-05-30', score: 85, band: 'peak' };
    await upsertReadinessLog(db, updated);
    const got = await getReadinessLog(db, '2026-05-30');
    expect(got!.score).toBe(85);
    expect(got!.band).toBe('peak');
  });

  it('returns null for a date with no entry', async () => {
    const db = makeDb();
    await ensureSchema(db);
    expect(await getReadinessLog(db, '2099-01-01')).toBeNull();
  });

  it('listReadinessLog returns entries newest first', async () => {
    const db = makeDb();
    await ensureSchema(db);
    await upsertReadinessLog(db, { id: 'rl_a', date: '2026-01-01', score: 70, band: 'moderate' });
    await upsertReadinessLog(db, { id: 'rl_b', date: '2026-01-03', score: 80, band: 'good' });
    await upsertReadinessLog(db, { id: 'rl_c', date: '2026-01-02', score: 60, band: 'low' });
    const list = await listReadinessLog(db, 10);
    expect(list.map((e) => e.date)).toEqual(['2026-01-03', '2026-01-02', '2026-01-01']);
  });
});

// ── program_sessions modality ────────────────────────────────────────────

describe('program_sessions modality', () => {
  async function seedProgram(db: MemoryLocalDb) {
    const program: Program = {
      id: 'prog_test',
      name: 'Test block',
      weeks: 1,
      source: 'builtin',
      created_at: new Date().toISOString(),
      notes: null,
    };
    const weeks: ProgramWeek[] = [
      { id: newId('pw'), program_id: 'prog_test', week_index: 0, label: 'Week 1', load_pct: 1, is_deload: 0 },
    ];
    const sessions: ProgramSession[] = [
      {
        id: newId('ps'),
        program_id: 'prog_test',
        day_index: 0,
        label: 'Lift A',
        template_id: 'tpl_a',
        modality: 'lift',
      },
      {
        id: newId('ps'),
        program_id: 'prog_test',
        day_index: 1,
        label: 'Zone 2 run',
        template_id: 'tpl_a',
        modality: 'run',
        target_meta_json: '{"distance_m":5000,"zone":2}',
      },
    ];
    await insertProgram(db, program, weeks, sessions);
    return sessions;
  }

  it('stores and retrieves a lift session modality', async () => {
    const db = makeDb();
    await ensureSchema(db);
    await seedProgram(db);
    const sessions = await getProgramSessions(db, 'prog_test');
    const liftDay = sessions.find((s) => s.day_index === 0);
    expect(liftDay?.modality).toBe('lift');
  });

  it('stores and retrieves a run session modality with target_meta_json', async () => {
    const db = makeDb();
    await ensureSchema(db);
    await seedProgram(db);
    const sessions = await getProgramSessions(db, 'prog_test');
    const runDay = sessions.find((s) => s.day_index === 1);
    expect(runDay?.modality).toBe('run');
    const meta = JSON.parse(runDay?.target_meta_json ?? '{}');
    expect(meta.zone).toBe(2);
  });

  it('defaults modality to lift for legacy program_sessions rows', async () => {
    const db = makeDb();
    await ensureSchema(db);
    // Insert a legacy row without modality.
    await (db as MemoryLocalDb).insert('program_sessions', {
      id: 'ps_legacy',
      program_id: 'prog_legacy',
      day_index: 0,
      label: 'Old session',
      template_id: 'tpl_x',
      // intentionally omit modality
    } as Record<string, unknown> as never);
    const sessions = await getProgramSessions(db, 'prog_legacy');
    expect(sessions[0]?.modality).toBe('lift');
  });

  it('lists generated custom programs before builtin seed programs', async () => {
    const db = makeDb();
    await ensureSchema(db);
    const customWeeks: ProgramWeek[] = [
      { id: newId('pw'), program_id: 'prog_custom', week_index: 0, label: 'Week 1', load_pct: 1, is_deload: 0 },
    ];
    const customSessions: ProgramSession[] = [
      { id: newId('ps'), program_id: 'prog_custom', day_index: 0, label: 'Personal day', template_id: 'tpl_custom', modality: 'lift' },
    ];
    const builtinWeeks: ProgramWeek[] = [
      { id: newId('pw'), program_id: 'prog_builtin', week_index: 0, label: 'Week 1', load_pct: 1, is_deload: 0 },
    ];
    const builtinSessions: ProgramSession[] = [
      { id: newId('ps'), program_id: 'prog_builtin', day_index: 0, label: 'Seed day', template_id: 'tpl_seed', modality: 'lift' },
    ];
    await insertProgram(db, {
      id: 'prog_builtin',
      name: 'Builtin seed',
      weeks: 1,
      source: 'builtin',
      created_at: '2026-06-25T11:00:00.000Z',
      notes: null,
    }, builtinWeeks, builtinSessions);
    await insertProgram(db, {
      id: 'prog_custom',
      name: 'Personal block',
      weeks: 1,
      source: 'custom',
      created_at: '2026-06-25T10:00:00.000Z',
      notes: null,
    }, customWeeks, customSessions);

    const programs = await listPrograms(db);
    expect(programs[0]?.id).toBe('prog_custom');
  });
});

// ── Quick-lift first-run workout ─────────────────────────────────────────

describe('startQuickLiftWorkout (value-first first run)', () => {
  const squat: Exercise = {
    id: 'ex_squat_barbell',
    name: 'Back squat',
    muscle_group: 'legs',
    default_unit: 'kg',
    variant_id: 'va_squat_barbell',
    equipment: 'barbell',
    movement_pattern: 'squat',
  };

  it('opens a lift workout pre-loaded with one step on the given exercise', async () => {
    const db = makeDb();
    await ensureSchema(db);
    await insertExercise(db, squat);

    const { workout, steps } = await startQuickLiftWorkout(db, squat);
    expect(workout.modality).toBe('lift');
    expect(workout.source).toBe('manual');
    expect(steps).toHaveLength(1);
    expect(steps[0]?.exercise_id).toBe('ex_squat_barbell');
    expect(steps[0]?.variant_id).toBe('va_squat_barbell');
    // Open logger: no fixed targets so the user can save a set then finish.
    expect(steps[0]?.target_sets ?? null).toBeNull();
    expect(steps[0]?.target_reps ?? null).toBeNull();
  });

  it('is the open workout with its step persisted', async () => {
    const db = makeDb();
    await ensureSchema(db);
    await insertExercise(db, squat);

    const { workout } = await startQuickLiftWorkout(db, squat);
    const open = await getOpenWorkout(db);
    expect(open?.id).toBe(workout.id);
    const persisted = await listWorkoutSteps(db, workout.id);
    expect(persisted).toHaveLength(1);
    expect(persisted[0]?.exercise_id).toBe('ex_squat_barbell');
  });
});
