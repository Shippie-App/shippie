/**
 * SessionCardio — generic cardio/mobility logger.
 *
 * Parameterizes the Run/Swim pattern by modality:
 * - Ride: distance + time + pace (ride-purple accent), matches Run layout.
 * - Mobility/Walk: duration-focused (no distance target, mobility-green accent).
 *
 * Uses the closest dc pattern for its modality while maintaining visual
 * consistency with SessionRun and SessionSwim.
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
import type { Modality } from '../engine/types.ts';

interface Props {
  modality: Modality;
  onBack: () => void;
  onFinished: (result: CardioSessionResult) => void;
}

function fmtTime(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function fmtPace(secsPerKm: number): string {
  if (!isFinite(secsPerKm) || secsPerKm <= 0) return '--:--';
  const m = Math.floor(secsPerKm / 60);
  const s = Math.round(secsPerKm % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

interface ModalityConfig {
  label: string;
  crumb: string;
  accentVar: string;
  accentHex: string;
  liveBackground: string;
  unit: 'distance' | 'duration';
  finishLabel: string;
  logLabel: string;
  logDistance: number; // metres per segment log (0 = no log button for duration-mode)
  cue: string;
}

const CONFIGS: Record<string, ModalityConfig> = {
  ride: {
    label: 'Ride',
    crumb: 'Ride · Endurance',
    accentVar: 'var(--lift-ride)',
    accentHex: '#9b8db0',
    liveBackground: '#1e1a2d',
    unit: 'distance',
    finishLabel: 'Finish ride',
    logLabel: 'Add 5 km',
    logDistance: 5000,
    cue: 'Steady cadence — aim for 85–95 rpm and let the gears do the work on the hills.',
  },
  mobility: {
    label: 'Mobility',
    crumb: 'Mobility · Recovery',
    accentVar: 'var(--lift-mobility)',
    accentHex: '#8a9a6a',
    liveBackground: '#1a1f14',
    unit: 'duration',
    finishLabel: 'Finish mobility',
    logLabel: '',
    logDistance: 0,
    cue: 'Move slowly through each position — 2–3 breaths per pose. This is recovery, not a workout.',
  },
  walk: {
    label: 'Walk',
    crumb: 'Walk · Active recovery',
    accentVar: 'var(--lift-run)',
    accentHex: '#e9a23b',
    liveBackground: '#2a2118',
    unit: 'distance',
    finishLabel: 'Finish walk',
    logLabel: 'Add 1 km',
    logDistance: 1000,
    cue: 'Easy pace is perfect — this is active recovery, and it counts toward your week.',
  },
};

const DEFAULT_CONFIG: ModalityConfig = {
  label: 'Cardio',
  crumb: 'Cardio session',
  accentVar: 'var(--lift-run)',
  accentHex: '#e9a23b',
  liveBackground: '#2a2118',
  unit: 'distance',
  finishLabel: 'Finish session',
  logLabel: 'Add distance',
  logDistance: 1000,
  cue: "Keep a steady effort. Tap the distance button when it makes sense; I'll handle the record.",
};

export function SessionCardioPage({ modality, onBack, onFinished }: Props) {
  const lift = useLift();
  const workout = lift.openWorkout;
  const cfg = CONFIGS[modality] ?? DEFAULT_CONFIG;

  const [started, setStarted] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!started) return undefined;
    const id = window.setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(id);
  }, [started]);

  const [totalDistanceM, setTotalDistanceM] = useState(0);
  const [segmentCount, setSegmentCount] = useState(0);

  const distanceKm = totalDistanceM / 1000;
  const paceSecsPerKm = distanceKm > 0 ? elapsed / distanceKm : 0;
  const durationMinutes = Math.round(elapsed / 60);

  const handleLogSegment = useCallback(async () => {
    if (!workout || cfg.logDistance === 0) return;
    await insertSessionSegment(lift.db, {
      id: newId('seg'),
      workout_id: workout.id,
      segment_index: segmentCount,
      kind: 'interval',
      distance_m: cfg.logDistance,
      duration_s: Math.round(elapsed / Math.max(1, segmentCount + 1)),
      pace_s: null,
      zone: 2,
      note: null,
    });
    setTotalDistanceM((d) => d + cfg.logDistance);
    setSegmentCount((c) => c + 1);
  }, [workout, cfg.logDistance, segmentCount, elapsed, lift.db]);

  const handleFinish = useCallback(async () => {
    if (!workout || !started) return;
    const avgPaceS = distanceKm > 0 ? Math.round(elapsed / distanceKm) : 0;
    await insertSessionMetrics(lift.db, {
      id: newId('sm'),
      workout_id: workout.id,
      distance_m: totalDistanceM,
      duration_s: elapsed,
      avg_pace_s: avgPaceS || null,
      avg_hr: null,
      rpe: null,
      load: durationMinutes * 2,
      zones_json: JSON.stringify({ 2: elapsed }),
    });

    await completeWorkout(lift.db, workout.id);
    emitWorkoutCompleted({
      exerciseCount: 0,
      setCount: segmentCount,
      totalTonnage: 0,
      durationMinutes: Math.max(1, durationMinutes),
      startedAt: workout.started_at,
      completedAt: new Date().toISOString(),
    });
    await lift.refresh();

    onFinished({
      modality,
      distanceM: totalDistanceM,
      durationS: elapsed,
      avgPaceSecsPerKm: avgPaceS,
      laps: segmentCount,
    });
  }, [workout, started, elapsed, totalDistanceM, distanceKm, durationMinutes, segmentCount, modality, lift, onFinished]);

  const isDuration = cfg.unit === 'duration';

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflowY: 'auto' }}>

      {/* Back + crumb + LIVE */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '14px 22px 0', flexShrink: 0 }}>
        <button
          type="button"
          onClick={onBack}
          style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', display: 'flex', alignItems: 'center' }}
          aria-label="Back"
        >
          <BackChevron size={9} color="var(--lift-text-muted)" />
        </button>
        <span style={{ font: '500 13px/1 var(--lift-sans)', color: 'var(--lift-text-soft)' }}>{cfg.label}</span>
        <span style={{ font: '400 13px/1 var(--lift-sans)', color: 'var(--lift-line-soft)' }}>·</span>
        <span style={{ font: '400 13px/1 var(--lift-sans)', color: 'var(--lift-text-muted)' }}>{cfg.crumb.split('·')[1]?.trim() ?? ''}</span>
        <div style={{ marginLeft: 'auto', background: cfg.liveBackground, border: `1px solid ${cfg.accentHex}`, borderRadius: 6, padding: '3px 8px' }}>
          <span style={{ font: '500 10px/1 var(--lift-sans)', color: cfg.accentHex, textTransform: 'uppercase', letterSpacing: '.1em' }}>{started ? 'LIVE' : 'READY'}</span>
        </div>
      </div>

      {/* Title */}
      <div style={{ padding: '16px 22px 0', flexShrink: 0 }}>
        <div style={{ font: '600 28px/1.1 var(--lift-serif)', color: 'var(--lift-text)' }}>{cfg.label} session</div>
        <div style={{ font: '400 13px/1 var(--lift-sans)', color: 'var(--lift-text-muted)', marginTop: 5 }}>
          {isDuration ? 'Duration focus · active recovery' : 'Distance focus · steady effort'}
        </div>
      </div>

      {/* Hero — distance or duration */}
      <div style={{ margin: '24px 20px 0', textAlign: 'center', flexShrink: 0 }}>
        {isDuration ? (
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'center', gap: 10 }}>
            <span style={{ font: '700 88px/1 var(--lift-mono)', color: 'var(--lift-text)', letterSpacing: '-.02em' }}>
              {fmtTime(elapsed)}
            </span>
          </div>
        ) : (
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'center', gap: 10 }}>
            <span style={{ font: '700 88px/1 var(--lift-mono)', color: 'var(--lift-text)', letterSpacing: '-.02em' }}>
              {distanceKm > 0 ? distanceKm.toFixed(2) : '0.00'}
            </span>
            <span style={{ font: '400 22px/1 var(--lift-mono)', color: 'var(--lift-text-muted)' }}>km</span>
          </div>
        )}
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
        {isDuration ? (
          <>
            <div style={{ flex: 1, textAlign: 'center' }}>
              <div style={{ font: '700 20px/1 var(--lift-mono)', color: 'var(--lift-text)' }}>{durationMinutes}</div>
              <div style={{ font: '400 10px/1 var(--lift-sans)', color: 'var(--lift-text-muted)', textTransform: 'uppercase', letterSpacing: '.12em', marginTop: 5 }}>min</div>
            </div>
            <div style={{ width: 1, background: 'var(--lift-border)' }} />
            <div style={{ flex: 1, textAlign: 'center' }}>
              <div style={{ font: '700 20px/1 var(--lift-mono)', color: cfg.accentVar }}>—</div>
              <div style={{ font: '400 10px/1 var(--lift-sans)', color: 'var(--lift-text-muted)', textTransform: 'uppercase', letterSpacing: '.12em', marginTop: 5 }}>rpe</div>
            </div>
            <div style={{ width: 1, background: 'var(--lift-border)' }} />
            <div style={{ flex: 1, textAlign: 'center' }}>
              <div style={{ font: '700 20px/1 var(--lift-mono)', color: 'var(--lift-text)' }}>{segmentCount}</div>
              <div style={{ font: '400 10px/1 var(--lift-sans)', color: 'var(--lift-text-muted)', textTransform: 'uppercase', letterSpacing: '.12em', marginTop: 5 }}>sets</div>
            </div>
          </>
        ) : (
          <>
            <div style={{ flex: 1, textAlign: 'center' }}>
              <div style={{ font: '700 20px/1 var(--lift-mono)', color: 'var(--lift-text)' }}>{fmtTime(elapsed)}</div>
              <div style={{ font: '400 10px/1 var(--lift-sans)', color: 'var(--lift-text-muted)', textTransform: 'uppercase', letterSpacing: '.12em', marginTop: 5 }}>time</div>
            </div>
            <div style={{ width: 1, background: 'var(--lift-border)' }} />
            <div style={{ flex: 1, textAlign: 'center' }}>
              <div style={{ font: '700 20px/1 var(--lift-mono)', color: cfg.accentVar }}>
                {fmtPace(paceSecsPerKm)}
              </div>
              <div style={{ font: '400 10px/1 var(--lift-sans)', color: 'var(--lift-text-muted)', textTransform: 'uppercase', letterSpacing: '.12em', marginTop: 5 }}>/km</div>
            </div>
            <div style={{ width: 1, background: 'var(--lift-border)' }} />
            <div style={{ flex: 1, textAlign: 'center' }}>
              <div style={{ font: '700 20px/1 var(--lift-mono)', color: 'var(--lift-text)' }}>{segmentCount}</div>
              <div style={{ font: '400 10px/1 var(--lift-sans)', color: 'var(--lift-text-muted)', textTransform: 'uppercase', letterSpacing: '.12em', marginTop: 5 }}>adds</div>
            </div>
          </>
        )}
      </div>

      {/* Coach cue */}
      <div style={{
        margin: '18px 20px 0',
        borderLeft: `2.5px solid ${cfg.accentHex}`,
        background: 'var(--lift-surface)',
        borderRadius: '0 13px 13px 0',
        padding: '13px 14px 13px 16px',
        flexShrink: 0,
      }}>
        <p style={{ font: '400 13px/1.55 var(--lift-sans)', color: 'var(--lift-text-soft)', margin: 0 }}>
          {started ? cfg.cue : `Start when you're ready. I'll keep this ${cfg.label.toLowerCase()} simple: move well, add distance only when it helps, finish clean.`}
        </p>
      </div>

      {/* Buttons */}
      <div style={{ margin: '20px 20px 0', display: 'flex', gap: 10, flexShrink: 0 }}>
        {(!started || cfg.logDistance > 0) && (
          <button
            type="button"
            onClick={() => started ? void handleLogSegment() : setStarted(true)}
            style={{
              flex: 1,
              height: 50,
              background: started ? 'var(--lift-surface)' : cfg.accentVar,
              border: started ? '1px solid var(--lift-line-soft)' : 'none',
              borderRadius: 13,
              font: started ? '500 13px/1 var(--lift-sans)' : '600 13px/1 var(--lift-sans)',
              color: started ? 'var(--lift-text-soft)' : modality === 'ride' ? '#1a1628' : modality === 'mobility' ? '#1a1f14' : '#1a1108',
              cursor: 'pointer',
              WebkitTapHighlightColor: 'transparent',
            }}
          >
            {started ? cfg.logLabel : `Start ${cfg.label.toLowerCase()}`}
          </button>
        )}
        <button
          type="button"
          onClick={() => void handleFinish()}
          disabled={!started}
          style={{
            flex: 1,
            height: 50,
            background: cfg.accentVar,
            border: 'none',
            borderRadius: 13,
            font: '600 13px/1 var(--lift-sans)',
            color: modality === 'ride' ? '#1a1628' : modality === 'mobility' ? '#1a1f14' : '#1a1108',
            cursor: started ? 'pointer' : 'default',
            opacity: started ? 1 : 0.45,
            WebkitTapHighlightColor: 'transparent',
          }}
        >
          {cfg.finishLabel}
        </button>
      </div>

      <div style={{ height: 32, flexShrink: 0 }} />
    </div>
  );
}
