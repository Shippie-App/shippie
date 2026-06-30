/**
 * SportChooser — dc screen 08 "Sport chooser" exact match.
 *
 * Back chevron + serif "What are you doing?"; 2×3 tile grid
 * (Lift/Run/Swim/Ride/Mobility/More); today's planned sport outlined accent;
 * coach note row (left accent border).
 *
 * Picking a sport starts the clearest coach-led session for that modality.
 * Strength uses a real template so users never land in an empty set logger.
 * "More" is a no-op placeholder.
 */
import { useLift } from '../state/lift-state.tsx';
import { BackChevron } from '../components/icons.tsx';
import { startBlankWorkout, startWorkoutFromTemplate } from '../db/queries.ts';
import { emitWorkoutStarted } from '../lib/intent-bus.ts';
import type { Modality } from '../engine/types.ts';

interface Props {
  onBack: () => void;
  /** Called after a workout is started; the modality tells App which logger to show. */
  onStarted: (modality: Modality) => void;
}

interface SportTile {
  modality: Modality | 'more';
  label: string;
  sub: string;
}

const SPORTS: SportTile[] = [
  { modality: 'lift',     label: 'Strength',  sub: 'guided sets' },
  { modality: 'run',      label: 'Run',       sub: 'easy aerobic' },
  { modality: 'swim',     label: 'Swim',      sub: 'steady laps' },
  { modality: 'ride',     label: 'Ride',      sub: 'steady cadence' },
  { modality: 'mobility', label: 'Mobility',  sub: 'recovery work' },
  { modality: 'more',     label: 'More',      sub: 'coming soon' },
];

function SportIcon({ modality, color }: { modality: SportTile['modality']; color: string }) {
  if (modality === 'lift') {
    // Barbell — dc exact (28×17 viewBox)
    return (
      <svg width="28" height="17" viewBox="0 0 28 17" fill={color} aria-hidden="true">
        <rect x="9"    y="7.75" width="10"  height="1.5"  rx=".75"/>
        <rect x="4.5"  y="4.5"  width="4.5" height="8"    rx="2.25"/>
        <rect x="19"   y="4.5"  width="4.5" height="8"    rx="2.25"/>
        <rect x="0"    y="6"    width="4.5" height="5"    rx="1.5"/>
        <rect x="23.5" y="6"    width="4.5" height="5"    rx="1.5"/>
      </svg>
    );
  }
  if (modality === 'run') {
    // Running figure — dc exact (22×22 viewBox)
    return (
      <svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke={color}
           strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
        <path d="M14 3a2 2 0 1 0 4 0 2 2 0 0 0-4 0"/>
        <path d="M10 7l2 4-4 9" strokeLinejoin="round"/>
        <path d="M12 11l4-2.5 3.5 2.5" strokeLinejoin="round"/>
      </svg>
    );
  }
  if (modality === 'swim') {
    // Wave — dc exact (26×16 viewBox)
    return (
      <svg width="26" height="16" viewBox="0 0 26 16" fill="none" stroke={color}
           strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
        <path d="M1 11c2-4 3.5-6.5 5-6.5s3 5 5 5 3-5 5-5 3 2.5 4.5 6"/>
      </svg>
    );
  }
  if (modality === 'ride') {
    // Bicycle — dc exact (24×20 viewBox)
    return (
      <svg width="24" height="20" viewBox="0 0 24 20" fill="none" stroke={color}
           strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="5"  cy="14" r="5"/>
        <circle cx="19" cy="14" r="5"/>
        <path d="M5 14l4-8h5l4 8"/>
        <path d="M12 6V4"/>
      </svg>
    );
  }
  if (modality === 'mobility') {
    // Leaf — dc exact (20×22 viewBox, fill)
    return (
      <svg width="20" height="22" viewBox="0 0 20 22" fill={color} aria-hidden="true">
        <path d="M10 1C7 1 4.5 3.5 4.5 7c0 3 2 5.5 5.5 9.5C13.5 12.5 15.5 10 15.5 7 15.5 3.5 13 1 10 1z" opacity=".7"/>
        <path d="M10 1v20" stroke={color} strokeWidth="1.5" fill="none" strokeLinecap="round"/>
      </svg>
    );
  }
  // more — three dots
  return (
    <svg width="22" height="6" viewBox="0 0 22 6" fill={color} aria-hidden="true">
      <circle cx="3"  cy="3" r="3"/>
      <circle cx="11" cy="3" r="3"/>
      <circle cx="19" cy="3" r="3"/>
    </svg>
  );
}

function modalityColor(modality: SportTile['modality']): string {
  switch (modality) {
    case 'lift':     return 'var(--lift-accent)';
    case 'run':      return 'var(--lift-run)';
    case 'swim':     return 'var(--lift-swim)';
    case 'ride':     return 'var(--lift-ride)';
    case 'mobility': return 'var(--lift-mobility)';
    default:         return 'var(--lift-text-muted)';
  }
}

export function SportChooserPage({ onBack, onStarted }: Props) {
  const lift = useLift();
  const plannedModality = lift.todaysPrescription?.modality ?? null;

  async function handlePick(modality: SportTile['modality']) {
    if (modality === 'more') return; // placeholder

    if (modality === 'lift') {
      const template = lift.todaysPrescription?.templateId
        ? lift.templates.find((candidate) => candidate.id === lift.todaysPrescription?.templateId)
        : lift.templates[0];
      if (!template) return;
      const { workout, steps } = await startWorkoutFromTemplate(lift.db, template.id);
      emitWorkoutStarted({
        workoutId: workout.id,
        source: 'template',
        templateId: template.id,
        exerciseCount: steps.length,
        startedAt: new Date().toISOString(),
      });
      await lift.refresh();
      onStarted('lift');
      return;
    }

    const w = await startBlankWorkout(lift.db, modality as Modality);
    emitWorkoutStarted({
      workoutId: w.id,
      source: 'manual',
      templateId: null,
      exerciseCount: 0,
      startedAt: new Date().toISOString(),
    });
    await lift.refresh();
    onStarted(modality as Modality);
  }

  return (
    <div style={{
      flex: 1,
      display: 'flex',
      flexDirection: 'column',
      padding: '24px 20px 0',
      overflowY: 'auto',
    }}>

      {/* Back + title */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 22 }}>
        <button
          type="button"
          onClick={onBack}
          style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', display: 'flex', alignItems: 'center' }}
          aria-label="Back"
        >
          <BackChevron size={9} color="var(--lift-text-muted)" />
        </button>
        <div style={{ font: '600 20px/1 var(--lift-serif)', color: 'var(--lift-text)' }}>
          What should we do today?
        </div>
      </div>

      {/* 2×3 grid */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: '1fr 1fr 1fr',
        gap: 10,
        marginBottom: 20,
      }}>
        {SPORTS.map((sport) => {
          const isToday = sport.modality !== 'more' && sport.modality === plannedModality;
          const color = modalityColor(sport.modality);

          return (
            <button
              key={sport.modality}
              type="button"
              onClick={() => void handlePick(sport.modality)}
              style={{
                background: isToday ? 'var(--lift-line-active)' : 'var(--lift-surface)',
                border: isToday
                  ? '1.5px solid var(--lift-accent)'
                  : '1px solid var(--lift-border)',
                borderRadius: 18,
                padding: '20px 0 16px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 10,
                cursor: sport.modality === 'more' ? 'default' : 'pointer',
                WebkitTapHighlightColor: 'transparent',
              }}
            >
              <SportIcon modality={sport.modality} color={color} />
              <div>
                <div style={{
                  font: '600 13px/1 var(--lift-sans)',
                  color: sport.modality === 'more' ? 'var(--lift-text-muted)' : 'var(--lift-text)',
                  textAlign: 'center',
                }}>
                  {sport.label}
                </div>
                <div style={{
                  font: '400 10px/1 var(--lift-sans)',
                  color: isToday ? 'var(--lift-accent)' : 'var(--lift-text-muted)',
                  textAlign: 'center',
                  marginTop: 3,
                  opacity: sport.modality === 'more' ? 0.6 : 1,
                }}>
                  {isToday ? "today's plan" : sport.sub}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Coach note */}
      {lift.todaysPrescription ? (
        <div style={{
          borderLeft: '2.5px solid var(--lift-accent)',
          background: 'var(--lift-surface)',
          borderRadius: '0 12px 12px 0',
          padding: '11px 14px',
        }}>
          <p style={{
            font: '400 12.5px/1.5 var(--lift-sans)',
            color: 'var(--lift-text-soft)',
            margin: 0,
          }}>
            Your plan says {lift.todaysPrescription.title} today. Pick it if you want me to guide the session.
          </p>
        </div>
      ) : (
        <div style={{
          borderLeft: '2.5px solid var(--lift-border)',
          background: 'var(--lift-surface)',
          borderRadius: '0 12px 12px 0',
          padding: '11px 14px',
        }}>
          <p style={{
            font: '400 12.5px/1.5 var(--lift-sans)',
            color: 'var(--lift-text-soft)',
            margin: 0,
          }}>
            Pick one and I'll keep the session simple: start, follow the cue, finish.
          </p>
        </div>
      )}

    </div>
  );
}
