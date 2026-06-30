import { useState, useSyncExternalStore } from 'react';
import { validateMnemonic } from '@shippie/vault';
import { qrSvg } from '@shippie/qr';
import { backupController } from '../backup/controller.ts';

type Screen = 'auto' | 'phrase' | 'restore' | 'reveal';

const HINT = '#9a9590';
const INK = '#0e0e0e';
const AMBER = '#c47a0a';

const card: React.CSSProperties = { background: '#fff', border: '1px solid #e2ddd8', borderRadius: 14, padding: '14px 16px' };
const primaryBtn: React.CSSProperties = { width: '100%', background: AMBER, color: '#fff', border: 'none', borderRadius: 13, padding: 13, fontFamily: 'inherit', fontSize: 15, fontWeight: 700, cursor: 'pointer' };
const ghostBtn: React.CSSProperties = { width: '100%', background: '#fff', color: INK, border: '1px solid #e2ddd8', borderRadius: 13, padding: 12, fontFamily: 'inherit', fontSize: 14, fontWeight: 600, cursor: 'pointer' };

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
  const snap = useSyncExternalStore(backupController.subscribe, backupController.getSnapshot, backupController.getSnapshot);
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

  const errorLine = error ? <div style={{ fontSize: 12, color: '#c44040', marginTop: 8 }}>{error}</div> : null;
  const label = (
    <div style={{ fontSize: 11, letterSpacing: '.1em', textTransform: 'uppercase', color: HINT, fontWeight: 600, marginBottom: 8 }}>Back up &amp; restore</div>
  );

  const statusText =
    snap.phase === 'saving' ? 'Saving…' :
    snap.phase === 'error' ? 'Last backup failed' :
    snap.phase === 'saved' ? `Backed up · ${ago(snap.lastSavedAt)}` :
    'Backup on';

  return (
    <div data-testid="backup-panel" style={{ marginBottom: 22 }}>
      {label}

      {screen === 'auto' && !snap.enabled && (
        <>
          <button data-testid="backup-turn-on" onClick={() => { turnOn().catch(() => {}); }} disabled={busy} style={{ ...primaryBtn, opacity: busy ? 0.5 : 1 }}>
            {busy ? 'Setting up…' : 'Turn on Shippie Vault'}
          </button>
          <div style={{ fontSize: 12, color: HINT, marginTop: 8, lineHeight: 1.5 }}>
            One recovery phrase protects every Shippie app. Wayfarer stores trips inside that encrypted Vault.
          </div>
          <button data-testid="backup-restore-open" onClick={() => { setError(null); setScreen('restore'); }} style={{ ...ghostBtn, marginTop: 10 }}>
            Connect existing Vault
          </button>
        </>
      )}

      {screen === 'auto' && snap.enabled && (
        <>
          <div data-testid="backup-status" style={{ ...card, display: 'flex', alignItems: 'center', gap: 10 }}>
            <span
              style={{
                width: 8, height: 8, borderRadius: '50%', flex: '0 0 auto',
                background: snap.phase === 'error' ? '#c44040' : snap.phase === 'saving' ? '#cfc8c0' : AMBER,
                animation: snap.phase === 'saving' ? 'wf-pulse 1.1s ease-in-out infinite' : undefined,
              }}
            />
            <span style={{ fontSize: 14, fontWeight: 600, color: INK }}>{statusText}</span>
          </div>
          <button data-testid="backup-now" onClick={() => { backupNow().catch(() => {}); }} disabled={busy || snap.phase === 'saving'} style={{ ...primaryBtn, marginTop: 10, opacity: busy || snap.phase === 'saving' ? 0.5 : 1 }}>
            {snap.phase === 'saving' ? 'Saving…' : 'Back up now'}
          </button>
          {snap.syncPeers > 0 && (
            <div data-testid="sync-peers" style={{ fontSize: 12, color: HINT, marginTop: 8, lineHeight: 1.5 }}>
              Synced with {snap.syncPeers} other device{snap.syncPeers === 1 ? '' : 's'}
            </div>
          )}

          {/* Add a device */}
          <button
            data-testid="add-device"
            onClick={() => { showDeviceLinkQr().catch(() => {}); }}
            disabled={deviceLinkBusy}
            style={{ ...ghostBtn, marginTop: 10, opacity: deviceLinkBusy ? 0.5 : 1 }}
          >
            {deviceLinkBusy ? 'Generating link…' : 'Add a device'}
          </button>
          {deviceLinkQr && deviceLinkUrl && (
            <div style={{ marginTop: 10 }}>
              <div
                data-testid="device-link-qr"
                dangerouslySetInnerHTML={{ __html: deviceLinkQr }}
                style={{ display: 'flex', justifyContent: 'center', marginBottom: 8 }}
              />
              <div style={{ fontSize: 12, color: HINT, wordBreak: 'break-all', marginBottom: 6 }}>{deviceLinkUrl}</div>
              <button
                onClick={() => { if (typeof navigator !== 'undefined') navigator.clipboard?.writeText(deviceLinkUrl).catch(() => {}); }}
                style={{ ...ghostBtn }}
              >
                Copy link
              </button>
              <div style={{ fontSize: 11, color: HINT, marginTop: 6, lineHeight: 1.5 }}>
                Scan with your other phone's camera to sign in there. This link works once.
              </div>
            </div>
          )}

          <button data-testid="backup-reveal" onClick={() => { setPhraseQr(null); setPhrase(backupController.recoveryPhrase() ?? ''); setScreen('reveal'); }} style={{ ...ghostBtn, marginTop: 10 }}>
            Show recovery phrase
          </button>
          <button data-testid="backup-turn-off" onClick={() => { backupController.forgetDevice().catch(() => {}); setScreen('auto'); }} style={{ ...ghostBtn, marginTop: 10, color: '#c44040' }}>
            Disconnect this device
          </button>
          {errorLine}
        </>
      )}

      {screen === 'phrase' && (
        <>
          <div style={{ fontSize: 13, color: INK, marginBottom: 10, lineHeight: 1.5 }}>
            Write these 12 words down once. They restore your Shippie Vault across every app that uses it - Shippie can't recover them for you.
          </div>
          <div data-testid="backup-phrase" style={{ ...card, fontFamily: 'monospace', fontSize: 14, lineHeight: 1.8, wordSpacing: 4 }}>{phrase}</div>
          <button onClick={() => { if (typeof navigator !== 'undefined') navigator.clipboard?.writeText(phrase).catch(() => {}); }} style={{ ...ghostBtn, marginTop: 10 }}>Copy phrase</button>

          {/* Save phrase as QR */}
          <button
            onClick={() => { if (phraseQr) { setPhraseQr(null); } else { showPhraseQr(phrase).catch(() => {}); } }}
            disabled={phraseQrBusy}
            style={{ ...ghostBtn, marginTop: 10, opacity: phraseQrBusy ? 0.5 : 1 }}
          >
            {phraseQrBusy ? 'Generating QR…' : phraseQr ? 'Hide QR' : 'Save as QR'}
          </button>
          {phraseQr && (
            <div style={{ marginTop: 10 }}>
              <div
                data-testid="phrase-qr"
                dangerouslySetInnerHTML={{ __html: phraseQr }}
                style={{ display: 'flex', justifyContent: 'center', marginBottom: 6 }}
              />
              <div style={{ fontSize: 11, color: HINT, lineHeight: 1.5 }}>
                Anyone with this QR can restore your Shippie Vault - keep it private.
              </div>
            </div>
          )}

          <button data-testid="backup-confirm-phrase" onClick={() => { confirmPhrase().catch(() => {}); }} disabled={busy} style={{ ...primaryBtn, marginTop: 10, opacity: busy ? 0.5 : 1 }}>
            {busy ? 'Backing up…' : "I've saved it - turn on Shippie Vault"}
          </button>
          {errorLine}
        </>
      )}

      {screen === 'reveal' && (
        <>
          <div style={{ ...card, fontFamily: 'monospace', fontSize: 14, lineHeight: 1.8, wordSpacing: 4 }}>{phrase}</div>

          {/* Save phrase as QR on reveal screen */}
          <button
            onClick={() => { if (phraseQr) { setPhraseQr(null); } else { showPhraseQr(phrase).catch(() => {}); } }}
            disabled={phraseQrBusy}
            style={{ ...ghostBtn, marginTop: 10, opacity: phraseQrBusy ? 0.5 : 1 }}
          >
            {phraseQrBusy ? 'Generating QR…' : phraseQr ? 'Hide QR' : 'Save as QR'}
          </button>
          {phraseQr && (
            <div style={{ marginTop: 10 }}>
              <div
                data-testid="phrase-qr"
                dangerouslySetInnerHTML={{ __html: phraseQr }}
                style={{ display: 'flex', justifyContent: 'center', marginBottom: 6 }}
              />
              <div style={{ fontSize: 11, color: HINT, lineHeight: 1.5 }}>
                Anyone with this QR can restore your Shippie Vault - keep it private.
              </div>
            </div>
          )}

          <button onClick={() => setScreen('auto')} style={{ ...ghostBtn, marginTop: 10 }}>Done</button>
        </>
      )}

      {screen === 'restore' && (
        <>
          <div style={{ fontSize: 13, color: HINT, marginBottom: 8 }}>Enter your Shippie Vault recovery phrase to connect this device and restore Wayfarer data.</div>
          <textarea
            data-testid="backup-restore-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="word word word…"
            rows={3}
            style={{ width: '100%', ...card, fontFamily: 'monospace', fontSize: 14, outline: 'none', resize: 'none', boxSizing: 'border-box' }}
          />
          <button data-testid="backup-restore-submit" onClick={() => { doRestore().catch(() => {}); }} disabled={busy} style={{ ...primaryBtn, marginTop: 10, opacity: busy ? 0.5 : 1 }}>
            {busy ? 'Restoring…' : 'Connect Shippie Vault'}
          </button>
          <button onClick={() => { setError(null); setInput(''); setScreen('auto'); }} style={{ ...ghostBtn, marginTop: 10 }}>Cancel</button>
          {errorLine}
        </>
      )}
    </div>
  );
}
