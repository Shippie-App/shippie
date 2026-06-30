/**
 * Train — merged Plan + Progress tab (nav 4→3 simplification).
 *
 * Composes PlanPage and ProgressScreen under a single tab via a segmented
 * toggle. Also provides a reachable path to previously-orphaned screens:
 * History, Progression, and Library (each as a drill-down from "Explore").
 *
 * DESIGN RULES:
 *   - Only --lift-* tokens + IBM Plex. No new CSS classes.
 *   - PlanPage and ProgressScreen render as-is — their logic is untouched.
 *   - History, Progression, Library are still fully functional pages reached
 *     via local navigation state (not MainTab) so the bottom nav stays visible.
 */

import { useState } from 'react';
import { PlanPage } from './Plan.tsx';
import { ProgressScreen } from './Progress.tsx';
import { HistoryPage } from './History.tsx';
import { ProgressionPage } from './Progression.tsx';
import { LibraryPage } from './Library.tsx';

// ─── Types ───────────────────────────────────────────────────────────────────

type TrainSegment = 'plan' | 'progress';
type TrainDrillDown = 'history' | 'progression' | 'library';
type TrainView = 'main' | TrainDrillDown;

// ─── Explore entry definitions ────────────────────────────────────────────────

interface ExploreEntry {
  id: TrainDrillDown;
  label: string;
  sublabel: string;
  icon: React.ReactElement;
}

const EXPLORE: ExploreEntry[] = [
  {
    id: 'history',
    label: 'History',
    sublabel: 'Past sessions',
    icon: (
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="10" cy="10" r="8"/>
        <path d="M10 6v4l2.5 2.5"/>
      </svg>
    ),
  },
  {
    id: 'progression',
    label: 'Progression',
    sublabel: 'PRs + trends',
    icon: (
      <svg width="20" height="18" viewBox="0 0 20 18" fill="currentColor" aria-hidden="true">
        <rect x="1" y="11" width="4" height="7" rx="1.5"/>
        <rect x="7.5" y="7" width="4" height="11" rx="1.5"/>
        <rect x="14" y="2" width="5" height="16" rx="1.5"/>
      </svg>
    ),
  },
  {
    id: 'library',
    label: 'Library',
    sublabel: 'Exercises + templates',
    icon: (
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="2" y="2" width="7" height="7" rx="1.5"/>
        <rect x="11" y="2" width="7" height="7" rx="1.5"/>
        <rect x="2" y="11" width="7" height="7" rx="1.5"/>
        <rect x="11" y="11" width="7" height="7" rx="1.5"/>
      </svg>
    ),
  },
];

// ─── Train page ──────────────────────────────────────────────────────────────

export function TrainPage() {
  const [segment, setSegment] = useState<TrainSegment>('plan');
  const [drillDown, setDrillDown] = useState<TrainView>('main');

  // ── Drill-down view ──
  if (drillDown !== 'main') {
    return (
      <div className="lift-page" style={{ display: 'flex', flexDirection: 'column', gap: 0, paddingTop: 0 }}>
        {/* Back header */}
        <button
          type="button"
          onClick={() => setDrillDown('main')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            background: 'none',
            border: 'none',
            padding: '12px 0 16px',
            cursor: 'pointer',
            color: 'var(--lift-accent)',
            font: '500 14px/1 var(--lift-sans)',
            WebkitTapHighlightColor: 'transparent',
          }}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M10 3L5 8l5 5"/>
          </svg>
          Train
        </button>
        {drillDown === 'history'    ? <HistoryPage />    : null}
        {drillDown === 'progression' ? <ProgressionPage /> : null}
        {drillDown === 'library'    ? <LibraryPage />    : null}
      </div>
    );
  }

  // ── Main view ──
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>

      {/* Segmented toggle: Plan | Progress */}
      <div style={{
        display: 'flex',
        background: 'var(--lift-surface-2)',
        borderRadius: 12,
        padding: 3,
        marginBottom: 16,
      }}>
        {(['plan', 'progress'] as TrainSegment[]).map((seg) => (
          <button
            key={seg}
            type="button"
            onClick={() => setSegment(seg)}
            style={{
              flex: 1,
              height: 34,
              background: segment === seg ? 'var(--lift-surface)' : 'transparent',
              border: segment === seg ? '1px solid var(--lift-border)' : 'none',
              borderRadius: 10,
              font: `${segment === seg ? '600' : '400'} 13px/1 var(--lift-sans)`,
              color: segment === seg ? 'var(--lift-text)' : 'var(--lift-text-muted)',
              cursor: 'pointer',
              transition: 'background .15s, color .15s',
              WebkitTapHighlightColor: 'transparent',
            }}
            aria-pressed={segment === seg}
          >
            {seg === 'plan' ? 'Plan' : 'Progress'}
          </button>
        ))}
      </div>

      {/* Main content: PlanPage or ProgressScreen */}
      {segment === 'plan' ? <PlanPage /> : <ProgressScreen />}

      {/* Explore section — gives History, Progression, Library a reachable path */}
      <div style={{
        marginTop: 20,
        borderTop: '1px solid var(--lift-border)',
        paddingTop: 16,
      }}>
        <p style={{
          font: '500 10px/1 var(--lift-sans)',
          color: 'var(--lift-text-muted)',
          textTransform: 'uppercase',
          letterSpacing: '.14em',
          margin: '0 0 10px',
        }}>
          Explore
        </p>
        <div style={{ display: 'flex', gap: 8 }}>
          {EXPLORE.map((entry) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => setDrillDown(entry.id)}
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 6,
                padding: '12px 6px',
                background: 'var(--lift-surface)',
                border: '1px solid var(--lift-border)',
                borderRadius: 12,
                cursor: 'pointer',
                WebkitTapHighlightColor: 'transparent',
              }}
            >
              <span style={{ color: 'var(--lift-text-muted)' }}>
                {entry.icon}
              </span>
              <span style={{ font: '600 12px/1 var(--lift-sans)', color: 'var(--lift-text)' }}>
                {entry.label}
              </span>
              <span style={{ font: '400 10px/1 var(--lift-sans)', color: 'var(--lift-text-muted)' }}>
                {entry.sublabel}
              </span>
            </button>
          ))}
        </div>
      </div>

    </div>
  );
}
