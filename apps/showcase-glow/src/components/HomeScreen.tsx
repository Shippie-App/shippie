import { useMemo, useState } from 'react';
import { StatusBar, Botanical, CheckIcon, CameraIcon, ChevronRight } from './icons.tsx';
import type { Store } from '../store.ts';
import type { Tab } from './BottomNav.tsx';
import { metricScore } from '../lib/progress.ts';
import { checkConflicts, topConflict } from '../lib/conflicts.ts';
import { routineItem, stepsForTime } from '../lib/routine.ts';
import { isSensitiveProfile } from '../lib/recommendations.ts';

interface HomeProps {
  store: Store;
  onNavigate(tab: Tab): void;
  onStartCheckin(): void;
  onOpenShelf(): void;
  onOpenLibrary(): void;
  onOpenProfile(): void;
}

function greetingWord(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning,';
  if (h < 18) return 'Good afternoon,';
  return 'Good evening,';
}

function dateLine(week: number): string {
  const d = new Date();
  const day = d.toLocaleDateString('en-GB', { weekday: 'long' });
  const date = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
  return `${day} · ${date} · Week ${week}`;
}

/** Deterministic seasonal note — no weather API, works fully offline. */
function envNote(): string {
  const m = new Date().getMonth();
  if (m >= 4 && m <= 8) return 'Longer daylight this season — daily SPF matters more than any serum.';
  if (m >= 9 && m <= 10) return 'Cooling, drier air ahead — watch for tightness and lean into your barrier steps.';
  if (m === 11 || m <= 1) return 'Indoor heating dries the air — a humectant + occlusive at night helps hold moisture.';
  return 'Mild, changeable weather — keep your routine steady and let consistency do the work.';
}

export function HomeScreen({ store, onNavigate, onStartCheckin, onOpenShelf, onOpenLibrary, onOpenProfile }: HomeProps) {
  const week = store.checkins.length + 1;
  const amSteps = useMemo(() => stepsForTime(store.routine, 'am'), [store.routine]);
  const [done, setDone] = useState<Record<string, boolean>>({});
  const doneCount = amSteps.filter((s) => done[s.id]).length;
  const pct = amSteps.length ? Math.round((doneCount / amSteps.length) * 100) : 0;

  const latest = store.checkins[store.checkins.length - 1] ?? null;
  const sensitive = isSensitiveProfile([...store.profile.concerns, ...store.goals]);

  const topCaution = useMemo(() => {
    const items = ['am', 'pm']
      .flatMap((tod) => stepsForTime(store.routine, tod as 'am' | 'pm'))
      .map(routineItem);
    // de-dupe by id for a combined view
    const byId = new Map(items.map((i) => [i.id, i]));
    return topConflict(checkConflicts([...byId.values()], { sensitive }));
  }, [store.routine, sensitive]);

  const activeShelf = store.products.filter((p) => p.status !== 'archived' && p.status !== 'retired');

  const metrics: Array<{ label: string; value: number | null }> = [
    { label: 'Hydration', value: latest ? metricScore(latest.hydration) : null },
    { label: 'Texture', value: latest ? metricScore(latest.texture) : null },
    { label: 'Calm', value: latest ? metricScore(latest.redness) : null },
    { label: 'Barrier', value: latest ? metricScore(latest.sensitivity) : null },
  ];

  return (
    <div className="screen">
      <StatusBar />
      <div className="screen__scroll">
        <div className="greeting">
          <div>
            <div className="greeting__hi">{greetingWord()}</div>
            <div className="greeting__name">today.</div>
            <div className="greeting__date">{dateLine(week)}</div>
          </div>
          <button type="button" className="avatar" style={{ fontStyle: 'italic', cursor: 'pointer' }} onClick={onOpenProfile} aria-label="Your skin profile">
            g
          </button>
        </div>

        {/* Today · AM routine */}
        {amSteps.length > 0 ? (
          <div className="routine-card">
            <div className="routine-card__head">
              <div>
                <div className="eyebrow" style={{ margin: '0 0 6px' }}>
                  Today · AM Routine
                </div>
                <div className="routine-card__count">
                  {doneCount} of {amSteps.length} steps done
                </div>
              </div>
              <div className="ring">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="1.8" strokeLinecap="round">
                  <path d="M12 2a10 10 0 110 20A10 10 0 0112 2z" opacity=".2" fill="var(--accent)" stroke="none" />
                  <path d="M12 2a10 10 0 019.5 13.3" stroke="var(--accent)" strokeWidth="1.8" />
                </svg>
              </div>
            </div>
            <div className="progressbar">
              <div className="progressbar__fill" style={{ width: `${pct}%` }} />
            </div>
            {amSteps.map((s) => {
              const isDone = !!done[s.id];
              return (
                <button
                  key={s.id}
                  type="button"
                  className={`checkrow${isDone ? ' checkrow--done' : ''}`}
                  onClick={() => setDone((d) => ({ ...d, [s.id]: !d[s.id] }))}
                >
                  <span className={`checkrow__box${isDone ? ' checkrow__box--done' : ''}`}>
                    {isDone && <CheckIcon size={10} />}
                  </span>
                  <span className="checkrow__name">{s.name}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <button type="button" className="prompt-card" onClick={() => onNavigate('routine')} style={{ marginTop: 18 }}>
            <div className="prompt-card__icon">
              <CheckIcon size={14} stroke="var(--accent)" />
            </div>
            <div style={{ flex: 1 }}>
              <div className="prompt-card__title">Build your routine</div>
              <div className="prompt-card__sub">Add your AM &amp; PM steps to see them here</div>
            </div>
            <span className="prompt-card__cta">Start</span>
          </button>
        )}

        {/* Top routine caution */}
        {topCaution && (
          <div className={`conflict conflict--${topCaution.severity}`} style={{ margin: '14px 24px 0' }}>
            <span className="conflict__icon">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={topCaution.severity === 'hard' ? '#C44A3A' : '#C4872A'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0zM12 9v4M12 17h.01" />
              </svg>
            </span>
            <div className="conflict__text">
              <strong>{topCaution.title}.</strong> {topCaution.suggestion}
            </div>
          </div>
        )}

        {/* This week's skin */}
        <div className="section">
          <div className="eyebrow">This week's skin</div>
          <div className="metric-grid">
            {metrics.map((m) => (
              <div className="metric" key={m.label}>
                <div className="metric__val">{m.value ?? '—'}</div>
                <div className="metric__label">{m.label}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Shelf count + next action */}
        <button type="button" className="info-note" onClick={onOpenShelf} style={{ cursor: 'pointer' }}>
          <div className="prompt-card__icon" style={{ width: 36, height: 36, background: 'var(--accent-tint)' }}>
            <span className="serif" style={{ color: 'var(--accent)', fontStyle: 'italic', fontSize: 15 }}>
              {activeShelf.length}
            </span>
          </div>
          <div className="info-note__text" style={{ flex: 1 }}>
            {activeShelf.length === 0
              ? 'Your shelf is empty — scan or add a product to begin.'
              : `${activeShelf.length} product${activeShelf.length === 1 ? '' : 's'} on your shelf.`}
          </div>
          <ChevronRight stroke="#BCBAB5" />
        </button>

        {/* Learn entry */}
        <button type="button" className="learn-card" onClick={onOpenLibrary}>
          <div className="prompt-card__icon" style={{ width: 40, height: 40, background: 'var(--accent-tint)' }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 5a2 2 0 012-2h12a1 1 0 011 1v14a1 1 0 01-1 1H6a2 2 0 01-2-2zM8 7h7M8 11h7" />
            </svg>
          </div>
          <div style={{ flex: 1 }}>
            <div className="prompt-card__title">Learn your ingredients</div>
            <div className="info-note__text" style={{ marginTop: 2 }}>What each one does, when to use it, what pairs</div>
          </div>
          <ChevronRight stroke="#BCBAB5" />
        </button>

        {/* Environmental note */}
        <div className="info-note">
          <div className="prompt-card__icon" style={{ width: 36, height: 36, background: 'rgba(107,159,191,.12)' }}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#6B9FBF" strokeWidth="1.5" strokeLinecap="round">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
            </svg>
          </div>
          <div className="info-note__text">{envNote()}</div>
        </div>

        {/* Weekly check-in prompt */}
        <button type="button" className="prompt-card" onClick={onStartCheckin}>
          <div className="prompt-card__icon">
            <CameraIcon size={18} stroke="var(--accent)" />
          </div>
          <div style={{ flex: 1 }}>
            <div className="prompt-card__title">Weekly check-in ready</div>
            <div className="prompt-card__sub">Takes about 30 seconds</div>
          </div>
          <span className="prompt-card__cta">Start</span>
        </button>

        <Botanical />
        <div style={{ height: 24 }} />
      </div>
    </div>
  );
}
