/**
 * DaySplitPanel — non-destructive "what + why" view for a selected plan day.
 *
 * Reads the active program's session rotation + readiness from lift-state and
 * runs the deterministic buildDaySplit() to show the session name, the movement
 * patterns / focus it targets (with offline line-art), and the coach's rationale
 * for why it sits on that day. Viewing only — never starts a session.
 */
import { useMemo } from 'react';
import { useLift } from '../state/lift-state.tsx';
import { buildDaySplit } from '../lib/split-rationale.ts';
import { ExerciseDemo } from './ExerciseDemo.tsx';

const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function todayMonIndex(): number {
  const js = new Date().getDay();
  return js === 0 ? 6 : js - 1;
}

export function DaySplitPanel({ dayIndex }: { dayIndex: number }) {
  const lift = useLift();
  const todayIndex = todayMonIndex();

  const split = useMemo(
    () => buildDaySplit({
      dayIndex,
      todayIndex,
      sessions: lift.activePlanSessions,
      readiness: { band: lift.readiness.band, honest: lift.readiness.honest },
    }),
    [dayIndex, todayIndex, lift.activePlanSessions, lift.readiness.band, lift.readiness.honest],
  );

  return (
    <div className={`lift-day-split ${split.isRest ? 'lift-day-split--rest' : ''}`}>
      <div className="lift-day-split__head">
        <span className="lift-day-split__eyebrow">
          {DAY_LABELS[dayIndex] ?? '—'}{split.isToday ? ' · TODAY' : ''}
        </span>
        <span className="lift-day-split__focus">{split.focusLabel}</span>
      </div>
      <div className="lift-day-split__title">{split.title}</div>

      {!split.isRest && split.patterns.length > 0 ? (
        <div className="lift-day-split__patterns" aria-label="Movement patterns this day trains">
          {split.patterns.map((pattern) => (
            <ExerciseDemo key={pattern} pattern={pattern} size={34} className="lift-day-split__demo" />
          ))}
        </div>
      ) : null}

      {!split.isRest ? (
        <p className="lift-day-split__summary">{split.patternSummary}</p>
      ) : null}

      <p className="lift-day-split__why">{split.rationale}</p>
    </div>
  );
}
