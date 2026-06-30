import { useState } from 'react';
import { useLift } from '../state/lift-state.tsx';
import type { UserProfile } from '../state/lift-state.tsx';
import type { Goal, Modality } from '../engine/types.ts';
import { LiftIcon, RunIcon, SwimIcon, MobilityIcon, RideIcon, BackChevron } from '../components/icons.tsx';
import {
  MOVEMENT_PATTERN_LABELS,
  MOVEMENT_PATTERNS,
  type ConstraintArea,
  type ConstraintRule,
  type EquipmentAccess,
  type ExperienceLevel,
  type MovementPattern,
  type CoachingStyle,
} from '../lib/training-profile.ts';

interface GoalOption {
  id: Goal;
  name: string;
  sub: string;
  glyph: React.ReactElement;
}

const GOAL_OPTIONS: GoalOption[] = [
  { id: 'muscle', name: 'Build muscle', sub: 'Hypertrophy focus', glyph: <LiftIcon size={20} color="var(--lift-accent)" /> },
  { id: 'strength', name: 'Get stronger', sub: 'Progressive strength', glyph: <LiftIcon size={20} color="var(--lift-text-muted)" /> },
  {
    id: 'endurance',
    name: 'Build endurance',
    sub: 'Run, swim, ride base',
    glyph: (
      <span style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
        <RunIcon size={16} color="var(--lift-run)" />
        <SwimIcon size={16} color="var(--lift-swim)" />
      </span>
    ),
  },
  {
    id: 'fitness',
    name: 'Stay fit',
    sub: 'Balanced training',
    glyph: (
      <span style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
        <LiftIcon size={20} color="var(--lift-accent)" />
        <RunIcon size={16} color="var(--lift-mobility)" />
      </span>
    ),
  },
];

const DAYS = [2, 3, 4, 5, 6];
const SESSION_LENGTHS = [30, 45, 60, 75];
const STEPS = [1, 2, 3, 4, 5, 6];

const EQUIPMENT_OPTIONS: Array<{ id: EquipmentAccess; label: string; sub: string }> = [
  { id: 'full-gym', label: 'Full gym', sub: 'Barbell, machines, dumbbells' },
  { id: 'barbell', label: 'Barbell', sub: 'Rack, bench, plates' },
  { id: 'dumbbells', label: 'Dumbbells', sub: 'Adjustable or fixed' },
  { id: 'machines', label: 'Machines', sub: 'Safer fixed paths' },
  { id: 'bodyweight', label: 'Bodyweight', sub: 'No kit required' },
];

const EXPERIENCE_OPTIONS: Array<{ id: ExperienceLevel; label: string }> = [
  { id: 'new', label: 'New' },
  { id: 'returning', label: 'Returning' },
  { id: 'consistent', label: 'Consistent' },
  { id: 'advanced', label: 'Advanced' },
];

const COACHING_OPTIONS: Array<{ id: CoachingStyle; label: string }> = [
  { id: 'direct', label: 'Direct' },
  { id: 'encouraging', label: 'Positive' },
  { id: 'technical', label: 'Technical' },
];

const CONSTRAINT_AREAS: Array<{ id: ConstraintArea; label: string }> = [
  { id: 'shoulder', label: 'Shoulder' },
  { id: 'knee', label: 'Knee' },
  { id: 'back', label: 'Back' },
  { id: 'hip', label: 'Hip' },
  { id: 'wrist', label: 'Wrist' },
  { id: 'ankle', label: 'Ankle' },
  { id: 'other', label: 'Other' },
];

const SPORT_OPTIONS: Array<{ id: Modality; name: string; always?: boolean; glyph: React.ReactElement }> = [
  { id: 'lift', name: 'Lift', always: true, glyph: <LiftIcon size={18} color="var(--lift-accent)" /> },
  { id: 'run', name: 'Run', glyph: <RunIcon size={16} color="var(--lift-run)" /> },
  { id: 'swim', name: 'Swim', glyph: <SwimIcon size={16} color="var(--lift-swim)" /> },
  { id: 'ride', name: 'Ride', glyph: <RideIcon size={18} color="var(--lift-ride)" /> },
  { id: 'mobility', name: 'Mobility', glyph: <MobilityIcon size={14} color="var(--lift-mobility)" /> },
];

type BenchmarkState = Partial<Record<'squat' | 'horizontal-push' | 'hinge' | 'vertical-push' | 'vertical-pull', string>>;

export function OnboardingPage({ onDone, onBack }: { onDone: () => void; onBack?: () => void }): React.ReactElement {
  const lift = useLift();
  const existing = lift.profile;

  const [step, setStep] = useState(1);
  const [goal, setGoal] = useState<Goal>(existing?.goal ?? 'muscle');
  const [goalDetail, setGoalDetail] = useState(existing?.goalDetail ?? '');
  const [days, setDays] = useState(existing?.daysPerWeek ?? 3);
  const [sessionLength, setSessionLength] = useState(existing?.sessionLengthMinutes ?? 45);
  const [sports, setSports] = useState<Modality[]>(existing?.sports ?? ['lift']);
  const [equipment, setEquipment] = useState<EquipmentAccess>(existing?.equipment ?? 'full-gym');
  const [experience, setExperience] = useState<ExperienceLevel>(existing?.experienceLevel ?? 'returning');
  const [coachingStyle, setCoachingStyle] = useState<CoachingStyle>(existing?.coachingStyle ?? 'direct');
  const [bodyweight, setBodyweight] = useState(existing?.bodyweight ? String(existing.bodyweight) : '');
  const [bodyweightUnit, setBodyweightUnit] = useState(existing?.bodyweightUnit ?? 'kg');
  const [strongest, setStrongest] = useState<MovementPattern[]>(existing?.strengthProfile?.strongestPatterns ?? []);
  const [weakest, setWeakest] = useState<MovementPattern[]>(existing?.strengthProfile?.weakestPatterns ?? []);
  const [target, setTarget] = useState(existing?.strengthProfile?.targets[0]?.label ?? '');
  const [benchmarks, setBenchmarks] = useState<BenchmarkState>(() => {
    const out: BenchmarkState = {};
    for (const b of existing?.strengthProfile?.benchmarks ?? []) {
      if (b.weight != null && b.pattern in MOVEMENT_PATTERN_LABELS) {
        out[b.pattern as keyof BenchmarkState] = String(b.weight);
      }
    }
    return out;
  });
  const [constraintRules, setConstraintRules] = useState<Partial<Record<ConstraintArea, ConstraintRule>>>(() => {
    const out: Partial<Record<ConstraintArea, ConstraintRule>> = {};
    for (const constraint of existing?.constraints ?? []) out[constraint.area] = constraint.rule;
    return out;
  });
  const [constraintNote, setConstraintNote] = useState(existing?.constraints?.find((c) => c.notes)?.notes ?? '');
  const [submitting, setSubmitting] = useState(false);

  function toggleSport(mod: Modality) {
    if (mod === 'lift') return;
    setSports((prev) => prev.includes(mod) ? prev.filter((s) => s !== mod) : [...prev, mod]);
  }

  function togglePattern(which: 'strongest' | 'weakest', pattern: MovementPattern) {
    const setter = which === 'strongest' ? setStrongest : setWeakest;
    setter((prev) => prev.includes(pattern) ? prev.filter((p) => p !== pattern) : [...prev, pattern]);
  }

  function toggleConstraint(area: ConstraintArea) {
    setConstraintRules((prev) => {
      if (prev[area]) {
        const next = { ...prev };
        delete next[area];
        return next;
      }
      return { ...prev, [area]: area === 'shoulder' ? 'overhead' : 'light' };
    });
  }

  function buildProfile(): UserProfile {
    const parsedWeight = Number(bodyweight);
    const parsedBenchmarks = Object.entries(benchmarks)
      .map(([pattern, value]) => ({ pattern: pattern as MovementPattern, weight: Number(value) }))
      .filter((row) => Number.isFinite(row.weight) && row.weight > 0)
      .map((row) => ({
        pattern: row.pattern,
        weight: row.weight,
        reps: 5,
        unit: bodyweightUnit,
        confidence: 'user-entered' as const,
      }));

    return {
      name: existing?.name ?? 'Athlete',
      goal,
      goalDetail: goalDetail.trim() || null,
      daysPerWeek: days,
      sessionLengthMinutes: sessionLength,
      sports,
      bodyweight: Number.isFinite(parsedWeight) && parsedWeight > 0 ? parsedWeight : null,
      bodyweightUnit,
      experienceLevel: experience,
      equipment,
      coachingStyle,
      constraints: Object.entries(constraintRules).map(([area, rule]) => ({
        id: `constraint_${area}`,
        area: area as ConstraintArea,
        rule: rule ?? 'light',
        status: 'current',
        notes: constraintNote.trim() || null,
      })),
      exercisePreferences: existing?.exercisePreferences ?? [],
      strengthProfile: {
        strongestPatterns: strongest,
        weakestPatterns: weakest,
        benchmarks: parsedBenchmarks,
        targets: target.trim() ? [{ label: target.trim(), pattern: weakest[0] ?? null }] : [],
      },
    };
  }

  async function handleSkip() {
    await lift.completeOnboarding({
      name: 'Athlete',
      goal: 'muscle',
      daysPerWeek: 3,
      sessionLengthMinutes: 45,
      sports: ['lift'],
      equipment: 'full-gym',
      experienceLevel: 'returning',
      coachingStyle: 'direct',
      constraints: [],
      exercisePreferences: [],
      strengthProfile: { strongestPatterns: [], weakestPatterns: [], benchmarks: [], targets: [] },
    });
    onDone();
  }

  async function handleBuild() {
    if (submitting) return;
    setSubmitting(true);
    try {
      await lift.completeOnboarding(buildProfile());
      onDone();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="lift-onboard">
      <div className="lift-onboard__header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to start"
              style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', display: 'flex', alignItems: 'center' }}
            >
              <BackChevron size={10} color="var(--lift-text-muted)" />
            </button>
          ) : null}
          <p className="lift-onboard__wordmark">Lift</p>
        </div>
        <div className="lift-onboard__progress" aria-label={`Step ${step} of ${STEPS.length}`}>
          {STEPS.map((n) => (
            <div key={n} className={`lift-onboard__pip${n <= step ? ' lift-onboard__pip--active' : ''}`} />
          ))}
        </div>
      </div>

      <div className="lift-onboard__body">
        {step === 1 && (
          <>
            <p className="lift-onboard__eyebrow">Step 1 of 6</p>
            <h1 className="lift-onboard__h1">What are we building toward?</h1>
            <p className="lift-onboard__sub">The coach uses this to shape your first block.</p>
            <div className="lift-onboard__goal-grid">
              {GOAL_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`lift-onboard__goal-card${goal === opt.id ? ' lift-onboard__goal-card--selected' : ''}`}
                  onClick={() => setGoal(opt.id)}
                  aria-pressed={goal === opt.id}
                >
                  <div className="lift-onboard__goal-glyph">{opt.glyph}</div>
                  <p className="lift-onboard__goal-name">{opt.name}</p>
                  <p className="lift-onboard__goal-sub">{opt.sub}</p>
                </button>
              ))}
            </div>
            <label className="lift-onboard__field">
              <span>Specific target</span>
              <input value={goalDetail} onChange={(e) => setGoalDetail(e.target.value)} placeholder="Bench 100kg, 5 pull-ups, feel fitter" />
            </label>
            <OnboardActions step={step} setStep={setStep} onSkip={handleSkip} />
          </>
        )}

        {step === 2 && (
          <>
            <p className="lift-onboard__eyebrow">Step 2 of 6</p>
            <h1 className="lift-onboard__h1">Strong now, weak next.</h1>
            <p className="lift-onboard__sub">Pick what feels ahead and what needs the most attention.</p>
            <PatternPicker label="Strongest" selected={strongest} onToggle={(p) => togglePattern('strongest', p)} />
            <PatternPicker label="Weakest" selected={weakest} onToggle={(p) => togglePattern('weakest', p)} />
            <label className="lift-onboard__field">
              <span>Where do you want to get to?</span>
              <input value={target} onChange={(e) => setTarget(e.target.value)} placeholder="5 pull-ups, stronger legs, pain-free pressing" />
            </label>
            {/* Current numbers are optional — tucked away so step 2 stays light. */}
            <details className="lift-onboard__optional">
              <summary>Add your current lifts — optional</summary>
              <div className="lift-onboard__benchmark-grid">
                {([
                  ['squat', 'Squat'],
                  ['horizontal-push', 'Bench'],
                  ['hinge', 'Deadlift'],
                  ['vertical-push', 'Press'],
                  ['vertical-pull', 'Pull-up load'],
                ] satisfies Array<[keyof BenchmarkState, string]>).map(([pattern, label]) => (
                  <label key={pattern} className="lift-onboard__field">
                    <span>{label}</span>
                    <input
                      inputMode="decimal"
                      value={benchmarks[pattern] ?? ''}
                      onChange={(e) => setBenchmarks((prev) => ({ ...prev, [pattern]: e.target.value }))}
                      placeholder={bodyweightUnit}
                    />
                  </label>
                ))}
              </div>
            </details>
            <OnboardActions step={step} setStep={setStep} />
          </>
        )}

        {step === 3 && (
          <>
            <p className="lift-onboard__eyebrow">Step 3 of 6</p>
            <h1 className="lift-onboard__h1">Schedule and kit.</h1>
            <p className="lift-onboard__sub">The plan fits the time and equipment you actually have.</p>
            <div className="lift-onboard__days-row">
              {DAYS.map((d) => (
                <button key={d} type="button" className={`lift-onboard__day-pill${days === d ? ' lift-onboard__day-pill--active' : ''}`} onClick={() => setDays(d)} aria-pressed={days === d}>{d}</button>
              ))}
            </div>
            <div className="lift-onboard__chip-row">
              {SESSION_LENGTHS.map((length) => (
                <button key={length} type="button" className={`lift-chip ${sessionLength === length ? 'lift-chip--active' : ''}`} onClick={() => setSessionLength(length)} aria-pressed={sessionLength === length}>{length}m</button>
              ))}
            </div>
            <div className="lift-onboard__sport-list">
              {EQUIPMENT_OPTIONS.map((opt) => (
                <button key={opt.id} type="button" className={`lift-onboard__sport-row${equipment === opt.id ? ' lift-onboard__sport-row--on' : ''}`} onClick={() => setEquipment(opt.id)} aria-pressed={equipment === opt.id}>
                  <span className="lift-onboard__sport-name">{opt.label}</span>
                  <span className="lift-onboard__sport-sub">{opt.sub}</span>
                </button>
              ))}
            </div>
            <div className="lift-onboard__split-row">
              <label className="lift-onboard__field">
                <span>Bodyweight</span>
                <input inputMode="decimal" value={bodyweight} onChange={(e) => setBodyweight(e.target.value)} placeholder="optional" />
              </label>
              <div className="lift-onboard__unit-toggle">
                {(['kg', 'lb'] as const).map((unit) => (
                  <button key={unit} type="button" className={`lift-chip ${bodyweightUnit === unit ? 'lift-chip--active' : ''}`} onClick={() => setBodyweightUnit(unit)} aria-pressed={bodyweightUnit === unit}>{unit}</button>
                ))}
              </div>
            </div>
            <OnboardActions step={step} setStep={setStep} />
          </>
        )}

        {step === 4 && (
          <>
            <p className="lift-onboard__eyebrow">Step 4 of 6</p>
            <h1 className="lift-onboard__h1">Anything to work around?</h1>
            <p className="lift-onboard__sub">Tell Lift what to avoid, keep light, or swap out.</p>
            <div className="lift-onboard__chip-row">
              {CONSTRAINT_AREAS.map((area) => (
                <button key={area.id} type="button" className={`lift-chip ${constraintRules[area.id] ? 'lift-chip--active' : ''}`} onClick={() => toggleConstraint(area.id)} aria-pressed={Boolean(constraintRules[area.id])}>{area.label}</button>
              ))}
            </div>
            <div className="lift-onboard__constraint-list">
              {Object.entries(constraintRules).map(([area, rule]) => (
                <div key={area} className="lift-onboard__constraint-row">
                  <span>{CONSTRAINT_AREAS.find((item) => item.id === area)?.label ?? area}</span>
                  <select value={rule} onChange={(e) => setConstraintRules((prev) => ({ ...prev, [area]: e.target.value as ConstraintRule }))}>
                    <option value="light">Keep light</option>
                    <option value="avoid">Avoid completely</option>
                    <option value="range">Avoid deep range</option>
                    <option value="overhead">Avoid overhead</option>
                    <option value="impact">Avoid impact</option>
                  </select>
                </div>
              ))}
            </div>
            <label className="lift-onboard__field">
              <span>Notes</span>
              <input value={constraintNote} onChange={(e) => setConstraintNote(e.target.value)} placeholder="Left shoulder, old knee issue, no running" />
            </label>
            <OnboardActions step={step} setStep={setStep} />
          </>
        )}

        {step === 5 && (
          <>
            <p className="lift-onboard__eyebrow">Step 5 of 6</p>
            <h1 className="lift-onboard__h1">What do you train?</h1>
            <p className="lift-onboard__sub">Lift is always included.</p>
            <div className="lift-onboard__sport-list">
              {SPORT_OPTIONS.map((opt) => {
                const isOn = opt.always || sports.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    className={['lift-onboard__sport-row', isOn ? 'lift-onboard__sport-row--on' : '', opt.always ? 'lift-onboard__sport-row--always' : ''].filter(Boolean).join(' ')}
                    onClick={() => toggleSport(opt.id)}
                    disabled={opt.always}
                    aria-pressed={isOn}
                  >
                    {opt.glyph}
                    <span className="lift-onboard__sport-name">{opt.name}</span>
                    <span className={`lift-onboard__sport-check${isOn ? ' lift-onboard__sport-check--on' : ''}`} aria-hidden="true" />
                  </button>
                );
              })}
            </div>
            <p className="lift-onboard__section-label">Coach tone</p>
            <div className="lift-onboard__chip-row">
              {COACHING_OPTIONS.map((opt) => (
                <button key={opt.id} type="button" className={`lift-chip ${coachingStyle === opt.id ? 'lift-chip--active' : ''}`} onClick={() => setCoachingStyle(opt.id)} aria-pressed={coachingStyle === opt.id}>{opt.label}</button>
              ))}
            </div>
            <p className="lift-onboard__section-label">Training age</p>
            <div className="lift-onboard__chip-row">
              {EXPERIENCE_OPTIONS.map((opt) => (
                <button key={opt.id} type="button" className={`lift-chip ${experience === opt.id ? 'lift-chip--active' : ''}`} onClick={() => setExperience(opt.id)} aria-pressed={experience === opt.id}>{opt.label}</button>
              ))}
            </div>
            <OnboardActions step={step} setStep={setStep} />
          </>
        )}

        {step === 6 && (
          <>
            <p className="lift-onboard__eyebrow">Step 6 of 6</p>
            <h1 className="lift-onboard__h1">Your first block is ready.</h1>
            <p className="lift-onboard__sub">Lift will adapt as you train, swap what hurts, and keep the coach memory with your progress.</p>
            <div className="lift-onboard__review">
              <ReviewLine label="Goal" value={goalDetail || GOAL_OPTIONS.find((opt) => opt.id === goal)?.name || goal} />
              <ReviewLine label="Schedule" value={`${days} days / ${sessionLength} min`} />
              <ReviewLine label="Equipment" value={EQUIPMENT_OPTIONS.find((opt) => opt.id === equipment)?.label ?? equipment} />
              <ReviewLine label="Weak focus" value={weakest.map((p) => MOVEMENT_PATTERN_LABELS[p]).join(', ') || 'Balanced'} />
              <ReviewLine label="Constraints" value={Object.keys(constraintRules).length ? `${Object.keys(constraintRules).length} rule(s)` : 'None'} />
              <ReviewLine label="Vault" value="Optional Shippie Vault backup in Settings" />
            </div>
            <button type="button" className="lift-onboard__cta" onClick={handleBuild} disabled={submitting}>
              {submitting ? 'Building your plan...' : 'Build my plan'}
            </button>
            <button type="button" className="lift-onboard__skip" onClick={() => setStep(1)}>Review answers</button>
          </>
        )}
      </div>
    </div>
  );
}

function OnboardActions({ step, setStep, onSkip }: { step: number; setStep: (step: number) => void; onSkip?: () => void }) {
  return (
    <>
      <button type="button" className="lift-onboard__cta" onClick={() => setStep(Math.min(6, step + 1))}>Next</button>
      {step > 1 ? (
        <button type="button" className="lift-onboard__skip" aria-label="Previous step" onClick={() => setStep(Math.max(1, step - 1))}>Back</button>
      ) : onSkip ? (
        <button type="button" className="lift-onboard__skip" onClick={onSkip}>Skip setup</button>
      ) : null}
    </>
  );
}

function PatternPicker({ label, selected, onToggle }: { label: string; selected: MovementPattern[]; onToggle: (pattern: MovementPattern) => void }) {
  return (
    <>
      <p className="lift-onboard__section-label">{label}</p>
      <div className="lift-onboard__chip-row">
        {MOVEMENT_PATTERNS.filter((pattern) => pattern !== 'conditioning').map((pattern) => (
          <button key={pattern} type="button" className={`lift-chip ${selected.includes(pattern) ? 'lift-chip--active' : ''}`} onClick={() => onToggle(pattern)} aria-pressed={selected.includes(pattern)}>
            {MOVEMENT_PATTERN_LABELS[pattern]}
          </button>
        ))}
      </div>
    </>
  );
}

function ReviewLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="lift-onboard__review-line">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
