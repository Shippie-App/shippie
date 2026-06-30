import { describe, it, expect } from 'bun:test';
import { generatePlan, planToProgramRows } from './plan-generate.ts';
import type { PlanRequest, TrainingPlan } from './types.ts';

// ---------------------------------------------------------------------------
// Shared fixture
// ---------------------------------------------------------------------------

/** Fixed reference time for all deterministic tests. */
const NOW = new Date('2026-06-24T00:00:00.000Z');

/** Valid modality values from the engine contract. */
const VALID_MODALITIES = new Set([
  'lift',
  'run',
  'swim',
  'ride',
  'mobility',
  'walk',
]);

// ---------------------------------------------------------------------------
// generatePlan — muscle
// ---------------------------------------------------------------------------

describe('generatePlan — muscle', () => {
  it('muscle + 3 days/week → 8 weeks', () => {
    const req: PlanRequest = {
      goal: 'muscle',
      daysPerWeek: 3,
      sports: ['run'],
      now: NOW.toISOString(),
    };
    const plan = generatePlan(req, NOW);
    expect(plan.weeks.length).toBe(8);
  });

  it('muscle + 3 days → each week has exactly 3 prescriptions', () => {
    const req: PlanRequest = {
      goal: 'muscle',
      daysPerWeek: 3,
      sports: ['run'],
      now: NOW.toISOString(),
    };
    const plan = generatePlan(req, NOW);
    for (const week of plan.weeks) {
      const active = week.days.filter((d) => d.prescription !== null);
      expect(active.length).toBe(3);
    }
  });

  it('plan.goal matches request.goal', () => {
    const req: PlanRequest = {
      goal: 'muscle',
      daysPerWeek: 3,
      sports: ['run'],
      now: NOW.toISOString(),
    };
    const plan = generatePlan(req, NOW);
    expect(plan.goal).toBe('muscle');
  });

  it('plan.daysPerWeek matches request.daysPerWeek', () => {
    const req: PlanRequest = {
      goal: 'muscle',
      daysPerWeek: 3,
      sports: ['run'],
      now: NOW.toISOString(),
    };
    const plan = generatePlan(req, NOW);
    expect(plan.daysPerWeek).toBe(3);
  });

  it('plan.blockLengthWeeks matches weeks.length', () => {
    const req: PlanRequest = {
      goal: 'muscle',
      daysPerWeek: 3,
      sports: ['run'],
      now: NOW.toISOString(),
    };
    const plan = generatePlan(req, NOW);
    expect(plan.blockLengthWeeks).toBe(plan.weeks.length);
  });
});

// ---------------------------------------------------------------------------
// generatePlan — strength
// ---------------------------------------------------------------------------

describe('generatePlan — strength', () => {
  it('strength + 4 days/week → 12 weeks', () => {
    const req: PlanRequest = {
      goal: 'strength',
      daysPerWeek: 4,
      sports: ['run'],
      now: NOW.toISOString(),
    };
    const plan = generatePlan(req, NOW);
    expect(plan.weeks.length).toBe(12);
  });

  it('strength + 4 days → each week has exactly 4 active days', () => {
    const req: PlanRequest = {
      goal: 'strength',
      daysPerWeek: 4,
      sports: ['run'],
      now: NOW.toISOString(),
    };
    const plan = generatePlan(req, NOW);
    for (const week of plan.weeks) {
      const active = week.days.filter((d) => d.prescription !== null);
      expect(active.length).toBe(4);
    }
  });

  it('plan.goal matches "strength"', () => {
    const req: PlanRequest = {
      goal: 'strength',
      daysPerWeek: 4,
      sports: [],
      now: NOW.toISOString(),
    };
    const plan = generatePlan(req, NOW);
    expect(plan.goal).toBe('strength');
  });
});

// ---------------------------------------------------------------------------
// generatePlan — endurance
// ---------------------------------------------------------------------------

describe('generatePlan — endurance', () => {
  it('endurance + 5 days + [run] → 12 weeks', () => {
    const req: PlanRequest = {
      goal: 'endurance',
      daysPerWeek: 5,
      sports: ['run'],
      now: NOW.toISOString(),
    };
    const plan = generatePlan(req, NOW);
    expect(plan.weeks.length).toBe(12);
  });

  it('endurance + 5 days → majority of prescriptions are non-lift (run/cardio)', () => {
    const req: PlanRequest = {
      goal: 'endurance',
      daysPerWeek: 5,
      sports: ['run'],
      now: NOW.toISOString(),
    };
    const plan = generatePlan(req, NOW);

    // Count across all weeks
    let liftCount = 0;
    let cardioCount = 0;
    for (const week of plan.weeks) {
      for (const day of week.days) {
        if (day.prescription?.modality === 'lift') liftCount++;
        else if (day.prescription !== null) cardioCount++;
      }
    }
    expect(cardioCount).toBeGreaterThan(liftCount);
  });

  it('endurance: daysPerWeek honored — 5 prescriptions per week', () => {
    const req: PlanRequest = {
      goal: 'endurance',
      daysPerWeek: 5,
      sports: ['run'],
      now: NOW.toISOString(),
    };
    const plan = generatePlan(req, NOW);
    for (const week of plan.weeks) {
      expect(week.days.filter((d) => d.prescription !== null).length).toBe(5);
    }
  });

  it('endurance + [run]: cardio prescriptions use the "run" modality', () => {
    const req: PlanRequest = {
      goal: 'endurance',
      daysPerWeek: 5,
      sports: ['run'],
      now: NOW.toISOString(),
    };
    const plan = generatePlan(req, NOW);
    const week0 = plan.weeks[0]!;
    const cardioDays = week0.days.filter(
      (d) => d.prescription !== null && d.prescription.modality !== 'lift',
    );
    expect(cardioDays.length).toBeGreaterThan(0);
    for (const day of cardioDays) {
      expect(day.prescription!.modality).toBe('run');
    }
  });
});

// ---------------------------------------------------------------------------
// generatePlan — hard-day adjacency
// ---------------------------------------------------------------------------

describe('generatePlan — no two hard days adjacent', () => {
  it('muscle 3 days: no two adjacent hard days in any week', () => {
    const req: PlanRequest = {
      goal: 'muscle',
      daysPerWeek: 3,
      sports: ['run'],
      now: NOW.toISOString(),
    };
    const plan = generatePlan(req, NOW);

    for (const week of plan.weeks) {
      for (let i = 0; i < week.days.length - 1; i++) {
        const a = week.days[i]!.prescription?.hardDay ?? false;
        const b = week.days[i + 1]!.prescription?.hardDay ?? false;
        expect(a && b).toBe(false);
      }
    }
  });

  it('strength 4 days: no two adjacent hard days in any week', () => {
    const req: PlanRequest = {
      goal: 'strength',
      daysPerWeek: 4,
      sports: [],
      now: NOW.toISOString(),
    };
    const plan = generatePlan(req, NOW);

    for (const week of plan.weeks) {
      for (let i = 0; i < week.days.length - 1; i++) {
        const a = week.days[i]!.prescription?.hardDay ?? false;
        const b = week.days[i + 1]!.prescription?.hardDay ?? false;
        expect(a && b).toBe(false);
      }
    }
  });

  it('endurance 5 days: no two adjacent hard days in any week', () => {
    const req: PlanRequest = {
      goal: 'endurance',
      daysPerWeek: 5,
      sports: ['run'],
      now: NOW.toISOString(),
    };
    const plan = generatePlan(req, NOW);

    for (const week of plan.weeks) {
      for (let i = 0; i < week.days.length - 1; i++) {
        const a = week.days[i]!.prescription?.hardDay ?? false;
        const b = week.days[i + 1]!.prescription?.hardDay ?? false;
        expect(a && b).toBe(false);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// generatePlan — dates
// ---------------------------------------------------------------------------

describe('generatePlan — startDate / calendar anchoring', () => {
  it('with startDate="2026-06-24": plan.weeks[0].dateFrom is set', () => {
    const req: PlanRequest = {
      goal: 'muscle',
      daysPerWeek: 3,
      sports: ['run'],
      startDate: '2026-06-24',
      now: NOW.toISOString(),
    };
    const plan = generatePlan(req, NOW);
    expect(plan.weeks[0]!.dateFrom).toBeTruthy();
  });

  it('with startDate: dateFrom for week 0 matches startDate', () => {
    const req: PlanRequest = {
      goal: 'muscle',
      daysPerWeek: 3,
      sports: ['run'],
      startDate: '2026-06-24',
      now: NOW.toISOString(),
    };
    const plan = generatePlan(req, NOW);
    expect(plan.weeks[0]!.dateFrom).toBe('2026-06-24');
  });

  it('without startDate: dateFrom is null for all weeks', () => {
    const req: PlanRequest = {
      goal: 'muscle',
      daysPerWeek: 3,
      sports: ['run'],
      now: NOW.toISOString(),
    };
    const plan = generatePlan(req, NOW);
    for (const week of plan.weeks) {
      expect(week.dateFrom).toBeNull();
    }
  });
});

// ---------------------------------------------------------------------------
// generatePlan — id
// ---------------------------------------------------------------------------

describe('generatePlan — plan id', () => {
  it('genId param → plan.id equals genId', () => {
    const req: PlanRequest = {
      goal: 'muscle',
      daysPerWeek: 3,
      sports: ['run'],
      now: NOW.toISOString(),
    };
    const plan = generatePlan(req, NOW, 'my-deterministic-id');
    expect(plan.id).toBe('my-deterministic-id');
  });

  it('without genId: plan.id starts with "plan_"', () => {
    const req: PlanRequest = {
      goal: 'muscle',
      daysPerWeek: 3,
      sports: ['run'],
      now: NOW.toISOString(),
    };
    const plan = generatePlan(req, NOW);
    expect(plan.id.startsWith('plan_')).toBe(true);
  });

  it('without genId: plan.id is a non-empty string', () => {
    const req: PlanRequest = {
      goal: 'strength',
      daysPerWeek: 4,
      sports: [],
      now: NOW.toISOString(),
    };
    const plan = generatePlan(req, NOW);
    expect(typeof plan.id).toBe('string');
    expect(plan.id.length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// generatePlan — 7 days/week edge case
// ---------------------------------------------------------------------------

describe('generatePlan — 7 days/week', () => {
  it('muscle 7 days/week → 7 prescriptions per week', () => {
    const req: PlanRequest = {
      goal: 'muscle',
      daysPerWeek: 7,
      sports: ['run'],
      now: NOW.toISOString(),
    };
    const plan = generatePlan(req, NOW);
    for (const week of plan.weeks) {
      expect(week.days.filter((d) => d.prescription !== null).length).toBe(7);
    }
  });

  it('endurance 7 days/week → 7 prescriptions per week', () => {
    const req: PlanRequest = {
      goal: 'endurance',
      daysPerWeek: 7,
      sports: ['run'],
      now: NOW.toISOString(),
    };
    const plan = generatePlan(req, NOW);
    for (const week of plan.weeks) {
      expect(week.days.filter((d) => d.prescription !== null).length).toBe(7);
    }
  });
});

// ---------------------------------------------------------------------------
// planToProgramRows — program
// ---------------------------------------------------------------------------

describe('planToProgramRows — program row', () => {
  function makeMuscle3Plan(): TrainingPlan {
    const req: PlanRequest = {
      goal: 'muscle',
      daysPerWeek: 3,
      sports: ['run'],
      now: NOW.toISOString(),
    };
    return generatePlan(req, NOW, 'test-plan-id');
  }

  it('program.weeks === plan.blockLengthWeeks', () => {
    const plan = makeMuscle3Plan();
    const { program } = planToProgramRows(plan);
    expect(program.weeks).toBe(plan.blockLengthWeeks);
  });

  it('program.source === "custom"', () => {
    const plan = makeMuscle3Plan();
    const { program } = planToProgramRows(plan);
    expect(program.source).toBe('custom');
  });

  it('program row has expected field names (id, name, weeks, source, created_at, notes)', () => {
    const plan = makeMuscle3Plan();
    const { program } = planToProgramRows(plan);
    expect('id' in program).toBe(true);
    expect('name' in program).toBe(true);
    expect('weeks' in program).toBe(true);
    expect('source' in program).toBe(true);
    expect('created_at' in program).toBe(true);
    expect('notes' in program).toBe(true);
  });

  it('program.id matches plan.id', () => {
    const plan = makeMuscle3Plan();
    const { program } = planToProgramRows(plan);
    expect(program.id).toBe(plan.id);
  });
});

// ---------------------------------------------------------------------------
// planToProgramRows — weeks array
// ---------------------------------------------------------------------------

describe('planToProgramRows — weeks array', () => {
  function getMuscle3Rows() {
    const req: PlanRequest = {
      goal: 'muscle',
      daysPerWeek: 3,
      sports: ['run'],
      now: NOW.toISOString(),
    };
    const plan = generatePlan(req, NOW, 'test-plan-id');
    return { plan, ...planToProgramRows(plan) };
  }

  it('weeks array length === plan.blockLengthWeeks', () => {
    const { plan, weeks } = getMuscle3Rows();
    expect(weeks.length).toBe(plan.blockLengthWeeks);
  });

  it('weeks have expected field names (id, program_id, week_index, load_pct, is_deload)', () => {
    const { weeks } = getMuscle3Rows();
    const w = weeks[0]!;
    expect('id' in w).toBe(true);
    expect('program_id' in w).toBe(true);
    expect('week_index' in w).toBe(true);
    expect('load_pct' in w).toBe(true);
    expect('is_deload' in w).toBe(true);
  });

  it('deload weeks: is_deload === 1 when plan week.isDeload is true', () => {
    const { plan, weeks } = getMuscle3Rows();
    // Week index 3 (pos 3 in cycle) should be a deload week per periodization
    const deloadPlanWeeks = plan.weeks.filter((w) => w.isDeload);
    for (const planWeek of deloadPlanWeeks) {
      const row = weeks.find((w) => w.week_index === planWeek.weekIndex);
      expect(row?.is_deload).toBe(1);
    }
  });

  it('non-deload weeks: is_deload === 0 when plan week.isDeload is false', () => {
    const { plan, weeks } = getMuscle3Rows();
    const nonDeloadPlanWeeks = plan.weeks.filter((w) => !w.isDeload);
    for (const planWeek of nonDeloadPlanWeeks) {
      const row = weeks.find((w) => w.week_index === planWeek.weekIndex);
      expect(row?.is_deload).toBe(0);
    }
  });

  it('all week rows reference the correct program_id', () => {
    const { weeks } = getMuscle3Rows();
    for (const w of weeks) {
      expect(w.program_id).toBe('test-plan-id');
    }
  });
});

// ---------------------------------------------------------------------------
// planToProgramRows — sessions array
// ---------------------------------------------------------------------------

describe('planToProgramRows — sessions array', () => {
  function getMuscle3Rows() {
    const req: PlanRequest = {
      goal: 'muscle',
      daysPerWeek: 3,
      sports: ['run'],
      now: NOW.toISOString(),
    };
    const plan = generatePlan(req, NOW, 'test-plan-id');
    return { plan, ...planToProgramRows(plan) };
  }

  it('sessions have expected field names (id, program_id, day_index, label, template_id, modality, target_meta_json)', () => {
    const { sessions } = getMuscle3Rows();
    expect(sessions.length).toBeGreaterThan(0);
    const s = sessions[0]!;
    expect('id' in s).toBe(true);
    expect('program_id' in s).toBe(true);
    expect('day_index' in s).toBe(true);
    expect('label' in s).toBe(true);
    expect('template_id' in s).toBe(true);
    expect('modality' in s).toBe(true);
    expect('target_meta_json' in s).toBe(true);
  });

  it('sessions: modality is a valid Modality value for all sessions', () => {
    const { sessions } = getMuscle3Rows();
    for (const s of sessions) {
      expect(VALID_MODALITIES.has(s.modality)).toBe(true);
    }
  });

  it('sessions: template_id is a string (not null or undefined)', () => {
    const { sessions } = getMuscle3Rows();
    for (const s of sessions) {
      expect(typeof s.template_id).toBe('string');
    }
  });

  it('sessions count matches daysPerWeek (week 0 is the template)', () => {
    const { plan, sessions } = getMuscle3Rows();
    expect(sessions.length).toBe(plan.daysPerWeek);
  });

  it('all sessions reference the correct program_id', () => {
    const { sessions } = getMuscle3Rows();
    for (const s of sessions) {
      expect(s.program_id).toBe('test-plan-id');
    }
  });
});

// ---------------------------------------------------------------------------
// planToProgramRows — endurance (cardio modality propagation)
// ---------------------------------------------------------------------------

describe('planToProgramRows — endurance (sport modality in sessions)', () => {
  it('endurance 5 days [swim]: cardio sessions have modality "swim"', () => {
    const req: PlanRequest = {
      goal: 'endurance',
      daysPerWeek: 5,
      sports: ['swim'],
      now: NOW.toISOString(),
    };
    const plan = generatePlan(req, NOW, 'end-swim-plan');
    const { sessions } = planToProgramRows(plan);

    const cardioSessions = sessions.filter((s) => s.modality !== 'lift');
    expect(cardioSessions.length).toBeGreaterThan(0);
    for (const s of cardioSessions) {
      expect(s.modality).toBe('swim');
    }
  });

  it('1 sport provided ([ride]): that sport appears in cardio session modalities', () => {
    const req: PlanRequest = {
      goal: 'fitness',
      daysPerWeek: 4,
      sports: ['ride'],
      now: NOW.toISOString(),
    };
    const plan = generatePlan(req, NOW, 'fitness-ride-plan');
    const { sessions } = planToProgramRows(plan);

    const cardioDays = sessions.filter((s) => s.modality !== 'lift');
    // At least one cardio day should use 'ride'
    const hasRide = cardioDays.some((s) => s.modality === 'ride');
    expect(hasRide).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// planToProgramRows — week 0 only edge case
// ---------------------------------------------------------------------------

describe('planToProgramRows — week 0 is the session template', () => {
  it('sessions distribute a 3-day week across Monday, Wednesday, and Friday', () => {
    const req: PlanRequest = {
      goal: 'muscle',
      daysPerWeek: 3,
      sports: ['run'],
      now: NOW.toISOString(),
    };
    const plan = generatePlan(req, NOW, 'idx-test');
    const { sessions } = planToProgramRows(plan);

    const sessionDayIndices = sessions.map((s) => s.day_index).sort();
    expect(sessionDayIndices).toEqual([0, 2, 4]);
  });
});
