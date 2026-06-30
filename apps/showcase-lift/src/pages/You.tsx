/**
 * You screen — profile, theme switcher, unit, data export, coaching toggle.
 * Matches design screen 10 exactly.
 */
import { useState } from 'react';
import { useLift, type ThemeName } from '../state/lift-state.tsx';
import { gatherAllData } from '../db/queries.ts';
import { buildPassport } from '../utils/export.ts';
import type { Unit } from '../db/schema.ts';
import { getActiveWeekIndex } from '../lib/plan-view.ts';
import { VaultBackupPanel } from '../components/VaultBackupPanel.tsx';

function downloadFile(name: string, mime: string, contents: string): void {
  try {
    const blob = new Blob([contents], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch {
    // download blocked (sandboxed iframe) — best-effort only
  }
}

const THEMES: { id: ThemeName; label: string }[] = [
  { id: 'iron', label: 'Iron' },
  { id: 'chalk', label: 'Chalk' },
  { id: 'clay', label: 'Clay' },
  { id: 'signal', label: 'Signal' },
];

export function YouPage(): React.ReactElement {
  const lift = useLift();
  const [exporting, setExporting] = useState(false);

  // Derive name from profile
  const name = lift.profile?.name ?? 'Athlete';

  // Derive "Week N of M · {blockName}" sub — uses shared getActiveWeekIndex so Plan + You always agree
  const firstProgram = lift.programs[0] ?? null;
  const totalWeeks = firstProgram?.weeks ?? 0;
  const activeWeekIndex = getActiveWeekIndex(lift.activePlanWeeks);
  const currentWeek = lift.activePlanWeeks.length > 0 ? activeWeekIndex + 1 : 0;
  const blockName = firstProgram?.name ?? 'Your block';
  const sub = currentWeek > 0 && totalWeeks > 0
    ? `Week ${currentWeek} of ${totalWeeks} · ${blockName}`
    : blockName || 'No active block';

  async function exportPassport() {
    if (exporting) return;
    setExporting(true);
    try {
      const all = await gatherAllData(lift.db);
      const passport = buildPassport({ ...all, exportedAt: new Date().toISOString() });
      const stamp = new Date().toISOString().slice(0, 10);
      downloadFile(`lift-data-${stamp}.json`, 'application/json', JSON.stringify(passport, null, 2));
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="lift-page">
      {/* Name + sub */}
      <h1 className="lift-you__name">{name}</h1>
      <p className="lift-you__sub">{sub}</p>

      {/* Theme section */}
      <p className="lift-you__section-label">Theme</p>
      <div className="lift-you__theme-row">
        {THEMES.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`lift-you__theme-pill${lift.theme === t.id ? ' lift-you__theme-pill--active' : ''}`}
            onClick={() => lift.setTheme(t.id)}
            aria-pressed={lift.theme === t.id}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Default unit card */}
      <div className="lift-you__card">
        <div className="lift-you__card-row">
          <div>
            <p className="lift-you__card-label">Default unit</p>
            <p className="lift-you__card-sub">Used for all weight logging</p>
          </div>
          <div className="lift-you__unit-pills">
            {(['kg', 'lb'] as Unit[]).map((u) => (
              <button
                key={u}
                type="button"
                className={`lift-you__unit-pill${lift.defaultUnit === u ? ' lift-you__unit-pill--active' : ''}`}
                onClick={() => lift.setDefaultUnit(u)}
                aria-pressed={lift.defaultUnit === u}
              >
                {u}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Your data card */}
      <div className="lift-you__card" style={{ cursor: 'pointer' }} onClick={exportPassport} role="button" tabIndex={0}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') void exportPassport(); }}>
        <div className="lift-you__card-row">
          <div>
            <p className="lift-you__card-label">Your data</p>
            <p className="lift-you__card-sub">
              Export everything — it's your training history, take it anywhere.
            </p>
          </div>
          <button
            type="button"
            className="lift-you__download-btn"
            onClick={(e) => { e.stopPropagation(); void exportPassport(); }}
            disabled={exporting}
            aria-label="Download data export"
          >
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 3v13" />
              <path d="M7 11l5 5 5-5" />
              <path d="M5 20h14" />
            </svg>
          </button>
        </div>
      </div>

      <div className="lift-you__card" style={{ marginTop: 8 }}>
        <div>
          <p className="lift-you__card-label">Vault backup</p>
          <p className="lift-you__card-sub">
            One Shippie Vault for every app, with Lift stored as an encrypted app backup.
          </p>
        </div>
        <VaultBackupPanel onRestored={() => window.location.reload()} />
      </div>

      {/* Natural-language coaching card */}
      <div className="lift-you__card" style={{ marginTop: 8 }}>
        <div className="lift-you__toggle-wrap">
          <div>
            <p className="lift-you__card-label">Natural-language coaching</p>
            <p className="lift-you__card-sub">
              Only sends abstract training signals — never health data. Works fully offline too.
            </p>
          </div>
          <input
            type="checkbox"
            className="lift-you__toggle"
            checked={lift.aiCoaching}
            onChange={(e) => lift.setAiCoaching(e.target.checked)}
            aria-label="Enable natural-language coaching"
          />
        </div>
      </div>

      {/* Divider */}
      <hr style={{ border: 'none', borderTop: '1px solid var(--lift-border)', margin: '24px 0 16px' }} />

      {/* Footer */}
      <div className="lift-you__footer">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" style={{ color: 'var(--lift-text-muted)', flexShrink: 0, marginTop: 1 }} aria-hidden="true">
          <rect x="3" y="11" width="18" height="11" rx="2" />
          <path d="M7 11V7a5 5 0 0 1 10 0v4" />
        </svg>
        <p className="lift-you__footer-text">
          About — everything lives on this device. Nothing is uploaded. Lift 1.0 · June 2026.
        </p>
      </div>

      {/* Rebuild my plan */}
      <button
        type="button"
        className="lift-you__rebuild"
        onClick={() => {
          lift.resetOnboarding();
          lift.setMainTab('today');
        }}
      >
        Rebuild my plan
      </button>
    </div>
  );
}
