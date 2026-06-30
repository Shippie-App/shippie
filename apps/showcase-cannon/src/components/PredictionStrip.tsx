/**
 * Your call — the pre-match crowd prediction (W/D/L). Shared by the Now hero
 * and every upcoming fixture's detail page. Optimistic, offline-safe, and the
 * source of the live fan-confidence number.
 */
import { useEffect, useRef, useState } from 'react';
import { fallbackPrediction, fetchPrediction, postGauge, postPrediction } from '../lib/api';
import { broadcastFanReaction } from '../lib/intents';
import { haptic } from './Floodlight';
import type { PredictionPick, PredictionSummary } from '../lib/types';

const PICK_LABEL: Record<PredictionPick, string> = { W: 'Win', D: 'Draw', L: 'Loss' };

export const PredictionStrip = ({ matchId }: { matchId: string }) => {
  const [summary, setSummary] = useState<PredictionSummary>(() => fallbackPrediction(matchId));
  const live = useRef(true);

  useEffect(() => {
    live.current = true;
    fetchPrediction(matchId).then(({ prediction }) => {
      if (live.current) setSummary(prediction);
    });
    return () => {
      live.current = false;
    };
  }, [matchId]);

  const pick = (p: PredictionPick) => {
    haptic();
    const next = summary.mine === p ? null : p;
    setSummary((prev) => {
      const counts = { ...prev.counts };
      if (prev.mine) counts[prev.mine] = Math.max(0, counts[prev.mine] - 1);
      if (next) counts[next] += 1;
      const total = counts.W + counts.D + counts.L;
      return { counts, total, confidence: total > 0 ? Math.round((counts.W / total) * 100) : null, mine: next };
    });
    postPrediction(matchId, next).then((res) => {
      if (res && live.current) setSummary(res);
    });
    // Fire the mood gauge as a side-effect of the prediction pick — no separate
    // "How are you feeling?" control needed. Win→buzzing, Draw→relieved, Loss→anxious.
    // Un-picking (next===null) skips the gauge write.
    if (next) {
      const moodMap: Record<string, 'buzzing' | 'relieved' | 'anxious'> = {
        W: 'buzzing',
        D: 'relieved',
        L: 'anxious',
      };
      postGauge(matchId, { mood: moodMap[next] }).catch(() => {});
    }
    broadcastFanReaction(matchId, 'prediction');
  };

  return (
    <div className="predict">
      <div className="predict-row">
        {(['W', 'D', 'L'] as PredictionPick[]).map((p) => (
          <button
            key={p}
            className={`predict-btn${summary.mine === p ? ' active' : ''}`}
            onClick={() => pick(p)}
          >
            {PICK_LABEL[p]}
            {summary.total > 0 && (
              <span className="predict-pct">{Math.round((summary.counts[p] / summary.total) * 100)}%</span>
            )}
          </button>
        ))}
      </div>
      <div className="predict-meta">
        {summary.confidence !== null ? (
          <>
            <div className="predict-bar">
              <div className="predict-bar-fill" style={{ width: `${summary.confidence}%` }} />
            </div>
            <span className="predict-caption">
              {summary.confidence}% of {summary.total.toLocaleString()} Gunner{summary.total === 1 ? '' : 's'} call a win
            </span>
          </>
        ) : (
          <span className="predict-caption">No calls yet — be the first</span>
        )}
      </div>
    </div>
  );
};
