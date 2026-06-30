import { describe, expect, it } from 'bun:test';
import { buildPassport, buildSetsCsv, PASSPORT_SCHEMA } from './export.ts';
import type { ReadinessLog, SessionMetrics, SessionSegment, SetRow, Workout } from '../db/schema.ts';

function emptyInput() {
  return {
    exportedAt: '2026-05-29T12:00:00.000Z',
    lineages: [],
    variants: [],
    exercises: [],
    workouts: [],
    steps: [],
    sets: [],
    templates: [],
    templateSteps: [],
    prs: [],
    inventories: [],
  };
}

const set = (over: Partial<SetRow>): SetRow => ({
  id: 's1',
  step_id: 'step1',
  set_index: 0,
  weight: 100,
  reps: 5,
  unit: 'kg',
  set_type: 'working',
  rpe: null,
  rir: null,
  bar_weight: 20,
  plate_inventory_id: null,
  completed_at: '2026-05-29T10:00:00.000Z',
  source: 'manual',
  ...over,
});

const workout = (over: Partial<Workout> = {}): Workout => ({
  id: 'w1',
  started_at: '2026-05-29T09:00:00.000Z',
  completed_at: '2026-05-29T10:00:00.000Z',
  template_id: null,
  source: 'manual',
  notes: null,
  modality: 'lift',
  ...over,
});

describe('buildPassport', () => {
  it('stamps the schema version as lift.v2', () => {
    const p = buildPassport(emptyInput());
    expect(p.schema).toBe('lift.v2');
    expect(PASSPORT_SCHEMA).toBe('lift.v2');
  });

  it('stamps the schema and tallies counts', () => {
    const p = buildPassport({
      ...emptyInput(),
      sets: [set({}), set({ id: 's2' })],
      exercises: [{ id: 'e1', name: 'Squat', muscle_group: 'legs', default_unit: 'kg' }],
    });
    expect(p.schema).toBe(PASSPORT_SCHEMA);
    expect(p.exported_at).toBe('2026-05-29T12:00:00.000Z');
    expect(p.counts.sets).toBe(2);
    expect(p.counts.exercises).toBe(1);
    expect(p.data.sets).toHaveLength(2);
  });

  it('round-trips through JSON without loss', () => {
    const p = buildPassport({ ...emptyInput(), sets: [set({})] });
    const round = JSON.parse(JSON.stringify(p));
    expect(round.data.sets[0].weight).toBe(100);
    expect(round.counts.sets).toBe(1);
  });

  it('includes workout modality in passport data', () => {
    const runWorkout = workout({ id: 'w2', modality: 'run' });
    const p = buildPassport({ ...emptyInput(), workouts: [workout(), runWorkout] });
    expect(p.data.workouts).toHaveLength(2);
    expect(p.data.workouts[0]!.modality).toBe('lift');
    expect(p.data.workouts[1]!.modality).toBe('run');
  });

  it('defaults new-table arrays to empty when not provided', () => {
    const p = buildPassport(emptyInput());
    expect(p.data.session_segments).toEqual([]);
    expect(p.data.session_metrics).toEqual([]);
    expect(p.data.readiness_log).toEqual([]);
    expect(p.counts.session_segments).toBe(0);
    expect(p.counts.session_metrics).toBe(0);
    expect(p.counts.readiness_log).toBe(0);
  });

  it('includes session_segments in passport', () => {
    const seg: SessionSegment = {
      id: 'seg1',
      workout_id: 'w1',
      segment_index: 0,
      kind: 'interval',
      distance_m: 400,
      duration_s: 90,
      pace_s: 225,
      zone: 4,
      note: 'rep 1',
    };
    const p = buildPassport({ ...emptyInput(), sessionSegments: [seg] });
    expect(p.data.session_segments).toHaveLength(1);
    expect(p.data.session_segments[0]!.kind).toBe('interval');
    expect(p.counts.session_segments).toBe(1);
  });

  it('includes session_metrics in passport', () => {
    const metrics: SessionMetrics = {
      id: 'sm1',
      workout_id: 'w1',
      distance_m: 5000,
      duration_s: 1500,
      avg_pace_s: 300,
      avg_hr: 155,
      rpe: 7,
      load: 120,
      zones_json: '{"2":900,"3":600}',
    };
    const p = buildPassport({ ...emptyInput(), sessionMetrics: [metrics] });
    expect(p.data.session_metrics).toHaveLength(1);
    expect(p.data.session_metrics[0]!.distance_m).toBe(5000);
    expect(p.counts.session_metrics).toBe(1);
  });

  it('includes readiness_log in passport', () => {
    const log: ReadinessLog = {
      id: 'rl1',
      date: '2026-05-29',
      score: 78,
      band: 'good',
      factors_json: '{"sleepHours":7.5}',
    };
    const p = buildPassport({ ...emptyInput(), readinessLog: [log] });
    expect(p.data.readiness_log).toHaveLength(1);
    expect(p.data.readiness_log[0]!.date).toBe('2026-05-29');
    expect(p.data.readiness_log[0]!.band).toBe('good');
    expect(p.counts.readiness_log).toBe(1);
  });
});

describe('buildSetsCsv', () => {
  it('writes a header and one row per set', () => {
    const csv = buildSetsCsv(
      [set({ rpe: 8, rir: 2 }), set({ id: 's2', weight: 80, reps: 8 })],
      () => 'w1',
      () => 'Barbell bench press',
    );
    const lines = csv.split('\n');
    expect(lines[0]).toContain('set_id');
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain('Barbell bench press');
    expect(lines[1]).toContain('8'); // rpe
  });

  it('quotes fields containing commas', () => {
    const csv = buildSetsCsv([set({})], () => 'w1', () => 'Squat, low bar');
    expect(csv).toContain('"Squat, low bar"');
  });
});
