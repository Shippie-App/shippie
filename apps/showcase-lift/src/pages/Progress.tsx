/**
 * Progress screen — Phase 5, pixel-matched to dc 07.
 *
 * Layout (from dc 07 exactly):
 *   Header: eyebrow "THIS WEEK · UPDATED 6AM" + serif headline + recap line
 *   Card: per-sport trend rows (colored dot + name + trend + count + progress bar)
 *   Footer card: 3-stat row (KG MOVED · KM CARDIO · READINESS)
 *
 * Data flows from dailyBatch (in lift-state). Honest empty states when no data.
 */
import { useEffect } from 'react';
import { useLift } from '../state/lift-state.tsx';
import type { SportTrend, BatchFooter } from '../lib/daily-batch.ts';
import { formatTonnage } from '../utils/format.ts';

// ─── Progress screen ──────────────────────────────────────────────────────────

export function ProgressScreen() {
  const lift = useLift();
  const batch = lift.dailyBatch;

  // Recompute on every Progress mount so the screen always reflects the latest
  // completed sessions without waiting for the next calendar day's auto-trigger.
  // recomputeBatch is cheap (local DB only) and does not reset the once-per-day guard.
  useEffect(() => {
    if (!lift.ready) return;
    void lift.recomputeBatch();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lift.ready]); // intentionally exclude lift.recomputeBatch to avoid infinite re-renders

  if (!lift.ready) {
    return (
      <div className="lift-page" style={{ display: 'flex', flexDirection: 'column', gap: 20, paddingTop: 8 }}>
        <ProgressHeader headline="Loading…" recapLine="" />
        <div style={{ color: 'var(--lift-text-muted)', font: '400 13px/1 var(--lift-sans)', textAlign: 'center' }}>
          Computing this week…
        </div>
      </div>
    );
  }

  // Batch loading state — show a calm skeleton
  if (!batch) {
    return (
      <div className="lift-page" style={{ display: 'flex', flexDirection: 'column', gap: 20, paddingTop: 8 }}>
        <ProgressHeader headline="Computing…" recapLine="Analysing your week." />
        <EmptySportCard />
        <EmptyFooterCard />
      </div>
    );
  }

  return (
    <div className="lift-page" style={{ display: 'flex', flexDirection: 'column', gap: 20, paddingTop: 8 }}>
      <ProgressHeader
        headline={deriveHeadline(batch.perSport, batch.footer)}
        recapLine={batch.nightlyRecap}
      />
      <SportTrendCard rows={batch.perSport} />
      <FooterStatCard footer={batch.footer} />
    </div>
  );
}

// ─── Header ──────────────────────────────────────────────────────────────────

function ProgressHeader({ headline, recapLine }: { headline: string; recapLine: string }) {
  return (
    <div>
      {/* Eyebrow: "THIS WEEK · UPDATED 6AM" */}
      <div style={{
        font: '500 10px/1 var(--lift-sans)',
        color: 'var(--lift-text-muted)',
        textTransform: 'uppercase',
        letterSpacing: '.16em',
        marginBottom: 9,
      }}>
        THIS WEEK · UPDATED 6AM
      </div>
      {/* Serif headline */}
      <div style={{
        font: '600 26px/1.1 var(--lift-serif)',
        color: 'var(--lift-text)',
        marginBottom: 7,
      }}>
        {headline}
      </div>
      {/* Recap line */}
      {recapLine ? (
        <p style={{
          font: '400 13px/1.5 var(--lift-sans)',
          color: 'var(--lift-text-muted)',
          margin: 0,
        }}>
          {recapLine}
        </p>
      ) : null}
    </div>
  );
}

// ─── Sport trend card ─────────────────────────────────────────────────────────

function SportTrendCard({ rows }: { rows: SportTrend[] }) {
  if (rows.length === 0) {
    return <EmptySportCard />;
  }

  return (
    <div style={{
      background: 'var(--lift-surface)',
      borderRadius: 16,
      padding: 20,
      display: 'flex',
      flexDirection: 'column',
      gap: 18,
    }}>
      {rows.map((row) => (
        <SportTrendRow key={row.sport} row={row} />
      ))}
    </div>
  );
}

function SportTrendRow({ row }: { row: SportTrend }) {
  const { colorVar, label, valueDisplay, barFraction, barDim, countLabel } = row;

  return (
    <div>
      {/* Label row */}
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 7 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {/* Colored dot */}
          <div style={{
            width: 8,
            height: 8,
            borderRadius: '50%',
            background: colorVar,
            flexShrink: 0,
          }} aria-hidden="true" />
          {/* Sport name */}
          <span style={{
            font: '500 13px/1 var(--lift-sans)',
            color: 'var(--lift-text)',
          }}>
            {label}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {/* Trend value (in sport color) */}
          {valueDisplay && valueDisplay !== '—' ? (
            <span style={{
              font: '500 12px/1 var(--lift-mono)',
              color: colorVar,
            }}>
              {valueDisplay}
            </span>
          ) : null}
          {/* Count label */}
          {countLabel ? (
            <span style={{
              font: '400 11px/1 var(--lift-sans)',
              color: 'var(--lift-text-muted)',
            }}>
              {countLabel}
            </span>
          ) : null}
        </div>
      </div>
      {/* Progress bar */}
      <div style={{
        height: 6,
        background: 'var(--lift-line)',
        borderRadius: 3,
        overflow: 'hidden',
      }}>
        <div style={{
          width: `${Math.min(100, Math.round(barFraction * 100))}%`,
          height: '100%',
          background: colorVar,
          borderRadius: 3,
          opacity: barDim ? 0.5 : 1,
          transition: 'width 0.4s ease',
        }} />
      </div>
    </div>
  );
}

function EmptySportCard() {
  return (
    <div style={{
      background: 'var(--lift-surface)',
      borderRadius: 16,
      padding: 24,
      textAlign: 'center',
    }}>
      <p style={{
        font: '400 13px/1.6 var(--lift-sans)',
        color: 'var(--lift-text-muted)',
        margin: 0,
      }}>
        Log a session to start your week.
      </p>
    </div>
  );
}

// ─── Footer stat card ─────────────────────────────────────────────────────────

function FooterStatCard({ footer }: { footer: BatchFooter }) {
  const { kgMoved, kmCardio, readinessScore, readinessBand } = footer;

  const kgDisplay = kgMoved > 0 ? formatTonnage(kgMoved) : '—';

  const kmDisplay = kmCardio > 0 ? String(kmCardio) : '—';

  const readinessDisplay = readinessScore !== null ? String(readinessScore) : '—';
  const readinessColor = readinessScore !== null ? 'var(--lift-good)' : 'var(--lift-text-muted)';

  return (
    <div style={{
      background: 'var(--lift-surface)',
      borderRadius: 14,
      padding: '16px 18px',
      display: 'flex',
      gap: 0,
    }}>
      {/* KG MOVED */}
      <FooterStat value={kgDisplay} label="KG MOVED" color="var(--lift-text)" />
      <div style={{ width: 1, background: 'var(--lift-line)' }} />
      {/* KM CARDIO */}
      <FooterStat value={kmDisplay} label="KM CARDIO" color="var(--lift-text)" />
      <div style={{ width: 1, background: 'var(--lift-line)' }} />
      {/* READINESS */}
      <FooterStat value={readinessDisplay} label="READINESS" color={readinessColor} />
    </div>
  );
}

function FooterStat({ value, label, color }: { value: string; label: string; color: string }) {
  return (
    <div style={{ flex: 1, textAlign: 'center' }}>
      <div style={{
        font: '700 22px/1 var(--lift-mono)',
        color,
        marginBottom: 4,
      }}>
        {value}
      </div>
      <div style={{
        font: '400 10px/1 var(--lift-sans)',
        color: 'var(--lift-text-muted)',
        textTransform: 'uppercase',
        letterSpacing: '.1em',
      }}>
        {label}
      </div>
    </div>
  );
}

function EmptyFooterCard() {
  return (
    <div style={{
      background: 'var(--lift-surface)',
      borderRadius: 14,
      padding: '16px 18px',
      display: 'flex',
      gap: 0,
    }}>
      <FooterStat value="—" label="KG MOVED" color="var(--lift-text-muted)" />
      <div style={{ width: 1, background: 'var(--lift-line)' }} />
      <FooterStat value="—" label="KM CARDIO" color="var(--lift-text-muted)" />
      <div style={{ width: 1, background: 'var(--lift-line)' }} />
      <FooterStat value="—" label="READINESS" color="var(--lift-text-muted)" />
    </div>
  );
}

// ─── Headline derivation ──────────────────────────────────────────────────────

/**
 * Derive the serif headline from batch data.
 * Matches the design's "Balanced & building." tone.
 */
function deriveHeadline(perSport: SportTrend[], footer: BatchFooter): string {
  const totalDone = perSport.reduce((sum, r) => sum + r.sessionsDone, 0);

  if (totalDone === 0) {
    return "Fresh week ahead.";
  }

  const totalPlanned = perSport.reduce((sum, r) => sum + r.sessionsPlanned, 0);

  // Check if all sessions done
  if (totalPlanned > 0 && totalDone >= totalPlanned) {
    return "Week complete.";
  }

  // Check if strength is trending up
  const strengthRow = perSport.find((r) => r.sport === 'lift');
  const isStrengthUp = strengthRow?.valueDisplay?.startsWith('↑');

  if (footer.readinessBand === 'caution') {
    return "Managing load.";
  }

  if (isStrengthUp && totalDone > 0) {
    return "Balanced & building.";
  }

  if (totalDone >= 2) {
    return "On track.";
  }

  return "Building momentum.";
}
