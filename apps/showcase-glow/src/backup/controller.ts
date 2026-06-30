/**
 * Glow `BackupableStore` adapter — optional, passphrase-encrypted backup.
 *
 * Serialises a full local-DB export and encrypts it with the shared Shippie
 * envelope (PBKDF2-SHA256 → AES-256-GCM) via @shippie/backup-providers. The
 * passphrase is the only key; lose it and the backup is unreadable — that's the
 * point. The server (if used to sync) only ever sees ciphertext. `dryRun`
 * decrypts + verifies without writing, for the preview confirmation step.
 *
 * Mirrors apps/showcase-cycle/src/backup-store.ts.
 */
import { decryptBackup, encryptBackup } from '@shippie/backup-providers';
import type { BackupableStore } from '@shippie/showcase-kit-v2';
import type { ShippieLocalDb } from '@shippie/local-runtime-contract';
import { exportAll, importAll, EXPORT_TABLES, type GlowExport } from './store.ts';

const SCHEMA_VERSION = 1;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function createGlowBackupStore(db: ShippieLocalDb): BackupableStore {
  return {
    async exportEncrypted(passphrase: string): Promise<Blob> {
      const payload = await exportAll(db, new Date().toISOString());
      const wrapped = JSON.stringify({ kind: 'glow.snapshot', version: SCHEMA_VERSION, payload });
      const result = await encryptBackup({
        appSlug: 'glow',
        schemaVersion: SCHEMA_VERSION,
        tables: [...EXPORT_TABLES],
        plaintext: encoder.encode(wrapped),
        passphrase,
      });
      return new Blob([result.bytes.buffer as ArrayBuffer], { type: 'application/octet-stream' });
    },

    async importEncrypted(
      file: Blob,
      passphrase: string,
      opts?: { dryRun?: boolean },
    ): Promise<{ ok: boolean; preview?: unknown; error?: string }> {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const decrypted = await decryptBackup(bytes, passphrase);
        if (decrypted.appSlug !== 'glow') {
          return { ok: false, error: `Backup is for ${decrypted.appSlug}, not Glow.` };
        }
        const wrapped = JSON.parse(decoder.decode(decrypted.plaintext)) as {
          kind?: string;
          version?: number;
          payload?: GlowExport;
        };
        if (wrapped.kind !== 'glow.snapshot' || !wrapped.payload) {
          return { ok: false, error: 'Backup envelope is not a Glow snapshot.' };
        }
        if (opts?.dryRun) {
          const counts = Object.fromEntries(
            Object.entries(wrapped.payload.tables).map(([t, rows]) => [t, rows.length]),
          );
          return { ok: true, preview: { exportedAt: decrypted.createdAt, counts } };
        }
        return await importAll(db, wrapped.payload);
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Decrypt failed (wrong passphrase?)' };
      }
    },
  };
}
