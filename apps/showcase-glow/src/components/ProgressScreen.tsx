import { useMemo, useRef, useState } from 'react';
import type { ShippieIframeSdk } from '@shippie/iframe-sdk';
import { BackupCard } from '@shippie/showcase-kit-v2';
import { StatusBar, DownloadIcon, ChevronRight, PlusIcon } from './icons.tsx';
import { PhotoThumb } from './PhotoThumb.tsx';
import type { Store } from '../store.ts';
import { trendSeries, weeklyLetter, observations } from '../lib/progress.ts';
import { deriveInsights } from '../lib/insights.ts';
import { polishWeeklyLetter } from '../lib/ai.ts';
import { buildDermReportHtml, downloadDermReport } from '../lib/derm-report.ts';
import { createGlowBackupStore } from '../backup/controller.ts';
import { resolveLocalDb } from '../db/runtime.ts';

interface ProgressProps {
  store: Store;
  shippie: Pick<ShippieIframeSdk, 'ai'>;
  onToast(msg: string): void;
}

export function ProgressScreen({ store, shippie, onToast }: ProgressProps) {
  const series = useMemo(() => trendSeries(store.checkins), [store.checkins]);
  const maxComposite = Math.max(100, ...series.map((s) => s.composite));
  const [letter, setLetter] = useState<string | null>(null);
  const [letterSource, setLetterSource] = useState<'deterministic' | 'ai'>('deterministic');
  const [polishing, setPolishing] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const backupStore = useMemo(() => createGlowBackupStore(resolveLocalDb()), []);
  const insights = useMemo(() => deriveInsights(store.checkins, store.products), [store.checkins, store.products]);
  const baseLetter = useMemo(() => weeklyLetter(store.checkins), [store.checkins]);
  const shown = letter ?? baseLetter;

  const polish = async () => {
    setPolishing(true);
    const r = await polishWeeklyLetter(shippie, store.checkins, observations(store.checkins));
    setLetter(r.text);
    setLetterSource(r.source === 'ai' ? 'ai' : 'deterministic');
    setPolishing(false);
    if (r.source !== 'ai') onToast('AI unavailable — showing your local letter.');
  };

  const exportReport = async () => {
    const html = buildDermReportHtml({
      profile: store.profile,
      goals: store.goals,
      products: store.products,
      routine: store.routine,
      checkins: store.checkins,
      photos: store.photos,
      generatedAt: new Date().toLocaleString('en-GB'),
    });
    const filename = downloadDermReport(html);
    await store.recordExport(store.checkins.length, baseLetter);
    onToast(`Saved ${filename}`);
  };

  return (
    <div className="screen">
      <StatusBar />
      <div className="screen__scroll">
        <div className="screen-head">
          <h1>Progress</h1>
          <span className="screen-head__tag">{store.checkins.length} weeks</span>
        </div>

        {store.checkins.length === 0 ? (
          <div className="empty">
            <h3>No check-ins yet</h3>
            <p>Log your first weekly check-in from Home and your trend, skin letter, and photo log will appear here.</p>
          </div>
        ) : (
          <>
            <div className="section">
              <div className="eyebrow">Barrier &amp; comfort</div>
              <div className="bars">
                {series.map((s, i) => {
                  const last = i === series.length - 1;
                  return (
                    <div className="bars__col" key={s.week}>
                      <div
                        className="bars__bar"
                        style={{
                          height: `${Math.max(8, (s.composite / maxComposite) * 92)}px`,
                          background: last ? 'var(--accent)' : `rgba(196,132,154,${0.32 + (i / series.length) * 0.55})`,
                        }}
                      />
                      <span className={`bars__label${last ? ' bars__label--now' : ''}`}>
                        W{s.week}
                        {last ? ' ↑' : ''}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {insights.length > 0 && (
              <div className="section">
                <div className="eyebrow">Worth noticing</div>
                <div className="obs">
                  {insights.map((ins) => (
                    <div className="obs__item" key={ins.id}>
                      <span className="obs__dot" style={{ background: ins.tone === 'positive' ? 'var(--accent)' : 'var(--caution)' }} />
                      <div className="obs__text">{ins.text}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="skin-letter">
              <div className="eyebrow" style={{ marginBottom: 12 }}>
                Week {store.checkins.length} · Skin letter
              </div>
              <div className="skin-letter__quote">&ldquo;</div>
              <p className="skin-letter__body">{shown}</p>
              {store.prefs.aiConsent && (
                <button
                  type="button"
                  className="btn-ghost"
                  style={{ marginTop: 14, width: 'auto', padding: '8px 14px', display: 'inline-block' }}
                  onClick={polish}
                  disabled={polishing}
                >
                  {polishing ? 'Polishing…' : letterSource === 'ai' ? 'Re-polish with AI' : 'Polish with AI'}
                </button>
              )}
              {letterSource === 'ai' && <div className="ai-pill">Polished by AI · from aggregate scores only</div>}
            </div>
          </>
        )}

        <div className="section">
          <div className="eyebrow">Photo log</div>
          <div className="photo-row">
            {store.photos.map((p) => (
              <PhotoThumb key={p.id} photo={p} />
            ))}
            <button type="button" className="photo-add" onClick={() => fileRef.current?.click()} aria-label="Add photo">
              <PlusIcon size={18} stroke="#C4C0BB" strokeWidth={1.5} />
            </button>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            capture="user"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void store.addPhoto(f, store.checkins.length || undefined);
              e.target.value = '';
            }}
          />
          <p style={{ fontSize: 11, color: 'var(--faint)', margin: '10px 2px 0', lineHeight: 1.5 }}>
            Photos stay on your device and are never sent to AI.
          </p>
        </div>

        <button type="button" className="export-row" onClick={exportReport}>
          <DownloadIcon stroke="#7A7570" />
          <div className="export-row__main">
            <div className="export-row__title">Export derm prep report</div>
            <div className="export-row__sub">{store.checkins.length}-week summary · printable HTML</div>
          </div>
          <ChevronRight stroke="#BCBAB5" />
        </button>

        <BackupCard appSlug="glow" store={backupStore} />

        <div style={{ height: 24 }} />
      </div>
    </div>
  );
}
