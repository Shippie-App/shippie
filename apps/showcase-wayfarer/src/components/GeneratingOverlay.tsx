import { useState, useEffect } from 'react';

/**
 * Full-screen overlay shown while a city guide is being written. Gives the wait
 * some travel flavour: the city name, a paper-plane tracing a dashed route, and
 * a rotating line describing what we're "doing" (asking locals, checking visas…).
 */

const STATUS_LINES = [
  'Asking the locals…',
  'Finding the quiet corners…',
  'Checking the visa rules…',
  'Tracking down the best coffee…',
  'Reading the late-night forums…',
  'Marking the shortcuts…',
  'Sniffing out the street food…',
  'Noting what to skip…',
];

export function GeneratingOverlay({ cityName }: { cityName: string }) {
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    const t = setInterval(() => setIdx((i) => (i + 1) % STATUS_LINES.length), 1700);
    return () => clearInterval(t);
  }, []);

  return (
    <div
      data-testid="generating-overlay"
      role="status"
      aria-live="polite"
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(240,237,232,0.97)',
        zIndex: 9999,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '0 32px',
        textAlign: 'center',
      }}
    >
      <div
        style={{
          fontSize: 11,
          letterSpacing: '.2em',
          textTransform: 'uppercase',
          color: '#9a9590',
          fontWeight: 600,
          marginBottom: 14,
        }}
      >
        Writing your guide
      </div>

      <div
        style={{
          fontFamily: "'DM Serif Display', serif",
          fontStyle: 'italic',
          fontSize: 44,
          color: '#0e0e0e',
          lineHeight: 1,
          marginBottom: 26,
        }}
      >
        {cityName}
      </div>

      {/* Dashed flight path with a travelling paper plane */}
      <div
        style={{
          position: 'relative',
          width: 'min(240px, 70vw)',
          height: 24,
          marginBottom: 26,
        }}
      >
        <div
          style={{
            position: 'absolute',
            top: '50%',
            left: 0,
            right: 0,
            borderTop: '2px dashed #d2cdc6',
          }}
        />
        {/* endpoints */}
        <div style={{ position: 'absolute', top: '50%', left: 0, width: 7, height: 7, borderRadius: '50%', background: '#c47a0a', marginTop: -3 }} />
        <div style={{ position: 'absolute', top: '50%', right: 0, width: 7, height: 7, borderRadius: '50%', background: '#0e0e0e', marginTop: -3 }} />
        <div
          className="wf-anim-plane"
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: -2,
            fontSize: 18,
            animation: 'wf-fly 2.6s ease-in-out infinite',
          }}
        >
          ✈
        </div>
      </div>

      {/* Rotating status line */}
      <div style={{ minHeight: 20 }}>
        <div
          key={idx}
          data-testid="generating-status"
          style={{
            fontSize: 14,
            color: '#6b6661',
            fontWeight: 500,
            animation: 'wf-status 1.7s ease-in-out',
          }}
        >
          {STATUS_LINES[idx]}
        </div>
      </div>

      <div style={{ fontSize: 12, color: '#b8b3ad', marginTop: 14 }}>
        Reading up like a local — just a few seconds.
      </div>
    </div>
  );
}
