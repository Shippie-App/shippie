/**
 * Settings — theme switcher, default unit, data export, coach access, about.
 */
import { useState } from 'react';
import { useLift, type ThemeName } from '../state/lift-state.tsx';
import { useEscapeKey } from '../lib/use-escape-key.ts';
import { gatherAllData } from '../db/queries.ts';
import { buildPassport, buildSetsCsv } from '../utils/export.ts';
import type { Unit } from '../db/schema.ts';
import { PlateTool } from '../components/PlateTool.tsx';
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

const THEMES: { id: ThemeName; label: string; hint: string }[] = [
  { id: 'iron', label: 'Iron', hint: 'Default — barbell halogen' },
  { id: 'chalk', label: 'Chalk', hint: 'Bright training notebook' },
  { id: 'clay', label: 'Clay', hint: 'Warm, expressive' },
  { id: 'signal', label: 'Signal', hint: 'High-visibility gym mode' },
];

export function SettingsPage() {
  const lift = useLift();
  const [exporting, setExporting] = useState(false);
  const [showPlateTool, setShowPlateTool] = useState(false);
  useEscapeKey(lift.closeOverlay);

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

  async function exportCsv() {
    if (exporting) return;
    setExporting(true);
    try {
      const all = await gatherAllData(lift.db);
      const stepWorkout = new Map(all.steps.map((s) => [s.id, s.workout_id]));
      const exerciseName = new Map(all.exercises.map((e) => [e.id, e.name]));
      const stepExercise = new Map(all.steps.map((s) => [s.id, exerciseName.get(s.exercise_id) ?? s.exercise_id]));
      const csv = buildSetsCsv(
        all.sets,
        (stepId) => stepWorkout.get(stepId) ?? '',
        (stepId) => stepExercise.get(stepId) ?? '',
      );
      const stamp = new Date().toISOString().slice(0, 10);
      downloadFile(`lift-sets-${stamp}.csv`, 'text/csv', csv);
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="lift-page" role="dialog" aria-modal="true" aria-labelledby="settings-title">
      <header className="lift-settings__head">
        <h1 id="settings-title" className="lift-h1">Settings</h1>
        <button
          type="button"
          className="lift-settings__close"
          onClick={() => lift.closeOverlay()}
          aria-label="Close settings"
        >
          Done
        </button>
      </header>

      <section className="lift-settings__section">
        <p className="lift-section-label">Theme</p>
        <ul className="lift-settings__theme-list">
          {THEMES.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                className={`lift-settings__theme-row ${lift.theme === t.id ? 'lift-settings__theme-row--active' : ''}`}
                onClick={() => lift.setTheme(t.id)}
                aria-pressed={lift.theme === t.id}
              >
                <span className="lift-settings__theme-name">{t.label}</span>
                <span className="lift-settings__theme-hint">{t.hint}</span>
                <span className={`lift-settings__theme-dot lift-settings__theme-dot--${t.id}`} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="lift-settings__section">
        <p className="lift-section-label">Default unit</p>
        <div className="lift-settings__unit-row">
          {(['kg', 'lb'] as Unit[]).map((u) => (
            <button
              key={u}
              type="button"
              className={`lift-chip ${lift.defaultUnit === u ? 'lift-chip--active' : ''}`}
              onClick={() => lift.setDefaultUnit(u)}
              aria-pressed={lift.defaultUnit === u}
            >
              {u}
            </button>
          ))}
        </div>
        <p className="lift-settings__hint">
          Past sets keep their original unit. New sets default to {lift.defaultUnit}.
        </p>
      </section>

      <section className="lift-settings__section">
        <p className="lift-section-label">Print report</p>
        <button
          type="button"
          className="lift-secondary-btn"
          onClick={() => lift.openOverlay({ kind: 'print' })}
        >
          Open printable report
        </button>
        <p className="lift-settings__hint">
          Current bests and a 6-week trend, formatted for print or save-as-PDF.
        </p>
      </section>

      <section className="lift-settings__section">
        <p className="lift-section-label">Your data</p>
        <div className="lift-settings__export-row">
          <button type="button" className="lift-secondary-btn" onClick={exportPassport} disabled={exporting}>
            Export all (JSON)
          </button>
          <button type="button" className="lift-secondary-btn" onClick={exportCsv} disabled={exporting}>
            Export sets (CSV)
          </button>
        </div>
        <p className="lift-settings__hint">
          A complete <code>lift.v1</code> data passport, or a flat CSV of every set.
          It's your training history — take it anywhere.
        </p>
      </section>

      <section className="lift-settings__section">
        <p className="lift-section-label">Vault backup</p>
        <VaultBackupPanel onRestored={() => window.location.reload()} />
        <p className="lift-settings__hint">
          Optional. One Shippie Vault recovery phrase can restore years of workouts,
          coach memory, preferences, targets, and any other app backups that use Vault.
        </p>
      </section>

      <section className="lift-settings__section">
        <p className="lift-section-label">Coaching</p>
        <div className="lift-settings__toggle-row">
          <label className="lift-settings__toggle-label" htmlFor="ai-coaching-toggle">
            <span className="lift-settings__toggle-text">Natural-language coaching (optional)</span>
            <input
              id="ai-coaching-toggle"
              type="checkbox"
              className="lift-settings__toggle"
              checked={lift.aiCoaching}
              onChange={(e) => lift.setAiCoaching(e.target.checked)}
            />
          </label>
        </div>
        <p className="lift-settings__hint">
          When on, your coach read is rephrased in plain language using abstract training signals —
          last set scheme, readiness band, and load band. No health data is shared. Falls back to
          on-device coaching when unavailable. Nothing required — the deterministic coaching always
          works offline.
        </p>
      </section>

      <section className="lift-settings__section">
        <p className="lift-section-label">Tools</p>
        <button
          type="button"
          className="lift-secondary-btn"
          onClick={() => setShowPlateTool(true)}
        >
          Plate calculator
        </button>
        <p className="lift-settings__hint">
          Load any bar — type a target weight and see plates per side.
        </p>
      </section>

      <section className="lift-settings__section">
        <p className="lift-section-label">Coach access</p>
        <p className="lift-settings__hint">
          Optional. You can share a <strong>read-only</strong> view with a coach through a
          private sealed-cloud space — they see your sessions and PRs, never edit them, and
          you can revoke it any time. Lift works fully without this; nothing syncs unless you
          turn it on.
        </p>
        <button
          type="button"
          className="lift-secondary-btn"
          onClick={() => {
            try {
              // The sealed-cloud space panel is container-mediated.
              (window as unknown as { shippie?: { data?: { openPanel?: () => void } } }).shippie?.data?.openPanel?.();
            } catch {
              // standalone / no container — no-op
            }
          }}
        >
          Manage sharing
        </button>
      </section>

      <section className="lift-settings__section lift-settings__about">
        <p className="lift-section-label">About</p>
        <p className="lift-settings__about-text">
          Lift is a private strength tracker. Every set, every PR, every photo lives
          on this device. Nothing is uploaded.
        </p>
      </section>

      {showPlateTool ? (
        <PlateTool defaultUnit={lift.defaultUnit} onClose={() => setShowPlateTool(false)} />
      ) : null}
    </div>
  );
}
