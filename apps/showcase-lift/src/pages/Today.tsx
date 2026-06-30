/**
 * Today home — Phase 3a redesign.
 *
 * Matches dc screen 01 exactly: date eyebrow + serif greeting, readiness ring,
 * coach brief card, 7-day week strip, orange CTA. When a lift session is
 * already open the CTA becomes "Continue session →" and routes to SessionLift.
 *
 * P5 update: Coach brief uses dailyBatch.morningBrief (from buildMorningBrief)
 * with optional AI rephrase when aiCoaching is on and source !== 'unavailable'.
 */
import { useMemo, useState } from 'react';
import { useLift } from '../state/lift-state.tsx';
import {
  startWorkoutFromTemplate,
} from '../db/queries.ts';
import { emitWorkoutStarted } from '../lib/intent-bus.ts';
import type { WeekDay } from '../state/lift-state.tsx';
import { DaySplitPanel } from '../components/DaySplitPanel.tsx';
import { CoachHero } from '../components/CoachHero.tsx';
import { buildCoachHero } from '../lib/coach-hero.ts';

// ─── Date helpers ───────────────────────────────────────────────────────────

const WEEKDAY_NAMES = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
const MONTH_NAMES = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

function buildDateEyebrow(): string {
  const now = new Date();
  const jsDay = now.getDay(); // 0=Sun
  const monIdx = jsDay === 0 ? 6 : jsDay - 1;
  const dayLabel = WEEKDAY_NAMES[monIdx] ?? '';
  const dom = now.getDate();
  const mon = MONTH_NAMES[now.getMonth()] ?? '';
  return `${dayLabel} · ${dom} ${mon}`;
}

// ─── Week strip day cell ──────────────────────────────────────────────────────

function WeekDayCell({ day, isSelected, onSelect }: { day: WeekDay; isSelected: boolean; onSelect: () => void }) {
  const COLOR: Record<string, string> = {
    lift: 'var(--lift-accent)',
    run: 'var(--lift-run)',
    swim: 'var(--lift-swim)',
    mobility: 'var(--lift-mobility)',
    ride: 'var(--lift-ride)',
    walk: 'var(--lift-run)',
    rest: 'var(--lift-border)',
  };
  const glyphColor = COLOR[day.modality] ?? 'var(--lift-accent)';

  // Today cell: accent background + outlined border. Selected (non-today): soft ring.
  const tileStyle: React.CSSProperties = day.isToday
    ? {
        width: 33, height: 33, borderRadius: 9,
        background: 'var(--lift-line-active)',
        border: '1.5px solid var(--lift-accent)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }
    : {
        width: 33, height: 33, borderRadius: 9,
        background: 'var(--lift-surface-2)',
        border: isSelected ? '1.5px solid var(--lift-line-soft)' : '1.5px solid transparent',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        opacity: isSelected ? 1 : day.isDone ? 0.55 : day.isFuture ? 0.3 : 0.55,
      };

  return (
    <button
      type="button"
      className="lift-week-day-btn"
      aria-pressed={isSelected}
      aria-label={`View ${day.letter} — ${day.modality === 'rest' ? 'rest day' : day.modality}`}
      onClick={onSelect}
      style={{
        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5,
        background: 'none', border: 'none', padding: '2px 0', cursor: 'pointer',
        WebkitTapHighlightColor: 'transparent',
      }}
    >
      <span style={{
        font: `${day.isToday ? '700' : '500'} 10px/1 var(--lift-sans)`,
        color: day.isToday ? 'var(--lift-text)' : 'var(--lift-text-muted)',
      }}>
        {day.letter}
      </span>
      <div style={tileStyle}>
        {day.modality === 'rest'
          ? <div style={{ width: 10, height: 2, background: 'var(--lift-line-soft)', borderRadius: 1 }} />
          : day.modality === 'lift'
            ? <svg width="20" height="11" viewBox="0 0 20 11" fill={glyphColor} aria-hidden="true">
                <rect x="5.5" y="4.75" width="9" height="1.5" rx=".75"/>
                <rect x="2" y="2.5" width="3.5" height="6" rx="1.75"/>
                <rect x="14.5" y="2.5" width="3.5" height="6" rx="1.75"/>
                <rect x="0" y="3.75" width="2" height="3.5" rx="1"/>
                <rect x="18" y="3.75" width="2" height="3.5" rx="1"/>
              </svg>
            : day.modality === 'run' || day.modality === 'walk'
              ? <svg width="16" height="10" viewBox="0 0 16 10" fill="none" stroke={glyphColor} strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
                  <path d="M1 7c1.2-2.5 2.2-4 3-4s2 4 3 4 2-4 3-4 1.8 2 2.5 3"/>
                </svg>
              : day.modality === 'swim'
                ? <svg width="16" height="10" viewBox="0 0 16 10" fill="none" stroke={glyphColor} strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
                    <path d="M1 7c1.2-2.5 2.2-4 3-4s2 4 3 4 2-4 3-4 1.8 2 2.5 3"/>
                  </svg>
                : <svg width="13" height="14" viewBox="0 0 13 14" fill={glyphColor} aria-hidden="true">
                    <path d="M6.5 1C4 1 2 3 2 5.5c0 2.5 2 4.5 4.5 7C9 10 11 8 11 5.5 11 3 9 1 6.5 1z"/>
                  </svg>
        }
      </div>
      <div
        className={`lift-week-completion-dot${day.isDone && day.isToday ? ' is-fresh' : ''}`}
        style={{ background: day.isDone ? 'var(--lift-good)' : 'transparent' }}
        aria-hidden="true"
      />
    </button>
  );
}

// ─── Today page ──────────────────────────────────────────────────────────────

interface TodayPageProps {
  /** Called when the user taps "Log another activity" to open the sport chooser. */
  onOpenSportChooser?: () => void;
}

export function TodayPage({ onOpenSportChooser }: TodayPageProps = {}) {
  const lift = useLift();

  const dateEyebrow = useMemo(buildDateEyebrow, []);

  // Today's Mon-based index, and the day the user is previewing in the strip.
  const todayIndex = useMemo(() => {
    const js = new Date().getDay();
    return js === 0 ? 6 : js - 1;
  }, []);
  const [selectedDay, setSelectedDay] = useState(todayIndex);

  // Derive user's name from profile or use a friendly fallback
  const userName = lift.profile?.name ?? 'Athlete';

  async function handleStart() {
    if (lift.isLiftSessionActive) {
      // Already running — this is "Continue session". Un-minimize so App.tsx
      // re-renders the in-session screen.
      lift.setSessionMinimized(false);
      lift.setMainTab('today');
      return;
    }

    if (lift.todaySessionCompleted) {
      lift.setMainTab('train');
      return;
    }

    const presc = lift.todaysPrescription;
    if (presc?.templateId) {
      const { workout, steps } = await startWorkoutFromTemplate(lift.db, presc.templateId);
      emitWorkoutStarted({
        workoutId: workout.id,
        source: 'template',
        templateId: presc.templateId,
        exerciseCount: steps.length,
        startedAt: new Date().toISOString(),
      });
    } else {
      onOpenSportChooser?.();
      return;
    }
    await lift.refresh();
  }

  // Session prescription display
  const presc = lift.todaysPrescription;
  const sessionLengthMinutes = presc?.targetDurationS
    ? Math.max(1, Math.round(presc.targetDurationS / 60))
    : lift.profile?.sessionLengthMinutes ?? 45;

  // Build coach hero view-model from already-computed deterministic signals
  const heroVM = useMemo(() => buildCoachHero({
    readiness: lift.readiness,
    adaptation: lift.adaptation,
    prescription: presc,
    isSessionActive: lift.isLiftSessionActive || lift.isCardioSessionActive,
    sessionMinimized: lift.sessionMinimized,
    todaySessionCompleted: lift.todaySessionCompleted,
    sessionLengthMinutes,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [lift.readiness, lift.adaptation, presc, lift.isLiftSessionActive, lift.isCardioSessionActive, lift.sessionMinimized, lift.todaySessionCompleted, sessionLengthMinutes]);

  return (
    <div className="lift-today-page" style={{
      display: 'flex',
      flexDirection: 'column',
      gap: 16,
      paddingTop: 8,
    }}>

      {/* ── Greeting row ── */}
      <div style={{ paddingTop: 4 }}>
        <div style={{
          font: '500 10px/1 var(--lift-sans)',
          color: 'var(--lift-text-muted)',
          textTransform: 'uppercase',
          letterSpacing: '.16em',
          marginBottom: 9,
        }}>
          {dateEyebrow}
        </div>
        <div style={{ font: '400 21px/1.25 var(--lift-serif)', color: 'var(--lift-text)' }}>
          Good morning, <strong style={{ fontWeight: 600 }}>{userName}.</strong>
        </div>
      </div>

      {/* ── Coach-led hero (absorbs readiness indicator + adaptation inline + prescription + CTA) ── */}
      <CoachHero
        vm={heroVM}
        aiEnabled={lift.aiCoaching}
        onAction={handleStart}
        onAcceptAdaptation={() => void lift.acceptAdaptation()}
        onKeepOriginalAdaptation={() => lift.revertAdaptation()}
      />

      {/* Sport chooser affordance */}
      {onOpenSportChooser && !lift.isLiftSessionActive && !lift.isCardioSessionActive ? (
        <button
          type="button"
          onClick={onOpenSportChooser}
          style={{
            background: 'none',
            border: 'none',
            padding: '4px 0',
            cursor: 'pointer',
            font: '400 12px/1 var(--lift-sans)',
            color: 'var(--lift-text-muted)',
            textAlign: 'center',
            width: '100%',
            WebkitTapHighlightColor: 'transparent',
          }}
        >
          Choose something different →
        </button>
      ) : null}

      {/* ── Week strip (secondary context zone) ── */}
      <div style={{
        background: 'var(--lift-surface)',
        borderRadius: 14,
        padding: '12px 14px',
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          {lift.weekDays.map((day) => (
            <WeekDayCell
              key={day.dayIndex}
              day={day}
              isSelected={day.dayIndex === selectedDay}
              onSelect={() => setSelectedDay(day.dayIndex)}
            />
          ))}
        </div>
      </div>

      {/* ── Selected-day split: what it trains + why it's placed here ── */}
      <DaySplitPanel dayIndex={selectedDay} />

      {lift.dailyBatch ? (
        <section className="lift-week-recap-card" aria-label="This week">
          <span className="lift-week-recap-card__label">This week</span>
          <p className="lift-week-recap-card__text">{lift.dailyBatch.nightlyRecap}</p>
          <div className="lift-week-recap-card__stats">
            <span>{Math.round(lift.dailyBatch.footer.kgMoved).toLocaleString()} kg moved</span>
            <span>{lift.dailyBatch.footer.kmCardio.toFixed(1)} km cardio</span>
          </div>
        </section>
      ) : null}

    </div>
  );
}
