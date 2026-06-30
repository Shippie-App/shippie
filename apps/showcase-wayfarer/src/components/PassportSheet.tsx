import { useState, useRef } from 'react';
import type { ShippieLocalDb } from '@shippie/local-runtime-contract';
import type { PassportRow } from '../db/schema.ts';
import { setPassport, setPassportPreferences, clearAllData } from '../db/queries.ts';
import { exportAll, triggerExportDownload, importAll } from '../lib/export.ts';
import { BottomSheet } from './BottomSheet.tsx';
import { BackupPanel } from './BackupPanel.tsx';

interface PassportSheetProps {
  db: ShippieLocalDb;
  onSelect: (code: string, name: string, flag: string) => void;
  onClose: () => void;
  onPassportChange?: (passport: PassportRow) => void;
  onDataCleared?: () => void;
  currentCode?: string;
  passport?: PassportRow | null;
}

const NATIONALITIES = [
  { code: 'GB', name: 'British', flag: '🇬🇧' },
  { code: 'US', name: 'American', flag: '🇺🇸' },
  { code: 'AU', name: 'Australian', flag: '🇦🇺' },
  { code: 'CA', name: 'Canadian', flag: '🇨🇦' },
  { code: 'DE', name: 'German', flag: '🇩🇪' },
  { code: 'IN', name: 'Indian', flag: '🇮🇳' },
  { code: 'FR', name: 'French', flag: '🇫🇷' },
  { code: 'JP', name: 'Japanese', flag: '🇯🇵' },
  { code: 'BR', name: 'Brazilian', flag: '🇧🇷' },
  { code: 'MX', name: 'Mexican', flag: '🇲🇽' },
  { code: 'NL', name: 'Dutch', flag: '🇳🇱' },
  { code: 'ES', name: 'Spanish', flag: '🇪🇸' },
];

const CURRENCIES = [
  { code: 'GBP', label: 'GBP — British Pound' },
  { code: 'USD', label: 'USD — US Dollar' },
  { code: 'EUR', label: 'EUR — Euro' },
  { code: 'AUD', label: 'AUD — Australian Dollar' },
  { code: 'CAD', label: 'CAD — Canadian Dollar' },
  { code: 'JPY', label: 'JPY — Japanese Yen' },
  { code: 'INR', label: 'INR — Indian Rupee' },
  { code: 'BRL', label: 'BRL — Brazilian Real' },
  { code: 'MXN', label: 'MXN — Mexican Peso' },
  { code: 'SGD', label: 'SGD — Singapore Dollar' },
  { code: 'CHF', label: 'CHF — Swiss Franc' },
  { code: 'NZD', label: 'NZD — New Zealand Dollar' },
];

const INTERESTS = [
  { slug: 'food',         label: 'Food' },
  { slug: 'history',      label: 'History' },
  { slug: 'nightlife',    label: 'Nightlife' },
  { slug: 'nature',       label: 'Nature' },
  { slug: 'art',          label: 'Art' },
  { slug: 'markets',      label: 'Markets' },
  { slug: 'coffee',       label: 'Coffee' },
  { slug: 'architecture', label: 'Architecture' },
  { slug: 'music',        label: 'Music' },
  { slug: 'outdoors',     label: 'Outdoors' },
  { slug: 'shopping',     label: 'Shopping' },
  { slug: 'wellness',     label: 'Wellness' },
];

type View = 'settings' | 'nationality';

export function PassportSheet({
  db,
  onSelect,
  onClose,
  onPassportChange,
  onDataCleared,
  currentCode,
  passport,
}: PassportSheetProps) {
  const [view, setView] = useState<View>(() => (passport ? 'settings' : 'nationality'));
  const [clearTap, setClearTap] = useState<0 | 1>(0);
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Preferences: parse from the passport row; keep local state for optimistic toggle
  const [selectedInterests, setSelectedInterests] = useState<Set<string>>(() => {
    if (!passport?.preferences) return new Set<string>();
    return new Set(passport.preferences.split(',').map((s) => s.trim()).filter(Boolean));
  });

  const homeCurrency = passport?.home_currency ?? 'GBP';

  const handleCurrencyChange = async (e: React.ChangeEvent<HTMLSelectElement>) => {
    if (!passport) return;
    const updated = await setPassport(db, {
      nationality_code: passport.nationality_code,
      nationality_name: passport.nationality_name,
      flag: passport.flag,
      home_currency: e.target.value,
      preferences: passport.preferences ?? null,
    });
    onPassportChange?.(updated);
  };

  const handleInterestToggle = async (slug: string) => {
    const next = new Set(selectedInterests);
    if (next.has(slug)) {
      next.delete(slug);
    } else {
      next.add(slug);
    }
    setSelectedInterests(next);
    const updated = await setPassportPreferences(db, Array.from(next));
    onPassportChange?.(updated);
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const data = await exportAll(db);
      triggerExportDownload(data);
    } finally {
      setExporting(false);
    }
  };

  const handleImportClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    try {
      const text = await file.text();
      const json: unknown = JSON.parse(text);
      await importAll(db, json);
      onDataCleared?.(); // Trigger a reload in the parent
    } catch {
      // Silently swallow parse/validation errors — the user will see nothing changed
    } finally {
      setImporting(false);
      // Reset the file input so the same file can be imported again
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleClearFirstTap = () => {
    setClearTap(1);
  };

  const handleClearConfirm = async () => {
    await clearAllData(db);
    setClearTap(0);
    onDataCleared?.();
    onClose();
  };

  const handleClearCancel = () => {
    setClearTap(0);
  };

  const handleNationalitySelect = (code: string, name: string, flag: string) => {
    onSelect(code, name, flag);
    setView('settings');
  };

  return (
    <BottomSheet open onClose={onClose} testId="passport-sheet">
        {view === 'nationality' ? (
          /* Nationality picker */
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 18 }}>
              <button
                onClick={() => setView('settings')}
                style={{ background: 'none', border: 'none', fontFamily: 'inherit', fontSize: 13, fontWeight: 600, color: '#c47a0a', cursor: 'pointer', padding: 0 }}
              >
                ← Back
              </button>
              <div style={{ fontFamily: "'DM Serif Display', serif", fontStyle: 'italic', fontSize: 26, color: '#0e0e0e' }}>
                Your passport
              </div>
            </div>
            <div style={{ fontSize: 13, color: '#9a9590', marginBottom: 18 }}>
              Sets visa info everywhere. Declared once, never sent anywhere.
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
              {NATIONALITIES.map((n) => (
                <button
                  key={n.code}
                  data-testid={`nationality-${n.code}`}
                  onClick={() => handleNationalitySelect(n.code, n.name, n.flag)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 12,
                    width: '100%', textAlign: 'left',
                    background: n.code === currentCode ? '#f0ede8' : '#fff',
                    border: '1px solid #e2ddd8', borderRadius: 14,
                    padding: '14px 16px', cursor: 'pointer', fontFamily: 'inherit',
                  }}
                >
                  <span style={{ fontSize: 22 }}>{n.flag}</span>
                  <span style={{ fontSize: 15, fontWeight: 600, color: '#0e0e0e' }}>{n.name}</span>
                </button>
              ))}
            </div>
            <div aria-label="built on Shippie" style={{ textAlign: 'center', fontSize: 11, color: '#b8b3ad', marginTop: 22, letterSpacing: '.04em' }}>
              built on <a href="https://shippie.app" target="_blank" rel="noreferrer" style={{ color: 'inherit', fontWeight: 700 }}>Shippie</a> · local-first, no account
            </div>
          </>
        ) : (
          /* Settings surface */
          <>
            <div style={{ fontFamily: "'DM Serif Display', serif", fontStyle: 'italic', fontSize: 26, color: '#0e0e0e', marginBottom: 18 }}>
              Passport &amp; settings
            </div>

            {/* Nationality */}
            <div style={{ marginBottom: 14 }}>
              <div style={{ fontSize: 11, letterSpacing: '.1em', textTransform: 'uppercase', color: '#9a9590', fontWeight: 600, marginBottom: 8 }}>
                Nationality
              </div>
              <button
                data-testid="change-nationality-btn"
                onClick={() => setView('nationality')}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  width: '100%', textAlign: 'left',
                  background: '#fff', border: '1px solid #e2ddd8', borderRadius: 14,
                  padding: '14px 16px', cursor: 'pointer', fontFamily: 'inherit',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <span style={{ fontSize: 22 }}>{passport?.flag ?? '🌍'}</span>
                  <span style={{ fontSize: 15, fontWeight: 600, color: '#0e0e0e' }}>
                    {passport?.nationality_name ?? 'Set nationality'}
                  </span>
                </div>
                <span style={{ fontSize: 13, color: '#c47a0a', fontWeight: 600 }}>Change</span>
              </button>
            </div>

            {/* Home currency */}
            <div style={{ marginBottom: 22 }}>
              <div style={{ fontSize: 11, letterSpacing: '.1em', textTransform: 'uppercase', color: '#9a9590', fontWeight: 600, marginBottom: 8 }}>
                Home currency
              </div>
              <div style={{ background: '#fff', border: '1px solid #e2ddd8', borderRadius: 14, padding: '0 16px' }}>
                <select
                  data-testid="home-currency-select"
                  value={homeCurrency}
                  onChange={(e) => { handleCurrencyChange(e).catch(console.error); }}
                  style={{
                    width: '100%', background: 'none', border: 'none',
                    fontFamily: 'inherit', fontSize: 15, fontWeight: 600,
                    color: '#0e0e0e', padding: '14px 0',
                    cursor: 'pointer', appearance: 'auto',
                  }}
                >
                  {CURRENCIES.map((c) => (
                    <option key={c.code} value={c.code}>{c.label}</option>
                  ))}
                </select>
              </div>
              <div style={{ fontSize: 12, color: '#9a9590', marginTop: 6 }}>
                Default currency for new trips.
              </div>
            </div>

            {/* Travel interests */}
            <div style={{ marginBottom: 22 }}>
              <div style={{ fontSize: 11, letterSpacing: '.1em', textTransform: 'uppercase', color: '#9a9590', fontWeight: 600, marginBottom: 8 }}>
                What do you love when you travel?
              </div>
              <div
                data-testid="interests-chip-grid"
                style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}
              >
                {INTERESTS.map((interest) => {
                  const active = selectedInterests.has(interest.slug);
                  return (
                    <button
                      key={interest.slug}
                      data-testid={`interest-chip-${interest.slug}`}
                      aria-pressed={active}
                      onClick={() => { handleInterestToggle(interest.slug).catch(console.error); }}
                      style={{
                        minHeight: 44,
                        padding: '0 16px',
                        borderRadius: 999,
                        border: active ? '1.5px solid #c47a0a' : '1px solid #e2ddd8',
                        background: active ? '#c47a0a' : '#fff',
                        color: active ? '#fff' : '#3d3a37',
                        fontFamily: 'inherit',
                        fontSize: 14,
                        fontWeight: active ? 700 : 500,
                        cursor: 'pointer',
                        transition: 'background .12s, color .12s, border-color .12s',
                      }}
                    >
                      {interest.label}
                    </button>
                  );
                })}
              </div>
              <div style={{ fontSize: 12, color: '#9a9590', marginTop: 8 }}>
                Shapes the tips in newly generated city guides.
              </div>
            </div>

            {/* Divider */}
            <div style={{ height: 1, background: '#e2ddd8', marginBottom: 18 }} />

            {/* Backup & restore (Shippie Vault — zero-knowledge) */}
            <BackupPanel onRestored={() => { if (typeof window !== 'undefined') window.location.reload(); }} />

            {/* Divider */}
            <div style={{ height: 1, background: '#e2ddd8', marginBottom: 18 }} />

            {/* Data actions */}
            <div style={{ fontSize: 11, letterSpacing: '.1em', textTransform: 'uppercase', color: '#9a9590', fontWeight: 600, marginBottom: 12 }}>
              Your data
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {/* Export */}
              <button
                data-testid="export-btn"
                onClick={() => { handleExport().catch(console.error); }}
                disabled={exporting}
                style={{
                  background: '#fff', border: '1px solid #e2ddd8', borderRadius: 14,
                  padding: '14px 16px', cursor: exporting ? 'default' : 'pointer',
                  fontFamily: 'inherit', textAlign: 'left',
                  opacity: exporting ? 0.5 : 1,
                }}
              >
                <div style={{ fontSize: 15, fontWeight: 600, color: '#0e0e0e' }}>
                  Export all data
                </div>
                <div style={{ fontSize: 13, color: '#9a9590', marginTop: 3 }}>
                  Downloads a JSON backup of cities, trips, and saves.
                </div>
              </button>

              {/* Import */}
              <button
                data-testid="import-btn"
                onClick={handleImportClick}
                disabled={importing}
                style={{
                  background: '#fff', border: '1px solid #e2ddd8', borderRadius: 14,
                  padding: '14px 16px', cursor: importing ? 'default' : 'pointer',
                  fontFamily: 'inherit', textAlign: 'left',
                  opacity: importing ? 0.5 : 1,
                }}
              >
                <div style={{ fontSize: 15, fontWeight: 600, color: '#0e0e0e' }}>
                  Import data
                </div>
                <div style={{ fontSize: 13, color: '#9a9590', marginTop: 3 }}>
                  Merge from a wayfarer export file.
                </div>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                style={{ display: 'none' }}
                onChange={(e) => { handleFileChange(e).catch(console.error); }}
              />

              {/* Clear all data */}
              {clearTap === 0 ? (
                <button
                  data-testid="clear-btn"
                  onClick={handleClearFirstTap}
                  style={{
                    background: '#fff', border: '1px solid #e2ddd8', borderRadius: 14,
                    padding: '14px 16px', cursor: 'pointer',
                    fontFamily: 'inherit', textAlign: 'left',
                  }}
                >
                  <div style={{ fontSize: 15, fontWeight: 600, color: '#c44040' }}>
                    Clear all data
                  </div>
                  <div style={{ fontSize: 13, color: '#9a9590', marginTop: 3 }}>
                    Remove everything stored on this device.
                  </div>
                </button>
              ) : (
                <div
                  data-testid="clear-confirm-panel"
                  style={{ background: '#fff', border: '1px solid #e2ddd8', borderRadius: 14, padding: '16px 16px' }}
                >
                  <div style={{ fontSize: 14, color: '#0e0e0e', lineHeight: 1.5, marginBottom: 14 }}>
                    This deletes everything. It cannot be undone.
                  </div>
                  <div style={{ display: 'flex', gap: 10 }}>
                    <button
                      data-testid="clear-cancel-btn"
                      onClick={handleClearCancel}
                      style={{
                        flex: 1, background: '#f0ede8', border: 'none', borderRadius: 10,
                        padding: '11px 0', fontFamily: 'inherit', fontSize: 14,
                        fontWeight: 600, color: '#0e0e0e', cursor: 'pointer',
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      data-testid="clear-confirm-btn"
                      onClick={() => { handleClearConfirm().catch(console.error); }}
                      style={{
                        flex: 1, background: '#c44040', border: 'none', borderRadius: 10,
                        padding: '11px 0', fontFamily: 'inherit', fontSize: 14,
                        fontWeight: 700, color: '#fff', cursor: 'pointer',
                      }}
                    >
                      Delete everything
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Built on Shippie */}
            <div
              data-testid="shippie-attribution"
              aria-label="built on Shippie"
              style={{ textAlign: 'center', fontSize: 11, color: '#b8b3ad', marginTop: 28, letterSpacing: '.04em' }}
            >
              built on <a href="https://shippie.app" target="_blank" rel="noreferrer" style={{ color: 'inherit', fontWeight: 700 }}>Shippie</a> · local-first, no account
            </div>
          </>
        )}
    </BottomSheet>
  );
}
