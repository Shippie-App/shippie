import { useState, useSyncExternalStore } from 'react';
import { validateMnemonic } from '@shippie/vault';
import { qrSvg } from '@shippie/qr';
import { backupController } from '../backup/controller.ts';

type Screen = 'auto' | 'phrase' | 'restore' | 'reveal';

function ago(ts: number | null): string {
  if (!ts) return '';
  const seconds = Math.floor((Date.now() - ts) / 1000);
  if (seconds < 12) return 'just now';
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export function VaultBackupPanel({ onRestored }: { onRestored?: () => void }) {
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
  const [qr, setQr] = useState<string | null>(null);
  const [deviceUrl, setDeviceUrl] = useState<string | null>(null);

  const status =
    snap.phase === 'saving' ? 'Saving...' :
    snap.phase === 'error' ? 'Last backup failed' :
    snap.phase === 'saved' ? `Backed up ${ago(snap.lastSavedAt)}` :
    'Backup on';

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
    setError(null);
    try {
      await backupController.confirmFirstBackup();
      setScreen('auto');
    } catch {
      setError("Saved your key, but the first backup failed. Try 'Back up now'.");
    } finally {
      setBusy(false);
    }
  }

  async function backupNow() {
    setBusy(true);
    setError(null);
    try {
      await backupController.backupNow();
    } catch {
      setError('Backup failed. Check your connection.');
    } finally {
      setBusy(false);
    }
  }

  async function restore() {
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

  async function showDeviceLink() {
    setBusy(true);
    setError(null);
    try {
      const url = await backupController.createTransfer();
      setDeviceUrl(url);
      setQr(await qrSvg(url, { ecc: 'H', size: 180 }));
    } catch {
      setError("Couldn't create a device link.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="lift-vault">
      {screen === 'auto' && !snap.enabled ? (
        <>
          <button type="button" className="lift-primary-btn" onClick={() => { turnOn().catch(() => {}); }} disabled={busy}>
            {busy ? 'Setting up...' : 'Turn on Shippie Vault'}
          </button>
          <p className="lift-settings__hint">
            One recovery phrase protects all your Shippie apps. Lift stores workouts, coach memory, preferences, and plans inside that encrypted Vault.
          </p>
          <button type="button" className="lift-secondary-btn" onClick={() => { setError(null); setScreen('restore'); }}>
            Connect existing Vault
          </button>
        </>
      ) : null}

      {screen === 'auto' && snap.enabled ? (
        <>
          <div className="lift-vault__status">
            <span className={`lift-vault__dot lift-vault__dot--${snap.phase}`} />
            <strong>{status}</strong>
          </div>
          <button type="button" className="lift-primary-btn" onClick={() => { backupNow().catch(() => {}); }} disabled={busy || snap.phase === 'saving'}>
            {snap.phase === 'saving' ? 'Saving...' : 'Back up now'}
          </button>
          <button type="button" className="lift-secondary-btn" onClick={() => { showDeviceLink().catch(() => {}); }} disabled={busy}>
            Add a device
          </button>
          {qr && deviceUrl ? (
            <div className="lift-vault__qr">
              <div dangerouslySetInnerHTML={{ __html: qr }} />
              <p>{deviceUrl}</p>
            </div>
          ) : null}
          <button type="button" className="lift-secondary-btn" onClick={() => { setPhrase(backupController.recoveryPhrase() ?? ''); setScreen('reveal'); }}>
            Show recovery phrase
          </button>
          <button type="button" className="lift-secondary-btn lift-vault__danger" onClick={() => { backupController.forgetDevice().catch(() => {}); }}>
            Disconnect this device
          </button>
        </>
      ) : null}

      {screen === 'phrase' ? (
        <>
          <p className="lift-settings__hint">Write these 12 words down once. They restore your Shippie Vault across every app that uses it.</p>
          <div className="lift-vault__phrase">{phrase}</div>
          <button type="button" className="lift-secondary-btn" onClick={() => navigator.clipboard?.writeText(phrase).catch(() => {})}>Copy phrase</button>
          <button type="button" className="lift-primary-btn" onClick={() => { confirmPhrase().catch(() => {}); }} disabled={busy}>
            {busy ? 'Backing up...' : "I've saved it"}
          </button>
        </>
      ) : null}

      {screen === 'reveal' ? (
        <>
          <div className="lift-vault__phrase">{phrase}</div>
          <button type="button" className="lift-secondary-btn" onClick={() => setScreen('auto')}>Done</button>
        </>
      ) : null}

      {screen === 'restore' ? (
        <>
          <label className="lift-vault__restore">
            <span>Shippie Vault recovery phrase</span>
            <textarea value={input} onChange={(e) => setInput(e.target.value)} rows={4} />
          </label>
          <button type="button" className="lift-primary-btn" onClick={() => { restore().catch(() => {}); }} disabled={busy}>
            {busy ? 'Connecting...' : 'Connect Shippie Vault'}
          </button>
          <button type="button" className="lift-secondary-btn" onClick={() => setScreen('auto')}>Cancel</button>
        </>
      ) : null}

      {error ? <p className="lift-vault__error">{error}</p> : null}
    </div>
  );
}
