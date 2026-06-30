// src/utils/onboarding.test.ts
import { describe, expect, it } from 'bun:test';
import { generatePlan, planToProgramRows } from '../engine/plan-generate.ts';
import type { UserProfile } from '../state/lift-state.tsx';

describe('onboarding → plan generation', () => {
  const now = new Date('2026-06-25T09:00:00Z');

  it('generates a plan from muscle profile', () => {
    const profile: UserProfile = { name: 'Alex', goal: 'muscle', daysPerWeek: 4, sports: ['lift'] };
    const plan = generatePlan({ goal: profile.goal, daysPerWeek: profile.daysPerWeek, sports: profile.sports, now: now.toISOString() }, now);
    expect(plan.goal).toBe('muscle');
    expect(plan.daysPerWeek).toBe(4);
    expect(plan.weeks.length).toBeGreaterThan(0);
  });

  it('generates a plan from endurance profile', () => {
    const profile: UserProfile = { name: 'Sam', goal: 'endurance', daysPerWeek: 5, sports: ['lift', 'run', 'swim'] };
    const plan = generatePlan({ goal: profile.goal, daysPerWeek: profile.daysPerWeek, sports: profile.sports, now: now.toISOString() }, now);
    expect(plan.goal).toBe('endurance');
    expect(plan.sports).toContain('run');
  });

  it('planToProgramRows produces valid DB rows', () => {
    const plan = generatePlan({ goal: 'strength', daysPerWeek: 3, sports: ['lift'], now: now.toISOString() }, now);
    const { program, weeks, sessions } = planToProgramRows(plan);
    expect(program.id).toBeTruthy();
    expect(weeks.length).toBe(plan.blockLengthWeeks);
    expect(sessions.length).toBe(plan.daysPerWeek);
  });

  it('profile serialises and deserialises consistently', () => {
    const profile: UserProfile = { name: 'Athlete', goal: 'fitness', daysPerWeek: 3, sports: ['lift', 'mobility'] };
    const serialised = JSON.stringify(profile);
    const parsed = JSON.parse(serialised) as UserProfile;
    expect(parsed.goal).toBe('fitness');
    expect(parsed.sports).toContain('mobility');
    expect(parsed.daysPerWeek).toBe(3);
  });

  it('generates plan with all sports enabled', () => {
    const plan = generatePlan({ goal: 'fitness', daysPerWeek: 5, sports: ['lift', 'run', 'swim', 'ride', 'mobility'], now: now.toISOString() }, now);
    expect(plan.sports.length).toBeGreaterThan(1);
    expect(plan.blockLengthWeeks).toBeGreaterThan(0);
  });
});
