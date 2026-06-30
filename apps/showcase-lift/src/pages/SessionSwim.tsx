/**
 * SessionSwim — dc screen 04 "Swim session" exact match.
 *
 * Crumb ("Swim · Easy 2,000 m") + LIVE badge (blue);
 * progress ring (current / target metres + %);
 * stats (TIME / pace per 100m in swim-blue / LAPS);
 * coach cue (blue border);
 * "Add 200m" (adds a 200m segment, advances the ring) + blue "Finish swim".
 *
 * Functional model: segments → metrics. Same db surface as SessionRun.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLift } from '../state/lift-state.tsx';
import { BackChevron } from '../components/icons.tsx';
import {
  completeWorkout,
  insertSessionMetrics,
  insertSessionSegment,
} from '../db/queries.ts';
import { emitWorkoutCompleted } from '../lib/intent-bus.ts';
import { newId } from '../utils/ids.ts';
import type { CardioSessionResult } from '../state/lift-state.tsx';

interface Props {
  onBack: () => void;
  onFinished: (result: CardioSessionResult) => void;
  /** Target distance in metres (default 2000 from dc). */
  targetDistanceM?: number;
}

const DEFAULT_TARGET_M = 2000;
const SET_DISTANCE_M = 200; // standard log increment

/** Format seconds as m:ss */
function fmtTime(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** Pace in seconds per 100m → "m:ss" */
function fmtPace100(secsPerKm: number): string {
  if (!isFinite(secsPerKm) || secsPerKm <= 0) return '--:--';
  const secsP100 = secsPerKm / 10;
  const m = Math.floor(secsP100 / 60);
  const s = Math.round(secsP100 % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function SessionSwimPage({ onBack, onFinished, targetDistanceM = DEFAULT_TARGET_M }: Props) {
  const lift = useLift();
  const workout = lift.openWorkout;

  const [started, setStarted] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!started) return undefined;
    const id = window.setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(id);
  }, [started]);

  const [totalDistanceM, setTotalDistanceM] = useState(0);
  const [laps, setLaps] = useState(0);

  const distancePct = Math.min(100, Math.round((totalDistanceM / targetDistanceM) * 100));
  const paceSecsPerKm = totalDistanceM > 0 ? (elapsed / totalDistanceM) * 1000 : 0;

  // Progress ring math (dc: r=86, circumference=2π×86≈540.4)
  const r = 86;
  const circ = 2 * Math.PI * r;
  const filled = (distancePct / 100) * circ;

  const handleLogSet = useCallback(async () => {
    if (!workout) return;
    const segIndex = laps;
    // Assume each set takes the same proportion of elapsed time
    const estDurS = laps > 0 ? Math.round(elapsed / laps) : elapsed;
    await insertSessionSegment(lift.db, {
      id: newId('seg'),
      workout_id: workout.id,
      segment_index: segIndex,
      kind: 'lap',
      distance_m: SET_DISTANCE_M,
      duration_s: estDurS,
      pace_s: estDurS > 0 ? Math.round((estDurS / SET_DISTANCE_M) * 1000) : null,
      zone: 2,
      note: null,
    });
    setTotalDistanceM((d) => d + SET_DISTANCE_M);
    setLaps((l) => l + 1);
  }, [workout, laps, elapsed, lift.db]);

  const handleFinish = useCallback(async () => {
    if (!workout || !started) return;
    const durationMinutes = Math.max(1, Math.round(elapsed / 60));
    const avgPaceS = totalDistanceM > 0 ? Math.round((elapsed / totalDistanceM) * 1000) : 0;

    await insertSessionMetrics(lift.db, {
      id: newId('sm'),
      workout_id: workout.id,
      distance_m: totalDistanceM,
      duration_s: elapsed,
      avg_pace_s: avgPaceS || null,
      avg_hr: null,
      rpe: null,
      load: durationMinutes * 2, // Zone 2 factor
      zones_json: JSON.stringify({ 2: elapsed }),
    });

    await completeWorkout(lift.db, workout.id);
    emitWorkoutCompleted({
      exerciseCount: 0,
      setCount: laps,
      totalTonnage: 0,
      durationMinutes,
      startedAt: workout.started_at,
      completedAt: new Date().toISOString(),
    });
    await lift.refresh();

    onFinished({
      modality: 'swim',
      distanceM: totalDistanceM,
      durationS: elapsed,
      avgPaceSecsPerKm: avgPaceS,
      laps,
    });
  }, [workout, started, elapsed, totalDistanceM, laps, lift, onFinished]);

  // Swim tip based on progress
  const coachCue = !started
    ? "Start when you're in the water. First job is simple: settle the stroke, then add each 200m when it is done."
    : laps === 0
    ? "Take it easy for the first 400m — let your stroke settle in before you find your rhythm."
    : laps < 5
      ? `Good stroke rate — ${laps} set${laps > 1 ? 's' : ''} down, ${Math.max(0, Math.round((targetDistanceM - totalDistanceM) / SET_DISTANCE_M))} to go. Hold that easy effort.`
      : "Good stroke rate — flip turns saving you ~3 s each. Keep that going through the back half.";

  return (
    <div style={{
      flex: 1,
      display: 'flex',
      flexDirection: 'column',
      overflowY: 'auto',
    }}>

      {/* Back + crumb + LIVE */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '14px 22px 0',
        flexShrink: 0,
      }}>
        <button
          type="button"
          onClick={onBack}
          style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', display: 'flex', alignItems: 'center' }}
          aria-label="Back"
        >
          <BackChevron size={9} color="var(--lift-text-muted)" />
        </button>
        <span style={{ font: '500 13px/1 var(--lift-sans)', color: 'var(--lift-text-soft)' }}>Swim</span>
        <span style={{ font: '400 13px/1 var(--lift-sans)', color: 'var(--lift-line-soft)' }}>·</span>
        <span style={{ font: '400 13px/1 var(--lift-sans)', color: 'var(--lift-text-muted)' }}>Easy {(targetDistanceM / 1000).toLocaleString()} km</span>
        <div style={{ marginLeft: 'auto', background: 'var(--lift-surface-inset)', border: '1px solid var(--lift-swim)', borderRadius: 6, padding: '3px 8px' }}>
          <span style={{ font: '500 10px/1 var(--lift-sans)', color: 'var(--lift-swim)', textTransform: 'uppercase', letterSpacing: '.1em' }}>{started ? 'LIVE' : 'READY'}</span>
        </div>
      </div>

      {/* Progress ring */}
      <div style={{ display: 'flex', justifyContent: 'center', margin: '20px 0 0', flexShrink: 0 }}>
        <div style={{ position: 'relative', width: 200, height: 200 }}>
          <svg width="200" height="200" viewBox="0 0 200 200" style={{ position: 'absolute', top: 0, left: 0 }} aria-hidden="true">
            {/* Track */}
            <circle cx="100" cy="100" r={r} fill="none" stroke="#1a2d3d" strokeWidth="12" transform="rotate(-90 100 100)" />
            {/* Filled arc */}
            <circle
              cx="100" cy="100" r={r}
              fill="none"
              stroke="var(--lift-swim)"
              strokeWidth="12"
              strokeDasharray={`${filled.toFixed(1)} ${(circ - filled).toFixed(1)}`}
              strokeLinecap="round"
              transform="rotate(-90 100 100)"
            />
          </svg>
          <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2 }}>
            <span style={{ font: '700 36px/1 var(--lift-mono)', color: 'var(--lift-text)' }}>
              {totalDistanceM.toLocaleString()}
            </span>
            <span style={{ font: '400 12px/1 var(--lift-mono)', color: 'var(--lift-text-muted)' }}>
              of {targetDistanceM.toLocaleString()} m
            </span>
            <span style={{ font: '500 11px/1 var(--lift-sans)', color: 'var(--lift-swim)', marginTop: 4 }}>
              {distancePct}%
            </span>
          </div>
        </div>
      </div>

      {/* Stats */}
      <div style={{
        margin: '18px 20px 0',
        background: 'var(--lift-surface)',
        borderRadius: 14,
        padding: 16,
        display: 'flex',
        gap: 0,
        flexShrink: 0,
      }}>
        <div style={{ flex: 1, textAlign: 'center' }}>
          <div style={{ font: '700 20px/1 var(--lift-mono)', color: 'var(--lift-text)' }}>
            {fmtTime(elapsed)}
          </div>
          <div style={{ font: '400 10px/1 var(--lift-sans)', color: 'var(--lift-text-muted)', textTransform: 'uppercase', letterSpacing: '.12em', marginTop: 5 }}>time</div>
        </div>
        <div style={{ width: 1, background: 'var(--lift-border)' }} />
        <div style={{ flex: 1, textAlign: 'center' }}>
          <div style={{ font: '700 20px/1 var(--lift-mono)', color: 'var(--lift-swim)' }}>
            {fmtPace100(paceSecsPerKm)}
          </div>
          <div style={{ font: '400 10px/1 var(--lift-sans)', color: 'var(--lift-text-muted)', textTransform: 'uppercase', letterSpacing: '.12em', marginTop: 5 }}>/100m</div>
        </div>
        <div style={{ width: 1, background: 'var(--lift-border)' }} />
        <div style={{ flex: 1, textAlign: 'center' }}>
          <div style={{ font: '700 20px/1 var(--lift-mono)', color: 'var(--lift-text)' }}>{laps}</div>
          <div style={{ font: '400 10px/1 var(--lift-sans)', color: 'var(--lift-text-muted)', textTransform: 'uppercase', letterSpacing: '.12em', marginTop: 5 }}>laps</div>
        </div>
      </div>

      {/* Coach cue */}
      <div style={{
        margin: '18px 20px 0',
        borderLeft: '2.5px solid var(--lift-swim)',
        background: 'var(--lift-surface)',
        borderRadius: '0 13px 13px 0',
        padding: '13px 14px 13px 16px',
        flexShrink: 0,
      }}>
        <p style={{ font: '400 13px/1.55 var(--lift-sans)', color: 'var(--lift-text-soft)', margin: 0 }}>
          {coachCue}
        </p>
      </div>

      {/* Buttons */}
      <div style={{ margin: '16px 20px 0', display: 'flex', gap: 10, flexShrink: 0 }}>
        <button
          type="button"
          onClick={() => started ? void handleLogSet() : setStarted(true)}
          style={{
            flex: 1,
            height: 50,
            background: started ? 'var(--lift-surface)' : 'var(--lift-swim)',
            border: started ? '1px solid var(--lift-line-soft)' : 'none',
            borderRadius: 13,
            font: started ? '500 13px/1 var(--lift-sans)' : '600 13px/1 var(--lift-sans)',
            color: started ? 'var(--lift-text-soft)' : '#0d1e2a',
            cursor: 'pointer',
            WebkitTapHighlightColor: 'transparent',
          }}
        >
          {started ? `Add ${SET_DISTANCE_M}m` : 'Start swim'}
        </button>
        <button
          type="button"
          onClick={() => void handleFinish()}
          disabled={!started}
          style={{
            flex: 1,
            height: 50,
            background: 'var(--lift-swim)',
            border: 'none',
            borderRadius: 13,
            font: '600 13px/1 var(--lift-sans)',
            color: '#0d1e2a',
            cursor: started ? 'pointer' : 'default',
            opacity: started ? 1 : 0.45,
            WebkitTapHighlightColor: 'transparent',
          }}
        >
          Finish swim
        </button>
      </div>

      {/* Bottom padding */}
      <div style={{ height: 32, flexShrink: 0 }} />

    </div>
  );
}
