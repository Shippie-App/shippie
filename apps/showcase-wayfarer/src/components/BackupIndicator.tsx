import { useSyncExternalStore } from 'react';
import { backupController } from '../backup/controller.ts';

/**
 * A quiet status-bar reassurance: a small dot + ✓ when backed up, a soft pulse
 * while saving, amber on error. Hidden entirely when backup is off. Tap → opens
 * settings (where the full backup panel lives).
 */
export function BackupIndicator({ onOpen }: { onOpen: () => void }) {
  const snap = useSyncExternalStore(backupController.subscribe, backupController.getSnapshot, backupController.getSnapshot);
  if (!snap.enabled) return null;

  const saving = snap.phase === 'saving';
  const error = snap.phase === 'error';
  const title = saving ? 'Saving backup…' : error ? 'Backup failed — tap to retry' : 'Backed up';

  return (
    <button
      data-testid="backup-indicator"
      onClick={onOpen}
      title={title}
      aria-label={title}
      style={{
        background: 'none', border: 'none', cursor: 'pointer', display: 'flex',
        alignItems: 'center', gap: 4, padding: '4px 4px', color: '#fff', fontFamily: 'inherit',
      }}
    >
      <span
        style={{
          width: 7, height: 7, borderRadius: '50%', flex: '0 0 auto',
          background: error ? '#e0894a' : '#7bbf8a',
          opacity: saving ? 0.6 : 1,
          animation: saving ? 'wf-pulse 1.1s ease-in-out infinite' : undefined,
        }}
      />
      <span style={{ fontSize: 11, fontWeight: 600, opacity: 0.85 }}>{saving ? 'Saving' : error ? 'Retry' : '✓'}</span>
    </button>
  );
}
