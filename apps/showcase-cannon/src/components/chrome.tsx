/**
 * Shared chrome — the programme masthead, tab bar, section rules, and the
 * small honest-data atoms (stale badge, empty state) every screen leans on.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { APP_SHARE, share } from '../lib/share';
import type { MatchPhase } from '../lib/types';

export type TabId = 'now' | 'matches' | 'terrace' | 'squad';

// ── Arsenal Cannon SVG — original mark, not the club crest ───────────────────
export const CannonLogo = ({ color = '#EF0107', height = 22 }: { color?: string; height?: number }) => {
  const w = Math.round(height * 1.78);
  return (
    <svg width={w} height={height} viewBox="0 0 64 36" fill="none" aria-hidden="true">
      <rect x="14" y="3" width="46" height="14" rx="7" fill={color} />
      <circle cx="15" cy="10" r="9.5" fill={color} />
      <rect x="57" y="5" width="5" height="10" rx="2.5" fill={color} />
      <rect x="13" y="17" width="38" height="7" rx="2" fill={color} />
      <rect x="9" y="22" width="46" height="3" rx="1.5" fill={color} opacity="0.7" />
      <circle cx="20" cy="30" r="6" stroke={color} strokeWidth="2.5" fill="none" />
      <circle cx="20" cy="30" r="2" fill={color} />
      <line x1="20" y1="24" x2="20" y2="36" stroke={color} strokeWidth="1.5" />
      <line x1="14" y1="30" x2="26" y2="30" stroke={color} strokeWidth="1.5" />
      <circle cx="46" cy="30" r="6" stroke={color} strokeWidth="2.5" fill="none" />
      <circle cx="46" cy="30" r="2" fill={color} />
      <line x1="46" y1="24" x2="46" y2="36" stroke={color} strokeWidth="1.5" />
      <line x1="40" y1="30" x2="52" y2="30" stroke={color} strokeWidth="1.5" />
    </svg>
  );
};

// ── Masthead ─────────────────────────────────────────────────────────────────

/**
 * Share the app itself — a quiet affordance always in the masthead. Native
 * sheet on mobile, clipboard copy with a brief confirmation on desktop.
 */
const MastheadShare = () => {
  const [flash, setFlash] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);

  const onShare = async () => {
    const result = await share(APP_SHARE);
    if (result === 'failed') return;
    setFlash(result === 'copied' ? 'Link copied' : 'Shared');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setFlash(null), 1600);
  };

  return (
    <button className="masthead-share" onClick={onShare} aria-label="Share The Cannon">
      {flash ? (
        <span className="masthead-share-flash">{flash}</span>
      ) : (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="18" cy="5" r="3" />
          <circle cx="6" cy="12" r="3" />
          <circle cx="18" cy="19" r="3" />
          <path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4" />
        </svg>
      )}
    </button>
  );
};

export const Masthead = ({ live, right, share = true }: { live?: boolean; right?: ReactNode; share?: boolean }) => (
  <header className={`masthead${live ? ' masthead--live' : ''}`}>
    <div className="masthead-brand">
      <CannonLogo color="#FFFFFF" height={22} />
      <div className="masthead-word">
        <span className="masthead-the">The</span>
        <span className="masthead-name">Cannon</span>
      </div>
    </div>
    <div className="masthead-right">
      {live && (
        <span className="live-chip">
          <span className="live-dot pulse" />
          Live
        </span>
      )}
      {right}
      {/* App-share only when no detail is open; on a detail the screen's own
          contextual Share is the single, more relevant button. */}
      {share && <MastheadShare />}
    </div>
  </header>
);

// ── Tab bar ──────────────────────────────────────────────────────────────────
const TAB_DEFS: Array<{ id: TabId; label: string; icon: (a: boolean) => ReactNode }> = [
  {
    id: 'now',
    label: 'Now',
    icon: (a) => (
      <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={a ? 2 : 1.6} strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3.5 2" />
      </svg>
    ),
  },
  {
    id: 'matches',
    label: 'Matches',
    icon: (a) => (
      <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={a ? 2 : 1.6} strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="4" width="18" height="18" rx="2" />
        <path d="M16 2v4M8 2v4M3 10h18" />
      </svg>
    ),
  },
  {
    id: 'terrace',
    label: 'North Bank',
    icon: (a) => (
      <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={a ? 2 : 1.6} strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z" />
      </svg>
    ),
  },
  {
    id: 'squad',
    label: 'Club',
    icon: (a) => (
      <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={a ? 2 : 1.6} strokeLinecap="round" strokeLinejoin="round">
        <path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2" />
        <circle cx="12" cy="7" r="4" />
      </svg>
    ),
  },
];

export const TabBar = ({ active, onNav }: { active: TabId; onNav: (t: TabId) => void }) => (
  <nav className="tab-bar" aria-label="Sections">
    {TAB_DEFS.map((tab) => (
      <button
        key={tab.id}
        className={`tab-bar-item${active === tab.id ? ' active' : ''}`}
        onClick={() => onNav(tab.id)}
        aria-current={active === tab.id ? 'page' : undefined}
      >
        <span className="tab-bar-icon">{tab.icon(active === tab.id)}</span>
        <span className="tab-bar-label">{tab.label}</span>
      </button>
    ))}
  </nav>
);

// ── Section rule — hairline + micro label, the programme rhythm ──────────────
export const Rule = ({ label, accent, right }: { label: string; accent?: string; right?: ReactNode }) => (
  <div className="rule">
    <span className="rule-label" style={accent ? { color: accent } : undefined}>
      {label}
    </span>
    <span className="rule-line" />
    {right}
  </div>
);

/**
 * A timeline year — the unified tappable affordance. When an `onOpenYear` is
 * wired the year becomes a gold "link" chip (matching the honour-chip language)
 * that opens the year view; without one it degrades to the plain, calm year
 * label so the timeline never breaks where the doorway isn't available.
 */
export const YearTag = ({ year, onOpenYear }: { year: string; onOpenYear?: (year: string) => void }) =>
  onOpenYear ? (
    <button className="story-year story-year--link" onClick={() => onOpenYear(year)} aria-label={`Open ${year}`}>
      {year} <span aria-hidden="true">→</span>
    </button>
  ) : (
    <span className="story-year">{year}</span>
  );

// ── Honest-data atoms ────────────────────────────────────────────────────────

/** Tracks whether the device is offline, reacting to online/offline events. */
export function useOffline(): boolean {
  const [offline, setOffline] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    update();
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return offline;
}

/** Renders a quiet "saved copy" tag ONLY when the device is offline. */
export const StaleBadge = () => {
  const offline = useOffline();
  return offline ? (
    <span className="stale-badge" title="You're offline — showing the last copy this device saved">
      Offline · saved copy
    </span>
  ) : null;
};

export const EmptyNote = ({ children }: { children: ReactNode }) => (
  <p className="empty-note">{children}</p>
);

/** Sticky header for any detail/overlay: a back control that stays reachable
 *  no matter how far you've scrolled, plus an optional right slot (Share).
 *
 *  `trail` is the ancestor path under the current surface (e.g. ["Squad",
 *  "Gabriel"]) — rendered as a quiet breadcrumb only when the stack is two or
 *  more deep, so a multi-level drill always says "where am I" without shouting.
 */
export const DetailHeader = ({
  onBack,
  backLabel = 'Back',
  trail,
  right,
}: {
  onBack: () => void;
  backLabel?: string;
  trail?: string[];
  right?: ReactNode;
}) => (
  <div className="detail-header">
    <div className="detail-nav">
      <button className="back-btn" onClick={onBack} aria-label={backLabel === 'Back' ? 'Back' : `Back to ${backLabel}`}>
        ← {backLabel}
      </button>
      {trail && trail.length > 1 && (
        <nav className="detail-crumbs" aria-label="Where you are">
          {trail.map((crumb, i) => (
            <span key={`${crumb}-${i}`} className="detail-crumb">
              {i > 0 && <span className="detail-crumb-sep" aria-hidden="true">›</span>}
              {crumb}
            </span>
          ))}
        </nav>
      )}
    </div>
    {right}
  </div>
);

export const PHASE_LABEL: Record<MatchPhase, string> = {
  idle: 'Next up',
  pre: 'Matchday',
  live: 'Live',
  ht: 'Half-time',
  ft: 'Full-time',
};

/** "ARS 2 – 1 NEW"-style score line, opponent-aware of venue. */
export const ScoreLine = ({
  home,
  away,
  opponentShort,
  venue,
}: {
  home: number;
  away: number;
  opponentShort: string;
  venue?: string;
}) => {
  const ours = 'ARS';
  const left = venue === 'A' ? opponentShort : ours;
  const right = venue === 'A' ? ours : opponentShort;
  const leftScore = venue === 'A' ? away : home;
  const rightScore = venue === 'A' ? home : away;
  return (
    <div className="score-line">
      <span className="score-team">{left}</span>
      <span className="score-nums">
        {leftScore}
        <span className="score-dash">–</span>
        {rightScore}
      </span>
      <span className="score-team">{right}</span>
    </div>
  );
};
