import { useState, useSyncExternalStore } from 'react';
import { validateMnemonic } from '@shippie/vault';
import { qrSvg } from '@shippie/qr';
import { backupController } from '../backup/controller.ts';

type Screen = 'auto' | 'phrase' | 'restore' | 'reveal';

// Chiwit palette
const CORAL = '#A84136';
const PLUM = '#8A5470';
const INK = '#1A1614';
const MUTED = 'var(--muted, #7a6f6a)';
const CARD_BG = 'var(--card-warm, #f5f0eb)';
const CARD_BORDER = 'var(--card-warm-border, #e0d8d0)';

const card: React.CSSProperties = {
  background: CARD_BG,
  border: `0.5px solid ${CARD_BORDER}`,
  borderRadius: 10,
  padding: '12px 14px',
};

const primaryBtn: React.CSSProperties = {
  width: '100%',
  background: CORAL,
  color: '#fff',
  border: 'none',
  borderRadius: 8,
  padding: '11px 14px',
  fontFamily: 'inherit',
  fontSize: 14,
  fontWeight: 700,
  cursor: 'pointer',
  minHeight: 44,
};

const ghostBtn: React.CSSProperties = {
  width: '100%',
  background: 'transparent',
  color: INK,
  border: `0.5px solid ${CARD_BORDER}`,
  borderRadius: 8,
  padding: '10px 14px',
  fontFamily: 'inherit',
  fontSize: 14,
  fontWeight: 600,
  cursor: 'pointer',
  minHeight: 44,
};

function ago(ts: number | null): string {
  if (!ts) return '';
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 12) return 'just now';
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

export function BackupPanel({ onRestored }: { onRestored?: () => void }) {
  const snap = useSyncExternalStore(
    backupController.subscribe,
    backupController.getSnapshot,
    backupController.getSnapshot,
  );
  const [screen, setScreen] = useState<Screen>('auto');
  const [phrase, setPhrase] = useState('');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Device-link QR state
  const [deviceLinkQr, setDeviceLinkQr] = useState<string | null>(null);
  const [deviceLinkUrl, setDeviceLinkUrl] = useState<string | null>(null);
  const [deviceLinkBusy, setDeviceLinkBusy] = useState(false);

  // Phrase QR state
  const [phraseQr, setPhraseQr] = useState<string | null>(null);
  const [phraseQrBusy, setPhraseQrBusy] = useState(false);

  async function turnOn() {
    setBusy(true);
    setError(null);
    try {
      setPhrase(await backupController.startTurnOn());
      setScreen('phrase');
    } catch {
      setError("Couldn't set up backup just now.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmPhrase() {
    setBusy(true);
    try {
      await backupController.confirmFirstBackup();
    } catch {
      setError("Saved your key — first backup failed, try 'Back up now'.");
    } finally {
      setBusy(false);
      setScreen('auto');
    }
  }

  async function backupNow() {
    setBusy(true);
    setError(null);
    try {
      await backupController.backupNow();
    } catch {
      setError('Backup failed — check your connection.');
    } finally {
      setBusy(false);
    }
  }

  async function doRestore() {
    if (!validateMnemonic(input)) {
      setError("That doesn't look like a valid recovery phrase.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await backupController.restore(input);
      onRestored?.();
      setScreen('auto');
      window.location.reload();
    } catch {
      setError("Couldn't restore from that phrase.");
    } finally {
      setBusy(false);
    }
  }

  async function showDeviceLinkQr() {
    setDeviceLinkBusy(true);
    setDeviceLinkQr(null);
    setDeviceLinkUrl(null);
    try {
      const url = await backupController.createTransfer();
      const svg = await qrSvg(url, { ecc: 'H', size: 200 });
      setDeviceLinkUrl(url);
      setDeviceLinkQr(svg);
    } catch {
      setError("Couldn't generate device link — try again.");
    } finally {
      setDeviceLinkBusy(false);
    }
  }

  async function showPhraseQr(currentPhrase: string) {
    setPhraseQrBusy(true);
    setPhraseQr(null);
    try {
      const svg = await qrSvg(currentPhrase, { ecc: 'H', size: 200 });
      setPhraseQr(svg);
    } catch {
      /* silently fail — phrase is still shown as text */
    } finally {
      setPhraseQrBusy(false);
    }
  }

  const errorLine = error ? (
    <div style={{ fontSize: 12, color: CORAL, marginTop: 8 }}>{error}</div>
  ) : null;

  const label = (
    <p className="chiwit-data__section-label" style={{ marginBottom: 8 }}>
      Back up &amp; restore
    </p>
  );

  const statusText =
    snap.phase === 'saving' ? 'saving…' :
    snap.phase === 'error' ? 'last backup failed' :
    snap.phase === 'saved' ? `backed up · ${ago(snap.lastSavedAt)}` :
    'backup on';

  return (
    <div data-testid="backup-panel" style={{ marginTop: 20, marginBottom: 22 }}>
      {label}

      {screen === 'auto' && !snap.enabled && (
        <>
          <button
            data-testid="backup-turn-on"
            onClick={() => { turnOn().catch(() => {}); }}
            disabled={busy}
            style={{ ...primaryBtn, opacity: busy ? 0.5 : 1 }}
          >
            {busy ? 'setting up…' : 'turn on Shippie Vault'}
          </button>
          <div style={{ fontSize: 12, color: MUTED, marginTop: 8, lineHeight: 1.6 }}>
            One recovery phrase protects every Shippie app. Chiwit stores
            your check-ins inside that encrypted Vault.
          </div>
          <button
            data-testid="backup-restore-open"
            onClick={() => { setError(null); setScreen('restore'); }}
            style={{ ...ghostBtn, marginTop: 10 }}
          >
            connect existing Vault
          </button>
        </>
      )}

      {screen === 'auto' && snap.enabled && (
        <>
          <div data-testid="backup-status" style={{ ...card, display: 'flex', alignItems: 'center', gap: 10 }}>
            <span
              style={{
                width: 8, height: 8, borderRadius: '50%', flex: '0 0 auto',
                background:
                  snap.phase === 'error' ? CORAL :
                  snap.phase === 'saving' ? MUTED :
                  PLUM,
              }}
            />
            <span style={{ fontSize: 13, fontWeight: 600, color: INK }}>{statusText}</span>
          </div>
          <button
            data-testid="backup-now"
            onClick={() => { backupNow().catch(() => {}); }}
            disabled={busy || snap.phase === 'saving'}
            style={{ ...primaryBtn, marginTop: 10, opacity: busy || snap.phase === 'saving' ? 0.5 : 1 }}
          >
            {snap.phase === 'saving' ? 'saving…' : 'back up now'}
          </button>

          {/* Add a device */}
          <button
            data-testid="add-device"
            onClick={() => { showDeviceLinkQr().catch(() => {}); }}
            disabled={deviceLinkBusy}
            style={{ ...ghostBtn, marginTop: 10, opacity: deviceLinkBusy ? 0.5 : 1 }}
          >
            {deviceLinkBusy ? 'generating link…' : 'add a device'}
          </button>
          {deviceLinkQr && deviceLinkUrl && (
            <div style={{ marginTop: 10 }}>
              <div
                data-testid="device-link-qr"
                dangerouslySetInnerHTML={{ __html: deviceLinkQr }}
                style={{ display: 'flex', justifyContent: 'center', marginBottom: 8 }}
              />
              <div style={{ fontSize: 12, color: MUTED, wordBreak: 'break-all', marginBottom: 6 }}>
                {deviceLinkUrl}
              </div>
              <button
                onClick={() => {
                  if (typeof navigator !== 'undefined') {
                    navigator.clipboard?.writeText(deviceLinkUrl).catch(() => {});
                  }
                }}
                style={{ ...ghostBtn }}
              >
                copy link
              </button>
              <div style={{ fontSize: 11, color: MUTED, marginTop: 6, lineHeight: 1.5 }}>
                Scan with your other phone's camera to sign in there. This link works once.
              </div>
            </div>
          )}

          <button
            data-testid="backup-reveal"
            onClick={() => {
              setPhraseQr(null);
              setPhrase(backupController.recoveryPhrase() ?? '');
              setScreen('reveal');
            }}
            style={{ ...ghostBtn, marginTop: 10 }}
          >
            show recovery phrase
          </button>
          <button
            data-testid="backup-turn-off"
            onClick={() => { backupController.forgetDevice().catch(() => {}); setScreen('auto'); }}
            style={{ ...ghostBtn, marginTop: 10, color: CORAL }}
          >
            disconnect this device
          </button>
          {errorLine}
        </>
      )}

      {screen === 'phrase' && (
        <>
          <div style={{ fontSize: 13, color: INK, marginBottom: 10, lineHeight: 1.6 }}>
            Write these 12 words down once. They restore your Shippie Vault
            across every app that uses it — Shippie can't recover them for you.
          </div>
          <div
            data-testid="backup-phrase"
            style={{ ...card, fontFamily: 'monospace', fontSize: 14, lineHeight: 1.8, wordSpacing: 4 }}
          >
            {phrase}
          </div>
          <button
            onClick={() => {
              if (typeof navigator !== 'undefined') {
                navigator.clipboard?.writeText(phrase).catch(() => {});
              }
            }}
            style={{ ...ghostBtn, marginTop: 10 }}
          >
            copy phrase
          </button>

          {/* Save phrase as QR */}
          <button
            onClick={() => {
              if (phraseQr) { setPhraseQr(null); } else { showPhraseQr(phrase).catch(() => {}); }
            }}
            disabled={phraseQrBusy}
            style={{ ...ghostBtn, marginTop: 10, opacity: phraseQrBusy ? 0.5 : 1 }}
          >
            {phraseQrBusy ? 'generating QR…' : phraseQr ? 'hide QR' : 'save as QR'}
          </button>
          {phraseQr && (
            <div style={{ marginTop: 10 }}>
              <div
                data-testid="phrase-qr"
                dangerouslySetInnerHTML={{ __html: phraseQr }}
                style={{ display: 'flex', justifyContent: 'center', marginBottom: 6 }}
              />
              <div style={{ fontSize: 11, color: MUTED, lineHeight: 1.5 }}>
                Anyone with this QR can restore your Shippie Vault - keep it private.
              </div>
            </div>
          )}

          <button
            data-testid="backup-confirm-phrase"
            onClick={() => { confirmPhrase().catch(() => {}); }}
            disabled={busy}
            style={{ ...primaryBtn, marginTop: 10, opacity: busy ? 0.5 : 1 }}
          >
            {busy ? 'backing up…' : "I've saved it - turn on Shippie Vault"}
          </button>
          {errorLine}
        </>
      )}

      {screen === 'reveal' && (
        <>
          <div
            style={{ ...card, fontFamily: 'monospace', fontSize: 14, lineHeight: 1.8, wordSpacing: 4 }}
          >
            {phrase}
          </div>

          {/* Save phrase as QR on reveal screen */}
          <button
            onClick={() => {
              if (phraseQr) { setPhraseQr(null); } else { showPhraseQr(phrase).catch(() => {}); }
            }}
            disabled={phraseQrBusy}
            style={{ ...ghostBtn, marginTop: 10, opacity: phraseQrBusy ? 0.5 : 1 }}
          >
            {phraseQrBusy ? 'generating QR…' : phraseQr ? 'hide QR' : 'save as QR'}
          </button>
          {phraseQr && (
            <div style={{ marginTop: 10 }}>
              <div
                data-testid="phrase-qr"
                dangerouslySetInnerHTML={{ __html: phraseQr }}
                style={{ display: 'flex', justifyContent: 'center', marginBottom: 6 }}
              />
              <div style={{ fontSize: 11, color: MUTED, lineHeight: 1.5 }}>
                Anyone with this QR can restore your Shippie Vault - keep it private.
              </div>
            </div>
          )}

          <button onClick={() => setScreen('auto')} style={{ ...ghostBtn, marginTop: 10 }}>done</button>
        </>
      )}

      {screen === 'restore' && (
        <>
          <div style={{ fontSize: 13, color: MUTED, marginBottom: 8 }}>
            Enter your Shippie Vault recovery phrase to connect this device and restore Chiwit data.
          </div>
          <textarea
            data-testid="backup-restore-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="word word word…"
            rows={3}
            style={{
              width: '100%', ...card, fontFamily: 'monospace', fontSize: 14,
              outline: 'none', resize: 'none', boxSizing: 'border-box',
            }}
          />
          <button
            data-testid="backup-restore-submit"
            onClick={() => { doRestore().catch(() => {}); }}
            disabled={busy}
            style={{ ...primaryBtn, marginTop: 10, opacity: busy ? 0.5 : 1 }}
          >
            {busy ? 'restoring…' : 'connect Shippie Vault'}
          </button>
          <button
            onClick={() => { setError(null); setInput(''); setScreen('auto'); }}
            style={{ ...ghostBtn, marginTop: 10 }}
          >
            cancel
          </button>
          {errorLine}
        </>
      )}
    </div>
  );
}
