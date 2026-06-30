import { useMemo, useState } from 'react';
import type { ChiwitState } from '../lib/store';
import { clinicianSummaryText } from '../lib/summary';
import { BackupPanel } from '../components/BackupPanel.tsx';

interface DataScreenProps {
  state: ChiwitState;
  setState: React.Dispatch<React.SetStateAction<ChiwitState>>;
}

interface ExportOptions {
  startDate?: string;
  endDate?: string;
  includeJournal: boolean;
  includeLetters: boolean;
}

function therapyExportText(state: ChiwitState, options: ExportOptions): string {
  const lines: string[] = [];
  lines.push('CHIWIT CHECK-IN EXPORT');
  lines.push(`Generated: ${new Date().toLocaleDateString('en-GB', { dateStyle: 'long' })}`);
  lines.push('');
  lines.push('MOOD LOG');

  const sortedDates = Object.keys(state.days)
    .filter((date) => (!options.startDate || date >= options.startDate) && (!options.endDate || date <= options.endDate))
    .sort();
  for (const date of sortedDates) {
    const day = state.days[date];
    if (!day) continue;
    const parts: string[] = [date];
    if (day.mood) parts.push(`mood: ${day.mood}`);
    if (day.energy) parts.push(`energy: ${day.energy}`);
    const things = Object.values(day.things).map((t) => `${t.kind}: ${t.action}`);
    if (things.length > 0) parts.push(things.join(', '));
    if (day.symptoms && day.symptoms.length > 0) {
      parts.push(`symptoms: ${day.symptoms.map((s) => s.label).join(', ')}`);
    }
    if (options.includeJournal && day.journal.length > 0) {
      parts.push(`journal: ${day.journal.map((j) => j.text).join(' | ')}`);
    }
    lines.push(parts.join(' — '));
  }

  if (options.includeLetters) {
    lines.push('');
    lines.push('LETTERS');
    for (const letter of state.letters) {
      if (options.startDate && letter.weekEnding < options.startDate) continue;
      if (options.endDate && letter.weekEnding > options.endDate) continue;
      lines.push(`Week ending ${letter.weekEnding}:`);
      lines.push(letter.body);
      lines.push('');
    }
  }

  return lines.join('\n');
}

export function DataScreen({ state, setState }: DataScreenProps) {
  const moodCount = useMemo(
    () => Object.values(state.days).filter((d) => d.mood).length,
    [state.days]
  );
  const journalCount = useMemo(
    () => Object.values(state.days).reduce((sum, d) => sum + d.journal.length, 0),
    [state.days]
  );
  const medCount = useMemo(
    () => Object.values(state.days).filter((d) => d.things['medication']).length,
    [state.days]
  );
  const momentCount = state.moments?.length ?? 0;
  const symptomCount = useMemo(
    () => Object.values(state.days).reduce((sum, d) => sum + (d.symptoms?.length ?? 0), 0),
    [state.days]
  );
  const energyCount = useMemo(
    () => Object.values(state.days).filter((d) => d.energy).length,
    [state.days]
  );
  const practiceCount = useMemo(
    () => Object.values(state.days).reduce((sum, d) => sum + Object.keys(d.practices ?? {}).length, 0),
    [state.days]
  );

  const [summaryDone, setSummaryDone] = useState(false);
  const [includeJournal, setIncludeJournal] = useState(false);
  const [includeLetters, setIncludeLetters] = useState(true);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const exportOptions: ExportOptions = { startDate: startDate || undefined, endDate: endDate || undefined, includeJournal, includeLetters };
  const exportPreview = useMemo(() => therapyExportText(state, exportOptions), [state, startDate, endDate, includeJournal, includeLetters]);

  function downloadClinicianSummary() {
    const text = clinicianSummaryText(state);
    const blob = new Blob([text], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chiwit-weekly-summary-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);

    setState((prev) => ({
      ...prev,
      exports: [...prev.exports, { kind: 'clinician-summary', at: Date.now() }],
    }));
    setSummaryDone(true);
  }

  function downloadTherapyExport() {
    const text = exportPreview;
    const blob = new Blob([text], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chiwit-export-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);

    setState((prev) => ({
      ...prev,
      exports: [...prev.exports, { kind: 'therapy-export', at: Date.now() }],
    }));
  }

  return (
    <div className="chiwit-screen chiwit-data">
      <h2 className="chiwit-data__title">your information,{'\n'}plain and yours</h2>

      <div className="chiwit-data__cols">
        <div className="chiwit-data__col">
      {/* What's stored — tucked behind a disclosure so the screen stays calm
          and leads with what you can do, not a long inventory. */}
      <details className="chiwit-data__stored">
        <summary className="chiwit-data__stored-summary">what's stored — all on this phone, never shared</summary>
      {/* Legend */}
      <div className="chiwit-data__legend">
        <div className="chiwit-data__legend-row">
          <span className="chiwit-data__dot" style={{ background: '#A84136' }} />
          <span>on this phone, always yours, never shared</span>
        </div>
        <div className="chiwit-data__legend-row">
          <span className="chiwit-data__dot" style={{ background: '#8A5470' }} />
          <span>sealed — only you hold the key</span>
        </div>
        <div className="chiwit-data__legend-row">
          <span className="chiwit-data__dot" style={{ background: '#9A5F30' }} />
          <span>shared with someone you chose</span>
        </div>
      </div>

      {/* Items */}
      <ul className="chiwit-data__items">
        <li className="chiwit-data__item">
          <span className="chiwit-data__item-label">mood entries</span>
          <span className="chiwit-data__badge chiwit-data__badge--coral">on this phone</span>
          <span className="chiwit-data__item-count">{moodCount}</span>
        </li>
        <li className="chiwit-data__item">
          <span className="chiwit-data__item-label">journal &amp; voice notes</span>
          <span className="chiwit-data__badge chiwit-data__badge--coral">on this phone</span>
          <span className="chiwit-data__item-count">{journalCount}</span>
        </li>
        <li className="chiwit-data__item">
          <span className="chiwit-data__item-label">medication logs</span>
          <span className="chiwit-data__badge chiwit-data__badge--coral">on this phone</span>
          <span className="chiwit-data__item-count">{medCount}</span>
        </li>
        <li className="chiwit-data__item">
          <span className="chiwit-data__item-label">sunday letters</span>
          <span className="chiwit-data__badge chiwit-data__badge--coral">on this phone</span>
          <span className="chiwit-data__item-count">{state.letters.length}</span>
        </li>
        <li className="chiwit-data__item">
          <span className="chiwit-data__item-label">pattern observations</span>
          <span className="chiwit-data__badge chiwit-data__badge--coral">on this phone</span>
          <span className="chiwit-data__item-count">{state.dismissedObservations.length}</span>
        </li>
        <li className="chiwit-data__item">
          <span className="chiwit-data__item-label">mindful moments</span>
          <span className="chiwit-data__badge chiwit-data__badge--coral">on this phone</span>
          <span className="chiwit-data__item-count">{momentCount}</span>
        </li>
        <li className="chiwit-data__item">
          <span className="chiwit-data__item-label">steadying practices</span>
          <span className="chiwit-data__badge chiwit-data__badge--coral">on this phone</span>
          <span className="chiwit-data__item-count">{practiceCount}</span>
        </li>
        <li className="chiwit-data__item">
          <span className="chiwit-data__item-label">energy notes</span>
          <span className="chiwit-data__badge chiwit-data__badge--coral">on this phone</span>
          <span className="chiwit-data__item-count">{energyCount}</span>
        </li>
        <li className="chiwit-data__item">
          <span className="chiwit-data__item-label">symptom notes</span>
          <span className="chiwit-data__badge chiwit-data__badge--coral">on this phone</span>
          <span className="chiwit-data__item-count">{symptomCount}</span>
        </li>
        <li className="chiwit-data__item">
          <span className="chiwit-data__item-label">calm reflection</span>
          {state.aiConsent ? (
            <span className="chiwit-data__badge chiwit-data__badge--amber">counts leave, with your ok</span>
          ) : (
            <span className="chiwit-data__badge chiwit-data__badge--coral">off — nothing leaves</span>
          )}
        </li>
        <li className="chiwit-data__item">
          <span className="chiwit-data__item-label">encrypted backup</span>
          <span className="chiwit-data__badge chiwit-data__badge--plum">sealed</span>
        </li>
        {state.exports.length > 0 && (
          <li className="chiwit-data__item">
            <span className="chiwit-data__item-label">check-in exports</span>
            <span className="chiwit-data__badge chiwit-data__badge--amber">was shared</span>
            <span className="chiwit-data__item-count">{state.exports.length}</span>
          </li>
        )}
      </ul>
      </details>
        </div>

        <div className="chiwit-data__col">
      {/* Therapy export */}
      <div className="chiwit-data__export">
        <p className="chiwit-data__section-label">Download a copy</p>
        <div className="chiwit-export-controls">
          <label>
            <span>from</span>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </label>
          <label>
            <span>to</span>
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </label>
          <label className="chiwit-export-check">
            <input type="checkbox" checked={includeJournal} onChange={(e) => setIncludeJournal(e.target.checked)} />
            <span>include journal</span>
          </label>
          <label className="chiwit-export-check">
            <input type="checkbox" checked={includeLetters} onChange={(e) => setIncludeLetters(e.target.checked)} />
            <span>include letters</span>
          </label>
        </div>
        <pre className="chiwit-export-preview">{exportPreview.slice(0, 900)}</pre>
        <button
          type="button"
          className="chiwit-btn-ghost"
          onClick={downloadTherapyExport}
        >
          download check-in export
        </button>
      </div>

      {/* Opt-in AI — a gentle weekly reflection, off by default */}
      <div className="chiwit-data__ai-toggle">
        <div className="chiwit-data__ai-copy">
          <p className="chiwit-data__section-label">Calm reflection</p>
          <p className="chiwit-data__ai-note">
            <em>
              {state.aiConsent
                ? 'on — Chiwit can reflect your week from counts only, with your ok. your letter is always here too.'
                : 'off — nothing leaves this phone. your weekly letter is written here, on device, either way.'}
            </em>
          </p>
        </div>
        <button
          type="button"
          className={`chiwit-data__ai-switch ${state.aiConsent ? 'is-on' : ''}`}
          role="switch"
          aria-checked={state.aiConsent ?? false}
          onClick={() => setState((prev) => ({ ...prev, aiConsent: !prev.aiConsent }))}
        >
          {state.aiConsent ? 'on' : 'off'}
        </button>
      </div>

      {/* Vault backup panel */}
      <BackupPanel />

      {/* Clinician weekly summary */}
      <div className="chiwit-data__export">
        <button
          type="button"
          className="chiwit-btn-ghost"
          onClick={downloadClinicianSummary}
        >
          download weekly summary
        </button>
        {summaryDone && (
          <p className="chiwit-data__export-note">
            <em>saved to your downloads — yours to share, or not.</em>
          </p>
        )}
      </div>
        </div>
      </div>

      {/* Footer */}
      <p className="chiwit-data__footer">
        <em>
          the key that unlocks your backup lives only on your devices. we hold an envelope we cannot open.
        </em>
      </p>
    </div>
  );
}
