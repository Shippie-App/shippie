/**
 * SessionRun — dc screen 03 "Run session" exact match.
 *
 * Crumb ("Endurance · Zone 2 · easy") + LIVE badge (outlined gold);
 * serif title ("Zone 2 run"); HUGE mono distance ("4.81" + "km");
 * stats card (TIME / pace per km in run-gold / BPM);
 * intensity zone bar (Z1–Z5, active zone highlighted swim-blue per dc);
 * coach cue (left run-gold border); gold "Finish run" button.
 *
 * Functional model: live elapsed timer from session start;
 * "+ Log split" affordance adds a session_segment (distance/time) which
 * accumulates into the big distance + recomputes pace.
 * On Finish: writes session_metrics, completeWorkout, → SessionComplete.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLift } from '../state/lift-state.tsx';
import { BackChevron } from '../components/icons.tsx';
import {
  completeWorkout,
  insertSessionMetrics,
  insertSessionSegment,
  listSessionSegments,
} from '../db/queries.ts';
import { emitWorkoutCompleted } from '../lib/intent-bus.ts';
import { newId } from '../utils/ids.ts';
import type { CardioSessionResult } from '../state/lift-state.tsx';

interface Props {
  onBack: () => void;
  onFinished: (result: CardioSessionResult) => void;
}

/** Format seconds as m:ss */
function fmtTime(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** Pace in seconds per km → "m:ss" string */
function fmtPace(secsPerKm: number): string {
  if (!isFinite(secsPerKm) || secsPerKm <= 0) return '--:--';
  const m = Math.floor(secsPerKm / 60);
  const s = Math.round(secsPerKm % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** Active zone (1–5) from elapsed time — simulated for showcase */
function estimatedZone(elapsedS: number): 1 | 2 | 3 | 4 | 5 {
  // Start in Z1, climb to Z2 after 3 min, may drift to Z3 after 20 min
  if (elapsedS < 180) return 1;
  if (elapsedS < 1200) return 2;
  return 3;
}

const ZONE_LABELS: Record<number, string> = {
  1: 'Recovery', 2: 'Aerobic', 3: 'Tempo', 4: 'Threshold', 5: 'Max',
};

export function SessionRunPage({ onBack, onFinished }: Props) {
  const lift = useLift();
  const workout = lift.openWorkout;

  // Elapsed timer
  const [started, setStarted] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!started) return undefined;
    const id = window.setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(id);
  }, [started]);

  // Accumulated segments → distance in metres
  const [totalDistanceM, setTotalDistanceM] = useState(0);
  const [segmentCount, setSegmentCount] = useState(0);
  const splitDialogRef = useRef<HTMLDialogElement>(null);
  const [splitKm, setSplitKm] = useState('1.0');
  const [splitMinutes, setSplitMinutes] = useState('6');
  const [splitSeconds, setSplitSeconds] = useState('00');

  // Pace = elapsed / distance in km
  const distanceKm = totalDistanceM / 1000;
  const paceSecsPerKm = distanceKm > 0 ? elapsed / distanceKm : 0;
  const activeZone = estimatedZone(elapsed);

  const handleLogSplit = useCallback(async () => {
    if (!workout) return;
    const splitDistM = Math.round(parseFloat(splitKm) * 1000) || 1000;
    const splitDurS = parseInt(splitMinutes) * 60 + parseInt(splitSeconds);

    await insertSessionSegment(lift.db, {
      id: newId('seg'),
      workout_id: workout.id,
      segment_index: segmentCount,
      kind: 'interval',
      distance_m: splitDistM,
      duration_s: splitDurS,
      pace_s: splitDistM > 0 ? Math.round((splitDurS / splitDistM) * 1000) : null,
      zone: activeZone,
      note: null,
    });

    setTotalDistanceM((d) => d + splitDistM);
    setSegmentCount((c) => c + 1);
    splitDialogRef.current?.close();
  }, [workout, splitKm, splitMinutes, splitSeconds, segmentCount, activeZone, lift.db]);

  const handleFinish = useCallback(async () => {
    if (!workout || !started) return;
    const durationMinutes = Math.max(1, Math.round(elapsed / 60));
    const distKm = totalDistanceM / 1000;
    const avgPaceS = distKm > 0 ? Math.round(elapsed / distKm) : 0;

    await insertSessionMetrics(lift.db, {
      id: newId('sm'),
      workout_id: workout.id,
      distance_m: totalDistanceM,
      duration_s: elapsed,
      avg_pace_s: avgPaceS || null,
      avg_hr: null,
      rpe: null,
      load: durationMinutes * activeZone,
      zones_json: JSON.stringify({ [activeZone]: elapsed }),
    });

    await completeWorkout(lift.db, workout.id);
    emitWorkoutCompleted({
      exerciseCount: 0,
      setCount: segmentCount,
      totalTonnage: 0,
      durationMinutes,
      startedAt: workout.started_at,
      completedAt: new Date().toISOString(),
    });
    await lift.refresh();

    onFinished({
      modality: 'run',
      distanceM: totalDistanceM,
      durationS: elapsed,
      avgPaceSecsPerKm: avgPaceS,
      laps: segmentCount,
    });
  }, [workout, started, elapsed, totalDistanceM, segmentCount, activeZone, lift, onFinished]);

  // Zone bar heights (dc exact: Z1=14px inactive, Z2=30px active/swim-blue, Z3=16px, Z4=14px, Z5=12px)
  const ZONE_CONFIG = [
    { zone: 1, inactiveH: 14, color: '#2a2520' },
    { zone: 2, inactiveH: 30, color: '#5f93b8' },
    { zone: 3, inactiveH: 16, color: '#3a3420' },
    { zone: 4, inactiveH: 14, color: '#3a2a1a' },
    { zone: 5, inactiveH: 12, color: '#3a1a1a' },
  ] as const;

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
        <span style={{ font: '500 13px/1 var(--lift-sans)', color: 'var(--lift-text-soft)' }}>Endurance</span>
        <span style={{ font: '400 13px/1 var(--lift-sans)', color: 'var(--lift-line-soft)' }}>·</span>
        <span style={{ font: '400 13px/1 var(--lift-sans)', color: 'var(--lift-text-muted)' }}>Zone 2 · easy</span>
        <div style={{ marginLeft: 'auto', background: 'var(--lift-surface-inset)', border: '1px solid var(--lift-run)', borderRadius: 6, padding: '3px 8px' }}>
          <span style={{ font: '500 10px/1 var(--lift-sans)', color: 'var(--lift-run)', textTransform: 'uppercase', letterSpacing: '.1em' }}>{started ? 'LIVE' : 'READY'}</span>
        </div>
      </div>

      {/* Title */}
      <div style={{ padding: '16px 22px 0', flexShrink: 0 }}>
        <div style={{ font: '600 28px/1.1 var(--lift-serif)', color: 'var(--lift-text)' }}>Zone 2 run</div>
        <div style={{ font: '400 13px/1 var(--lift-sans)', color: 'var(--lift-text-muted)', marginTop: 5 }}>Easy pace · aerobic base</div>
      </div>

      {/* Distance hero */}
      <div style={{ margin: '24px 20px 0', textAlign: 'center', flexShrink: 0 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'center', gap: 10 }}>
          <span style={{ font: '700 88px/1 var(--lift-mono)', color: 'var(--lift-text)', letterSpacing: '-.02em' }}>
            {distanceKm > 0 ? distanceKm.toFixed(2) : '0.00'}
          </span>
          <span style={{ font: '400 22px/1 var(--lift-mono)', color: 'var(--lift-text-muted)' }}>km</span>
        </div>
      </div>

      {/* Stats card */}
      <div style={{
        margin: '20px 20px 0',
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
          <div style={{ font: '700 20px/1 var(--lift-mono)', color: 'var(--lift-run)' }}>
            {fmtPace(paceSecsPerKm)}
          </div>
          <div style={{ font: '400 10px/1 var(--lift-sans)', color: 'var(--lift-text-muted)', textTransform: 'uppercase', letterSpacing: '.12em', marginTop: 5 }}>/km</div>
        </div>
        <div style={{ width: 1, background: 'var(--lift-border)' }} />
        <div style={{ flex: 1, textAlign: 'center' }}>
          <div style={{ font: '700 20px/1 var(--lift-mono)', color: 'var(--lift-text)' }}>—</div>
          <div style={{ font: '400 10px/1 var(--lift-sans)', color: 'var(--lift-text-muted)', textTransform: 'uppercase', letterSpacing: '.12em', marginTop: 5 }}>bpm</div>
        </div>
      </div>

      {/* Zone bar */}
      <div style={{ margin: '18px 20px 0', flexShrink: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
          <span style={{ font: '500 10px/1 var(--lift-sans)', color: 'var(--lift-text-muted)', textTransform: 'uppercase', letterSpacing: '.12em' }}>Intensity zone</span>
          <span style={{ font: '600 10px/1 var(--lift-sans)', color: 'var(--lift-swim)', textTransform: 'uppercase', letterSpacing: '.12em' }}>
            Zone {activeZone} — {ZONE_LABELS[activeZone]}
          </span>
        </div>
        <div style={{ display: 'flex', gap: 4, alignItems: 'flex-end', height: 34 }}>
          {ZONE_CONFIG.map(({ zone, inactiveH, color }) => {
            const isActive = zone === activeZone;
            return (
              <div
                key={zone}
                style={{
                  flex: 1,
                  height: isActive ? 30 : inactiveH,
                  background: isActive ? 'var(--lift-swim)' : color,
                  borderRadius: '4px 4px 0 0',
                  boxShadow: isActive ? '0 0 10px rgba(95,147,184,.3)' : 'none',
                  transition: 'height 0.3s ease',
                }}
              />
            );
          })}
        </div>
        <div style={{ display: 'flex', gap: 4, marginTop: 5 }}>
          {ZONE_CONFIG.map(({ zone }) => (
            <div
              key={zone}
              style={{
                flex: 1,
                textAlign: 'center',
                font: zone === activeZone ? '600 9px/1 var(--lift-sans)' : '400 9px/1 var(--lift-sans)',
                color: zone === activeZone ? 'var(--lift-swim)' : 'var(--lift-text-muted)',
              }}
            >
              Z{zone}
            </div>
          ))}
        </div>
      </div>

      {/* Coach cue */}
      <div style={{
        margin: '18px 20px 0',
        borderLeft: '2.5px solid var(--lift-run)',
        background: 'var(--lift-surface)',
        borderRadius: '0 13px 13px 0',
        padding: '13px 14px 13px 16px',
        flexShrink: 0,
      }}>
        <p style={{ font: '400 13px/1.55 var(--lift-sans)', color: 'var(--lift-text-soft)', margin: 0 }}>
          {!started
            ? "Start when you're moving. Keep it easy and I'll only ask for distance when you want to mark it."
            : segmentCount === 0
            ? "Keep this easy. When you pass a kilometre, tap the button and I'll keep the numbers out of your way."
            : `${Math.round(distanceKm * 10) / 10} km noted. Stay relaxed — this is base work, not a test.`}
        </p>
      </div>

      {/* Action buttons */}
      <div style={{ margin: '20px 20px 0', display: 'flex', gap: 10, flexShrink: 0 }}>
        <button
          type="button"
          onClick={() => started ? splitDialogRef.current?.showModal() : setStarted(true)}
          style={{
            flex: 1,
            height: 50,
            background: started ? 'var(--lift-surface)' : 'var(--lift-run)',
            border: started ? '1px solid var(--lift-line-soft)' : 'none',
            borderRadius: 13,
            font: started ? '500 13px/1 var(--lift-sans)' : '600 13px/1 var(--lift-sans)',
            color: started ? 'var(--lift-text-soft)' : '#1a1108',
            cursor: 'pointer',
            WebkitTapHighlightColor: 'transparent',
          }}
        >
          {started ? 'Add 1 km' : 'Start run'}
        </button>
        <button
          type="button"
          onClick={() => void handleFinish()}
          disabled={!started}
          style={{
            flex: 1,
            height: 50,
            background: 'var(--lift-run)',
            border: 'none',
            borderRadius: 13,
            font: '600 13px/1 var(--lift-sans)',
            color: '#1a1108',
            cursor: started ? 'pointer' : 'default',
            opacity: started ? 1 : 0.45,
            WebkitTapHighlightColor: 'transparent',
          }}
        >
          Finish run
        </button>
      </div>

      {/* Bottom padding */}
      <div style={{ height: 32, flexShrink: 0 }} />

      {/* Split dialog */}
      <dialog
        ref={splitDialogRef}
        style={{
          background: 'var(--lift-surface)',
          border: '1px solid var(--lift-border)',
          borderRadius: 18,
          padding: 24,
          width: 320,
          color: 'var(--lift-text)',
          fontFamily: 'var(--lift-sans)',
        }}
      >
        <h3 style={{ font: '600 18px/1.1 var(--lift-serif)', color: 'var(--lift-text)', margin: '0 0 16px' }}>Add distance</h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label style={{ font: '500 12px/1 var(--lift-sans)', color: 'var(--lift-text-muted)', textTransform: 'uppercase', letterSpacing: '.12em' }}>
            Distance (km)
            <input
              type="number"
              value={splitKm}
              onChange={(e) => setSplitKm(e.target.value)}
              step="0.1"
              min="0.1"
              style={{
                display: 'block',
                width: '100%',
                marginTop: 6,
                background: 'var(--lift-surface-2)',
                border: '1px solid var(--lift-border)',
                borderRadius: 8,
                padding: '8px 12px',
                font: '600 16px/1 var(--lift-mono)',
                color: 'var(--lift-text)',
              }}
            />
          </label>
          <div style={{ display: 'flex', gap: 8 }}>
            <label style={{ flex: 1, font: '500 12px/1 var(--lift-sans)', color: 'var(--lift-text-muted)', textTransform: 'uppercase', letterSpacing: '.12em' }}>
              Min
              <input
                type="number"
                value={splitMinutes}
                onChange={(e) => setSplitMinutes(e.target.value)}
                min="0"
                style={{
                  display: 'block',
                  width: '100%',
                  marginTop: 6,
                  background: 'var(--lift-surface-2)',
                  border: '1px solid var(--lift-border)',
                  borderRadius: 8,
                  padding: '8px 12px',
                  font: '600 16px/1 var(--lift-mono)',
                  color: 'var(--lift-text)',
                }}
              />
            </label>
            <label style={{ flex: 1, font: '500 12px/1 var(--lift-sans)', color: 'var(--lift-text-muted)', textTransform: 'uppercase', letterSpacing: '.12em' }}>
              Sec
              <input
                type="number"
                value={splitSeconds}
                onChange={(e) => setSplitSeconds(e.target.value)}
                min="0"
                max="59"
                style={{
                  display: 'block',
                  width: '100%',
                  marginTop: 6,
                  background: 'var(--lift-surface-2)',
                  border: '1px solid var(--lift-border)',
                  borderRadius: 8,
                  padding: '8px 12px',
                  font: '600 16px/1 var(--lift-mono)',
                  color: 'var(--lift-text)',
                }}
              />
            </label>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 20 }}>
          <button
            type="button"
            onClick={() => splitDialogRef.current?.close()}
            style={{
              flex: 1,
              height: 44,
              background: 'var(--lift-surface-2)',
              border: '1px solid var(--lift-border)',
              borderRadius: 10,
              font: '500 13px/1 var(--lift-sans)',
              color: 'var(--lift-text-muted)',
              cursor: 'pointer',
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleLogSplit()}
            style={{
              flex: 1,
              height: 44,
              background: 'var(--lift-run)',
              border: 'none',
              borderRadius: 10,
              font: '600 13px/1 var(--lift-sans)',
              color: '#1a1108',
              cursor: 'pointer',
            }}
          >
            Add distance
          </button>
        </div>
      </dialog>

    </div>
  );
}
